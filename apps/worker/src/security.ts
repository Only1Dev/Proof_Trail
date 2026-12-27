import dns from "node:dns/promises";
import net from "node:net";
import {
  isIpAddressSafe,
  validateUrlSyntaxAndHost,
  type UrlValidationOptions,
} from "@prooftrail/shared";

export class SsrfBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SsrfBlockedError";
  }
}

export async function assertSafeTargetUrl(
  rawUrl: string,
  options: UrlValidationOptions = {},
): Promise<URL> {
  const syntaxCheck = validateUrlSyntaxAndHost(rawUrl, options);
  if (!syntaxCheck.allowed) {
    throw new SsrfBlockedError(syntaxCheck.reason ?? "Blocked URL syntax or host");
  }

  const parsed = new URL(rawUrl);
  if (options.allowLocalTargets) {
    return parsed;
  }

  const host = parsed.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host) !== 0) {
    const ipRes = isIpAddressSafe(host, false);
    if (!ipRes.allowed) {
      throw new SsrfBlockedError(ipRes.reason ?? `Blocked IP address: ${host}`);
    }
    return parsed;
  }

  let records: Array<{ address: string; family: number }>;
  try {
    records = await dns.lookup(host, { all: true });
  } catch (err) {
    throw new SsrfBlockedError(
      `DNS lookup failed for "${host}": ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  if (records.length === 0) {
    throw new SsrfBlockedError(`DNS returned no addresses for "${host}"`);
  }

  for (const record of records) {
    const check = isIpAddressSafe(record.address, false);
    if (!check.allowed) {
      throw new SsrfBlockedError(
        `Resolved IP ${record.address} for "${host}" is blocked: ${check.reason}`,
      );
    }
  }

  return parsed;
}

export function getSecurityOptionsFromEnv(): UrlValidationOptions {
  const allowLocalTargets = process.env.ALLOW_LOCAL_TARGETS === "true";
  const rawHosts = (process.env.ALLOWED_TARGET_HOSTS ?? "").trim();
  const allowedHosts = rawHosts
    ? rawHosts
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : undefined;

  return { allowLocalTargets, allowedHosts };
}

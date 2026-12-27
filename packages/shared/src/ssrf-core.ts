export interface UrlValidationOptions {
  allowLocalTargets?: boolean;
  allowedHosts?: ReadonlyArray<string>;
}

export interface IpSafetyResult {
  allowed: boolean;
  reason?: string;
}

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "ip6-localhost",
  "ip6-loopback",
  "metadata.google.internal",
  "metadata",
  "instance-data",
]);

/** Checks whether an IPv4 dotted-quad falls in loopback, RFC1918, link-local, CGNAT, or reserved blocks */
export function isBlockedIpv4(ip: string): IpSafetyResult {
  const parts = ip.split(".");
  if (parts.length !== 4) return { allowed: false, reason: `Invalid IPv4 literal: ${ip}` };

  const octets = parts.map((p) => Number(p));
  if (octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255)) {
    return { allowed: false, reason: `Invalid IPv4 octet in: ${ip}` };
  }

  const [a, b] = octets;

  if (a === 0) return { allowed: false, reason: "0.0.0.0/8 unspecified network blocked" };
  if (a === 10) return { allowed: false, reason: "10.0.0.0/8 private network blocked" };
  if (a === 100 && b >= 64 && b <= 127) {
    return { allowed: false, reason: "100.64.0.0/10 CGNAT network blocked" };
  }
  if (a === 127) return { allowed: false, reason: "127.0.0.0/8 loopback blocked" };
  if (a === 169 && b === 254) {
    return { allowed: false, reason: "169.254.0.0/16 link-local / cloud metadata blocked" };
  }
  if (a === 172 && b >= 16 && b <= 31) {
    return { allowed: false, reason: "172.16.0.0/12 private network blocked" };
  }
  if (a === 192 && b === 168) {
    return { allowed: false, reason: "192.168.0.0/16 private network blocked" };
  }
  if (a === 192 && b === 0 && octets[2] === 0) {
    return { allowed: false, reason: "192.0.0.0/24 IETF protocol assignment blocked" };
  }
  if (a === 192 && b === 0 && octets[2] === 2) {
    return { allowed: false, reason: "192.0.2.0/24 TEST-NET-1 blocked" };
  }
  if (a === 198 && (b === 18 || b === 19)) {
    return { allowed: false, reason: "198.18.0.0/15 benchmark network blocked" };
  }
  if (a >= 224) return { allowed: false, reason: "Multicast/reserved IPv4 space blocked" };

  return { allowed: true };
}

/** Checks IPv6 address (including IPv4-mapped ::ffff:a.b.c.d and hex ::ffff:7f00:1) */
export function isBlockedIpv6(rawIp: string): IpSafetyResult {
  const ip = rawIp.toLowerCase().replace(/^\[|\]$/g, "").split("%")[0];

  if (ip === "::" || ip === "::1") {
    return { allowed: false, reason: "IPv6 loopback/unspecified address blocked" };
  }

  // IPv4-mapped IPv6 in dotted form: ::ffff:127.0.0.1
  const mappedDotted = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mappedDotted) {
    return isBlockedIpv4(mappedDotted[1]);
  }

  // IPv4-mapped IPv6 in hex form: ::ffff:7f00:1
  const mappedHex = ip.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (mappedHex) {
    const hi = parseInt(mappedHex[1], 16);
    const lo = parseInt(mappedHex[2], 16);
    const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
    return isBlockedIpv4(ipv4);
  }

  // Unique local fc00::/7 (fc.. or fd..)
  if (ip.startsWith("fc") || ip.startsWith("fd")) {
    return { allowed: false, reason: "fc00::/7 unique local IPv6 blocked" };
  }

  // Link-local fe80::/10 (fe8., fe9., fea., feb.)
  if (/^fe[89ab]/.test(ip)) {
    return { allowed: false, reason: "fe80::/10 link-local IPv6 blocked" };
  }

  // Multicast ff00::/8
  if (ip.startsWith("ff")) {
    return { allowed: false, reason: "ff00::/8 multicast IPv6 blocked" };
  }

  return { allowed: true };
}

export function isIpAddressSafe(ip: string, allowLocalTargets = false): IpSafetyResult {
  if (allowLocalTargets) return { allowed: true };
  if (ip.includes(":")) return isBlockedIpv6(ip);
  return isBlockedIpv4(ip);
}

export function validateUrlSyntaxAndHost(
  rawUrl: string,
  options: UrlValidationOptions = {},
): IpSafetyResult {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { allowed: false, reason: "Malformed URL" };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { allowed: false, reason: `Protocol "${parsed.protocol}" is not permitted` };
  }

  if (parsed.username || parsed.password) {
    return { allowed: false, reason: "Embedded URL credentials are not permitted" };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return { allowed: false, reason: "URL hostname is empty" };

  if (options.allowedHosts && options.allowedHosts.length > 0) {
    const normalizedAllowed = options.allowedHosts.map((h) => h.trim().toLowerCase());
    if (!normalizedAllowed.includes(host)) {
      return {
        allowed: false,
        reason: `Host "${host}" is not in ALLOWED_TARGET_HOSTS`,
      };
    }
  }

  if (!options.allowLocalTargets) {
    if (BLOCKED_HOSTNAMES.has(host) || host.endsWith(".local") || host.endsWith(".internal")) {
      return { allowed: false, reason: `Internal hostname "${host}" is blocked` };
    }

    // Check literal IPs directly (decimal, IPv4, IPv6)
    if (/^\d+$/.test(host)) {
      return { allowed: false, reason: "Numeric integer IP hosts are blocked" };
    }
    if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
      return isBlockedIpv4(host);
    }
    if (host.includes(":")) {
      return isBlockedIpv6(host);
    }
  }

  return { allowed: true };
}

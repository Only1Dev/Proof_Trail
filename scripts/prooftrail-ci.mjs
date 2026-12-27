import { appendFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const STATUS_BADGE = {
  verified: "PASS (Verified)",
  failed: "FAIL",
  partially_verified: "PARTIAL",
  inconclusive: "INCONCLUSIVE",
  untested: "UNTESTED",
};

export function parseTestCaseIds(raw) {
  if (!raw || typeof raw !== "string") return undefined;
  const ids = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return ids.length > 0 ? ids : undefined;
}

export function buildTriggerPayload(opts) {
  const payload = {};
  if (opts.targetUrl && opts.targetUrl.trim()) {
    payload.targetUrl = opts.targetUrl.trim();
  }
  if (opts.gitSha && opts.gitSha.trim()) {
    payload.gitSha = opts.gitSha.trim();
  }
  if (opts.gitRef && opts.gitRef.trim()) {
    payload.gitRef = opts.gitRef.trim();
  }
  const ids = parseTestCaseIds(opts.testCaseIds);
  if (ids) {
    payload.testCaseIds = ids;
  }
  return payload;
}

export function formatStepSummary(runData) {
  const { verificationRun, coverage, claims, testRuns, publicReportUrl } = runData;
  const lines = [
    "## PROOFTRAIL Claim Verification",
    "",
    `- **Run ID:** \`${verificationRun.id}\``,
    `- **Run Status:** \`${verificationRun.status}\``,
    verificationRun.targetUrlOverride
      ? `- **Target URL:** ${verificationRun.targetUrlOverride}`
      : null,
    verificationRun.gitSha ? `- **Commit:** \`${verificationRun.gitSha}\`` : null,
    publicReportUrl ? `- **Public Report:** ${publicReportUrl}` : null,
    "",
  ].filter((l) => l !== null);

  if (coverage) {
    lines.push(
      `### Claim Coverage (${coverage.verifiedClaims}/${coverage.totalClaims} Verified)`,
      "",
      `| Verified | Failed | Partial | Inconclusive | Untested |`,
      `| :---: | :---: | :---: | :---: | :---: |`,
      `| ${coverage.verifiedClaims} | ${coverage.failedClaims} | ${coverage.partiallyVerifiedClaims} | ${coverage.inconclusiveClaims} | ${coverage.untestedClaims} |`,
      ""
    );
  }

  if (Array.isArray(claims) && claims.length > 0) {
    lines.push(
      "### Feature Claims",
      "",
      "| Claim | Status | Reason |",
      "| --- | --- | --- |"
    );
    for (const c of claims) {
      const label = STATUS_BADGE[c.status] ?? c.status;
      const safeTitle = String(c.title).replace(/\|/g, "\\|");
      const safeReason = String(c.reason ?? "").replace(/\|/g, "\\|");
      lines.push(`| **${c.code}** ${safeTitle} | ${label} | ${safeReason} |`);
    }
    lines.push("");
  }

  if (Array.isArray(testRuns) && testRuns.length > 0) {
    lines.push(
      "### Test Runs",
      "",
      "| Test | Status | Category | Summary |",
      "| --- | --- | --- | --- |"
    );
    for (const r of testRuns) {
      const name = String(r.test_name_snapshot).replace(/\|/g, "\\|");
      const summary = String(r.error_summary ?? "").replace(/\|/g, "\\|");
      lines.push(`| ${name} | \`${r.status}\` | \`${r.error_category}\` | ${summary} |`);
    }
    lines.push("");
  }

  return lines.join("\n");
}

export function evaluateQualityGate(runData, failOnFailure) {
  const status = runData?.verificationRun?.status;
  const terminalOk = status === "passed";
  const failedClaims = (runData?.claims ?? []).filter(
    (c) => c.status === "failed" || c.status === "inconclusive"
  );
  const hasFailures = status === "failed" || status === "inconclusive" || failedClaims.length > 0;

  if (failOnFailure && (!terminalOk || hasFailures)) {
    return {
      ok: false,
      exitCode: 1,
      reason:
        failedClaims.length > 0
          ? `${failedClaims.length} claim(s) failed or inconclusive (${failedClaims
              .map((c) => c.code)
              .join(", ")}).`
          : `Verification run finished with status "${status}".`,
    };
  }

  return {
    ok: true,
    exitCode: 0,
    reason: `Verification run finished with status "${status}".`,
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function runProoftrailCi(config, deps = {}) {
  const fetchFn = deps.fetch ?? globalThis.fetch;
  const sleepFn = deps.sleep ?? sleep;
  const nowFn = deps.now ?? Date.now;
  const logFn = deps.log ?? console.log;

  const baseUrl = config.prooftrailUrl.replace(/\/+$/, "");
  const headers = {
    Authorization: `Bearer ${config.token}`,
    "Content-Type": "application/json",
  };

  const triggerPayload = buildTriggerPayload({
    targetUrl: config.targetUrl,
    gitSha: config.gitSha,
    gitRef: config.gitRef,
    testCaseIds: config.testCaseIds,
  });

  logFn(`Triggering PROOFTRAIL verification at ${baseUrl}/api/ci/trigger ...`);
  const triggerRes = await fetchFn(`${baseUrl}/api/ci/trigger`, {
    method: "POST",
    headers,
    body: JSON.stringify(triggerPayload),
  });

  const triggerJson = await triggerRes.json();
  if (!triggerRes.ok) {
    throw new Error(
      `PROOFTRAIL trigger failed (${triggerRes.status}): ${triggerJson?.error ?? JSON.stringify(triggerJson)}`
    );
  }

  const runId = triggerJson.verificationRunId;
  logFn(
    `Queued verification run ${runId} (${triggerJson.queuedCount} test(s)) against ${triggerJson.targetUrl}`
  );

  const deadline = nowFn() + config.timeoutSeconds * 1000;
  let lastData = null;

  while (true) {
    const pollRes = await fetchFn(`${baseUrl}/api/ci/runs/${runId}`, {
      method: "GET",
      headers: { Authorization: `Bearer ${config.token}` },
    });
    const pollJson = await pollRes.json();
    if (!pollRes.ok) {
      throw new Error(
        `PROOFTRAIL poll failed (${pollRes.status}): ${pollJson?.error ?? JSON.stringify(pollJson)}`
      );
    }

    lastData = pollJson;
    const status = pollJson.verificationRun?.status;
    if (status === "passed" || status === "failed" || status === "inconclusive") {
      break;
    }

    if (nowFn() >= deadline) {
      throw new Error(
        `Timed out after ${config.timeoutSeconds}s waiting for verification run ${runId} (last status: ${status}). Ensure the PROOFTRAIL worker is running.`
      );
    }

    await sleepFn(config.pollIntervalSeconds * 1000);
  }

  const summaryMarkdown = formatStepSummary(lastData);
  const gate = evaluateQualityGate(lastData, config.failOnFailure);
  return { runData: lastData, summaryMarkdown, gate };
}

async function main() {
  const prooftrailUrl = process.env.PROOFTRAIL_URL ?? "";
  const token = process.env.PROOFTRAIL_TOKEN ?? "";
  if (!prooftrailUrl || !token) {
    console.error("Missing required PROOFTRAIL_URL or PROOFTRAIL_TOKEN environment variable.");
    process.exit(2);
  }

  const config = {
    prooftrailUrl,
    token,
    targetUrl: process.env.PROOFTRAIL_TARGET_URL ?? "",
    testCaseIds: process.env.PROOFTRAIL_TEST_CASE_IDS ?? "",
    gitSha: process.env.GITHUB_SHA ?? "",
    gitRef: process.env.GITHUB_REF ?? "",
    failOnFailure: (process.env.PROOFTRAIL_FAIL_ON_FAILURE ?? "true").toLowerCase() !== "false",
    timeoutSeconds: Number(process.env.PROOFTRAIL_TIMEOUT_SECONDS ?? "300"),
    pollIntervalSeconds: Number(process.env.PROOFTRAIL_POLL_INTERVAL_SECONDS ?? "5"),
  };

  try {
    const { runData, summaryMarkdown, gate } = await runProoftrailCi(config);

    if (process.env.GITHUB_STEP_SUMMARY) {
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summaryMarkdown}\n`, "utf8");
    }
    if (process.env.GITHUB_OUTPUT) {
      const outputs = [
        `verification-run-id=${runData.verificationRun.id}`,
        `status=${runData.verificationRun.status}`,
        `verified-claims=${runData.coverage?.verifiedClaims ?? 0}`,
        `failed-claims=${runData.coverage?.failedClaims ?? 0}`,
        `public-report-url=${runData.publicReportUrl ?? ""}`,
      ];
      appendFileSync(process.env.GITHUB_OUTPUT, `${outputs.join("\n")}\n`, "utf8");
    }

    console.log(summaryMarkdown);
    console.log(gate.reason);
    process.exit(gate.exitCode);
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  await main();
}

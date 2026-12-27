import test from "node:test";
import assert from "node:assert/strict";
import {
  buildTriggerPayload,
  evaluateQualityGate,
  formatStepSummary,
  runProoftrailCi,
} from "./prooftrail-ci.mjs";

test("buildTriggerPayload omits empty fields and splits testCaseIds", () => {
  const payload = buildTriggerPayload({
    targetUrl: " https://preview.example.com ",
    gitSha: "abc123",
    gitRef: "",
    testCaseIds: "id-1, id-2 , ",
  });

  assert.deepEqual(payload, {
    targetUrl: "https://preview.example.com",
    gitSha: "abc123",
    testCaseIds: ["id-1", "id-2"],
  });
});

test("formatStepSummary renders claim coverage and test run tables", () => {
  const md = formatStepSummary({
    verificationRun: {
      id: "run-123",
      status: "failed",
      targetUrlOverride: "https://preview.example.com",
      gitSha: "deadbeef",
    },
    coverage: {
      totalClaims: 2,
      verifiedClaims: 1,
      failedClaims: 1,
      partiallyVerifiedClaims: 0,
      inconclusiveClaims: 0,
      untestedClaims: 0,
    },
    claims: [
      { code: "C1", title: "Login works", status: "verified", reason: "1/1 required tests passed" },
      { code: "C2", title: "CSV Export | Pipe", status: "failed", reason: "HTTP 500" },
    ],
    testRuns: [
      {
        test_name_snapshot: "Export flow",
        status: "failed",
        error_category: "assertion_failure",
        error_summary: "Expected 200",
      },
    ],
    publicReportUrl: "https://prooftrail.example.com/report/demo",
  });

  assert.match(md, /Claim Coverage \(1\/2 Verified\)/);
  assert.match(md, /\*\*C1\*\* Login works \| PASS \(Verified\)/);
  assert.match(md, /CSV Export \\\| Pipe \| FAIL \| HTTP 500/);
  assert.match(md, /https:\/\/prooftrail\.example\.com\/report\/demo/);
});

test("evaluateQualityGate fails when failOnFailure=true and a claim failed", () => {
  const res = evaluateQualityGate(
    {
      verificationRun: { status: "failed" },
      claims: [
        { code: "C1", status: "verified" },
        { code: "C2", status: "failed" },
      ],
    },
    true
  );
  assert.equal(res.ok, false);
  assert.equal(res.exitCode, 1);
  assert.match(res.reason, /C2/);

  const advisory = evaluateQualityGate(
    {
      verificationRun: { status: "failed" },
      claims: [{ code: "C2", status: "failed" }],
    },
    false
  );
  assert.equal(advisory.ok, true);
  assert.equal(advisory.exitCode, 0);
});

test("runProoftrailCi triggers and polls until terminal status", async () => {
  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push({ url, method: init?.method ?? "GET" });
    if (url.endsWith("/api/ci/trigger")) {
      return {
        ok: true,
        status: 202,
        json: async () => ({
          verificationRunId: "vrun-1",
          queuedCount: 1,
          targetUrl: "https://app.example.com",
        }),
      };
    }
    const pollCount = calls.filter((c) => c.url.includes("/api/ci/runs/vrun-1")).length;
    return {
      ok: true,
      status: 200,
      json: async () => ({
        verificationRun: {
          id: "vrun-1",
          status: pollCount >= 2 ? "passed" : "running",
        },
        coverage:
          pollCount >= 2
            ? {
                totalClaims: 1,
                verifiedClaims: 1,
                failedClaims: 0,
                partiallyVerifiedClaims: 0,
                inconclusiveClaims: 0,
                untestedClaims: 0,
              }
            : null,
        claims: pollCount >= 2 ? [{ code: "C1", title: "Home loads", status: "verified", reason: "OK" }] : [],
        testRuns: [],
        publicReportUrl: null,
      }),
    };
  };

  let fakeTime = 1000;
  const result = await runProoftrailCi(
    {
      prooftrailUrl: "https://prooftrail.example.com/",
      token: "pt_ci_abc",
      targetUrl: "",
      testCaseIds: "",
      gitSha: "abc",
      gitRef: "refs/heads/main",
      failOnFailure: true,
      timeoutSeconds: 60,
      pollIntervalSeconds: 1,
    },
    {
      fetch: fakeFetch,
      sleep: async () => {
        fakeTime += 1000;
      },
      now: () => fakeTime,
      log: () => {},
    }
  );

  assert.equal(result.gate.ok, true);
  assert.equal(calls.length, 3);
  assert.equal(calls[0].url, "https://prooftrail.example.com/api/ci/trigger");
});

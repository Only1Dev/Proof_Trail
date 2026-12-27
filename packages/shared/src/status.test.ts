import assert from "node:assert/strict";
import test from "node:test";
import { calculateProjectCoverage, evaluateClaimStatus } from "./status.js";

test("evaluateClaimStatus: 0 required tests never vacuously verify", () => {
  const res = evaluateClaimStatus({
    claimId: "c1",
    linkedTests: [],
    latestCompletedRunsByTestId: {},
  });
  assert.equal(res.status, "untested");
  assert.equal(res.totalRequiredTests, 0);
});

test("evaluateClaimStatus: disabled or optional tests alone remain untested", () => {
  const res = evaluateClaimStatus({
    claimId: "c1",
    linkedTests: [
      { testCaseId: "t1", requiredForVerification: false, enabled: true, currentDefinitionSha256: "h1" },
      { testCaseId: "t2", requiredForVerification: true, enabled: false, currentDefinitionSha256: "h2" },
    ],
    latestCompletedRunsByTestId: {
      t1: { runId: "r1", status: "passed", errorCategory: "none", definitionSha256: "h1", completedAt: "2026-12-27T00:00:00Z" },
    },
  });
  assert.equal(res.status, "untested");
});

test("evaluateClaimStatus: failed test beats passed and untested tests", () => {
  const res = evaluateClaimStatus({
    claimId: "c1",
    linkedTests: [
      { testCaseId: "t1", requiredForVerification: true, enabled: true, currentDefinitionSha256: "h1" },
      { testCaseId: "t2", requiredForVerification: true, enabled: true, currentDefinitionSha256: "h2" },
      { testCaseId: "t3", requiredForVerification: true, enabled: true, currentDefinitionSha256: "h3" },
    ],
    latestCompletedRunsByTestId: {
      t1: { runId: "r1", status: "passed", errorCategory: "none", definitionSha256: "h1", completedAt: "2026-12-27T00:00:00Z" },
      t2: { runId: "r2", status: "failed", errorCategory: "assertion_failed", definitionSha256: "h2", completedAt: "2026-12-27T00:00:00Z" },
    },
  });
  assert.equal(res.status, "failed");
});

test("evaluateClaimStatus: inconclusive run blocks verified even when other tests pass", () => {
  const res = evaluateClaimStatus({
    claimId: "c1",
    linkedTests: [
      { testCaseId: "t1", requiredForVerification: true, enabled: true, currentDefinitionSha256: "h1" },
      { testCaseId: "t2", requiredForVerification: true, enabled: true, currentDefinitionSha256: "h2" },
    ],
    latestCompletedRunsByTestId: {
      t1: { runId: "r1", status: "passed", errorCategory: "none", definitionSha256: "h1", completedAt: "2026-12-27T00:00:00Z" },
      t2: { runId: "r2", status: "inconclusive", errorCategory: "browser_crash", definitionSha256: "h2", completedAt: "2026-12-27T00:00:00Z" },
    },
  });
  assert.equal(res.status, "inconclusive");
});

test("evaluateClaimStatus: some passed + some untested yields partially_verified", () => {
  const res = evaluateClaimStatus({
    claimId: "c1",
    linkedTests: [
      { testCaseId: "t1", requiredForVerification: true, enabled: true, currentDefinitionSha256: "h1" },
      { testCaseId: "t2", requiredForVerification: true, enabled: true, currentDefinitionSha256: "h2" },
    ],
    latestCompletedRunsByTestId: {
      t1: { runId: "r1", status: "passed", errorCategory: "none", definitionSha256: "h1", completedAt: "2026-12-27T00:00:00Z" },
    },
  });
  assert.equal(res.status, "partially_verified");
});

test("evaluateClaimStatus: stale definition invalidates old passed result", () => {
  const res = evaluateClaimStatus({
    claimId: "c1",
    linkedTests: [
      { testCaseId: "t1", requiredForVerification: true, enabled: true, currentDefinitionSha256: "h1-updated" },
    ],
    latestCompletedRunsByTestId: {
      t1: { runId: "r1", status: "passed", errorCategory: "none", definitionSha256: "h1-old", completedAt: "2026-12-27T00:00:00Z" },
    },
  });
  assert.equal(res.status, "untested");
  assert.deepEqual(res.staleTestIds, ["t1"]);
});

test("evaluateClaimStatus: all required tests passed on fresh definition -> verified", () => {
  const res = evaluateClaimStatus({
    claimId: "c1",
    linkedTests: [
      { testCaseId: "t1", requiredForVerification: true, enabled: true, currentDefinitionSha256: "h1" },
      { testCaseId: "t2", requiredForVerification: true, enabled: true, currentDefinitionSha256: "h2" },
    ],
    latestCompletedRunsByTestId: {
      t1: { runId: "r1", status: "passed", errorCategory: "none", definitionSha256: "h1", completedAt: "2026-12-27T00:00:00Z" },
      t2: { runId: "r2", status: "passed", errorCategory: "none", definitionSha256: "h2", completedAt: "2026-12-27T00:00:00Z" },
    },
  });
  assert.equal(res.status, "verified");
  assert.equal(res.passedRequiredTests, 2);
});

test("calculateProjectCoverage: aggregates all 5 statuses cleanly", () => {
  const summary = calculateProjectCoverage([
    { claimId: "c1", status: "verified", reason: "", totalRequiredTests: 1, passedRequiredTests: 1, failedRequiredTests: 0, inconclusiveRequiredTests: 0, untestedOrStaleRequiredTests: 0, staleTestIds: [], latestRunIds: [], evaluatedAt: "" },
    { claimId: "c2", status: "failed", reason: "", totalRequiredTests: 1, passedRequiredTests: 0, failedRequiredTests: 1, inconclusiveRequiredTests: 0, untestedOrStaleRequiredTests: 0, staleTestIds: [], latestRunIds: [], evaluatedAt: "" },
    { claimId: "c3", status: "partially_verified", reason: "", totalRequiredTests: 2, passedRequiredTests: 1, failedRequiredTests: 0, inconclusiveRequiredTests: 0, untestedOrStaleRequiredTests: 1, staleTestIds: [], latestRunIds: [], evaluatedAt: "" },
    { claimId: "c4", status: "untested", reason: "", totalRequiredTests: 0, passedRequiredTests: 0, failedRequiredTests: 0, inconclusiveRequiredTests: 0, untestedOrStaleRequiredTests: 0, staleTestIds: [], latestRunIds: [], evaluatedAt: "" },
    { claimId: "c5", status: "inconclusive", reason: "", totalRequiredTests: 1, passedRequiredTests: 0, failedRequiredTests: 0, inconclusiveRequiredTests: 1, untestedOrStaleRequiredTests: 0, staleTestIds: [], latestRunIds: [], evaluatedAt: "" },
  ]);
  assert.equal(summary.totalClaims, 5);
  assert.equal(summary.verifiedClaims, 1);
  assert.equal(summary.failedClaims, 1);
  assert.equal(summary.partiallyVerifiedClaims, 1);
  assert.equal(summary.untestedClaims, 1);
  assert.equal(summary.inconclusiveClaims, 1);
  assert.equal(summary.verifiedPercentage, 20);
});

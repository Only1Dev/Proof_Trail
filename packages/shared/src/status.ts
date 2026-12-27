import {
  DEFAULT_VERIFICATION_POLICY,
  type ClaimEvaluation,
  type ClaimStatus,
  type CoverageSummary,
  type ErrorCategory,
  type RunStatus,
  type VerificationPolicy,
} from "./types.js";

export interface LinkedTestInput {
  testCaseId: string;
  requiredForVerification: boolean;
  enabled: boolean;
  currentDefinitionSha256: string;
}

export interface RunSummaryInput {
  runId: string;
  status: RunStatus;
  errorCategory: ErrorCategory;
  definitionSha256: string;
  completedAt: string | null;
}

export function evaluateClaimStatus(params: {
  claimId: string;
  linkedTests: ReadonlyArray<LinkedTestInput>;
  latestCompletedRunsByTestId: Readonly<Record<string, RunSummaryInput | undefined>>;
  policy?: Partial<VerificationPolicy>;
  nowIso?: string;
}): ClaimEvaluation {
  const policy: VerificationPolicy = {
    ...DEFAULT_VERIFICATION_POLICY,
    ...params.policy,
  };
  const evaluatedAt = params.nowIso ?? new Date().toISOString();

  // Only enabled, required tests determine verification status.
  const requiredTests = params.linkedTests.filter(
    (link) => link.requiredForVerification && link.enabled,
  );

  // Vacuous truth guard: 0 required tests MUST NEVER report as verified.
  if (requiredTests.length === 0) {
    return {
      claimId: params.claimId,
      status: "untested",
      reason: "No enabled required test cases are linked to this claim.",
      totalRequiredTests: 0,
      passedRequiredTests: 0,
      failedRequiredTests: 0,
      inconclusiveRequiredTests: 0,
      untestedOrStaleRequiredTests: 0,
      staleTestIds: [],
      latestRunIds: [],
      evaluatedAt,
    };
  }

  let passed = 0;
  let failed = 0;
  let inconclusive = 0;
  let untestedOrStale = 0;
  const staleTestIds: string[] = [];
  const latestRunIds: string[] = [];

  for (const link of requiredTests) {
    const latestRun = params.latestCompletedRunsByTestId[link.testCaseId];
    if (
      !latestRun ||
      (latestRun.status !== "passed" &&
        latestRun.status !== "failed" &&
        latestRun.status !== "inconclusive")
    ) {
      untestedOrStale += 1;
      continue;
    }

    const isStale =
      policy.requireFreshDefinition &&
      latestRun.definitionSha256 !== link.currentDefinitionSha256;

    if (isStale) {
      untestedOrStale += 1;
      staleTestIds.push(link.testCaseId);
      continue;
    }

    latestRunIds.push(latestRun.runId);
    if (latestRun.status === "failed") {
      failed += 1;
    } else if (latestRun.status === "inconclusive") {
      inconclusive += 1;
    } else if (latestRun.status === "passed") {
      passed += 1;
    }
  }

  let status: ClaimStatus;
  let reason: string;

  if (failed > 0) {
    status = "failed";
    reason = `${failed} of ${requiredTests.length} required test(s) failed on the latest definition.`;
  } else if (inconclusive > 0 && policy.treatInconclusiveAsBlocking) {
    status = "inconclusive";
    reason = `${inconclusive} required test(s) ended inconclusively (infrastructure, timeout, or invalid definition).`;
  } else if (passed === requiredTests.length) {
    status = "verified";
    reason = `All ${requiredTests.length} required test(s) passed on the current test definition.`;
  } else if (passed > 0 && untestedOrStale > 0) {
    status = "partially_verified";
    reason = `${passed} required test(s) passed, while ${untestedOrStale} remain untested or modified since last run.`;
  } else {
    status = "untested";
    reason =
      staleTestIds.length > 0
        ? `Linked test definition(s) changed since the last completed run; re-execution required.`
        : `None of the ${requiredTests.length} required test(s) have a completed run yet.`;
  }

  return {
    claimId: params.claimId,
    status,
    reason,
    totalRequiredTests: requiredTests.length,
    passedRequiredTests: passed,
    failedRequiredTests: failed,
    inconclusiveRequiredTests: inconclusive,
    untestedOrStaleRequiredTests: untestedOrStale,
    staleTestIds,
    latestRunIds,
    evaluatedAt,
  };
}

export function calculateProjectCoverage(
  evaluations: ReadonlyArray<ClaimEvaluation>,
): CoverageSummary {
  let verifiedClaims = 0;
  let failedClaims = 0;
  let partiallyVerifiedClaims = 0;
  let untestedClaims = 0;
  let inconclusiveClaims = 0;

  for (const item of evaluations) {
    switch (item.status) {
      case "verified":
        verifiedClaims += 1;
        break;
      case "failed":
        failedClaims += 1;
        break;
      case "partially_verified":
        partiallyVerifiedClaims += 1;
        break;
      case "untested":
        untestedClaims += 1;
        break;
      case "inconclusive":
        inconclusiveClaims += 1;
        break;
    }
  }

  const totalClaims = evaluations.length;
  const verifiedPercentage =
    totalClaims === 0 ? 0 : Math.round((verifiedClaims / totalClaims) * 100);

  return {
    totalClaims,
    verifiedClaims,
    failedClaims,
    partiallyVerifiedClaims,
    untestedClaims,
    inconclusiveClaims,
    verifiedPercentage,
  };
}

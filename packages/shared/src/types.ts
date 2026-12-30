export type ClaimPriority = "critical" | "high" | "medium" | "low";

export type ClaimStatus =
  | "untested"
  | "verified"
  | "failed"
  | "partially_verified"
  | "inconclusive";

export type RunStatus =
  | "queued"
  | "running"
  | "passed"
  | "failed"
  | "inconclusive";

export type ErrorCategory =
  | "none"
  | "assertion_failed"
  | "element_not_found"
  | "navigation_error"
  | "timeout"
  | "browser_crash"
  | "infrastructure_error"
  | "invalid_definition";

export type EvidenceType = "screenshot" | "trace";

export interface VerificationPolicy {
  requireFreshDefinition: boolean;
  requireAssertions: boolean;
  treatInconclusiveAsBlocking: boolean;
}

export const DEFAULT_VERIFICATION_POLICY: VerificationPolicy = {
  requireFreshDefinition: true,
  requireAssertions: true,
  treatInconclusiveAsBlocking: true,
};

export interface StepResult {
  stepIndex: number;
  action: string;
  status: "passed" | "failed" | "skipped";
  durationMs: number;
  expectedResult: string;
  actualResult: string;
  errorCategory: ErrorCategory;
  errorMessage?: string;
}

export interface ConsoleErrorEntry {
  text: string;
  timestamp: string;
}

export interface FailedRequestEntry {
  url: string;
  method: string;
  status?: number;
  reason: string;
}

export interface ClaimEvaluation {
  claimId: string;
  status: ClaimStatus;
  reason: string;
  totalRequiredTests: number;
  passedRequiredTests: number;
  failedRequiredTests: number;
  inconclusiveRequiredTests: number;
  untestedOrStaleRequiredTests: number;
  staleTestIds: string[];
  latestRunIds: string[];
  evaluatedAt: string;
}

export interface CoverageSummary {
  totalClaims: number;
  verifiedClaims: number;
  failedClaims: number;
  partiallyVerifiedClaims: number;
  untestedClaims: number;
  inconclusiveClaims: number;
  /** Informational ratio (verified / totalClaims * 100); never replaces ClaimStatus */
  verifiedPercentage: number;
}

export interface ProjectRecord {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  applicationUrl: string;
  githubUrl: string | null;
  isPublicReport: boolean;
  publicSlug: string | null;
  publicEnabledAt: string | null;
  verificationPolicy: VerificationPolicy;
  createdAt: string;
  updatedAt: string;
}

export interface ClaimRecord {
  id: string;
  projectId: string;
  code: string;
  title: string;
  description: string;
  expectedBehaviour: string;
  priority: ClaimPriority;
  createdAt: string;
  updatedAt: string;
}

export interface TestCaseSummary {
  id: string;
  projectId: string;
  name: string;
  description: string;
  definitionVersion: number;
  definitionSha256: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ClaimTestLinkRecord {
  claimId: string;
  testCaseId: string;
  requiredForVerification: boolean;
}

export interface EvidenceView {
  id: string;
  testRunId: string;
  testResultId: string | null;
  evidenceType: EvidenceType;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  capturedAt: string;
  signedUrl: string | null;
}

export interface PublicClaimReportItem {
  id: string;
  code: string;
  title: string;
  description: string;
  expectedBehaviour: string;
  priority: ClaimPriority;
  evaluation: ClaimEvaluation;
  linkedTests: Array<{
    testCaseId: string;
    testName: string;
    requiredForVerification: boolean;
    latestRun: {
      runId: string;
      status: RunStatus;
      errorCategory: ErrorCategory;
      errorSummary: string | null;
      completedAt: string | null;
      definitionVersion: number;
      definitionSha256: string;
      stepResults: StepResult[];
      consoleErrors: ConsoleErrorEntry[];
      failedRequests: FailedRequestEntry[];
      evidence: EvidenceView[];
    } | null;
  }>;
}

export interface PublicReportPayload {
  project: {
    name: string;
    description: string;
    applicationUrl: string;
    githubUrl: string | null;
    publicSlug: string;
    publicEnabledAt: string | null;
    verificationPolicy: VerificationPolicy;
  };
  generatedAt: string;
  coverage: CoverageSummary;
  claims: PublicClaimReportItem[];
  recentVerificationRuns: Array<{
    id: string;
    status: RunStatus;
    startedAt: string;
    completedAt: string | null;
    passedCount: number;
    failedCount: number;
    inconclusiveCount: number;
    triggerSource?: "manual" | "github_actions";
    gitSha?: string | null;
    gitRef?: string | null;
  }>;
  limitationsNotice: string;
}

export interface ScannedElement {
  kind: "button" | "link" | "input" | "select" | "heading" | "status" | "testId";
  label: string;
  suggestedAction: "click" | "fill" | "select" | "assertVisible" | "assertText";
  target: {
    role?: string;
    name?: string;
    label?: string;
    placeholder?: string;
    text?: string;
    testId?: string;
  };
  sampleValue?: string;
}

export interface PageScanResult {
  url: string;
  finalUrl: string;
  title: string;
  scannedAt: string;
  elements: ScannedElement[];
  textSnippets: string[];
  links: Array<{ text: string; href: string }>;
  exploredPaths?: Array<{
    path: string;
    title: string;
    viaClickText?: string;
    modalDetected?: boolean;
    appearedTextSnippets?: string[];
    textSnippets: string[];
    elements: ScannedElement[];
  }>;
}

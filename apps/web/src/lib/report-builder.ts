import type { SupabaseClient } from "@supabase/supabase-js";
import {
  calculateProjectCoverage,
  DEFAULT_VERIFICATION_POLICY,
  evaluateClaimStatus,
  type ClaimEvaluation,
  type ClaimPriority,
  type ConsoleErrorEntry,
  type ErrorCategory,
  type EvidenceView,
  type FailedRequestEntry,
  type PublicClaimReportItem,
  type PublicReportPayload,
  type RunStatus,
  type StepResult,
  type VerificationPolicy,
} from "@prooftrail/shared";

interface DbProjectRow {
  id: string;
  name: string;
  description: string;
  application_url: string;
  github_url: string | null;
  is_public_report: boolean;
  public_slug: string | null;
  public_enabled_at: string | null;
  verification_policy_json: VerificationPolicy | null;
  created_at: string;
  updated_at: string;
}

interface DbClaimRow {
  id: string;
  project_id: string;
  code: string;
  title: string;
  description: string;
  expected_behaviour: string;
  priority: ClaimPriority;
  created_at: string;
  updated_at: string;
}

interface DbTestCaseRow {
  id: string;
  name: string;
  description: string;
  steps_json: unknown;
  definition_version: number;
  definition_sha256: string;
  enabled: boolean;
  created_at: string;
  updated_at: string;
}

interface DbLinkRow {
  claim_id: string;
  test_case_id: string;
  required_for_verification: boolean;
}

interface DbRunRow {
  id: string;
  verification_run_id: string | null;
  test_case_id: string | null;
  test_name_snapshot: string;
  status: RunStatus;
  error_category: ErrorCategory;
  error_summary: string | null;
  definition_sha256: string;
  definition_version: number;
  started_at: string | null;
  completed_at: string | null;
  console_errors_json: ConsoleErrorEntry[] | null;
  failed_requests_json: FailedRequestEntry[] | null;
  created_at: string;
}

interface DbStepRow {
  id: string;
  test_run_id: string;
  step_index: number;
  action: string;
  status: "passed" | "failed" | "skipped";
  duration_ms: number;
  actual_result: string;
  expected_result: string;
  error_category: ErrorCategory;
  error_message: string | null;
}

interface DbEvidenceRow {
  id: string;
  test_run_id: string;
  test_result_id: string | null;
  evidence_type: "screenshot" | "trace";
  file_name: string;
  storage_path: string;
  size_bytes: number;
  sha256: string;
  captured_at: string;
}

export async function signEvidenceList(
  supabase: SupabaseClient,
  rows: DbEvidenceRow[],
): Promise<EvidenceView[]> {
  if (rows.length === 0) return [];

  const paths = rows.map((r) => r.storage_path);
  const { data: signed } = await supabase.storage
    .from("evidence")
    .createSignedUrls(paths, 900);

  const urlMap = new Map<string, string | null>();
  if (signed) {
    for (const item of signed) {
      if (item.path) urlMap.set(item.path, item.signedUrl ?? null);
    }
  }

  return rows.map((row) => ({
    id: row.id,
    testRunId: row.test_run_id,
    testResultId: row.test_result_id,
    evidenceType: row.evidence_type,
    fileName: row.file_name,
    sizeBytes: row.size_bytes,
    sha256: row.sha256,
    capturedAt: row.captured_at,
    signedUrl: urlMap.get(row.storage_path) ?? null,
  }));
}

export async function buildProjectVerificationView(
  supabase: SupabaseClient,
  projectId: string,
  options?: { includeSignedUrls?: boolean; storageClient?: SupabaseClient },
) {
  const [
    { data: projectData },
    { data: claimsData },
    { data: testsData },
    { data: runsData },
    { data: verRunsData },
  ] = await Promise.all([
    supabase.from("projects").select("*").eq("id", projectId).maybeSingle(),
    supabase.from("claims").select("*").eq("project_id", projectId).order("code"),
    supabase.from("test_cases").select("*").eq("project_id", projectId).order("created_at"),
    supabase
      .from("test_runs")
      .select("*")
      .eq("project_id", projectId)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("verification_runs")
      .select("*")
      .eq("project_id", projectId)
      .order("started_at", { ascending: false })
      .limit(10),
  ]);

  const project = projectData as DbProjectRow | null;
  if (!project) return null;

  const claims = (claimsData ?? []) as DbClaimRow[];
  const tests = (testsData ?? []) as DbTestCaseRow[];
  const runs = (runsData ?? []) as DbRunRow[];
  const claimIds = claims.map((c) => c.id);

  let links: DbLinkRow[] = [];
  if (claimIds.length > 0) {
    const { data: linksData } = await supabase
      .from("claim_test_links")
      .select("claim_id, test_case_id, required_for_verification")
      .in("claim_id", claimIds);
    links = (linksData ?? []) as DbLinkRow[];
  }

  const testById = new Map(tests.map((t) => [t.id, t]));
  const latestCompletedRunByTestId: Record<string, DbRunRow | undefined> = {};
  for (const r of runs) {
    if (
      r.test_case_id &&
      (r.status === "passed" || r.status === "failed" || r.status === "inconclusive") &&
      !latestCompletedRunByTestId[r.test_case_id]
    ) {
      latestCompletedRunByTestId[r.test_case_id] = r;
    }
  }

  const latestRunIds = Array.from(
    new Set(
      Object.values(latestCompletedRunByTestId)
        .filter((r): r is DbRunRow => Boolean(r))
        .map((r) => r.id),
    ),
  );

  let stepRows: DbStepRow[] = [];
  let evidenceRows: DbEvidenceRow[] = [];

  if (latestRunIds.length > 0) {
    const [{ data: stepsData }, { data: evData }] = await Promise.all([
      supabase
        .from("test_results")
        .select("*")
        .in("test_run_id", latestRunIds)
        .order("step_index"),
      supabase
        .from("evidence")
        .select("*")
        .in("test_run_id", latestRunIds)
        .order("captured_at"),
    ]);
    stepRows = (stepsData ?? []) as DbStepRow[];
    evidenceRows = (evData ?? []) as DbEvidenceRow[];
  }

  const signedEvidence = options?.includeSignedUrls
    ? await signEvidenceList(options.storageClient ?? supabase, evidenceRows)
    : evidenceRows.map((row) => ({
        id: row.id,
        testRunId: row.test_run_id,
        testResultId: row.test_result_id,
        evidenceType: row.evidence_type,
        fileName: row.file_name,
        sizeBytes: row.size_bytes,
        sha256: row.sha256,
        capturedAt: row.captured_at,
        signedUrl: null,
      }));

  const stepsByRun = new Map<string, StepResult[]>();
  for (const s of stepRows) {
    const list = stepsByRun.get(s.test_run_id) ?? [];
    list.push({
      stepIndex: s.step_index,
      action: s.action,
      status: s.status,
      durationMs: s.duration_ms,
      actualResult: s.actual_result,
      expectedResult: s.expected_result,
      errorCategory: s.error_category,
      errorMessage: s.error_message ?? undefined,
    });
    stepsByRun.set(s.test_run_id, list);
  }

  const evidenceByRun = new Map<string, EvidenceView[]>();
  for (const ev of signedEvidence) {
    const list = evidenceByRun.get(ev.testRunId) ?? [];
    list.push(ev);
    evidenceByRun.set(ev.testRunId, list);
  }

  const policy: VerificationPolicy = {
    ...DEFAULT_VERIFICATION_POLICY,
    ...(project.verification_policy_json ?? {}),
  };

  const evaluations: ClaimEvaluation[] = [];
  const claimItems: PublicClaimReportItem[] = [];

  const latestSummaryMap: Record<
    string,
    {
      runId: string;
      status: RunStatus;
      errorCategory: ErrorCategory;
      definitionSha256: string;
      completedAt: string | null;
    }
  > = {};

  for (const [tid, run] of Object.entries(latestCompletedRunByTestId)) {
    if (run) {
      latestSummaryMap[tid] = {
        runId: run.id,
        status: run.status,
        errorCategory: run.error_category,
        definitionSha256: run.definition_sha256,
        completedAt: run.completed_at,
      };
    }
  }

  for (const claim of claims) {
    const claimLinks = links.filter((l) => l.claim_id === claim.id);
    const linkedInput = claimLinks
      .map((l) => {
        const tc = testById.get(l.test_case_id);
        if (!tc) return null;
        return {
          testCaseId: tc.id,
          requiredForVerification: l.required_for_verification,
          enabled: tc.enabled,
          currentDefinitionSha256: tc.definition_sha256,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const evaluation = evaluateClaimStatus({
      claimId: claim.id,
      linkedTests: linkedInput,
      latestCompletedRunsByTestId: latestSummaryMap,
      policy,
    });
    evaluations.push(evaluation);

    claimItems.push({
      id: claim.id,
      code: claim.code,
      title: claim.title,
      description: claim.description,
      expectedBehaviour: claim.expected_behaviour,
      priority: claim.priority,
      evaluation,
      linkedTests: claimLinks
        .map((l) => {
          const tc = testById.get(l.test_case_id);
          if (!tc) return null;
          const lr = latestCompletedRunByTestId[tc.id];
          return {
            testCaseId: tc.id,
            testName: tc.name,
            requiredForVerification: l.required_for_verification,
            latestRun: lr
              ? {
                  runId: lr.id,
                  status: lr.status,
                  errorCategory: lr.error_category,
                  errorSummary: lr.error_summary,
                  completedAt: lr.completed_at,
                  definitionVersion: lr.definition_version,
                  definitionSha256: lr.definition_sha256,
                  stepResults: stepsByRun.get(lr.id) ?? [],
                  consoleErrors: lr.console_errors_json ?? [],
                  failedRequests: lr.failed_requests_json ?? [],
                  evidence: evidenceByRun.get(lr.id) ?? [],
                }
              : null,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null),
    });
  }

  const coverage = calculateProjectCoverage(evaluations);
  const recentVerificationRuns = (verRunsData ?? []).map((vr: Record<string, unknown>) => {
    const summary = (vr.summary_json as Record<string, number> | null) ?? {};
    return {
      id: String(vr.id),
      status: vr.status as RunStatus,
      startedAt: String(vr.started_at),
      completedAt: vr.completed_at ? String(vr.completed_at) : null,
      passedCount: summary.passed ?? 0,
      failedCount: summary.failed ?? 0,
      inconclusiveCount: summary.inconclusive ?? 0,
      triggerSource: (vr.trigger_source as "manual" | "github_actions" | undefined) ?? "manual",
      gitSha: vr.git_sha ? String(vr.git_sha) : null,
      gitRef: vr.git_ref ? String(vr.git_ref) : null,
    };
  });

  const payload: PublicReportPayload = {
    project: {
      name: project.name,
      description: project.description,
      applicationUrl: project.application_url,
      githubUrl: project.github_url,
      publicSlug: project.public_slug ?? "",
      publicEnabledAt: project.public_enabled_at,
      verificationPolicy: policy,
    },
    generatedAt: new Date().toISOString(),
    coverage,
    claims: claimItems,
    recentVerificationRuns,
    limitationsNotice:
      "PROOFTRAIL verifies observed browser behavior under the recorded JSON test definitions and timestamps shown above. Screenshots and traces are integrity-hashed (SHA-256) but do not constitute security certification or bug-free guarantees outside tested flows.",
  };

  return {
    project,
    tests,
    claims,
    links,
    runs,
    payload,
  };
}

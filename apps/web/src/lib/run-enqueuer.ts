import type { SupabaseClient } from "@supabase/supabase-js";
import { validateUrlSyntaxAndHost } from "@prooftrail/shared";
import { fetchGitHubRepoSnapshot } from "./github";

export interface EnqueueRunInput {
  supabase: SupabaseClient;
  projectId: string;
  defaultApplicationUrl: string;
  triggeredByUserId: string | null;
  testCaseIds?: string[];
  targetUrlOverride?: string;
  triggerSource: "manual" | "github_actions";
  gitSha?: string;
  gitRef?: string;
}

export type EnqueueRunOutcome =
  | {
      ok: true;
      verificationRunId: string;
      testRunIds: string[];
      queuedCount: number;
      targetUrlUsed: string;
    }
  | { ok: false; status: number; error: string };

export async function enqueueProjectVerificationRun(
  input: EnqueueRunInput,
): Promise<EnqueueRunOutcome> {
  const targetUrl = (input.targetUrlOverride ?? input.defaultApplicationUrl).trim();
  if (!targetUrl) {
    return {
      ok: false,
      status: 400,
      error:
        "No Deployed Application URL configured for this project yet. Add a Deployed URL or pass targetUrl from GitHub Actions CI.",
    };
  }
  const allowLocal = process.env.ALLOW_LOCAL_TARGETS === "true";
  const urlCheck = validateUrlSyntaxAndHost(targetUrl, {
    allowLocalTargets: allowLocal,
  });
  if (!urlCheck.allowed) {
    return {
      ok: false,
      status: 400,
      error: `Target URL rejected by SSRF guard: ${urlCheck.reason}`,
    };
  }

  let testQuery = input.supabase
    .from("test_cases")
    .select("*")
    .eq("project_id", input.projectId)
    .eq("enabled", true);

  if (input.testCaseIds && input.testCaseIds.length > 0) {
    testQuery = testQuery.in("id", input.testCaseIds);
  }

  // Batch active count, enabled tests, and project GitHub metadata in parallel
  const [{ count: activeCount }, { data: tests, error: testsErr }, projRes] = await Promise.all([
    input.supabase
      .from("verification_runs")
      .select("id", { count: "exact", head: true })
      .eq("project_id", input.projectId)
      .in("status", ["queued", "running"]),
    testQuery.order("created_at"),
    !input.gitSha
      ? input.supabase.from("projects").select("github_url").eq("id", input.projectId).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  if ((activeCount ?? 0) >= 2) {
    return {
      ok: false,
      status: 429,
      error:
        "Active verification run limit reached (max 2 queued/running per project). Please wait for current runs to complete.",
    };
  }

  if (testsErr) return { ok: false, status: 500, error: testsErr.message };
  if (!tests || tests.length === 0) {
    return {
      ok: false,
      status: 400,
      error: "No enabled test cases available to run.",
    };
  }

  let pinnedGitSha = input.gitSha ?? null;
  let pinnedGitRef = input.gitRef ?? null;

  if (!pinnedGitSha && projRes?.data?.github_url) {
    const gh = await fetchGitHubRepoSnapshot(projRes.data.github_url, { timeoutMs: 2500 });
    if (gh?.headSha) {
      pinnedGitSha = gh.headSha;
      pinnedGitRef = pinnedGitRef ?? `refs/heads/${gh.defaultBranch}`;
    }
  }

  const { data: verRun, error: verErr } = await input.supabase
    .from("verification_runs")
    .insert({
      project_id: input.projectId,
      triggered_by: input.triggeredByUserId,
      status: "queued",
      trigger_source: input.triggerSource,
      git_sha: pinnedGitSha,
      git_ref: pinnedGitRef,
      target_url_override: input.targetUrlOverride ?? null,
      summary_json: { total: tests.length, passed: 0, failed: 0, inconclusive: 0 },
    })
    .select("*")
    .single();

  if (verErr) return { ok: false, status: 500, error: verErr.message };

  const testIds = tests.map((t) => t.id);
  const { data: linksData } = await input.supabase
    .from("claim_test_links")
    .select("claim_id, test_case_id, required_for_verification, claims(code, title)")
    .in("test_case_id", testIds);

  const runRows = tests.map((t) => ({
    verification_run_id: verRun.id,
    project_id: input.projectId,
    test_case_id: t.id,
    test_name_snapshot: t.name,
    status: "queued",
    error_category: "none",
    target_url_snapshot: targetUrl,
    steps_snapshot_json: t.steps_json,
    definition_sha256: t.definition_sha256,
    definition_version: t.definition_version,
  }));

  const { data: insertedRuns, error: runErr } = await input.supabase
    .from("test_runs")
    .insert(runRows)
    .select("id, test_case_id");

  if (runErr) return { ok: false, status: 500, error: runErr.message };

  const runClaimLinks: Array<Record<string, unknown>> = [];
  for (const r of insertedRuns ?? []) {
    const matchingLinks = (linksData ?? []).filter(
      (l) => l.test_case_id === r.test_case_id,
    );
    for (const l of matchingLinks) {
      const claimMeta = Array.isArray(l.claims) ? l.claims[0] : l.claims;
      runClaimLinks.push({
        test_run_id: r.id,
        claim_id: l.claim_id,
        claim_code_snapshot: (claimMeta as { code?: string } | null)?.code ?? "?",
        claim_title_snapshot:
          (claimMeta as { title?: string } | null)?.title ?? "Claim",
        required_for_verification: l.required_for_verification,
      });
    }
  }

  if (runClaimLinks.length > 0) {
    await input.supabase.from("run_claim_links").insert(runClaimLinks);
  }

  return {
    ok: true,
    verificationRunId: verRun.id,
    testRunIds: (insertedRuns ?? []).map((r) => r.id),
    queuedCount: insertedRuns?.length ?? 0,
    targetUrlUsed: targetUrl,
  };
}

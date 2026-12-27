import { NextResponse } from "next/server";
import { TriggerRunsSchema } from "@prooftrail/shared";
import { ensureProjectOwner, jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const { id: projectId } = await context.params;
  const ownership = await ensureProjectOwner(auth.supabase, projectId, auth.user.id);
  if (ownership.response) return ownership.response;

  let raw: unknown = {};
  try {
    const text = await req.text();
    if (text.trim()) raw = JSON.parse(text);
  } catch {
    return jsonError("Invalid JSON request body.", 400);
  }

  const parsed = TriggerRunsSchema.safeParse(raw);
  if (!parsed.success) {
    return jsonError("Run request validation failed.", 400, parsed.error.flatten());
  }

  // Enforce per-project active run cap (<= 2 active verification runs)
  const { count: activeCount } = await auth.supabase
    .from("verification_runs")
    .select("id", { count: "exact", head: true })
    .eq("project_id", projectId)
    .in("status", ["queued", "running"]);

  if ((activeCount ?? 0) >= 2) {
    return jsonError(
      "Active verification run limit reached (max 2 queued/running per project). Please wait for current runs to complete.",
      429,
    );
  }

  let testQuery = auth.supabase
    .from("test_cases")
    .select("*")
    .eq("project_id", projectId)
    .eq("enabled", true);

  if (parsed.data.testCaseIds && parsed.data.testCaseIds.length > 0) {
    testQuery = testQuery.in("id", parsed.data.testCaseIds);
  }

  const { data: tests, error: testsErr } = await testQuery.order("created_at");
  if (testsErr) return jsonError(testsErr.message, 500);
  if (!tests || tests.length === 0) {
    return jsonError("No enabled test cases available to run.", 400);
  }

  const { data: verRun, error: verErr } = await auth.supabase
    .from("verification_runs")
    .insert({
      project_id: projectId,
      triggered_by: auth.user.id,
      status: "queued",
      summary_json: { total: tests.length, passed: 0, failed: 0, inconclusive: 0 },
    })
    .select("*")
    .single();

  if (verErr) return jsonError(verErr.message, 500);

  const testIds = tests.map((t) => t.id);
  const { data: linksData } = await auth.supabase
    .from("claim_test_links")
    .select("claim_id, test_case_id, required_for_verification, claims(code, title)")
    .in("test_case_id", testIds);

  const runRows = tests.map((t) => ({
    verification_run_id: verRun.id,
    project_id: projectId,
    test_case_id: t.id,
    test_name_snapshot: t.name,
    status: "queued",
    error_category: "none",
    target_url_snapshot: ownership.project.application_url,
    steps_snapshot_json: t.steps_json,
    definition_sha256: t.definition_sha256,
    definition_version: t.definition_version,
  }));

  const { data: insertedRuns, error: runErr } = await auth.supabase
    .from("test_runs")
    .insert(runRows)
    .select("id, test_case_id");

  if (runErr) return jsonError(runErr.message, 500);

  const runClaimLinks: Array<Record<string, unknown>> = [];
  for (const r of insertedRuns ?? []) {
    const matchingLinks = (linksData ?? []).filter((l) => l.test_case_id === r.test_case_id);
    for (const l of matchingLinks) {
      const claimMeta = Array.isArray(l.claims) ? l.claims[0] : l.claims;
      runClaimLinks.push({
        test_run_id: r.id,
        claim_id: l.claim_id,
        claim_code_snapshot: (claimMeta as { code?: string } | null)?.code ?? "?",
        claim_title_snapshot: (claimMeta as { title?: string } | null)?.title ?? "Claim",
        required_for_verification: l.required_for_verification,
      });
    }
  }

  if (runClaimLinks.length > 0) {
    await auth.supabase.from("run_claim_links").insert(runClaimLinks);
  }

  return NextResponse.json(
    {
      verificationRunId: verRun.id,
      testRunIds: (insertedRuns ?? []).map((r) => r.id),
      queuedCount: insertedRuns?.length ?? 0,
    },
    { status: 202 },
  );
}

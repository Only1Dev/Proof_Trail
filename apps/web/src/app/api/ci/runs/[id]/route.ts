import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api-helpers";
import { authenticateCiToken } from "@/lib/ci-auth";
import { buildProjectVerificationView } from "@/lib/report-builder";
import { getAppBaseUrl } from "@/lib/supabase/env";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await authenticateCiToken(req);
  if (!auth.ok) return auth.response;

  const { id: verificationRunId } = await context.params;

  // Opportunistically reap expired leases so CI callers don't wait indefinitely on crashed workers
  await auth.admin.rpc("reap_stale_runs");

  const { data: verRun, error: verErr } = await auth.admin
    .from("verification_runs")
    .select("*")
    .eq("id", verificationRunId)
    .eq("project_id", auth.projectId)
    .maybeSingle();

  if (verErr) return jsonError(verErr.message, 500);
  if (!verRun) return jsonError("Verification run not found.", 404);

  const { data: testRuns, error: runsErr } = await auth.admin
    .from("test_runs")
    .select(
      "id, test_name_snapshot, status, error_category, error_summary, target_url_snapshot, started_at, completed_at",
    )
    .eq("verification_run_id", verificationRunId)
    .order("created_at");

  if (runsErr) return jsonError(runsErr.message, 500);

  const isTerminal =
    verRun.status === "passed" ||
    verRun.status === "failed" ||
    verRun.status === "inconclusive";

  const baseUrl = getAppBaseUrl();
  let coverage = null;
  let claims: Array<{
    code: string;
    title: string;
    status: string;
    reason: string;
  }> = [];
  let publicReportUrl: string | null = null;

  if (isTerminal) {
    const view = await buildProjectVerificationView(auth.admin, auth.projectId);
    if (view) {
      coverage = view.payload.coverage;
      claims = view.payload.claims.map((c) => ({
        code: c.code,
        title: c.title,
        status: c.evaluation.status,
        reason: c.evaluation.reason,
      }));
      if (view.project.is_public_report && view.project.public_slug) {
        publicReportUrl = `${baseUrl}/report/${view.project.public_slug}`;
      }
    }
  }

  return NextResponse.json({
    verificationRun: {
      id: verRun.id,
      status: verRun.status,
      triggerSource: verRun.trigger_source,
      gitSha: verRun.git_sha,
      gitRef: verRun.git_ref,
      targetUrlOverride: verRun.target_url_override,
      startedAt: verRun.started_at,
      completedAt: verRun.completed_at,
      summary: verRun.summary_json,
    },
    testRuns: testRuns ?? [],
    coverage,
    claims,
    publicReportUrl,
  });
}

import { NextResponse } from "next/server";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import { signEvidenceList } from "@/lib/report-builder";
import { createAdminSupabase } from "@/lib/supabase/admin";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const { id: runId } = await context.params;

  const { data: run, error } = await auth.supabase
    .from("test_runs")
    .select("*, projects!inner(id, name, owner_id)")
    .eq("id", runId)
    .eq("projects.owner_id", auth.user.id)
    .maybeSingle();

  if (error) return jsonError(error.message, 500);
  if (!run) return jsonError("Test run not found.", 404);

  const [{ data: steps }, { data: evidenceRows }, { data: claimLinks }] = await Promise.all([
    auth.supabase
      .from("test_results")
      .select("*")
      .eq("test_run_id", runId)
      .order("step_index"),
    auth.supabase
      .from("evidence")
      .select("*")
      .eq("test_run_id", runId)
      .order("captured_at"),
    auth.supabase
      .from("run_claim_links")
      .select("*")
      .eq("test_run_id", runId),
  ]);

  const admin = createAdminSupabase();
  const signedEvidence = await signEvidenceList(
    admin ?? auth.supabase,
    (evidenceRows ?? []) as never,
  );

  return NextResponse.json({
    run,
    steps: steps ?? [],
    evidence: signedEvidence,
    claimLinks: claimLinks ?? [],
  });
}

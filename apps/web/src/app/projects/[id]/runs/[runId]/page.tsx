import { notFound } from "next/navigation";
import { ExecutionMonitorClient } from "@/components/ExecutionMonitorClient";
import { signEvidenceList } from "@/lib/report-builder";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function RunMonitorPage({
  params,
}: {
  params: Promise<{ id: string; runId: string }>;
}) {
  const { id: projectId, runId } = await params;
  const supabase = await createServerSupabase();
  if (!supabase) return null;

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) notFound();

  const { data: run } = await supabase
    .from("test_runs")
    .select("*, projects!inner(owner_id)")
    .eq("id", runId)
    .eq("project_id", projectId)
    .eq("projects.owner_id", user.id)
    .maybeSingle();

  if (!run) notFound();

  const [{ data: steps }, { data: evidenceRows }, { data: claimLinks }] = await Promise.all([
    supabase.from("test_results").select("*").eq("test_run_id", runId).order("step_index"),
    supabase.from("evidence").select("*").eq("test_run_id", runId).order("captured_at"),
    supabase.from("run_claim_links").select("*").eq("test_run_id", runId),
  ]);

  const admin = createAdminSupabase();
  const signedEvidence = await signEvidenceList(
    admin ?? supabase,
    (evidenceRows ?? []) as never,
  );

  return (
    <ExecutionMonitorClient
      runId={runId}
      projectId={projectId}
      initialData={{
        run,
        steps: steps ?? [],
        evidence: signedEvidence,
        claimLinks: claimLinks ?? [],
      }}
    />
  );
}

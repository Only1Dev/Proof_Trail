import Link from "next/link";
import { calculateProjectCoverage, type ClaimEvaluation, type RunStatus } from "@prooftrail/shared";
import {
  DashboardClient,
  type DashboardProjectItem,
  type DashboardRecentRun,
} from "@/components/DashboardClient";
import { buildProjectVerificationView } from "@/lib/report-builder";
import { createServerSupabase } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const supabase = await createServerSupabase();
  if (!supabase) {
    return (
      <div className="rounded-xl border border-amber-300 bg-amber-50 p-6 text-sm text-amber-950">
        Configure <code>NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
        <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code> in <code>apps/web/.env.local</code> first.
      </div>
    );
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
        <p className="text-sm text-slate-600">Please sign in to access your dashboard.</p>
        <Link
          href="/login"
          className="mt-4 inline-block rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white"
        >
          Go to Login
        </Link>
      </div>
    );
  }

  const { data: projectRows } = await supabase
    .from("projects")
    .select("*")
    .eq("owner_id", user.id)
    .order("created_at", { ascending: false });

  const views = await Promise.all(
    (projectRows ?? []).map((p) => buildProjectVerificationView(supabase, p.id)),
  );

  const projects: DashboardProjectItem[] = [];
  const allEvaluations: ClaimEvaluation[] = [];
  const recentRuns: DashboardRecentRun[] = [];

  for (let i = 0; i < (projectRows ?? []).length; i++) {
    const p = projectRows![i];
    const view = views[i];
    projects.push({
      id: p.id,
      name: p.name,
      description: p.description,
      application_url: p.application_url,
      github_url: p.github_url,
      is_public_report: p.is_public_report,
      public_slug: p.public_slug,
      coverage: view?.payload.coverage ?? null,
    });
    if (view) {
      for (const c of view.payload.claims) allEvaluations.push(c.evaluation);
      for (const r of view.runs.slice(0, 5)) {
        recentRuns.push({
          id: r.id,
          project_id: p.id,
          projectName: p.name,
          test_name_snapshot: r.test_name_snapshot,
          status: r.status as RunStatus,
          created_at: r.created_at,
        });
      }
    }
  }

  recentRuns.sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
  );

  const totals = calculateProjectCoverage(allEvaluations);

  return (
    <DashboardClient
      projects={projects}
      recentRuns={recentRuns.slice(0, 10)}
      totals={totals}
    />
  );
}

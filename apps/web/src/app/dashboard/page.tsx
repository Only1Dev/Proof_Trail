import Link from "next/link";
import { calculateProjectCoverage } from "@prooftrail/shared";
import {
  DashboardClient,
  type DashboardDeletedProjectItem,
  type DashboardProjectItem,
} from "@/components/DashboardClient";
import { buildDashboardProjectsSummary } from "@/lib/report-builder";
import { createServerSupabase } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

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
      <div className="rounded-2xl border border-[#e7dfd1] bg-[#fffdf9]/90 p-8 text-center shadow-sm">
        <p className="text-sm text-stone-600">Please sign in to access your dashboard.</p>
        <Link
          href="/login"
          className="mt-4 inline-block rounded-lg bg-stone-900 px-4 py-2 text-sm font-semibold text-amber-50 hover:bg-stone-800"
        >
          Go to Login
        </Link>
      </div>
    );
  }

  // Opportunistically purge projects deleted more than 30 days ago (best-effort)
  const cutoffIso = new Date(Date.now() - RETENTION_MS).toISOString();
  await supabase
    .from("projects")
    .delete()
    .eq("owner_id", user.id)
    .not("deleted_at", "is", null)
    .lt("deleted_at", cutoffIso);

  const { data: projectRows } = await supabase
    .from("projects")
    .select("*")
    .eq("owner_id", user.id)
    .order("created_at", { ascending: false });

  const allRows = projectRows ?? [];
  const activeRows = allRows.filter((p) => !p.deleted_at);
  const deletedRows = allRows
    .filter((p) => Boolean(p.deleted_at))
    .sort(
      (a, b) =>
        new Date(b.deleted_at as string).getTime() - new Date(a.deleted_at as string).getTime(),
    );

  const summary = await buildDashboardProjectsSummary(supabase, activeRows);

  const projects: DashboardProjectItem[] = activeRows.map((p) => ({
    id: p.id,
    name: p.name,
    description: p.description,
    application_url: p.application_url,
    github_url: p.github_url,
    is_public_report: p.is_public_report,
    public_slug: p.public_slug,
    coverage: summary.coverageByProject.get(p.id) ?? null,
  }));

  const now = Date.now();
  const deletedProjects: DashboardDeletedProjectItem[] = deletedRows.map((p) => {
    const deletedAtMs = new Date(p.deleted_at as string).getTime();
    const daysRemaining = Math.max(
      1,
      Math.ceil((deletedAtMs + RETENTION_MS - now) / (24 * 60 * 60 * 1000)),
    );
    return {
      id: p.id,
      name: p.name,
      application_url: p.application_url,
      deleted_at: p.deleted_at as string,
      daysRemaining,
    };
  });

  const totals = calculateProjectCoverage(summary.allEvaluations);

  return (
    <DashboardClient
      projects={projects}
      deletedProjects={deletedProjects}
      recentRuns={summary.recentRuns}
      totals={totals}
    />
  );
}

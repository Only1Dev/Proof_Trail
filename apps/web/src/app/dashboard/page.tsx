import Link from "next/link";
import { calculateProjectCoverage } from "@prooftrail/shared";
import {
  DashboardClient,
  type DashboardProjectItem,
} from "@/components/DashboardClient";
import { buildDashboardProjectsSummary } from "@/lib/report-builder";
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

  const { data: projectRows } = await supabase
    .from("projects")
    .select("*")
    .eq("owner_id", user.id)
    .order("created_at", { ascending: false });

  const rows = projectRows ?? [];
  const summary = await buildDashboardProjectsSummary(supabase, rows);

  const projects: DashboardProjectItem[] = rows.map((p) => ({
    id: p.id,
    name: p.name,
    description: p.description,
    application_url: p.application_url,
    github_url: p.github_url,
    is_public_report: p.is_public_report,
    public_slug: p.public_slug,
    coverage: summary.coverageByProject.get(p.id) ?? null,
  }));

  const totals = calculateProjectCoverage(summary.allEvaluations);

  return (
    <DashboardClient
      projects={projects}
      recentRuns={summary.recentRuns}
      totals={totals}
    />
  );
}

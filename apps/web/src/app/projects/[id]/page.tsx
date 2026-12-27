import { notFound } from "next/navigation";
import { ProjectOverviewClient } from "@/components/ProjectOverviewClient";
import { buildProjectVerificationView } from "@/lib/report-builder";
import { getAppBaseUrl } from "@/lib/supabase/env";
import { createServerSupabase } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function ProjectOverviewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createServerSupabase();
  if (!supabase) return null;

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) notFound();

  const { data: owned } = await supabase
    .from("projects")
    .select("id")
    .eq("id", id)
    .eq("owner_id", user.id)
    .maybeSingle();
  if (!owned) notFound();

  const view = await buildProjectVerificationView(supabase, id);
  if (!view) notFound();

  return (
    <ProjectOverviewClient
      projectId={id}
      initialIsPublic={view.project.is_public_report}
      initialPublicSlug={view.project.public_slug}
      appBaseUrl={getAppBaseUrl()}
      payload={view.payload}
      tests={view.tests}
      recentRuns={view.runs.slice(0, 20)}
    />
  );
}

import { notFound } from "next/navigation";
import { ClaimsManagerClient } from "@/components/ClaimsManagerClient";
import { buildProjectVerificationView } from "@/lib/report-builder";
import { createServerSupabase } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function ClaimsPage({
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
    <ClaimsManagerClient
      projectId={id}
      projectName={view.project.name}
      githubUrl={view.project.github_url}
      claims={view.payload.claims}
    />
  );
}

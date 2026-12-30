import { notFound } from "next/navigation";
import { TestBuilderClient } from "@/components/TestBuilderClient";
import { createServerSupabase } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function NewTestPage({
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

  const { data: project } = await supabase
    .from("projects")
    .select("id, name, application_url")
    .eq("id", id)
    .eq("owner_id", user.id)
    .maybeSingle();
  if (!project) notFound();

  const { data: claims } = await supabase
    .from("claims")
    .select("id, code, title, expected_behaviour")
    .eq("project_id", id)
    .order("code");

  return (
    <TestBuilderClient
      projectId={project.id}
      projectName={project.name}
      applicationUrl={project.application_url}
      claims={claims ?? []}
    />
  );
}

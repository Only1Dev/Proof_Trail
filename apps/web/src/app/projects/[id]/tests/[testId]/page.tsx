import { notFound } from "next/navigation";
import type { TestStep } from "@prooftrail/shared";
import { TestBuilderClient } from "@/components/TestBuilderClient";
import { createServerSupabase } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function EditTestPage({
  params,
}: {
  params: Promise<{ id: string; testId: string }>;
}) {
  const { id, testId } = await params;
  const supabase = await createServerSupabase();
  if (!supabase) return null;

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) notFound();

  const [{ data: project }, { data: claims }, { data: testCase }, { data: links }] =
    await Promise.all([
      supabase
        .from("projects")
        .select("id, name, application_url")
        .eq("id", id)
        .eq("owner_id", user.id)
        .maybeSingle(),
      supabase
        .from("claims")
        .select("id, code, title, expected_behaviour")
        .eq("project_id", id)
        .order("code"),
      supabase
        .from("test_cases")
        .select("*")
        .eq("id", testId)
        .eq("project_id", id)
        .maybeSingle(),
      supabase
        .from("claim_test_links")
        .select("claim_id, required_for_verification")
        .eq("test_case_id", testId),
    ]);

  if (!project || !testCase) notFound();

  return (
    <TestBuilderClient
      projectId={project.id}
      projectName={project.name}
      applicationUrl={project.application_url}
      claims={claims ?? []}
      existingTest={{
        id: testCase.id,
        name: testCase.name,
        description: testCase.description,
        enabled: testCase.enabled,
        steps: testCase.steps_json as TestStep[],
        linkedClaims: (links ?? []).map((l) => ({
          claimId: l.claim_id,
          requiredForVerification: l.required_for_verification,
        })),
      }}
    />
  );
}

import { NextResponse } from "next/server";
import { ensureProjectOwner, jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import { DEMO_EVENTHUB_PRESET } from "@/lib/demo-presets";
import { hashStepsCanonical } from "@/lib/hash";

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const { id: projectId } = await context.params;
  const ownership = await ensureProjectOwner(auth.supabase, projectId, auth.user.id);
  if (ownership.response) return ownership.response;

  let createdClaims = 0;
  let createdTests = 0;

  for (const item of DEMO_EVENTHUB_PRESET) {
    const { data: existingClaim } = await auth.supabase
      .from("claims")
      .select("id")
      .eq("project_id", projectId)
      .eq("code", item.code)
      .maybeSingle();

    let claimId = existingClaim?.id as string | undefined;

    if (!claimId) {
      const { data: insertedClaim, error: claimErr } = await auth.supabase
        .from("claims")
        .insert({
          project_id: projectId,
          code: item.code,
          title: item.title,
          description: item.description,
          expected_behaviour: item.expectedBehaviour,
          priority: item.priority,
        })
        .select("id")
        .single();
      if (claimErr) return jsonError(claimErr.message, 500);
      claimId = insertedClaim.id;
      createdClaims += 1;
    }

    if (item.linkedTest && claimId) {
      const { data: existingTest } = await auth.supabase
        .from("test_cases")
        .select("id")
        .eq("project_id", projectId)
        .eq("name", item.linkedTest.name)
        .maybeSingle();

      if (!existingTest) {
        const { data: insertedTest, error: testErr } = await auth.supabase
          .from("test_cases")
          .insert({
            project_id: projectId,
            name: item.linkedTest.name,
            description: item.linkedTest.description,
            steps_json: item.linkedTest.steps,
            definition_version: 1,
            definition_sha256: hashStepsCanonical(item.linkedTest.steps),
            enabled: true,
          })
          .select("id")
          .single();

        if (testErr) return jsonError(testErr.message, 500);

        await auth.supabase.from("claim_test_links").insert({
          claim_id: claimId,
          test_case_id: insertedTest.id,
          required_for_verification: true,
        });
        createdTests += 1;
      }
    }
  }

  return NextResponse.json({
    ok: true,
    createdClaims,
    createdTests,
  });
}

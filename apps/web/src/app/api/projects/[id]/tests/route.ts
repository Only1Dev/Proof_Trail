import { NextResponse } from "next/server";
import { UpsertTestCaseSchema } from "@prooftrail/shared";
import { ensureProjectOwner, jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import { hashStepsCanonical } from "@/lib/hash";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const { id: projectId } = await context.params;
  const ownership = await ensureProjectOwner(auth.supabase, projectId, auth.user.id);
  if (ownership.response) return ownership.response;

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return jsonError("Invalid JSON request body.", 400);
  }

  const parsed = UpsertTestCaseSchema.safeParse(raw);
  if (!parsed.success) {
    return jsonError("Test definition validation failed.", 400, parsed.error.flatten());
  }

  // Ensure every linked claim belongs to the same project
  if (parsed.data.linkedClaims.length > 0) {
    const requestedIds = parsed.data.linkedClaims.map((l) => l.claimId);
    const { data: validClaims } = await auth.supabase
      .from("claims")
      .select("id")
      .eq("project_id", projectId)
      .in("id", requestedIds);
    const validSet = new Set((validClaims ?? []).map((c) => c.id));
    if (requestedIds.some((cid) => !validSet.has(cid))) {
      return jsonError("One or more linked claim IDs do not belong to this project.", 400);
    }
  }

  const definitionSha256 = hashStepsCanonical(parsed.data.steps);

  const { data: testCase, error } = await auth.supabase
    .from("test_cases")
    .insert({
      project_id: projectId,
      name: parsed.data.name,
      description: parsed.data.description,
      enabled: parsed.data.enabled,
      steps_json: parsed.data.steps,
      definition_version: 1,
      definition_sha256: definitionSha256,
    })
    .select("*")
    .single();

  if (error) return jsonError(error.message, 500);

  if (parsed.data.linkedClaims.length > 0) {
    const links = parsed.data.linkedClaims.map((l) => ({
      claim_id: l.claimId,
      test_case_id: testCase.id,
      required_for_verification: l.requiredForVerification,
    }));
    const { error: linkErr } = await auth.supabase.from("claim_test_links").insert(links);
    if (linkErr) return jsonError(linkErr.message, 500);
  }

  return NextResponse.json({ testCase }, { status: 201 });
}

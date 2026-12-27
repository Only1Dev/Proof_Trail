import { NextResponse } from "next/server";
import { UpsertTestCaseSchema } from "@prooftrail/shared";
import { ensureProjectOwner, jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import { hashStepsCanonical } from "@/lib/hash";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string; testId: string }> },
) {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const { id: projectId, testId } = await context.params;
  const ownership = await ensureProjectOwner(auth.supabase, projectId, auth.user.id);
  if (ownership.response) return ownership.response;

  const { data: existing, error: fetchErr } = await auth.supabase
    .from("test_cases")
    .select("*")
    .eq("id", testId)
    .eq("project_id", projectId)
    .maybeSingle();

  if (fetchErr) return jsonError(fetchErr.message, 500);
  if (!existing) return jsonError("Test case not found.", 404);

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return jsonError("Invalid JSON request body.", 400);
  }

  const parsed = UpsertTestCaseSchema.safeParse(raw);
  if (!parsed.success) {
    return jsonError("Test validation failed.", 400, parsed.error.flatten());
  }

  const newSha256 = hashStepsCanonical(parsed.data.steps);
  const definitionChanged = newSha256 !== existing.definition_sha256;
  const nextVersion = definitionChanged
    ? Number(existing.definition_version) + 1
    : Number(existing.definition_version);

  const { data: updated, error: updErr } = await auth.supabase
    .from("test_cases")
    .update({
      name: parsed.data.name,
      description: parsed.data.description,
      enabled: parsed.data.enabled,
      steps_json: parsed.data.steps,
      definition_sha256: newSha256,
      definition_version: nextVersion,
    })
    .eq("id", testId)
    .eq("project_id", projectId)
    .select("*")
    .single();

  if (updErr) return jsonError(updErr.message, 500);

  // Replace claim links for this test
  await auth.supabase.from("claim_test_links").delete().eq("test_case_id", testId);

  if (parsed.data.linkedClaims.length > 0) {
    const requestedIds = parsed.data.linkedClaims.map((l) => l.claimId);
    const { data: validClaims } = await auth.supabase
      .from("claims")
      .select("id")
      .eq("project_id", projectId)
      .in("id", requestedIds);
    const validSet = new Set((validClaims ?? []).map((c) => c.id));
    const filtered = parsed.data.linkedClaims
      .filter((l) => validSet.has(l.claimId))
      .map((l) => ({
        claim_id: l.claimId,
        test_case_id: testId,
        required_for_verification: l.requiredForVerification,
      }));
    if (filtered.length > 0) {
      await auth.supabase.from("claim_test_links").insert(filtered);
    }
  }

  return NextResponse.json({ testCase: updated });
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string; testId: string }> },
) {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const { id: projectId, testId } = await context.params;
  const ownership = await ensureProjectOwner(auth.supabase, projectId, auth.user.id);
  if (ownership.response) return ownership.response;

  const { error } = await auth.supabase
    .from("test_cases")
    .delete()
    .eq("id", testId)
    .eq("project_id", projectId);

  if (error) return jsonError(error.message, 500);
  return NextResponse.json({ deleted: true });
}

import { NextResponse } from "next/server";
import { UpdateClaimSchema } from "@prooftrail/shared";
import { ensureProjectOwner, jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string; claimId: string }> },
) {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const { id: projectId, claimId } = await context.params;
  const ownership = await ensureProjectOwner(auth.supabase, projectId, auth.user.id);
  if (ownership.response) return ownership.response;

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return jsonError("Invalid JSON request body.", 400);
  }

  const parsed = UpdateClaimSchema.safeParse(raw);
  if (!parsed.success) {
    return jsonError("Claim update validation failed.", 400, parsed.error.flatten());
  }

  const updateFields: Record<string, unknown> = {};
  if (parsed.data.code !== undefined) updateFields.code = parsed.data.code;
  if (parsed.data.title !== undefined) updateFields.title = parsed.data.title;
  if (parsed.data.description !== undefined) updateFields.description = parsed.data.description;
  if (parsed.data.expectedBehaviour !== undefined) {
    updateFields.expected_behaviour = parsed.data.expectedBehaviour;
  }
  if (parsed.data.priority !== undefined) updateFields.priority = parsed.data.priority;

  const { data, error } = await auth.supabase
    .from("claims")
    .update(updateFields)
    .eq("id", claimId)
    .eq("project_id", projectId)
    .select("*")
    .maybeSingle();

  if (error) return jsonError(error.message, 500);
  if (!data) return jsonError("Claim not found.", 404);
  return NextResponse.json({ claim: data });
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string; claimId: string }> },
) {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const { id: projectId, claimId } = await context.params;
  const ownership = await ensureProjectOwner(auth.supabase, projectId, auth.user.id);
  if (ownership.response) return ownership.response;

  const { error } = await auth.supabase
    .from("claims")
    .delete()
    .eq("id", claimId)
    .eq("project_id", projectId);

  if (error) return jsonError(error.message, 500);
  return NextResponse.json({ deleted: true });
}

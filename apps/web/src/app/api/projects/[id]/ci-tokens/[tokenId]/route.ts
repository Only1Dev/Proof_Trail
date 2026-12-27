import { NextResponse } from "next/server";
import { ensureProjectOwner, jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string; tokenId: string }> },
) {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const { id: projectId, tokenId } = await context.params;
  const ownership = await ensureProjectOwner(auth.supabase, projectId, auth.user.id);
  if (ownership.response) return ownership.response;

  const { data, error } = await auth.supabase
    .from("project_ci_tokens")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", tokenId)
    .eq("project_id", projectId)
    .is("revoked_at", null)
    .select("id, revoked_at")
    .maybeSingle();

  if (error) return jsonError(error.message, 500);
  if (!data) return jsonError("Active CI token not found.", 404);
  return NextResponse.json({ revoked: true, token: data });
}

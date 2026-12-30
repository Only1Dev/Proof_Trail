import { NextResponse } from "next/server";
import { ensureProjectOwner, jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const ownership = await ensureProjectOwner(auth.supabase, id, auth.user.id);
  if (ownership.response) return ownership.response;

  const { data, error } = await auth.supabase
    .from("projects")
    .update({ deleted_at: null })
    .eq("id", id)
    .eq("owner_id", auth.user.id)
    .select("*")
    .single();

  if (error) return jsonError(error.message, 500);
  return NextResponse.json({ restored: true, project: data });
}

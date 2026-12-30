import { NextResponse } from "next/server";
import { ensureProjectOwner, jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import { buildProjectVerificationView } from "@/lib/report-builder";
import { createAdminSupabase } from "@/lib/supabase/admin";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const ownership = await ensureProjectOwner(auth.supabase, id, auth.user.id);
  if (ownership.response) return ownership.response;

  const admin = createAdminSupabase();
  const view = await buildProjectVerificationView(auth.supabase, id, {
    includeSignedUrls: Boolean(admin),
    storageClient: admin ?? auth.supabase,
  });

  if (!view) return jsonError("Project not found.", 404);
  return NextResponse.json(view);
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const ownership = await ensureProjectOwner(auth.supabase, id, auth.user.id);
  if (ownership.response) return ownership.response;

  const { searchParams } = new URL(req.url);
  const permanent = searchParams.get("permanent") === "true";

  if (permanent) {
    const { error } = await auth.supabase
      .from("projects")
      .delete()
      .eq("id", id)
      .eq("owner_id", auth.user.id);
    if (error) return jsonError(error.message, 500);
    return NextResponse.json({ deleted: true, permanent: true });
  }

  const deletedAt = new Date().toISOString();
  const { error } = await auth.supabase
    .from("projects")
    .update({ deleted_at: deletedAt, is_public_report: false })
    .eq("id", id)
    .eq("owner_id", auth.user.id);

  if (error) return jsonError(error.message, 500);
  return NextResponse.json({
    deleted: true,
    permanent: false,
    deletedAt,
    retentionDays: 30,
  });
}

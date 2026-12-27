import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { ShareSettingsSchema } from "@prooftrail/shared";
import { ensureProjectOwner, jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";

export async function PATCH(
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

  const parsed = ShareSettingsSchema.safeParse(raw);
  if (!parsed.success) {
    return jsonError("Invalid share settings payload.", 400, parsed.error.flatten());
  }

  const currentSlug = ownership.project.public_slug as string | null;
  const nextSlug =
    parsed.data.rotateSlug || !currentSlug
      ? crypto.randomBytes(12).toString("hex")
      : currentSlug;

  const { data, error } = await auth.supabase
    .from("projects")
    .update({
      is_public_report: parsed.data.isPublicReport,
      public_slug: nextSlug,
      public_enabled_at: parsed.data.isPublicReport ? new Date().toISOString() : null,
    })
    .eq("id", projectId)
    .eq("owner_id", auth.user.id)
    .select("id, is_public_report, public_slug, public_enabled_at")
    .single();

  if (error) return jsonError(error.message, 500);
  return NextResponse.json({ sharing: data });
}

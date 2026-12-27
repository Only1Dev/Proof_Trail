import { NextResponse } from "next/server";
import { jsonError } from "@/lib/api-helpers";
import { buildProjectVerificationView } from "@/lib/report-builder";
import { createAdminSupabase } from "@/lib/supabase/admin";

export async function GET(
  _req: Request,
  context: { params: Promise<{ publicSlug: string }> },
) {
  const admin = createAdminSupabase();
  if (!admin) {
    return jsonError("Public report service is not configured.", 503);
  }

  const { publicSlug } = await context.params;
  if (!/^[a-f0-9]{16,64}$/i.test(publicSlug)) {
    return jsonError("Report not found.", 404);
  }

  const { data: project, error } = await admin
    .from("projects")
    .select("id, is_public_report")
    .eq("public_slug", publicSlug)
    .eq("is_public_report", true)
    .maybeSingle();

  if (error) return jsonError("Failed loading report.", 500);
  if (!project) return jsonError("Public report not found or sharing disabled.", 404);

  const view = await buildProjectVerificationView(admin, project.id, {
    includeSignedUrls: true,
    storageClient: admin,
  });

  if (!view) return jsonError("Report not found.", 404);
  return NextResponse.json(view.payload);
}

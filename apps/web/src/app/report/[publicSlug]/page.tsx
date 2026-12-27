import { notFound } from "next/navigation";
import { VerificationReportView } from "@/components/VerificationReportView";
import { buildProjectVerificationView } from "@/lib/report-builder";
import { createAdminSupabase } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export default async function PublicReportPage({
  params,
}: {
  params: Promise<{ publicSlug: string }>;
}) {
  const { publicSlug } = await params;
  const admin = createAdminSupabase();

  if (!admin) {
    return (
      <div className="rounded-xl border border-amber-300 bg-amber-50 p-6 text-sm text-amber-950">
        Public report viewer requires <code>SUPABASE_SERVICE_ROLE_KEY</code> on the server.
      </div>
    );
  }

  if (!/^[a-f0-9]{16,64}$/i.test(publicSlug)) {
    notFound();
  }

  const { data: project } = await admin
    .from("projects")
    .select("id")
    .eq("public_slug", publicSlug)
    .eq("is_public_report", true)
    .maybeSingle();

  if (!project) {
    notFound();
  }

  const view = await buildProjectVerificationView(admin, project.id, {
    includeSignedUrls: true,
    storageClient: admin,
  });

  if (!view) {
    notFound();
  }

  return <VerificationReportView report={view.payload} isPublicView />;
}

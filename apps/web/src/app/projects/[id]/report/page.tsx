import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { VerificationReportView } from "@/components/VerificationReportView";
import { buildProjectVerificationView } from "@/lib/report-builder";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { createServerSupabase } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function PrivateProjectReportPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createServerSupabase();
  if (!supabase) return null;

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) notFound();

  const { data: owned } = await supabase
    .from("projects")
    .select("id")
    .eq("id", id)
    .eq("owner_id", user.id)
    .maybeSingle();
  if (!owned) notFound();

  const admin = createAdminSupabase();
  const view = await buildProjectVerificationView(supabase, id, {
    includeSignedUrls: Boolean(admin),
    storageClient: admin ?? supabase,
  });
  if (!view) notFound();

  return (
    <div className="space-y-4">
      <Link
        href={`/projects/${id}`}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Project Overview
      </Link>
      <VerificationReportView report={view.payload} isPublicView={false} />
    </div>
  );
}

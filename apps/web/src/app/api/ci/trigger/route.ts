import { NextResponse } from "next/server";
import { CiTriggerSchema } from "@prooftrail/shared";
import { jsonError } from "@/lib/api-helpers";
import { authenticateCiToken } from "@/lib/ci-auth";
import { enqueueProjectVerificationRun } from "@/lib/run-enqueuer";
import { getAppBaseUrl } from "@/lib/supabase/env";

export async function POST(req: Request) {
  const auth = await authenticateCiToken(req);
  if (!auth.ok) return auth.response;

  let raw: unknown = {};
  try {
    const text = await req.text();
    if (text.trim()) raw = JSON.parse(text);
  } catch {
    return jsonError("Invalid JSON request body.", 400);
  }

  const parsed = CiTriggerSchema.safeParse(raw);
  if (!parsed.success) {
    return jsonError("CI trigger payload validation failed.", 400, parsed.error.flatten());
  }

  const { data: project, error: projErr } = await auth.admin
    .from("projects")
    .select("id, name, application_url, owner_id, is_public_report, public_slug")
    .eq("id", auth.projectId)
    .maybeSingle();

  if (projErr) return jsonError(projErr.message, 500);
  if (!project) return jsonError("Project not found.", 404);

  const outcome = await enqueueProjectVerificationRun({
    supabase: auth.admin,
    projectId: project.id,
    defaultApplicationUrl: project.application_url,
    triggeredByUserId: project.owner_id,
    testCaseIds: parsed.data.testCaseIds,
    targetUrlOverride: parsed.data.targetUrl,
    triggerSource: "github_actions",
    gitSha: parsed.data.gitSha,
    gitRef: parsed.data.gitRef,
  });

  if (!outcome.ok) {
    return jsonError(outcome.error, outcome.status);
  }

  const baseUrl = getAppBaseUrl();
  return NextResponse.json(
    {
      verificationRunId: outcome.verificationRunId,
      testRunIds: outcome.testRunIds,
      queuedCount: outcome.queuedCount,
      targetUrl: outcome.targetUrlUsed,
      statusUrl: `${baseUrl}/api/ci/runs/${outcome.verificationRunId}`,
      publicReportUrl:
        project.is_public_report && project.public_slug
          ? `${baseUrl}/report/${project.public_slug}`
          : null,
    },
    { status: 202 },
  );
}

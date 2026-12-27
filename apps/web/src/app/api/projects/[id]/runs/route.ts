import { NextResponse } from "next/server";
import { TriggerRunsSchema } from "@prooftrail/shared";
import { ensureProjectOwner, jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import { enqueueProjectVerificationRun } from "@/lib/run-enqueuer";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const { id: projectId } = await context.params;
  const ownership = await ensureProjectOwner(auth.supabase, projectId, auth.user.id);
  if (ownership.response) return ownership.response;

  let raw: unknown = {};
  try {
    const text = await req.text();
    if (text.trim()) raw = JSON.parse(text);
  } catch {
    return jsonError("Invalid JSON request body.", 400);
  }

  const parsed = TriggerRunsSchema.safeParse(raw);
  if (!parsed.success) {
    return jsonError("Run request validation failed.", 400, parsed.error.flatten());
  }

  const outcome = await enqueueProjectVerificationRun({
    supabase: auth.supabase,
    projectId,
    defaultApplicationUrl: ownership.project.application_url,
    triggeredByUserId: auth.user.id,
    testCaseIds: parsed.data.testCaseIds,
    triggerSource: "manual",
  });

  if (!outcome.ok) {
    return jsonError(outcome.error, outcome.status);
  }

  return NextResponse.json(
    {
      verificationRunId: outcome.verificationRunId,
      testRunIds: outcome.testRunIds,
      queuedCount: outcome.queuedCount,
    },
    { status: 202 },
  );
}

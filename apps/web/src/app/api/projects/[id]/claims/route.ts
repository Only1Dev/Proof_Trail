import { NextResponse } from "next/server";
import { CreateClaimSchema } from "@prooftrail/shared";
import { ensureProjectOwner, jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";

export async function POST(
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

  const parsed = CreateClaimSchema.safeParse(raw);
  if (!parsed.success) {
    return jsonError("Claim validation failed.", 400, parsed.error.flatten());
  }

  const { data, error } = await auth.supabase
    .from("claims")
    .insert({
      project_id: projectId,
      code: parsed.data.code,
      title: parsed.data.title,
      description: parsed.data.description,
      expected_behaviour: parsed.data.expectedBehaviour,
      priority: parsed.data.priority,
    })
    .select("*")
    .single();

  if (error) {
    const status = error.code === "23505" ? 409 : 500;
    return jsonError(error.message, status);
  }

  return NextResponse.json({ claim: data }, { status: 201 });
}

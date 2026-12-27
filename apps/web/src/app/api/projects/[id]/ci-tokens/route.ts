import { NextResponse } from "next/server";
import { CreateCiTokenSchema } from "@prooftrail/shared";
import { ensureProjectOwner, jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import { generateCiToken } from "@/lib/ci-auth";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const { id: projectId } = await context.params;
  const ownership = await ensureProjectOwner(auth.supabase, projectId, auth.user.id);
  if (ownership.response) return ownership.response;

  const { data, error } = await auth.supabase
    .from("project_ci_tokens")
    .select("id, name, token_prefix, last_used_at, revoked_at, created_at")
    .eq("project_id", projectId)
    .order("created_at", { ascending: false });

  if (error) return jsonError(error.message, 500);
  return NextResponse.json({ tokens: data ?? [] });
}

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

  const parsed = CreateCiTokenSchema.safeParse(raw);
  if (!parsed.success) {
    return jsonError("Token validation failed.", 400, parsed.error.flatten());
  }

  const { rawToken, tokenPrefix, tokenHash } = generateCiToken();

  const { data, error } = await auth.supabase
    .from("project_ci_tokens")
    .insert({
      project_id: projectId,
      name: parsed.data.name,
      token_prefix: tokenPrefix,
      token_hash: tokenHash,
      created_by: auth.user.id,
    })
    .select("id, name, token_prefix, created_at")
    .single();

  if (error) return jsonError(error.message, 500);

  // Plaintext token is returned ONCE and never persisted
  return NextResponse.json(
    {
      token: rawToken,
      record: data,
    },
    { status: 201 },
  );
}

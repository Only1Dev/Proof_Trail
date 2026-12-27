import crypto from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { NextResponse } from "next/server";
import { jsonError } from "./api-helpers";
import { createAdminSupabase } from "./supabase/admin";

export function hashCiToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export function generateCiToken(): {
  rawToken: string;
  tokenPrefix: string;
  tokenHash: string;
} {
  const rawToken = `pt_ci_${crypto.randomBytes(24).toString("hex")}`;
  return {
    rawToken,
    tokenPrefix: rawToken.slice(0, 14),
    tokenHash: hashCiToken(rawToken),
  };
}

export async function authenticateCiToken(
  req: Request,
): Promise<
  | {
      ok: true;
      admin: SupabaseClient;
      projectId: string;
      tokenId: string;
    }
  | { ok: false; response: NextResponse }
> {
  const admin = createAdminSupabase();
  if (!admin) {
    return {
      ok: false,
      response: jsonError("CI API is not configured on the server.", 503),
    };
  }

  const authHeader = req.headers.get("authorization") ?? "";
  const match = authHeader.match(/^Bearer\s+(pt_ci_[a-f0-9]{48})$/i);
  if (!match) {
    return {
      ok: false,
      response: jsonError(
        "Missing or malformed Authorization: Bearer pt_ci_... token.",
        401,
      ),
    };
  }

  const rawToken = match[1];
  const tokenHash = hashCiToken(rawToken);

  const { data: tokenRow, error } = await admin
    .from("project_ci_tokens")
    .select("id, project_id, revoked_at")
    .eq("token_hash", tokenHash)
    .maybeSingle();

  if (error) {
    return { ok: false, response: jsonError(error.message, 500) };
  }
  if (!tokenRow || tokenRow.revoked_at !== null) {
    return { ok: false, response: jsonError("Invalid or revoked CI token.", 401) };
  }

  await admin
    .from("project_ci_tokens")
    .update({ last_used_at: new Date().toISOString() })
    .eq("id", tokenRow.id);

  return {
    ok: true,
    admin,
    projectId: tokenRow.project_id as string,
    tokenId: tokenRow.id as string,
  };
}

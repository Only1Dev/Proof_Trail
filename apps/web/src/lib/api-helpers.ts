import { NextResponse } from "next/server";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { createServerSupabase } from "./supabase/server";

export function jsonError(message: string, status: number, details?: unknown) {
  return NextResponse.json(
    details !== undefined ? { error: message, details } : { error: message },
    { status },
  );
}

export async function requireAuthenticatedUser(): Promise<
  | { ok: true; supabase: SupabaseClient; user: User }
  | { ok: false; response: NextResponse }
> {
  const supabase = await createServerSupabase();
  if (!supabase) {
    return {
      ok: false,
      response: jsonError("Supabase is not configured on the server.", 503),
    };
  }

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return { ok: false, response: jsonError("Authentication required.", 401) };
  }

  return { ok: true, supabase, user };
}

export async function ensureProjectOwner(
  supabase: SupabaseClient,
  projectId: string,
  userId: string,
) {
  const { data, error } = await supabase
    .from("projects")
    .select("*")
    .eq("id", projectId)
    .eq("owner_id", userId)
    .maybeSingle();

  if (error) {
    return { project: null, response: jsonError(error.message, 500) };
  }
  if (!data) {
    return { project: null, response: jsonError("Project not found.", 404) };
  }
  return { project: data, response: null };
}

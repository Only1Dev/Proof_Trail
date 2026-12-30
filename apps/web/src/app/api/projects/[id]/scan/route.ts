import { NextResponse } from "next/server";
import { RequestPageScanSchema, validateUrlSyntaxAndHost } from "@prooftrail/shared";
import { ensureProjectOwner, jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";

function resolveScanTargetUrl(baseAppUrl: string, pathOrUrl?: string): string {
  const raw = (pathOrUrl ?? "").trim();
  if (!raw) return baseAppUrl;
  if (raw.startsWith("/") && !raw.startsWith("//")) {
    return new URL(raw, baseAppUrl).toString();
  }
  return raw;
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
    const txt = await req.text();
    if (txt.trim()) raw = JSON.parse(txt);
  } catch {
    return jsonError("Invalid JSON request body.", 400);
  }

  const parsed = RequestPageScanSchema.safeParse(raw);
  if (!parsed.success) {
    return jsonError("Scan request validation failed.", 400, parsed.error.flatten());
  }

  let targetUrl: string;
  try {
    targetUrl = resolveScanTargetUrl(ownership.project.application_url, parsed.data.pathOrUrl);
  } catch {
    return jsonError("Invalid path or URL for live page scan.", 400);
  }

  if (!targetUrl) {
    return jsonError(
      "No Deployed Application URL configured for this project yet. Enter a full https:// URL to scan.",
      400,
    );
  }

  const allowLocal = process.env.ALLOW_LOCAL_TARGETS === "true";
  const urlCheck = validateUrlSyntaxAndHost(targetUrl, { allowLocalTargets: allowLocal });
  if (!urlCheck.allowed) {
    return jsonError(`Scan URL rejected by SSRF guard: ${urlCheck.reason}`, 400);
  }

  const { data: scan, error } = await auth.supabase
    .from("page_scans")
    .insert({
      project_id: projectId,
      requested_by: auth.user.id,
      target_url: targetUrl,
      status: "queued",
    })
    .select("*")
    .single();

  if (error) return jsonError(error.message, 500);
  return NextResponse.json({ scan }, { status: 202 });
}

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const { id: projectId } = await context.params;
  const ownership = await ensureProjectOwner(auth.supabase, projectId, auth.user.id);
  if (ownership.response) return ownership.response;

  const { searchParams } = new URL(req.url);
  const scanId = searchParams.get("scanId");

  let query = auth.supabase
    .from("page_scans")
    .select("*")
    .eq("project_id", projectId);

  if (scanId) {
    query = query.eq("id", scanId);
  } else {
    query = query.order("created_at", { ascending: false }).limit(1);
  }

  const { data, error } = await query.maybeSingle();
  if (error) return jsonError(error.message, 500);
  return NextResponse.json({ scan: data ?? null });
}

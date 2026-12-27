import { NextResponse } from "next/server";
import { CreateProjectSchema, validateUrlSyntaxAndHost } from "@prooftrail/shared";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import { buildProjectVerificationView } from "@/lib/report-builder";

export async function GET() {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const { data: projects, error } = await auth.supabase
    .from("projects")
    .select("*")
    .eq("owner_id", auth.user.id)
    .order("created_at", { ascending: false });

  if (error) return jsonError(error.message, 500);

  const enriched = await Promise.all(
    (projects ?? []).map(async (p) => {
      const view = await buildProjectVerificationView(auth.supabase, p.id);
      return {
        ...p,
        coverage: view?.payload.coverage ?? null,
      };
    }),
  );

  return NextResponse.json({ projects: enriched });
}

export async function POST(req: Request) {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return jsonError("Invalid JSON request body.", 400);
  }

  const parsed = CreateProjectSchema.safeParse(raw);
  if (!parsed.success) {
    return jsonError("Validation failed.", 400, parsed.error.flatten());
  }

  const allowLocal = process.env.ALLOW_LOCAL_TARGETS === "true";
  const urlCheck = validateUrlSyntaxAndHost(parsed.data.applicationUrl, {
    allowLocalTargets: allowLocal,
  });
  if (!urlCheck.allowed) {
    return jsonError(
      `Target URL rejected by SSRF guard: ${urlCheck.reason}`,
      400,
    );
  }

  const { data, error } = await auth.supabase
    .from("projects")
    .insert({
      owner_id: auth.user.id,
      name: parsed.data.name,
      description: parsed.data.description,
      application_url: parsed.data.applicationUrl,
      github_url: parsed.data.githubUrl || null,
    })
    .select("*")
    .single();

  if (error) return jsonError(error.message, 500);

  return NextResponse.json({ project: data }, { status: 201 });
}

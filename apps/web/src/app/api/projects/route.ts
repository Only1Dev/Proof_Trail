import { NextResponse } from "next/server";
import { CreateProjectSchema, validateUrlSyntaxAndHost } from "@prooftrail/shared";
import { jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import {
  extractSuggestedClaimsFromReadme,
  fetchGitHubRepoSnapshot,
} from "@/lib/github";
import { buildDashboardProjectsSummary } from "@/lib/report-builder";

export async function GET() {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const { data: projects, error } = await auth.supabase
    .from("projects")
    .select("*")
    .eq("owner_id", auth.user.id)
    .is("deleted_at", null)
    .order("created_at", { ascending: false });

  // Graceful fallback if 006_soft_delete.sql has not been applied yet
  const activeProjects =
    error?.code === "42703"
      ? (
          await auth.supabase
            .from("projects")
            .select("*")
            .eq("owner_id", auth.user.id)
            .order("created_at", { ascending: false })
        ).data ?? []
      : projects ?? [];

  if (error && error.code !== "42703") return jsonError(error.message, 500);

  const summary = await buildDashboardProjectsSummary(auth.supabase, activeProjects);
  const enriched = activeProjects.map((p) => ({
    ...p,
    coverage: summary.coverageByProject.get(p.id) ?? null,
  }));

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

  // Seamlessly fetch GitHub metadata & README when githubUrl is provided
  const ghSnapshot = parsed.data.githubUrl
    ? await fetchGitHubRepoSnapshot(parsed.data.githubUrl, {
        includeReadme: true,
        timeoutMs: 3500,
      })
    : null;

  let effectiveAppUrl = (parsed.data.applicationUrl ?? "").trim();
  if (!effectiveAppUrl && ghSnapshot?.homepage) {
    const homepageCheck = validateUrlSyntaxAndHost(ghSnapshot.homepage, {
      allowLocalTargets: allowLocal,
    });
    if (homepageCheck.allowed) {
      effectiveAppUrl = ghSnapshot.homepage;
    }
  }

  if (effectiveAppUrl) {
    const urlCheck = validateUrlSyntaxAndHost(effectiveAppUrl, {
      allowLocalTargets: allowLocal,
    });
    if (!urlCheck.allowed) {
      return jsonError(
        `Target URL rejected by SSRF guard: ${urlCheck.reason}`,
        400,
      );
    }
  }

  const resolvedDescription =
    parsed.data.description.trim() || ghSnapshot?.description || "";

  let resolvedName = (parsed.data.name ?? "").trim();
  if (resolvedName.length < 2) {
    if (ghSnapshot?.repo) {
      resolvedName = ghSnapshot.repo;
    } else if (effectiveAppUrl) {
      try {
        resolvedName = new URL(effectiveAppUrl).hostname.replace(/^www\./, "");
      } catch {
        resolvedName = "Verified Web App";
      }
    } else {
      resolvedName = "Verified Project";
    }
  }
  resolvedName = resolvedName.slice(0, 100);

  // Idempotency guard: prevent accidental double-click/Enter from creating duplicate projects within 15s
  const fifteenSecAgo = new Date(Date.now() - 15_000).toISOString();
  const { data: recentDuplicate } = await auth.supabase
    .from("projects")
    .select("*")
    .eq("owner_id", auth.user.id)
    .eq("name", resolvedName)
    .eq("application_url", effectiveAppUrl)
    .is("deleted_at", null)
    .gte("created_at", fifteenSecAgo)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (recentDuplicate) {
    return NextResponse.json(
      { project: recentDuplicate, deduplicated: true },
      { status: 200 },
    );
  }

  const { data: project, error } = await auth.supabase
    .from("projects")
    .insert({
      owner_id: auth.user.id,
      name: resolvedName,
      description: resolvedDescription,
      application_url: effectiveAppUrl,
      github_url: ghSnapshot?.htmlUrl ?? (parsed.data.githubUrl || null),
    })
    .select("*")
    .single();

  if (error) return jsonError(error.message, 500);

  // Seamless integration: auto-seed README claims and queue initial live page scan in parallel
  const suggested = extractSuggestedClaimsFromReadme(ghSnapshot?.readmeMarkdown, 6);
  const claimsPromise =
    suggested.length > 0
      ? auth.supabase.from("claims").insert(
          suggested.map((s, idx) => ({
            project_id: project.id,
            code: `C${idx + 1}`,
            title: s.title,
            description: s.description,
            expected_behaviour: s.expectedBehaviour,
            priority: s.priority,
          })),
        )
      : Promise.resolve({ error: null });

  const scanPromise = effectiveAppUrl
    ? auth.supabase.from("page_scans").insert({
        project_id: project.id,
        requested_by: auth.user.id,
        target_url: effectiveAppUrl,
        status: "queued",
      })
    : Promise.resolve({ error: new Error("no_app_url") });

  const [claimsRes, scanRes] = await Promise.all([claimsPromise, scanPromise]);

  return NextResponse.json(
    {
      project,
      autoImportedClaimsCount: claimsRes.error ? 0 : suggested.length,
      initialScanQueued: Boolean(effectiveAppUrl) && !scanRes.error,
      githubRepo: ghSnapshot
        ? {
            fullName: ghSnapshot.fullName,
            defaultBranch: ghSnapshot.defaultBranch,
            headSha: ghSnapshot.headSha,
          }
        : null,
    },
    { status: 201 },
  );
}

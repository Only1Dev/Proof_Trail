import { NextResponse } from "next/server";
import { ensureProjectOwner, jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import {
  extractSuggestedClaimsFromReadme,
  fetchGitHubRepoSnapshot,
  parseGitHubRepoUrl,
} from "@/lib/github";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const { id: projectId } = await context.params;
  const ownership = await ensureProjectOwner(auth.supabase, projectId, auth.user.id);
  if (ownership.response) return ownership.response;

  const githubUrl = ownership.project.github_url;
  if (!githubUrl) {
    return jsonError(
      "This project does not have a GitHub repository URL configured yet.",
      400,
    );
  }

  const parsed = parseGitHubRepoUrl(githubUrl);
  if (!parsed) {
    return jsonError(
      "Invalid GitHub URL. Expected https://github.com/<owner>/<repo>.",
      400,
    );
  }

  const snapshot = await fetchGitHubRepoSnapshot(githubUrl, {
    includeReadme: true,
    timeoutMs: 5000,
  });

  if (!snapshot) {
    return jsonError(
      "Could not fetch repository metadata from GitHub API (check that the repository is public and reachable).",
      502,
    );
  }

  const suggestedClaims = extractSuggestedClaimsFromReadme(snapshot.readmeMarkdown);

  return NextResponse.json({
    repo: {
      fullName: snapshot.fullName,
      htmlUrl: snapshot.htmlUrl,
      description: snapshot.description,
      defaultBranch: snapshot.defaultBranch,
      headSha: snapshot.headSha,
      stars: snapshot.stars,
      pushedAt: snapshot.pushedAt,
    },
    suggestedClaims,
  });
}

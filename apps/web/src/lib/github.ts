export interface ParsedGitHubRepo {
  owner: string;
  repo: string;
  canonicalUrl: string;
}

export interface SuggestedClaimDraft {
  title: string;
  description: string;
  expectedBehaviour: string;
  priority: "critical" | "high" | "medium" | "low";
}

export interface GitHubRepoSnapshot {
  owner: string;
  repo: string;
  fullName: string;
  htmlUrl: string;
  description: string;
  homepage: string | null;
  defaultBranch: string;
  headSha: string | null;
  stars: number;
  pushedAt: string | null;
  readmeMarkdown: string | null;
}

const SEGMENT_RE = /^[A-Za-z0-9._-]+$/;

export function parseGitHubRepoUrl(rawUrl: string | null | undefined): ParsedGitHubRepo | null {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:" || parsed.hostname.toLowerCase() !== "github.com") {
    return null;
  }

  const parts = parsed.pathname
    .split("/")
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length < 2) return null;

  const owner = parts[0];
  const repo = parts[1].replace(/\.git$/i, "");
  if (!owner || !repo || !SEGMENT_RE.test(owner) || !SEGMENT_RE.test(repo)) {
    return null;
  }

  return {
    owner,
    repo,
    canonicalUrl: `https://github.com/${owner}/${repo}`,
  };
}

const NOISE_HEADINGS = new Set([
  "installation",
  "install",
  "setup",
  "prerequisites",
  "license",
  "contributing",
  "acknowledgements",
  "acknowledgments",
  "table of contents",
  "tech stack",
  "environment variables",
  "getting started",
  "deployment",
  "deploy",
  "architecture",
  "folder structure",
  "project structure",
  "roadmap",
  "future work",
  "built with",
  "authors",
  "contact",
  "faq",
  "screenshots",
  "how to run",
  "running locally",
  "local setup",
]);

function stripMarkdownFormatting(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[`*_~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanTitle(raw: string): string {
  return raw
    .replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\s]+/gu, "")
    .replace(/[:;.,—–-]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Deterministic zero-AI parser that extracts verifiable feature claim candidates
 * from README feature bullets and section headings.
 */
export function extractSuggestedClaimsFromReadme(
  markdown: string | null | undefined,
  maxItems = 8,
): SuggestedClaimDraft[] {
  if (!markdown) return [];

  const lines = markdown.split(/\r?\n/);
  const suggestions: SuggestedClaimDraft[] = [];
  const seen = new Set<string>();
  let currentSection = "";
  let inFeatureSection = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    const headingMatch = line.match(/^#{1,4}\s+(.+)$/);
    if (headingMatch) {
      currentSection = stripMarkdownFormatting(headingMatch[1]);
      const lower = currentSection.toLowerCase();
      inFeatureSection =
        lower.includes("feature") ||
        lower.includes("capabilit") ||
        lower.includes("workflow") ||
        lower.includes("what it does") ||
        lower.includes("functionality");
      continue;
    }

    const bulletMatch = line.match(/^(?:[-*]|\d+\.)\s+(.+)$/);
    if (!bulletMatch) continue;

    const lowerSection = currentSection.toLowerCase();
    if (NOISE_HEADINGS.has(lowerSection) && !inFeatureSection) {
      continue;
    }

    const clean = stripMarkdownFormatting(bulletMatch[1]);
    if (clean.length < 14 || clean.length > 220) continue;

    // Skip intro bullets that end with a colon and have no actual description
    if (clean.endsWith(":")) continue;

    // Split ONLY on colon or whitespace-surrounded dash/em-dash so hyphenated words
    // like "Triple-Panel", "Zero-Install", or "1-tap" are never sliced in half.
    const splitMatch = clean.match(/^(.{4,72}?)(?::\s+|\s+[—–-]\s+)(.{8,})$/);
    const rawTitle = splitMatch ? splitMatch[1] : clean.slice(0, 72);
    const title = cleanTitle(rawTitle);
    const detail = (splitMatch ? splitMatch[2] : clean).trim();

    if (title.length < 4 || detail.length < 8) continue;

    const dedupeKey = title.toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    if (inFeatureSection || splitMatch || suggestions.length < 4) {
      suggestions.push({
        title: title.slice(0, 150),
        description: currentSection ? `From README (${currentSection})` : "Extracted from README",
        expectedBehaviour: detail.slice(0, 220),
        priority: suggestions.length < 2 ? "high" : "medium",
      });
    }

    if (suggestions.length >= maxItems) break;
  }

  return suggestions;
}

const REPO_CACHE_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 100;
const repoSnapshotCache = new Map<string, { expiresAt: number; value: GitHubRepoSnapshot }>();

export async function fetchGitHubRepoSnapshot(
  githubUrl: string | null | undefined,
  options: { timeoutMs?: number; includeReadme?: boolean } = {},
): Promise<GitHubRepoSnapshot | null> {
  const parsed = parseGitHubRepoUrl(githubUrl);
  if (!parsed) return null;

  const cacheKey = `${parsed.canonicalUrl}:${options.includeReadme ? "readme" : "meta"}`;
  const cached = repoSnapshotCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const timeoutMs = options.timeoutMs ?? 3500;
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "ProofTrail-Verifier/1.0",
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }

  try {
    const repoRes = await fetch(
      `https://api.github.com/repos/${parsed.owner}/${parsed.repo}`,
      { headers, signal: AbortSignal.timeout(timeoutMs), cache: "no-store" },
    );
    if (!repoRes.ok) return null;

    const repoJson = (await repoRes.json()) as {
      full_name?: string;
      html_url?: string;
      description?: string | null;
      homepage?: string | null;
      default_branch?: string;
      stargazers_count?: number;
      pushed_at?: string | null;
    };

    const defaultBranch = repoJson.default_branch ?? "main";
    let headSha: string | null = null;
    let readmeMarkdown: string | null = null;

    const commitPromise = fetch(
      `https://api.github.com/repos/${parsed.owner}/${parsed.repo}/commits/${encodeURIComponent(defaultBranch)}`,
      { headers, signal: AbortSignal.timeout(timeoutMs), cache: "no-store" },
    )
      .then(async (r) => (r.ok ? ((await r.json()) as { sha?: string }) : null))
      .catch(() => null);

    const readmePromise = options.includeReadme
      ? fetch(
          `https://api.github.com/repos/${parsed.owner}/${parsed.repo}/readme`,
          { headers, signal: AbortSignal.timeout(timeoutMs), cache: "no-store" },
        )
          .then(async (r) => {
            if (!r.ok) return null;
            const data = (await r.json()) as { content?: string; encoding?: string };
            if (data.content && data.encoding === "base64") {
              return Buffer.from(data.content.replace(/\s+/g, ""), "base64")
                .toString("utf8")
                .slice(0, 12000);
            }
            return null;
          })
          .catch(() => null)
      : Promise.resolve(null);

    const [commitData, readmeText] = await Promise.all([commitPromise, readmePromise]);
    headSha = commitData?.sha ?? null;
    readmeMarkdown = readmeText;

    const rawHomepage = (repoJson.homepage ?? "").trim();
    const homepage =
      rawHomepage && /^https?:\/\//i.test(rawHomepage) ? rawHomepage : null;

    const snapshot: GitHubRepoSnapshot = {
      owner: parsed.owner,
      repo: parsed.repo,
      fullName: repoJson.full_name ?? `${parsed.owner}/${parsed.repo}`,
      htmlUrl: repoJson.html_url ?? parsed.canonicalUrl,
      description: repoJson.description ?? "",
      homepage,
      defaultBranch,
      headSha,
      stars: repoJson.stargazers_count ?? 0,
      pushedAt: repoJson.pushed_at ?? null,
      readmeMarkdown,
    };

    if (repoSnapshotCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = repoSnapshotCache.keys().next().value;
      if (oldestKey) repoSnapshotCache.delete(oldestKey);
    }
    repoSnapshotCache.set(cacheKey, {
      expiresAt: Date.now() + REPO_CACHE_TTL_MS,
      value: snapshot,
    });

    return snapshot;
  } catch {
    return null;
  }
}

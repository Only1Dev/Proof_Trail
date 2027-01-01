"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  ListChecks,
  Play,
  Plus,
  RefreshCw,
  Share2,
  Sparkles,
} from "lucide-react";
import type { PublicReportPayload, RunStatus } from "@prooftrail/shared";
import { CiIntegrationPanel } from "./CiIntegrationPanel";
import { ClaimStatusBadge, ErrorCategoryPill, RunStatusBadge } from "./StatusBadge";

interface TestCaseItem {
  id: string;
  name: string;
  description: string;
  definition_version: number;
  definition_sha256: string;
  enabled: boolean;
}

interface RunSummaryRow {
  id: string;
  test_case_id: string | null;
  test_name_snapshot: string;
  status: RunStatus;
  error_category: string;
  created_at: string;
}

export function ProjectOverviewClient({
  projectId,
  initialIsPublic,
  initialPublicSlug,
  appBaseUrl,
  payload,
  tests,
  recentRuns,
}: {
  projectId: string;
  initialIsPublic: boolean;
  initialPublicSlug: string | null;
  appBaseUrl: string;
  payload: PublicReportPayload;
  tests: TestCaseItem[];
  recentRuns: RunSummaryRow[];
}) {
  const router = useRouter();
  const [isPublic, setIsPublic] = useState(initialIsPublic);
  const [publicSlug, setPublicSlug] = useState(initialPublicSlug);
  const [copied, setCopied] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [watchingRuns, setWatchingRuns] = useState(() =>
    recentRuns.some((r) => r.status === "queued" || r.status === "running"),
  );
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const autoTriggeredRef = useRef(false);

  const shareUrl = publicSlug ? `${appBaseUrl}/report/${publicSlug}` : null;

  async function handleAutoVerify(regenerate = false) {
    setError(null);
    setMessage(null);
    setBusyAction("auto-verify");
    try {
      const endpoint = regenerate
        ? `/api/projects/${projectId}/auto-verify?regenerate=true`
        : `/api/projects/${projectId}/auto-verify`;
      const res = await fetch(endpoint, { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Auto-verification could not start.");
        return;
      }
      setMessage(
        `Running ${data.queuedCount} Playwright verification test(s) now — opening your report automatically when finished...`,
      );
      setWatchingRuns(true);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Auto-verify request failed.");
    } finally {
      setBusyAction(null);
    }
  }

  useEffect(() => {
    if (!watchingRuns) return;
    let active = true;
    const interval = setInterval(async () => {
      try {
        const res = await fetch(`/api/projects/${projectId}`, { cache: "no-store" });
        if (!res.ok || !active) return;
        const data = (await res.json()) as {
          runs?: Array<{ status: string }>;
        };
        const activeCount = (data.runs ?? []).filter(
          (r) => r.status === "queued" || r.status === "running",
        ).length;
        if (activeCount === 0 && (data.runs ?? []).length > 0 && active) {
          clearInterval(interval);
          setWatchingRuns(false);
          router.push(`/projects/${projectId}/report`);
        }
      } catch {
        // Keep polling on transient glitch
      }
    }, 2000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [watchingRuns, projectId, router]);

  useEffect(() => {
    if (autoTriggeredRef.current || typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("auto") === "1" && tests.length === 0 && payload.project.applicationUrl) {
      autoTriggeredRef.current = true;
      window.history.replaceState({}, "", `/projects/${projectId}`);
      void handleAutoVerify();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  async function handleRunTests(testCaseIds?: string[]) {
    setError(null);
    setMessage(null);
    setBusyAction(testCaseIds ? `run-${testCaseIds[0]}` : "run-all");
    try {
      const res = await fetch(`/api/projects/${projectId}/runs`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(testCaseIds ? { testCaseIds } : {}),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to queue run.");
        return;
      }
      setMessage(
        `Queued ${data.queuedCount} test run(s) — opening your Verification Report automatically once complete...`,
      );
      setWatchingRuns(true);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed triggering verification.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSeedDemo() {
    setError(null);
    setMessage(null);
    setBusyAction("seed");
    try {
      const res = await fetch(`/api/projects/${projectId}/seed-demo`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed seeding EventHub demo claims.");
        return;
      }
      setMessage(
        `Added ${data.createdClaims} claim(s) and ${data.createdTests} Playwright JSON test(s) (C1-C6).`,
      );
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleToggleSharing(nextPublic: boolean, rotateSlug = false) {
    setError(null);
    setBusyAction("sharing");
    try {
      const res = await fetch(`/api/projects/${projectId}/sharing`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ isPublicReport: nextPublic, rotateSlug }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed updating share settings.");
        return;
      }
      setIsPublic(data.sharing.is_public_report);
      setPublicSlug(data.sharing.public_slug);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed updating share settings.");
    } finally {
      setBusyAction(null);
    }
  }

  async function copyShareUrl() {
    if (!shareUrl) return;
    await navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const { project, coverage, claims } = payload;
  const uncoveredClaimsCount = claims.filter((c) => c.linkedTests.length === 0).length;

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/dashboard" className="text-xs font-semibold text-blue-600 hover:underline">
            &larr; Dashboard
          </Link>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">{project.name}</h1>
          <p className="mt-1 text-sm text-slate-600">
            {project.description || "No description provided."}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-4 text-xs text-slate-600">
            <a
              href={project.applicationUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-mono text-blue-600 hover:underline"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              {project.applicationUrl}
            </a>
            {project.githubUrl && (
              <a
                href={project.githubUrl}
                target="_blank"
                rel="noreferrer"
                className="text-slate-600 hover:underline"
              >
                {project.githubUrl}
              </a>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {/prooftrail-demo-target|localhost:4000|127\.0\.0\.1:4000/i.test(
            project.applicationUrl,
          ) && (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleSeedDemo}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5 text-amber-500" />
              Seed EventHub Demo (C1-C6)
            </button>
          )}
          <Link
            href={`/projects/${projectId}/claims`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            <ListChecks className="h-3.5 w-3.5" />
            Manage Claims
          </Link>
          <Link
            href={`/projects/${projectId}/tests/new`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            <Plus className="h-3.5 w-3.5" />
            New Test
          </Link>
          {(tests.length === 0 || uncoveredClaimsCount > 0) && project.applicationUrl ? (
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => handleAutoVerify(false)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-stone-900 px-4 py-2 text-xs font-semibold text-amber-50 hover:bg-stone-800 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              {busyAction === "auto-verify"
                ? "Generating & Running All..."
                : uncoveredClaimsCount > 0 && tests.length > 0
                  ? `Auto-Verify All (${uncoveredClaimsCount} Untested)`
                  : "Auto-Verify All Claims"}
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={busyAction !== null || !project.applicationUrl}
                onClick={() => handleAutoVerify(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#dfd5c5] bg-[#fffdf9] px-3 py-2 text-xs font-semibold text-stone-800 hover:bg-amber-50 disabled:opacity-50"
                title="Re-scan live website, regenerate tests from discovered buttons/forms, and run all"
              >
                <Sparkles className="h-3.5 w-3.5 text-amber-600" />
                {busyAction === "auto-verify" ? "Re-Scanning..." : "Re-Scan & Regenerate Tests"}
              </button>
              <button
                type="button"
                disabled={busyAction !== null || tests.length === 0}
                onClick={() => handleRunTests()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-stone-900 px-4 py-2 text-xs font-semibold text-amber-50 hover:bg-stone-800 disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                {busyAction === "run-all" ? "Queueing..." : "Verify All Tests"}
              </button>
            </>
          )}
        </div>
      </div>

      {watchingRuns && (
        <div className="ivory-card flex items-center justify-between gap-4 border-amber-300 bg-amber-50/80 p-4 text-xs text-amber-950">
          <div className="flex items-center gap-3">
            <RefreshCw className="h-4 w-4 animate-spin text-amber-700" />
            <div>
              <div className="font-bold">Playwright verification in progress...</div>
              <div className="text-amber-900/80">
                Testing discovered UI flows in headless Chromium. You will be taken straight to the Verification Report once all checks finish.
              </div>
            </div>
          </div>
        </div>
      )}

      {(tests.length === 0 || uncoveredClaimsCount > 0) && project.applicationUrl && (
        <div className="ivory-card flex flex-wrap items-center justify-between gap-4 p-5">
          <div>
            <h2 className="text-sm font-bold text-stone-900">
              {uncoveredClaimsCount > 0 && tests.length > 0
                ? `${uncoveredClaimsCount} claim(s) still have no tests linked`
                : `Ready to test ${project.applicationUrl}`}
            </h2>
            <p className="mt-0.5 text-xs text-stone-600">
              Generates independent Playwright tests for every untested claim and runs them all — failures are recorded in the report without stopping other checks.
            </p>
          </div>
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => handleAutoVerify(false)}
            className="inline-flex items-center gap-2 rounded-xl bg-stone-900 px-4 py-2 text-xs font-semibold text-amber-50 shadow-sm transition-all hover:bg-stone-800 disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5 text-amber-400" />
            {busyAction === "auto-verify" ? "Generating & Running..." : "1-Click Auto-Verify All"}
          </button>
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
          {error}
        </div>
      )}
      {message && (
        <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
          {message}
        </div>
      )}

      {/* Coverage Strip */}
      <div className="grid gap-3 sm:grid-cols-5">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Total Claims</div>
          <div className="text-2xl font-bold text-slate-900">{coverage.totalClaims}</div>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
          <div className="text-xs text-emerald-700">Verified</div>
          <div className="text-2xl font-bold text-emerald-900">{coverage.verifiedClaims}</div>
        </div>
        <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-4">
          <div className="text-xs text-rose-700">Failed</div>
          <div className="text-2xl font-bold text-rose-900">{coverage.failedClaims}</div>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4">
          <div className="text-xs text-amber-700">Partially Verified</div>
          <div className="text-2xl font-bold text-amber-900">
            {coverage.partiallyVerifiedClaims}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <div className="text-xs text-slate-600">Untested / Inconclusive</div>
          <div className="text-2xl font-bold text-slate-900">
            {coverage.untestedClaims + coverage.inconclusiveClaims}
          </div>
        </div>
      </div>

      {/* Public Report Sharing Control */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Share2 className="h-4 w-4 text-blue-600" />
              Shareable Verification Report
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Evidence stays private by default. Enable public sharing to generate an unguessable
              read-only report URL with time-limited signed artifact links.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/projects/${projectId}/report`}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Preview Report
            </Link>
            <button
              type="button"
              disabled={busyAction === "sharing"}
              onClick={() => handleToggleSharing(!isPublic)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold text-white ${
                isPublic ? "bg-slate-800 hover:bg-slate-900" : "bg-emerald-600 hover:bg-emerald-700"
              }`}
            >
              {isPublic ? "Disable Public Link" : "Enable Public Link"}
            </button>
          </div>
        </div>

        {isPublic && shareUrl && (
          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3">
            <code className="flex-1 truncate text-xs text-emerald-950">{shareUrl}</code>
            <button
              type="button"
              onClick={copyShareUrl}
              className="inline-flex items-center gap-1 rounded bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 border border-emerald-300"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "Copied" : "Copy"}
            </button>
            <button
              type="button"
              onClick={() => handleToggleSharing(true, true)}
              className="inline-flex items-center gap-1 rounded bg-white px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-300"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Rotate Link
            </button>
            <Link
              href={`/report/${publicSlug}`}
              target="_blank"
              className="rounded bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              Open Public Page
            </Link>
          </div>
        )}
      </section>

      <details className="ivory-card p-4">
        <summary className="cursor-pointer text-xs font-semibold text-stone-700 hover:text-stone-950">
          Advanced: Automated GitHub Actions CI/CD (Optional — only if you want auto-runs on git push)
        </summary>
        <div className="mt-4">
          <CiIntegrationPanel
            projectId={projectId}
            appBaseUrl={appBaseUrl}
            defaultTargetUrl={payload.project.applicationUrl}
          />
        </div>
      </details>

      {/* Feature Claims Table */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-900">Feature Claims Ledger</h2>
          <Link
            href={`/projects/${projectId}/claims`}
            className="text-xs font-semibold text-blue-600 hover:underline"
          >
            Add / Edit Claims &rarr;
          </Link>
        </div>

        {claims.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-sm text-slate-600">
            No claims defined yet. Add claims manually or click{" "}
            <strong>Seed EventHub Demo (C1-C6)</strong> above.
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Claim</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Linked Tests</th>
                  <th className="px-4 py-3">Latest Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {claims.map((c) => (
                  <tr key={c.id}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs font-bold">
                          {c.code}
                        </span>
                        <span className="font-semibold text-slate-900">{c.title}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <ClaimStatusBadge status={c.evaluation.status} />
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {c.linkedTests.length === 0 ? (
                        <span className="text-slate-400">None</span>
                      ) : (
                        c.linkedTests.map((lt) => lt.testName).join(", ")
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{c.evaluation.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Structured Tests */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-900">Structured Browser Tests</h2>
          <Link
            href={`/projects/${projectId}/tests/new`}
            className="text-xs font-semibold text-blue-600 hover:underline"
          >
            + Build New Test
          </Link>
        </div>

        {tests.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-sm text-slate-600">
            No structured Playwright tests defined yet.
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {tests.map((tc) => (
              <div
                key={tc.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4"
              >
                <div>
                  <div className="font-semibold text-slate-900">{tc.name}</div>
                  <div className="mt-0.5 text-xs text-slate-500">
                    v{tc.definition_version} &middot;{" "}
                    <span className="font-mono">{tc.definition_sha256.slice(0, 10)}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Link
                    href={`/projects/${projectId}/tests/${tc.id}`}
                    className="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Edit
                  </Link>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => handleRunTests([tc.id])}
                    className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                  >
                    <Play className="h-3 w-3" />
                    Run
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Recent Runs */}
      <section className="space-y-3">
        <h2 className="text-lg font-bold text-slate-900">Execution History</h2>
        {recentRuns.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
            No test runs recorded yet.
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Test</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Classification</th>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-4 py-3 text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentRuns.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3 font-medium text-slate-900">
                      {r.test_name_snapshot}
                    </td>
                    <td className="px-4 py-3">
                      <RunStatusBadge status={r.status} />
                    </td>
                    <td className="px-4 py-3">
                      <ErrorCategoryPill category={r.error_category as never} />
                    </td>
                    <td className="px-4 py-3 text-slate-500">
                      {new Date(r.created_at).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        href={`/projects/${projectId}/runs/${r.id}`}
                        className="font-semibold text-blue-600 hover:underline"
                      >
                        View Run &rarr;
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

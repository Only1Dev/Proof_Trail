import {
  AlertCircle,
  AlertTriangle,
  Clock,
  Download,
  ExternalLink,
  FileCode2,
  Globe2,
  Lightbulb,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Wrench,
} from "lucide-react";
import type {
  ConsoleErrorEntry,
  FailedRequestEntry,
  PublicReportPayload,
} from "@prooftrail/shared";
import { ClaimStatusBadge, ErrorCategoryPill, RunStatusBadge } from "./StatusBadge";

interface DiagnosticFinding {
  severity: "critical" | "warning" | "info";
  title: string;
  detail: string;
  fix: string;
}

function deriveFindingsForRun(run: {
  status?: string;
  errorSummary: string | null;
  errorCategory: string;
  consoleErrors: ConsoleErrorEntry[];
  failedRequests: FailedRequestEntry[];
}): DiagnosticFinding[] {
  const findings: DiagnosticFinding[] = [];
  const errText = (run.errorSummary ?? "").toLowerCase();
  const consoleJoined = run.consoleErrors.map((e) => e.text).join("\n").toLowerCase();

  // 1. Direct route HTTP 404 (classic SPA rewrite issue on Vercel/Netlify)
  if (errText.includes("http 404")) {
    findings.push({
      severity: "critical",
      title: "Direct Route Returned HTTP 404 (SPA Deep-Link / Refresh Bug)",
      detail:
        "This route may work when clicked in-app via client-side routing, but the server returns 404 on a direct visit or browser refresh.",
      fix: 'For React/Vite SPAs on Vercel, add vercel.json at your repo root with: { "rewrites": [{ "source": "/(.*)", "destination": "/index.html" }] }',
    });
  }

  // 2. CORS blocked backend requests
  if (consoleJoined.includes("cors") || consoleJoined.includes("access-control-allow-origin")) {
    findings.push({
      severity: "critical",
      title: "CORS Policy Blocked Cross-Origin API Request",
      detail:
        "The browser blocked one or more API requests because the backend response is missing the Access-Control-Allow-Origin header.",
      fix: "Configure your backend API CORS middleware to explicitly allow your deployed frontend origin (and handle OPTIONS preflight requests).",
    });
  }

  // 3. Backend 5xx API failures
  const server5xx = run.failedRequests.filter((r) => (r.status ?? 0) >= 500);
  if (server5xx.length > 0 || /http 50\d/.test(errText)) {
    const sample = Array.from(new Set(server5xx.map((r) => `${r.method} ${r.url} (${r.status})`))).slice(0, 3);
    findings.push({
      severity: "critical",
      title: `Server Errors Detected (${server5xx.length || 1} HTTP 5xx response${server5xx.length === 1 ? "" : "s"})`,
      detail:
        sample.length > 0
          ? `Failing endpoint(s): ${sample.join(" • ")}`
          : run.errorSummary ?? "Target server returned a 5xx error.",
      fix: "Check backend logs, environment variables, database connectivity, and free-tier cold-start status on your API host (e.g. Render/Railway).",
    });
  }

  // 4. Bot challenge / Cloudflare anti-bot gate (only when the run did not pass and wasn't just an aborted iframe)
  const hasBotChallenge =
    run.status !== "passed" &&
    run.failedRequests.some(
      (r) =>
        /challenges\.cloudflare\.com|hcaptcha|turnstile/i.test(r.url) &&
        r.reason !== "net::ERR_ABORTED",
    );
  if (hasBotChallenge) {
    findings.push({
      severity: "warning",
      title: "Hosting Bot Protection / Challenge Detected (Cloudflare)",
      detail:
        "The target host triggered an automated bot challenge (e.g. Cloudflare Turnstile / challenge-platform) that blocks headless verification browsers.",
      fix: "PROOFTRAIL cannot bypass anti-bot challenges or CAPTCHAs. Run verification against a staging/preview URL without bot gates, or allowlist your CI runner on your hosting provider.",
    });
  }

  // 5. Rate limiting (HTTP 429)
  const has429 =
    errText.includes("429") || run.failedRequests.some((r) => r.status === 429);
  if (has429) {
    findings.push({
      severity: "warning",
      title: "Target Host Rate-Limited Requests (HTTP 429)",
      detail:
        "Automated checks triggered throttling from the target server or hosting provider.",
      fix: "Add short-term caching/CDN rules, relax burst rate limits for read-only GET endpoints, or wait a few seconds before re-running.",
    });
  }

  // 5. Missing assets or API 4xx (excluding 404 already noted on navigation and 429)
  const other4xx = run.failedRequests.filter(
    (r) => (r.status ?? 0) >= 400 && (r.status ?? 0) < 500 && r.status !== 429,
  );
  if (other4xx.length > 0 && !errText.includes("http 404")) {
    const sample = Array.from(new Set(other4xx.map((r) => `${r.method} ${r.url} (${r.status})`))).slice(0, 3);
    findings.push({
      severity: "warning",
      title: `Client / Resource 4xx Errors (${other4xx.length})`,
      detail: `Failed request(s): ${sample.join(" • ")}`,
      fix: "Verify API route paths, auth tokens, and static asset URLs in production builds.",
    });
  }

  // 6. Assertion / selector mismatch
  if (run.errorCategory === "assertion_failed" || run.errorCategory === "element_not_found") {
    findings.push({
      severity: "info",
      title: "UI Expectation Did Not Match Live Page",
      detail: run.errorSummary ?? "Expected element or text was not visible within the timeout.",
      fix: "Verify whether copy/labels changed, the element renders lazily after an API call, or it requires clicking a tab/modal first. Add semantic ARIA labels or data-testid attributes for stable tests.",
    });
  }

  return findings;
}

export function VerificationReportView({
  report,
  isPublicView,
}: {
  report: PublicReportPayload;
  isPublicView: boolean;
}) {
  const { project, coverage, claims, recentVerificationRuns, limitationsNotice } = report;

  // Aggregate developer diagnostics across UNIQUE latest runs (avoid double-counting multi-claim tests)
  let totalConsoleErrors = 0;
  let totalFailedRequests = 0;
  let totalDurationMs = 0;
  let executedTestsCount = 0;
  const seenRunIds = new Set<string>();
  const globalFindingsMap = new Map<string, DiagnosticFinding>();

  for (const claim of claims) {
    // Surface direct-route HTTP 404 (SPA deep-link/refresh bug) detected during discovery
    // even when in-app link-click navigation passed.
    if (claim.description && /returned http 404/i.test(claim.description)) {
      const existing404 = globalFindingsMap.get(
        "Direct Route Returned HTTP 404 (SPA Deep-Link / Refresh Bug)",
      );
      if (!existing404) {
        globalFindingsMap.set(
          "Direct Route Returned HTTP 404 (SPA Deep-Link / Refresh Bug)",
          {
            severity: "warning",
            title: "Direct Route Returned HTTP 404 (SPA Deep-Link / Refresh Bug)",
            detail: `${claim.code}: ${claim.description}`,
            fix: 'For React/Vite SPAs on Vercel, add vercel.json at your repo root with: { "rewrites": [{ "source": "/(.*)", "destination": "/index.html" }] }',
          },
        );
      }
    }
    for (const lt of claim.linkedTests) {
      const lr = lt.latestRun;
      if (!lr || seenRunIds.has(lr.runId)) continue;
      seenRunIds.add(lr.runId);
      executedTestsCount += 1;
      totalConsoleErrors += lr.consoleErrors.length;
      totalFailedRequests += lr.failedRequests.length;
      totalDurationMs += lr.stepResults.reduce((sum, s) => sum + (s.durationMs || 0), 0);
      for (const f of deriveFindingsForRun(lr)) {
        if (!globalFindingsMap.has(f.title)) {
          globalFindingsMap.set(f.title, f);
        }
      }
    }
  }
  const globalFindings = Array.from(globalFindingsMap.values());

  return (
    <div className="space-y-8">
      {/* Report Header */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700">
              <ShieldCheck className="h-3.5 w-3.5 text-blue-600" />
              {isPublicView ? "Public Verification Report" : "Verification Report Preview"}
            </div>
            <h1 className="mt-3 text-2xl font-bold text-slate-900 sm:text-3xl">
              {project.name}
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              {project.description || "Claim-to-evidence verification ledger."}
            </p>
            <div className="mt-3 flex flex-wrap gap-4 text-xs text-slate-600">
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
                  className="inline-flex items-center gap-1 text-slate-700 hover:underline"
                >
                  <FileCode2 className="h-3.5 w-3.5" />
                  {project.githubUrl}
                </a>
              )}
              <span>Generated: {new Date(report.generatedAt).toLocaleString()}</span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 px-5 py-4 text-right">
            <div className="text-xs font-medium text-slate-500">Verified Claims</div>
            <div className="mt-1 text-3xl font-bold text-slate-900">
              {coverage.verifiedClaims}/{coverage.totalClaims}
            </div>
            <div className="text-xs text-slate-600">
              {coverage.verifiedPercentage}% of declared claims verified
            </div>
          </div>
        </div>

        <div className="mt-6 grid gap-3 border-t border-slate-100 pt-5 sm:grid-cols-5">
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3">
            <div className="text-xs text-emerald-700">Verified</div>
            <div className="text-xl font-bold text-emerald-900">{coverage.verifiedClaims}</div>
          </div>
          <div className="rounded-lg border border-rose-200 bg-rose-50 p-3">
            <div className="text-xs text-rose-700">Failed</div>
            <div className="text-xl font-bold text-rose-900">{coverage.failedClaims}</div>
          </div>
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
            <div className="text-xs text-amber-700">Partially Verified</div>
            <div className="text-xl font-bold text-amber-900">
              {coverage.partiallyVerifiedClaims}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-100 p-3">
            <div className="text-xs text-slate-600">Untested</div>
            <div className="text-xl font-bold text-slate-900">{coverage.untestedClaims}</div>
          </div>
          <div className="rounded-lg border border-violet-200 bg-violet-50 p-3">
            <div className="text-xs text-violet-700">Inconclusive</div>
            <div className="text-xl font-bold text-violet-900">
              {coverage.inconclusiveClaims}
            </div>
          </div>
        </div>

        {/* Runtime Health Strip */}
        {executedTestsCount > 0 && (
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
              <Terminal
                className={`h-4 w-4 shrink-0 ${totalConsoleErrors > 0 ? "text-rose-600" : "text-emerald-600"}`}
              />
              <div className="text-xs">
                <div className="font-semibold text-slate-900">
                  {totalConsoleErrors} Console Error{totalConsoleErrors === 1 ? "" : "s"}
                </div>
                <div className="text-slate-500">Captured in browser runtime</div>
              </div>
            </div>
            <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
              <Globe2
                className={`h-4 w-4 shrink-0 ${totalFailedRequests > 0 ? "text-rose-600" : "text-emerald-600"}`}
              />
              <div className="text-xs">
                <div className="font-semibold text-slate-900">
                  {totalFailedRequests} Failed Network Request{totalFailedRequests === 1 ? "" : "s"}
                </div>
                <div className="text-slate-500">HTTP 4xx/5xx &amp; CORS errors</div>
              </div>
            </div>
            <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
              <Clock className="h-4 w-4 shrink-0 text-slate-600" />
              <div className="text-xs">
                <div className="font-semibold text-slate-900">
                  {(totalDurationMs / 1000).toFixed(2)}s Total Step Time
                </div>
                <div className="text-slate-500">
                  Across {executedTestsCount} executed test{executedTestsCount === 1 ? "" : "s"}
                </div>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Developer Diagnostics & Actionable Fixes */}
      {globalFindings.length > 0 && (
        <section className="rounded-2xl border border-amber-200 bg-amber-50/70 p-6 shadow-sm">
          <div className="flex items-center gap-2 text-amber-900">
            <Wrench className="h-5 w-5" />
            <h2 className="text-base font-bold">
              Developer Diagnostics &amp; Recommended Fixes ({globalFindings.length})
            </h2>
          </div>
          <p className="mt-1 text-xs text-amber-800">
            Actionable engineering notes derived directly from observed HTTP statuses, console
            logs, and failed assertions in this report.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {globalFindings.map((finding, idx) => (
              <div
                key={idx}
                className="rounded-xl border border-amber-200/80 bg-white p-4 shadow-sm"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      finding.severity === "critical"
                        ? "text-rose-600"
                        : finding.severity === "warning"
                          ? "text-amber-600"
                          : "text-blue-600"
                    }`}
                  />
                  <div className="min-w-0 space-y-1.5 text-xs">
                    <div className="font-bold text-slate-900">{finding.title}</div>
                    <p className="break-words text-slate-600">{finding.detail}</p>
                    <div className="flex items-start gap-1.5 rounded-lg bg-slate-50 p-2 text-slate-700">
                      <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                      <span className="break-words">
                        <strong>Suggested fix:</strong> {finding.fix}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Claim-by-Claim Verification Matrix */}
      <section className="space-y-4">
        <h2 className="text-lg font-bold text-slate-900">Claim-by-Claim Evidence</h2>
        {claims.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
            No feature claims have been declared for this project yet.
          </div>
        ) : (
          claims.map((claim) => (
            <article
              key={claim.id}
              className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs font-bold text-slate-800">
                      {claim.code}
                    </span>
                    <h3 className="text-base font-bold text-slate-900">{claim.title}</h3>
                    <span className="rounded border border-slate-200 px-1.5 py-0.5 text-[11px] uppercase text-slate-500">
                      {claim.priority}
                    </span>
                  </div>
                  {claim.description && (
                    <p className="mt-1.5 text-sm text-slate-600">{claim.description}</p>
                  )}
                  <p className="mt-1 text-xs text-slate-500">
                    <strong>Expected behaviour:</strong> {claim.expectedBehaviour}
                  </p>
                </div>
                <ClaimStatusBadge status={claim.evaluation.status} />
              </div>

              <div className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700">
                <strong>Policy Evaluation:</strong> {claim.evaluation.reason}
              </div>

              {/* Linked Tests & Evidence */}
              {claim.linkedTests.length > 0 && (
                <div className="mt-4 space-y-4 border-t border-slate-100 pt-4">
                  {claim.linkedTests.map((lt) => (
                    <div
                      key={lt.testCaseId}
                      className="rounded-lg border border-slate-200 p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-slate-900">
                            {lt.testName}
                          </span>
                          {!lt.requiredForVerification && (
                            <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                              Optional
                            </span>
                          )}
                        </div>
                        {lt.latestRun ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <RunStatusBadge status={lt.latestRun.status} />
                            <ErrorCategoryPill category={lt.latestRun.errorCategory} />
                          </div>
                        ) : (
                          <span className="text-xs text-slate-500">Never executed</span>
                        )}
                      </div>

                      {lt.latestRun && (
                        <div className="mt-3 space-y-3">
                          <div className="flex flex-wrap gap-3 font-mono text-[11px] text-slate-500">
                            <span>Run: {lt.latestRun.runId.slice(0, 8)}</span>
                            <span>Def v{lt.latestRun.definitionVersion}</span>
                            <span>SHA-256: {lt.latestRun.definitionSha256.slice(0, 12)}...</span>
                            {lt.latestRun.completedAt && (
                              <span>
                                Completed: {new Date(lt.latestRun.completedAt).toLocaleString()}
                              </span>
                            )}
                          </div>

                          {lt.latestRun.errorSummary && (
                            <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900">
                              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                              <div>
                                <div className="font-semibold">Failure Detail</div>
                                <div className="mt-0.5 break-words">{lt.latestRun.errorSummary}</div>
                              </div>
                            </div>
                          )}

                          {/* Step Breakdown */}
                          {lt.latestRun.stepResults.length > 0 && (
                            <div className="overflow-x-auto rounded-lg border border-slate-200">
                              <table className="w-full text-left text-xs">
                                <thead className="bg-slate-50 text-[11px] uppercase text-slate-500">
                                  <tr>
                                    <th className="px-3 py-2">#</th>
                                    <th className="px-3 py-2">Action</th>
                                    <th className="px-3 py-2">Expected</th>
                                    <th className="px-3 py-2">Observed</th>
                                    <th className="px-3 py-2 text-right">Time</th>
                                    <th className="px-3 py-2">Status</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                  {lt.latestRun.stepResults.map((step) => (
                                    <tr key={step.stepIndex}>
                                      <td className="px-3 py-2 font-mono">{step.stepIndex + 1}</td>
                                      <td className="px-3 py-2 font-mono font-semibold">
                                        {step.action}
                                      </td>
                                      <td className="px-3 py-2 text-slate-700">
                                        {step.expectedResult}
                                      </td>
                                      <td className="px-3 py-2 text-slate-700">
                                        {step.actualResult}
                                      </td>
                                      <td className="px-3 py-2 text-right font-mono text-[11px] text-slate-500">
                                        {step.durationMs}ms
                                      </td>
                                      <td className="px-3 py-2">
                                        <span
                                          className={`font-semibold ${
                                            step.status === "passed"
                                              ? "text-emerald-700"
                                              : step.status === "failed"
                                                ? "text-rose-700"
                                                : "text-slate-400"
                                          }`}
                                        >
                                          {step.status}
                                        </span>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}

                          {/* Per-Test Console Errors & Failed Network Requests */}
                          {(lt.latestRun.consoleErrors.length > 0 ||
                            lt.latestRun.failedRequests.length > 0) && (
                            <div className="grid gap-3 sm:grid-cols-2">
                              {lt.latestRun.consoleErrors.length > 0 && (
                                <div className="rounded-lg border border-rose-200 bg-rose-50/70 p-3">
                                  <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-900">
                                    <Terminal className="h-3.5 w-3.5" />
                                    Console Errors ({lt.latestRun.consoleErrors.length})
                                  </div>
                                  <ul className="mt-2 max-h-40 space-y-1.5 overflow-y-auto font-mono text-[11px] text-rose-800">
                                    {lt.latestRun.consoleErrors.slice(0, 10).map((ce, idx) => (
                                      <li
                                        key={idx}
                                        className="break-words rounded bg-white/80 px-2 py-1"
                                      >
                                        {ce.text}
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              )}
                              {lt.latestRun.failedRequests.length > 0 && (
                                <div className="rounded-lg border border-rose-200 bg-rose-50/70 p-3">
                                  <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-900">
                                    <Globe2 className="h-3.5 w-3.5" />
                                    Failed Network Requests ({lt.latestRun.failedRequests.length})
                                  </div>
                                  <ul className="mt-2 max-h-40 space-y-1.5 overflow-y-auto font-mono text-[11px] text-rose-800">
                                    {lt.latestRun.failedRequests.slice(0, 10).map((fr, idx) => (
                                      <li
                                        key={idx}
                                        className="break-all rounded bg-white/80 px-2 py-1"
                                      >
                                        <span className="font-bold">{fr.method}</span> {fr.url}{" "}
                                        <span className="font-bold text-rose-950">
                                          → {fr.status ? `HTTP ${fr.status}` : fr.reason || "FAILED"}
                                        </span>
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              )}
                            </div>
                          )}

                          {/* Per-Test Actionable Fix Note */}
                          {deriveFindingsForRun(lt.latestRun).map((f, fIdx) => (
                            <div
                              key={fIdx}
                              className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-950"
                            >
                              <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                              <div className="break-words">
                                <strong>How to fix ({f.title}):</strong> {f.fix}
                              </div>
                            </div>
                          ))}

                          {/* Evidence Gallery (Screenshots + Traces) */}
                          {lt.latestRun.evidence.length > 0 && (
                            <div className="space-y-2">
                              <div className="text-xs font-semibold text-slate-700">
                                Captured Evidence
                              </div>
                              <div className="grid gap-3 sm:grid-cols-2">
                                {lt.latestRun.evidence
                                  .filter((e) => e.evidenceType === "screenshot")
                                  .map((img) => (
                                    <div
                                      key={img.id}
                                      className="overflow-hidden rounded-lg border border-slate-200 bg-slate-50"
                                    >
                                      {img.signedUrl ? (
                                        // eslint-disable-next-line @next/next/no-img-element
                                        <img
                                          src={img.signedUrl}
                                          alt={img.fileName}
                                          className="max-h-64 w-full border-b border-slate-200 object-contain bg-white"
                                        />
                                      ) : (
                                        <div className="p-4 text-xs text-slate-500">
                                          Screenshot stored privately (signed URL unavailable).
                                        </div>
                                      )}
                                      <div className="p-2.5 text-[11px] text-slate-600">
                                        <div className="font-semibold text-slate-800">
                                          {img.fileName}
                                        </div>
                                        <div className="font-mono">
                                          SHA-256: {img.sha256.slice(0, 16)}...
                                        </div>
                                      </div>
                                    </div>
                                  ))}
                              </div>

                              <div className="flex flex-wrap gap-2">
                                {lt.latestRun.evidence
                                  .filter((e) => e.evidenceType === "trace")
                                  .map((tr) =>
                                    tr.signedUrl ? (
                                      <a
                                        key={tr.id}
                                        href={tr.signedUrl}
                                        download={tr.fileName}
                                        className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                                      >
                                        <Download className="h-3.5 w-3.5" />
                                        Download Playwright trace.zip (SHA-256{" "}
                                        {tr.sha256.slice(0, 8)}...)
                                      </a>
                                    ) : null,
                                  )}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </article>
          ))
        )}
      </section>

      {/* Recent Execution History */}
      {recentVerificationRuns.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-bold text-slate-900">Execution History</h2>
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Run ID</th>
                  <th className="px-4 py-3">Source / Commit</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Passed</th>
                  <th className="px-4 py-3">Failed</th>
                  <th className="px-4 py-3">Inconclusive</th>
                  <th className="px-4 py-3">Started</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentVerificationRuns.map((vr) => (
                  <tr key={vr.id}>
                    <td className="px-4 py-3 font-mono">{vr.id.slice(0, 8)}</td>
                    <td className="px-4 py-3 text-slate-600">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-700">
                        {vr.triggerSource === "github_actions" ? "CI" : "Manual"}
                      </span>
                      {vr.gitSha && (
                        <span className="ml-1.5 font-mono text-[11px] text-slate-700">
                          {vr.gitSha.slice(0, 7)}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <RunStatusBadge status={vr.status} />
                    </td>
                    <td className="px-4 py-3 font-semibold text-emerald-700">{vr.passedCount}</td>
                    <td className="px-4 py-3 font-semibold text-rose-700">{vr.failedCount}</td>
                    <td className="px-4 py-3 font-semibold text-violet-700">
                      {vr.inconclusiveCount}
                    </td>
                    <td className="px-4 py-3 text-slate-500">
                      {new Date(vr.startedAt).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Honest Verification Limitations */}
      <section className="rounded-xl border border-slate-200 bg-slate-900 p-5 text-slate-100">
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
          <div className="text-xs leading-relaxed">
            <div className="font-semibold text-white">Limitations of Verification</div>
            <p className="mt-1 text-slate-300">{limitationsNotice}</p>
          </div>
        </div>
      </section>
    </div>
  );
}

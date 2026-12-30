import {
  AlertCircle,
  Download,
  ExternalLink,
  FileCode2,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import type { PublicReportPayload } from "@prooftrail/shared";
import { ClaimStatusBadge, ErrorCategoryPill, RunStatusBadge } from "./StatusBadge";

export function VerificationReportView({
  report,
  isPublicView,
}: {
  report: PublicReportPayload;
  isPublicView: boolean;
}) {
  const { project, coverage, claims, recentVerificationRuns, limitationsNotice } = report;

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
      </section>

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

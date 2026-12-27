"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertCircle, Download, ExternalLink, RefreshCw } from "lucide-react";
import type {
  ConsoleErrorEntry,
  ErrorCategory,
  EvidenceView,
  FailedRequestEntry,
  RunStatus,
} from "@prooftrail/shared";
import { ErrorCategoryPill, RunStatusBadge } from "./StatusBadge";

interface RunDataPayload {
  run: {
    id: string;
    project_id: string;
    test_name_snapshot: string;
    target_url_snapshot: string;
    status: RunStatus;
    error_category: ErrorCategory;
    error_summary: string | null;
    definition_version: number;
    definition_sha256: string;
    started_at: string | null;
    completed_at: string | null;
    console_errors_json: ConsoleErrorEntry[];
    failed_requests_json: FailedRequestEntry[];
    created_at: string;
  };
  steps: Array<{
    id: string;
    step_index: number;
    action: string;
    status: "passed" | "failed" | "skipped";
    duration_ms: number;
    expected_result: string;
    actual_result: string;
    error_message: string | null;
  }>;
  evidence: EvidenceView[];
  claimLinks: Array<{
    claim_id: string | null;
    claim_code_snapshot: string;
    claim_title_snapshot: string;
  }>;
}

export function ExecutionMonitorClient({
  runId,
  projectId,
  initialData,
}: {
  runId: string;
  projectId: string;
  initialData: RunDataPayload;
}) {
  const [data, setData] = useState<RunDataPayload>(initialData);

  const isActive = data.run.status === "queued" || data.run.status === "running";

  useEffect(() => {
    if (!isActive) return;

    const timer = setInterval(async () => {
      try {
        const res = await fetch(`/api/runs/${runId}`, { cache: "no-store" });
        if (res.ok) {
          const next = (await res.json()) as RunDataPayload;
          setData(next);
        }
      } catch {
        // Ignore transient network poll error
      }
    }, 2000);

    return () => clearInterval(timer);
  }, [isActive, runId]);

  const { run, steps, evidence, claimLinks } = data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            href={`/projects/${projectId}`}
            className="text-xs font-semibold text-blue-600 hover:underline"
          >
            &larr; Back to Project
          </Link>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">{run.test_name_snapshot}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-3 font-mono text-xs text-slate-500">
            <span>Run {run.id}</span>
            <span>Target: {run.target_url_snapshot}</span>
            <span>Def v{run.definition_version}</span>
            <span>SHA-256: {run.definition_sha256.slice(0, 12)}...</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <RunStatusBadge status={run.status} />
          <ErrorCategoryPill category={run.error_category} />
        </div>
      </div>

      {isActive && (
        <div className="flex items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 p-4 text-xs font-medium text-sky-900">
          <RefreshCw className="h-4 w-4 animate-spin" />
          <span>
            Waiting for Playwright worker (polling every 2s). Ensure{" "}
            <code>apps/worker</code> is running if this stays queued.
          </span>
        </div>
      )}

      {claimLinks.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-semibold text-slate-700">
            Claims Evaluated in This Run Snapshot
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {claimLinks.map((cl, i) => (
              <span
                key={i}
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs"
              >
                <span className="font-mono font-bold">{cl.claim_code_snapshot}</span>
                <span>{cl.claim_title_snapshot}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {run.error_summary && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <div className="font-semibold">Error Summary</div>
            <p className="mt-1 text-xs break-words">{run.error_summary}</p>
          </div>
        </div>
      )}

      {/* Step Results */}
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-base font-bold text-slate-900">Step-by-Step Execution</h2>
        {steps.length === 0 ? (
          <p className="mt-3 text-xs text-slate-500">
            {isActive ? "Steps will appear once execution finishes..." : "No step rows recorded."}
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">#</th>
                  <th className="px-3 py-2">Action</th>
                  <th className="px-3 py-2">Expected</th>
                  <th className="px-3 py-2">Actual</th>
                  <th className="px-3 py-2">Duration</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {steps.map((s) => (
                  <tr key={s.id}>
                    <td className="px-3 py-2 font-mono">{s.step_index + 1}</td>
                    <td className="px-3 py-2 font-mono font-semibold">{s.action}</td>
                    <td className="px-3 py-2 text-slate-700">{s.expected_result}</td>
                    <td className="px-3 py-2 text-slate-700">{s.actual_result}</td>
                    <td className="px-3 py-2 font-mono">{s.duration_ms}ms</td>
                    <td className="px-3 py-2 font-semibold">
                      <span
                        className={
                          s.status === "passed"
                            ? "text-emerald-700"
                            : s.status === "failed"
                              ? "text-rose-700"
                              : "text-slate-400"
                        }
                      >
                        {s.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Screenshots & Trace */}
      {evidence.length > 0 && (
        <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-base font-bold text-slate-900">Evidence Artifacts</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {evidence
              .filter((e) => e.evidenceType === "screenshot")
              .map((img) => (
                <div key={img.id} className="overflow-hidden rounded-lg border border-slate-200">
                  {img.signedUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={img.signedUrl}
                      alt={img.fileName}
                      className="max-h-72 w-full bg-white object-contain"
                    />
                  ) : (
                    <div className="p-4 text-xs text-slate-500">Signed URL unavailable</div>
                  )}
                  <div className="border-t border-slate-200 bg-slate-50 p-3 text-xs">
                    <div className="font-semibold text-slate-900">{img.fileName}</div>
                    <div className="mt-0.5 font-mono text-[11px] text-slate-600">
                      SHA-256: {img.sha256}
                    </div>
                  </div>
                </div>
              ))}
          </div>

          <div className="flex flex-wrap gap-3 pt-2">
            {evidence
              .filter((e) => e.evidenceType === "trace")
              .map((tr) =>
                tr.signedUrl ? (
                  <div key={tr.id} className="flex flex-wrap items-center gap-2">
                    <a
                      href={tr.signedUrl}
                      download={tr.fileName}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download trace.zip ({Math.round(tr.sizeBytes / 1024)} KB)
                    </a>
                    <a
                      href="https://trace.playwright.dev"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Open trace.playwright.dev
                    </a>
                  </div>
                ) : null,
              )}
          </div>
        </section>
      )}

      {/* Telemetry Logs */}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-bold text-slate-900">
            Console Errors ({run.console_errors_json?.length ?? 0})
          </h3>
          {run.console_errors_json?.length ? (
            <ul className="mt-2 space-y-1.5 font-mono text-[11px] text-rose-800">
              {run.console_errors_json.map((c, i) => (
                <li key={i} className="rounded bg-rose-50 p-2 break-words">
                  {c.text}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-xs text-slate-500">No console errors captured.</p>
          )}
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-bold text-slate-900">
            Failed Network Requests ({run.failed_requests_json?.length ?? 0})
          </h3>
          {run.failed_requests_json?.length ? (
            <ul className="mt-2 space-y-1.5 font-mono text-[11px] text-rose-800">
              {run.failed_requests_json.map((r, i) => (
                <li key={i} className="rounded bg-rose-50 p-2 break-words">
                  {r.method} {r.url} &rarr; {r.reason}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-xs text-slate-500">No failed HTTP requests captured.</p>
          )}
        </div>
      </div>
    </div>
  );
}

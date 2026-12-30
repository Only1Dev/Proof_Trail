"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import {
  ExternalLink,
  FolderGit2,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import type { CoverageSummary, RunStatus } from "@prooftrail/shared";
import { RunStatusBadge } from "./StatusBadge";

export interface DashboardProjectItem {
  id: string;
  name: string;
  description: string;
  application_url: string;
  github_url: string | null;
  is_public_report: boolean;
  public_slug: string | null;
  coverage: CoverageSummary | null;
}

export interface DashboardRecentRun {
  id: string;
  project_id: string;
  projectName: string;
  test_name_snapshot: string;
  status: RunStatus;
  created_at: string;
}

export interface DashboardDeletedProjectItem {
  id: string;
  name: string;
  application_url: string;
  deleted_at: string;
  daysRemaining: number;
}

export function DashboardClient({
  projects,
  deletedProjects,
  recentRuns,
  totals,
}: {
  projects: DashboardProjectItem[];
  deletedProjects: DashboardDeletedProjectItem[];
  recentRuns: DashboardRecentRun[];
  totals: CoverageSummary;
}) {
  const router = useRouter();
  const [showForm, setShowForm] = useState(projects.length === 0);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [applicationUrl, setApplicationUrl] = useState("");
  const [githubUrl, setGithubUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [busyProjectId, setBusyProjectId] = useState<string | null>(null);
  const submittingRef = useRef(false);

  async function handleCreateProject(e: React.FormEvent) {
    e.preventDefault();
    if (submittingRef.current) return;
    setError(null);
    setNotice(null);
    if (!applicationUrl.trim() && !githubUrl.trim()) {
      setError("Provide at least a Deployed Application URL or a GitHub Repository URL (or both).");
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, description, applicationUrl, githubUrl }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to create project.");
        return;
      }
      const autoFlag = data.project.application_url ? "?auto=1" : "";
      router.push(`/projects/${data.project.id}${autoFlag}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed.");
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  async function handleMoveToTrash(projectId: string, projectName: string) {
    setError(null);
    setNotice(null);
    setBusyProjectId(projectId);
    try {
      const res = await fetch(`/api/projects/${projectId}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Could not delete project.");
        return;
      }
      setNotice(`Moved "${projectName}" to Recently Deleted (kept for 30 days).`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed.");
    } finally {
      setBusyProjectId(null);
    }
  }

  async function handleRestoreProject(projectId: string, projectName: string) {
    setError(null);
    setNotice(null);
    setBusyProjectId(projectId);
    try {
      const res = await fetch(`/api/projects/${projectId}/restore`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Could not restore project.");
        return;
      }
      setNotice(`Restored "${projectName}" to Your Projects.`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Restore failed.");
    } finally {
      setBusyProjectId(null);
    }
  }

  async function handlePermanentDelete(projectId: string, projectName: string) {
    setError(null);
    setNotice(null);
    setBusyProjectId(projectId);
    try {
      const res = await fetch(`/api/projects/${projectId}?permanent=true`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Could not permanently delete project.");
        return;
      }
      setNotice(`Permanently deleted "${projectName}".`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Permanent delete failed.");
    } finally {
      setBusyProjectId(null);
    }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-stone-900">Verification Dashboard</h1>
          <p className="mt-1 text-sm text-stone-600">
            Connect a live deployed URL and GitHub repository to track claims, Playwright runs, and shareable evidence.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm((s) => !s)}
          className="inline-flex items-center gap-2 rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-amber-50 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:bg-stone-800 hover:shadow"
        >
          <Plus className="h-4 w-4" />
          New Project
        </button>
      </div>

      {/* Global Coverage Cards */}
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <div className="ivory-card p-4">
          <div className="text-xs font-medium text-stone-500">Projects</div>
          <div className="mt-1 text-2xl font-bold text-stone-900">{projects.length}</div>
        </div>
        <div className="ivory-card p-4">
          <div className="text-xs font-medium text-stone-500">Total Claims</div>
          <div className="mt-1 text-2xl font-bold text-stone-900">{totals.totalClaims}</div>
        </div>
        <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/70 p-4 backdrop-blur-sm">
          <div className="text-xs font-medium text-emerald-800">Verified</div>
          <div className="mt-1 text-2xl font-bold text-emerald-950">{totals.verifiedClaims}</div>
        </div>
        <div className="rounded-2xl border border-rose-200/80 bg-rose-50/70 p-4 backdrop-blur-sm">
          <div className="text-xs font-medium text-rose-800">Failed</div>
          <div className="mt-1 text-2xl font-bold text-rose-950">{totals.failedClaims}</div>
        </div>
        <div className="ivory-card p-4">
          <div className="text-xs font-medium text-stone-600">Untested</div>
          <div className="mt-1 text-2xl font-bold text-stone-900">{totals.untestedClaims}</div>
        </div>
        <div className="rounded-2xl border border-amber-300/80 bg-amber-50/80 p-4 backdrop-blur-sm">
          <div className="text-xs font-medium text-amber-900">Claim Coverage</div>
          <div className="mt-1 text-2xl font-bold text-amber-950">{totals.verifiedPercentage}%</div>
        </div>
      </div>

      {showForm && (
        <form
          onSubmit={handleCreateProject}
          className="ivory-card animate-fade-up p-6"
        >
          <h2 className="text-lg font-semibold text-stone-900">Create Verification Project</h2>
          <p className="mt-1 text-xs text-stone-600">
            Enter your <strong>Deployed App URL</strong>, your <strong>GitHub Repository URL</strong>, or <strong>both</strong>. When GitHub is linked, PROOFTRAIL automatically imports claims from your README, pins your commit SHA, and detects live URLs when available.
          </p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-sm font-medium text-stone-700">Project Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="JIIT EventHub"
                className="mt-1 w-full rounded-lg border border-[#dfd5c5] bg-[#faf7f2] px-3 py-2 text-sm focus:border-amber-700 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-700">
                Deployed Application URL
              </label>
              <input
                type="url"
                value={applicationUrl}
                onChange={(e) => setApplicationUrl(e.target.value)}
                placeholder="https://your-app.vercel.app (or leave blank if using GitHub)"
                className="mt-1 w-full rounded-lg border border-[#dfd5c5] bg-[#faf7f2] px-3 py-2 text-sm focus:border-amber-700 focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-sm font-medium text-stone-700">
                GitHub Repository URL
              </label>
              <input
                type="url"
                value={githubUrl}
                onChange={(e) => setGithubUrl(e.target.value)}
                placeholder="https://github.com/owner/repo (or leave blank if using Deployed URL)"
                className="mt-1 w-full rounded-lg border border-[#dfd5c5] bg-[#faf7f2] px-3 py-2 text-sm focus:border-amber-700 focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-sm font-medium text-stone-700">
                Description (auto-filled from GitHub if left blank)
              </label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Campus event management app with registration and export flows"
                className="mt-1 w-full rounded-lg border border-[#dfd5c5] bg-[#faf7f2] px-3 py-2 text-sm focus:border-amber-700 focus:outline-none"
              />
            </div>
          </div>

          {error && (
            <div role="alert" className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
              {error}
            </div>
          )}

          <div className="mt-4 flex gap-3">
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-amber-50 transition-all hover:bg-stone-800 disabled:opacity-60"
            >
              {submitting ? "Connecting Repo & Scanning..." : "Create & Auto-Setup Project"}
            </button>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-xl border border-[#dfd5c5] px-4 py-2 text-sm font-medium text-stone-700 hover:bg-amber-50"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Projects Grid */}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-stone-900">Your Projects</h2>
        {notice && (
          <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900">
            {notice}
          </div>
        )}
        {error && !showForm && (
          <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800">
            {error}
          </div>
        )}
        {projects.length === 0 ? (
          <div className="ivory-card border-dashed p-8 text-center text-sm text-stone-600">
            No projects yet. Create one above to start mapping feature claims to Playwright evidence.
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {projects.map((proj) => (
              <div
                key={proj.id}
                className="ivory-card-hover flex flex-col justify-between p-5"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <Link
                      href={`/projects/${proj.id}`}
                      className="text-lg font-semibold text-slate-900 hover:text-blue-600"
                    >
                      {proj.name}
                    </Link>
                    {proj.is_public_report && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
                        <ShieldCheck className="h-3.5 w-3.5" />
                        Public Report On
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-sm text-slate-600">
                    {proj.description || "No description provided."}
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-stone-500">
                    {proj.application_url ? (
                      <span className="inline-flex items-center gap-1 font-mono">
                        <ExternalLink className="h-3.5 w-3.5" />
                        {proj.application_url}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 italic text-stone-500">
                        <ExternalLink className="h-3.5 w-3.5" />
                        Repo / CI target (no live URL yet)
                      </span>
                    )}
                    {proj.github_url && (
                      <span className="inline-flex items-center gap-1">
                        <FolderGit2 className="h-3.5 w-3.5" />
                        GitHub linked
                      </span>
                    )}
                  </div>
                </div>

                {proj.coverage && (
                  <div className="mt-4 border-t border-slate-100 pt-3">
                    <div className="flex items-center justify-between text-xs text-slate-600">
                      <span>
                        {proj.coverage.verifiedClaims}/{proj.coverage.totalClaims} claims verified
                      </span>
                      <span className="font-semibold">{proj.coverage.verifiedPercentage}%</span>
                    </div>
                    <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full bg-emerald-500"
                        style={{ width: `${proj.coverage.verifiedPercentage}%` }}
                      />
                    </div>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap gap-2">
                        <Link
                          href={`/projects/${proj.id}`}
                          className="rounded-lg bg-stone-900 px-3 py-1.5 font-semibold text-amber-50 hover:bg-stone-800"
                        >
                          Open Project
                        </Link>
                        <Link
                          href={`/projects/${proj.id}/report`}
                          className="rounded-lg border border-[#dfd5c5] px-3 py-1.5 font-medium text-stone-700 hover:bg-amber-50"
                        >
                          Preview Report
                        </Link>
                      </div>
                      <button
                        type="button"
                        disabled={busyProjectId === proj.id}
                        onClick={() => handleMoveToTrash(proj.id, proj.name)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50/70 px-2.5 py-1.5 font-medium text-rose-700 transition-colors hover:bg-rose-100 disabled:opacity-50"
                        title="Move to Recently Deleted (kept for 30 days)"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Recently Deleted (30-Day Retention) */}
      {deletedProjects.length > 0 && (
        <section className="ivory-card p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-sm font-bold text-stone-900">
              <Trash2 className="h-4 w-4 text-stone-500" />
              Recently Deleted ({deletedProjects.length})
            </h2>
            <span className="text-xs text-stone-500">
              Kept for 30 days before automatic permanent removal
            </span>
          </div>
          <div className="divide-y divide-[#ece4d7] rounded-xl border border-[#e7dfd1] bg-[#faf7f2]/70">
            {deletedProjects.map((dp) => (
              <div
                key={dp.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
              >
                <div>
                  <span className="font-semibold text-stone-900">{dp.name}</span>
                  {dp.application_url && (
                    <span className="ml-2 font-mono text-stone-500">{dp.application_url}</span>
                  )}
                  <span className="ml-2 rounded-full bg-amber-100/80 px-2 py-0.5 text-[11px] font-medium text-amber-900">
                    {dp.daysRemaining} day{dp.daysRemaining === 1 ? "" : "s"} left
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busyProjectId === dp.id}
                    onClick={() => handleRestoreProject(dp.id, dp.name)}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Restore
                  </button>
                  <button
                    type="button"
                    disabled={busyProjectId === dp.id}
                    onClick={() => handlePermanentDelete(dp.id, dp.name)}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1 font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                  >
                    Delete Forever
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Recent Executions */}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-slate-900">Recent Test Executions</h2>
        {recentRuns.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
            No executions recorded yet.
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Project</th>
                  <th className="px-4 py-3">Test</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-4 py-3 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentRuns.map((run) => (
                  <tr key={run.id}>
                    <td className="px-4 py-3 font-medium text-slate-900">{run.projectName}</td>
                    <td className="px-4 py-3 text-slate-700">{run.test_name_snapshot}</td>
                    <td className="px-4 py-3">
                      <RunStatusBadge status={run.status} />
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500">
                      {new Date(run.created_at).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link
                        href={`/projects/${run.project_id}/runs/${run.id}`}
                        className="text-xs font-semibold text-blue-600 hover:underline"
                      >
                        Inspect Run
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

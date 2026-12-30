"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FolderGit2, Pencil, Plus, Sparkles, Trash2 } from "lucide-react";
import type { ClaimPriority, PublicClaimReportItem } from "@prooftrail/shared";
import { ClaimStatusBadge } from "./StatusBadge";

interface GitHubPreviewRepo {
  fullName: string;
  htmlUrl: string;
  description: string;
  defaultBranch: string;
  headSha: string | null;
}

interface SuggestedClaim {
  title: string;
  description: string;
  expectedBehaviour: string;
  priority: ClaimPriority;
}

export function ClaimsManagerClient({
  projectId,
  projectName,
  githubUrl,
  claims,
}: {
  projectId: string;
  projectName: string;
  githubUrl: string | null;
  claims: PublicClaimReportItem[];
}) {
  const router = useRouter();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [code, setCode] = useState(`C${claims.length + 1}`);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [expectedBehaviour, setExpectedBehaviour] = useState("");
  const [priority, setPriority] = useState<ClaimPriority>("high");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [ghLoading, setGhLoading] = useState(false);
  const [ghError, setGhError] = useState<string | null>(null);
  const [ghRepo, setGhRepo] = useState<GitHubPreviewRepo | null>(null);
  const [suggestedClaims, setSuggestedClaims] = useState<SuggestedClaim[]>([]);

  async function handleDiscoverFromGitHub() {
    setGhLoading(true);
    setGhError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/github-preview`);
      const data = await res.json();
      if (!res.ok) {
        setGhError(data.error ?? "Failed loading GitHub README preview.");
        return;
      }
      setGhRepo(data.repo);
      setSuggestedClaims(data.suggestedClaims ?? []);
    } catch (err) {
      setGhError(err instanceof Error ? err.message : "Network error.");
    } finally {
      setGhLoading(false);
    }
  }

  async function handleQuickAddSuggestion(suggestion: SuggestedClaim, idx: number) {
    setError(null);
    setSaving(true);
    const nextCode = `C${claims.length + 1}`;
    try {
      const res = await fetch(`/api/projects/${projectId}/claims`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          code: nextCode,
          title: suggestion.title,
          description: suggestion.description,
          expectedBehaviour: suggestion.expectedBehaviour,
          priority: suggestion.priority,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed adding suggested claim.");
        return;
      }
      setSuggestedClaims((prev) => prev.filter((_, i) => i !== idx));
      setCode(`C${claims.length + 2}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed.");
    } finally {
      setSaving(false);
    }
  }

  function startEdit(claim: PublicClaimReportItem) {
    setEditingId(claim.id);
    setCode(claim.code);
    setTitle(claim.title);
    setDescription(claim.description);
    setExpectedBehaviour(claim.expectedBehaviour);
    setPriority(claim.priority);
    setError(null);
  }

  function resetForm() {
    setEditingId(null);
    setCode(`C${claims.length + 1}`);
    setTitle("");
    setDescription("");
    setExpectedBehaviour("");
    setPriority("high");
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const url = editingId
        ? `/api/projects/${projectId}/claims/${editingId}`
        : `/api/projects/${projectId}/claims`;
      const method = editingId ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code, title, description, expectedBehaviour, priority }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed saving claim.");
        return;
      }
      resetForm();
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(claimId: string) {
    setError(null);
    const res = await fetch(`/api/projects/${projectId}/claims/${claimId}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      const data = await res.json();
      setError(data.error ?? "Failed deleting claim.");
      return;
    }
    if (editingId === claimId) resetForm();
    router.refresh();
  }

  return (
    <div className="space-y-8">
      <div>
        <Link
          href={`/projects/${projectId}`}
          className="text-xs font-semibold text-blue-600 hover:underline"
        >
          &larr; Back to {projectName}
        </Link>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">Claims Management</h1>
        <p className="mt-1 text-sm text-slate-600">
          Declare the product workflows you claim to support, then map structured Playwright tests
          in the Test Builder.
        </p>
      </div>

      {githubUrl && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <FolderGit2 className="h-4 w-4 text-slate-700" />
                GitHub Repo Claim Discovery (Zero AI)
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Reads your public repository metadata and README via GitHub&apos;s API (without executing code) to pin commits and suggest candidate claims.
              </p>
            </div>
            <button
              type="button"
              onClick={handleDiscoverFromGitHub}
              disabled={ghLoading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5 text-blue-600" />
              {ghLoading ? "Scanning README..." : "Discover Claims from README"}
            </button>
          </div>

          {ghError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              {ghError}
            </div>
          )}

          {ghRepo && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-700">
                <span className="font-semibold">{ghRepo.fullName}</span>
                <span className="rounded bg-slate-100 px-2 py-0.5 font-mono">
                  branch: {ghRepo.defaultBranch}
                </span>
                {ghRepo.headSha && (
                  <span className="rounded bg-emerald-50 px-2 py-0.5 font-mono text-emerald-800">
                    HEAD: {ghRepo.headSha.slice(0, 7)}
                  </span>
                )}
              </div>

              {suggestedClaims.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No new feature bullet candidates found in README.md (or all suggestions already added). Add claims manually below.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {suggestedClaims.map((s, idx) => (
                    <div
                      key={`${s.title}-${idx}`}
                      className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5 text-xs"
                    >
                      <div className="max-w-2xl">
                        <div className="font-semibold text-slate-900">{s.title}</div>
                        <div className="text-slate-600">{s.expectedBehaviour}</div>
                      </div>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleQuickAddSuggestion(s, idx)}
                        className="rounded bg-blue-600 px-2.5 py-1 font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                      >
                        + Add Claim
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      <form onSubmit={handleSave} className="rounded-xl border border-slate-200 bg-white p-6">
        <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
          <Plus className="h-4 w-4 text-blue-600" />
          {editingId ? "Edit Feature Claim" : "Add Feature Claim"}
        </h2>

        <div className="mt-4 grid gap-4 sm:grid-cols-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700">Code</label>
            <input
              type="text"
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="C1"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-700">Claim Title</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Students can register for events"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700">Priority</label>
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as ClaimPriority)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-700">Description</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short explanation of the user capability"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-700">
              Expected Behaviour
            </label>
            <input
              type="text"
              required
              value={expectedBehaviour}
              onChange={(e) => setExpectedBehaviour(e.target.value)}
              placeholder="Registration confirmation renders and participant is listed"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>

        {error && (
          <div role="alert" className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
            {error}
          </div>
        )}

        <div className="mt-4 flex gap-2">
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {saving ? "Saving..." : editingId ? "Update Claim" : "Create Claim"}
          </button>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700"
            >
              Cancel Edit
            </button>
          )}
        </div>
      </form>

      <div className="space-y-3">
        {claims.map((claim) => (
          <div
            key={claim.id}
            className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs font-bold">
                    {claim.code}
                  </span>
                  <h3 className="text-base font-bold text-slate-900">{claim.title}</h3>
                  <ClaimStatusBadge status={claim.evaluation.status} />
                </div>
                <p className="mt-1 text-xs text-slate-600">{claim.expectedBehaviour}</p>
                <p className="mt-1 text-xs text-slate-500">
                  Linked tests:{" "}
                  {claim.linkedTests.length > 0
                    ? claim.linkedTests.map((t) => t.testName).join(", ")
                    : "None yet"}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => startEdit(claim)}
                  className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Pencil className="h-3 w-3" />
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(claim.id)}
                  className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100"
                >
                  <Trash2 className="h-3 w-3" />
                  Delete
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

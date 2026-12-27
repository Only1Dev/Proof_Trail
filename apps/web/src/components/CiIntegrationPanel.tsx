"use client";

import { useEffect, useState } from "react";
import { Check, Copy, KeyRound, Plus, Terminal, Trash2 } from "lucide-react";

interface CiTokenRow {
  id: string;
  name: string;
  token_prefix: string;
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export function CiIntegrationPanel({
  projectId,
  appBaseUrl,
  defaultTargetUrl,
}: {
  projectId: string;
  appBaseUrl: string;
  defaultTargetUrl: string;
}) {
  const [tokens, setTokens] = useState<CiTokenRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [tokenName, setTokenName] = useState("GitHub Actions — main");
  const [mintedToken, setMintedToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<"token" | "workflow" | null>(null);

  const normalizedBaseUrl = appBaseUrl.replace(/\/+$/, "");

  const workflowSnippet = `name: PROOFTRAIL Verification

on:
  push:
    branches: [main]
  pull_request:
  workflow_dispatch:

jobs:
  verify:
    runs-on: ubuntu-latest
    steps:
      - name: Run PROOFTRAIL Claim Verification
        id: prooftrail
        uses: Only1Dev/Proof_Trail/.github/actions/verify@main
        with:
          prooftrail-url: ${normalizedBaseUrl}
          token: \${{ secrets.PROOFTRAIL_CI_TOKEN }}
          # Optional: override with your preview/staging URL from a prior deploy step
          target-url: ${defaultTargetUrl}
          fail-on-failure: "true"
`;

  async function loadTokens() {
    setLoading(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/ci-tokens`);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to load CI tokens.");
      } else {
        setTokens(data.tokens ?? []);
      }
    } catch {
      setError("Network error while loading CI tokens.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadTokens();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  async function handleCreateToken(e: React.FormEvent) {
    e.preventDefault();
    if (!tokenName.trim()) return;
    setBusy(true);
    setError(null);
    setMintedToken(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/ci-tokens`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: tokenName.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Could not create CI token.");
      } else {
        setMintedToken(data.token);
        setTokenName("");
        await loadTokens();
      }
    } catch {
      setError("Network error while creating CI token.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRevoke(tokenId: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/ci-tokens/${tokenId}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Could not revoke token.");
      } else {
        await loadTokens();
      }
    } catch {
      setError("Network error while revoking token.");
    } finally {
      setBusy(false);
    }
  }

  async function copyText(text: string, which: "token" | "workflow") {
    await navigator.clipboard.writeText(text);
    setCopiedKey(which);
    setTimeout(() => setCopiedKey(null), 2000);
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Terminal className="h-4 w-4 text-emerald-700" /> GitHub Actions &amp; CI/CD Trigger
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Trigger PROOFTRAIL verification automatically after a deployment or on push/PR. Your code stays on GitHub; PROOFTRAIL tests the deployed HTTPS URL and posts Claim Coverage to the workflow summary.
          </p>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
          {error}
        </div>
      )}

      {mintedToken && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 space-y-2">
          <div className="text-xs font-semibold text-amber-950">
            Save this token now as <code className="font-mono">PROOFTRAIL_CI_TOKEN</code> in GitHub Secrets — it will not be shown again:
          </div>
          <div className="flex items-center gap-2">
            <code className="flex-1 overflow-x-auto rounded bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 border border-amber-200">
              {mintedToken}
            </code>
            <button
              type="button"
              onClick={() => copyText(mintedToken, "token")}
              className="inline-flex items-center gap-1 rounded bg-amber-900 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-950"
            >
              {copiedKey === "token" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedKey === "token" ? "Copied" : "Copy"}
            </button>
          </div>
        </div>
      )}

      <form onSubmit={handleCreateToken} className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={tokenName}
          onChange={(e) => setTokenName(e.target.value)}
          placeholder="Token label (e.g. GitHub Actions — main)"
          maxLength={80}
          className="flex-1 min-w-[220px] rounded-lg border border-slate-300 px-3 py-1.5 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
        />
        <button
          type="submit"
          disabled={busy || !tokenName.trim()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
        >
          <Plus className="h-3.5 w-3.5" />
          Generate CI Token
        </button>
      </form>

      <div className="space-y-2">
        <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
          <KeyRound className="h-3.5 w-3.5" /> Project CI Tokens
        </div>
        {loading ? (
          <p className="text-xs text-slate-500">Loading tokens...</p>
        ) : tokens.length === 0 ? (
          <p className="text-xs text-slate-500">
            No CI tokens yet. Generate a scoped token to trigger verification runs from GitHub Actions.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {tokens.map((t) => (
              <div key={t.id} className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 text-xs">
                <div>
                  <span className="font-semibold text-slate-900">{t.name}</span>{" "}
                  <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-700">
                    {t.token_prefix}...
                  </code>
                  {t.revoked_at ? (
                    <span className="ml-2 rounded bg-rose-100 px-1.5 py-0.5 font-medium text-rose-700">
                      Revoked
                    </span>
                  ) : (
                    <span className="ml-2 rounded bg-emerald-100 px-1.5 py-0.5 font-medium text-emerald-800">
                      Active
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-3 text-slate-500">
                  <span>
                    {t.last_used_at
                      ? `Last used ${new Date(t.last_used_at).toLocaleString()}`
                      : "Never used"}
                  </span>
                  {!t.revoked_at && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleRevoke(t.id)}
                      className="inline-flex items-center gap-1 rounded border border-rose-200 px-2 py-1 text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                    >
                      <Trash2 className="h-3 w-3" /> Revoke
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Workflow Snippet (<code className="font-mono lowercase">.github/workflows/prooftrail.yml</code>)
          </div>
          <button
            type="button"
            onClick={() => copyText(workflowSnippet, "workflow")}
            className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            {copiedKey === "workflow" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            {copiedKey === "workflow" ? "Copied" : "Copy Workflow"}
          </button>
        </div>
        <pre className="overflow-x-auto rounded-lg bg-slate-950 p-3 text-xs text-slate-100">
          <code>{workflowSnippet}</code>
        </pre>
      </div>
    </section>
  );
}

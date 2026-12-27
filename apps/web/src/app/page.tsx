import Link from "next/link";
import { ArrowRight, CheckCircle2, FileCheck2, Lock, Play, ShieldAlert } from "lucide-react";
import { ClaimStatusBadge } from "@/components/StatusBadge";
import { isSupabaseConfigured } from "@/lib/supabase/env";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const configured = isSupabaseConfigured();

  return (
    <div className="space-y-12 py-4">
      {!configured && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <p className="font-semibold">Supabase environment variables are not configured yet.</p>
          <p className="mt-1 text-amber-900">
            Copy <code>.env.example</code> to <code>apps/web/.env.local</code> and{" "}
            <code>apps/worker/.env</code>, apply the SQL files in{" "}
            <code>supabase/migrations/</code>, and restart Next.js to enable authentication and
            run persistence.
          </p>
        </div>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm sm:p-10">
        <div className="inline-flex items-center gap-2 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-800">
          Open-Source Software Verification Ledger
        </div>
        <h1 className="mt-4 max-w-3xl text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
          Don&apos;t just claim it works. Show the verifiable browser evidence.
        </h1>
        <p className="mt-4 max-w-2xl text-base leading-relaxed text-slate-600">
          PROOFTRAIL organizes verification around the actual product features you claim to support.
          Define claims, compose zero-code accessible Playwright flows, execute them in isolated
          contexts, and share a SHA-256-checksummed verification report.
        </p>

        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
          >
            Open Verification Dashboard
            <ArrowRight className="h-4 w-4" />
          </Link>
          <Link
            href="/signup"
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
          >
            Create Developer Account
          </Link>
        </div>

        <div className="mt-8 grid gap-3 border-t border-slate-100 pt-6 sm:grid-cols-5">
          <div className="rounded-lg bg-slate-50 p-3">
            <ClaimStatusBadge status="verified" />
            <p className="mt-2 text-xs text-slate-600">All required tests passed on latest DSL.</p>
          </div>
          <div className="rounded-lg bg-slate-50 p-3">
            <ClaimStatusBadge status="failed" />
            <p className="mt-2 text-xs text-slate-600">At least one product assertion failed.</p>
          </div>
          <div className="rounded-lg bg-slate-50 p-3">
            <ClaimStatusBadge status="partially_verified" />
            <p className="mt-2 text-xs text-slate-600">Some required tests pass, others untested.</p>
          </div>
          <div className="rounded-lg bg-slate-50 p-3">
            <ClaimStatusBadge status="untested" />
            <p className="mt-2 text-xs text-slate-600">Zero enabled tests or stale definitions.</p>
          </div>
          <div className="rounded-lg bg-slate-50 p-3">
            <ClaimStatusBadge status="inconclusive" />
            <p className="mt-2 text-xs text-slate-600">Timeout, crash, or infra interruption.</p>
          </div>
        </div>
      </section>

      <section className="grid gap-5 md:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <FileCheck2 className="h-6 w-6 text-blue-600" />
          <h2 className="mt-3 text-base font-semibold text-slate-900">
            Claim-First Traceability
          </h2>
          <p className="mt-1.5 text-sm text-slate-600">
            Map claims to tests many-to-many. Unlinked claims stay visibly{" "}
            <strong>Untested</strong> instead of inflating a misleading pass percentage.
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <Play className="h-6 w-6 text-emerald-600" />
          <h2 className="mt-3 text-base font-semibold text-slate-900">
            Constrained JSON DSL
          </h2>
          <p className="mt-1.5 text-sm text-slate-600">
            Build workflows visually with accessible locators (<code>role</code>,{" "}
            <code>label</code>, <code>text</code>). No arbitrary JavaScript or shell execution.
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <Lock className="h-6 w-6 text-violet-600" />
          <h2 className="mt-3 text-base font-semibold text-slate-900">
            Immutable Evidence &amp; SSRF Guard
          </h2>
          <p className="mt-1.5 text-sm text-slate-600">
            Every run freezes step snapshots, hashes artifacts with SHA-256, and blocks private
            network / metadata targets before launching Chromium.
          </p>
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-slate-900 p-6 text-slate-100">
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
          <div className="text-sm">
            <p className="font-semibold text-white">Honest Verification Boundaries</p>
            <p className="mt-1 text-slate-300">
              PROOFTRAIL proves what a real Chromium browser observed against a target URL at a
              recorded timestamp under a frozen JSON test definition. It does not guarantee a
              product is completely bug-free or penetration-tested.
            </p>
            <div className="mt-3 flex items-center gap-2 text-xs text-emerald-300">
              <CheckCircle2 className="h-4 w-4" />
              <span>Ready for JIIT Inner Circle Hack &apos;26 &amp; open-source self-hosting</span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

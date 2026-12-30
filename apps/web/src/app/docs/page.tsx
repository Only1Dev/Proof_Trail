import Link from "next/link";
import { BookOpen, Terminal } from "lucide-react";

export const metadata = {
  title: "Documentation — PROOFTRAIL",
  description:
    "Self-hosting quickstart, GitHub Actions CI setup, claim verification precedence, constrained JSON DSL, and security boundaries.",
};

export default function DocsPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <div>
        <Link href="/dashboard" className="text-xs font-semibold text-amber-800 hover:underline">
          &larr; Back to Dashboard
        </Link>
        <h1 className="mt-2 flex items-center gap-2.5 text-3xl font-bold text-stone-900">
          <BookOpen className="h-7 w-7 text-amber-700" />
          PROOFTRAIL Documentation
        </h1>
        <p className="mt-2 text-sm text-stone-600">
          Open-source guide to self-hosting PROOFTRAIL, connecting your deployed URL &amp; GitHub
          repository, and generating tamper-evident SHA-256 verification reports.
        </p>
      </div>

      <section className="ivory-card p-6 space-y-4">
        <h2 className="flex items-center gap-2 text-lg font-bold text-stone-900">
          <Terminal className="h-5 w-5 text-amber-700" />
          1. Open-Source Local Quickstart (Install &amp; Run)
        </h2>
        <p className="text-sm text-stone-700">
          Requirements: <strong>Node.js &ge; 22</strong>, <strong>npm &ge; 10</strong>, and a
          free{" "}
          <a
            href="https://supabase.com"
            target="_blank"
            rel="noreferrer"
            className="font-medium text-amber-800 underline"
          >
            Supabase
          </a>{" "}
          project (PostgreSQL + Auth + Private Storage).
        </p>
        <pre className="overflow-x-auto rounded-xl bg-stone-900 p-4 text-xs leading-relaxed text-amber-50">
          <code>{`git clone https://github.com/Only1Dev/Proof_Trail.git
cd Proof_Trail
npm install

# Run full unit & Playwright verification suite (zero cloud keys required)
npm test
npm run demo:local`}</code>
        </pre>
        <div className="text-sm text-stone-700 space-y-1.5">
          <p>
            <strong>To run the full web dashboard + worker locally:</strong>
          </p>
          <ol className="list-decimal pl-5 space-y-1">
            <li>
              Paste <code>supabase/COMBINED_SETUP.sql</code> into your Supabase SQL Editor (runs
              migrations <code>001</code>–<code>005</code>).
            </li>
            <li>
              Configure <code>apps/web/.env.local</code> (<code>NEXT_PUBLIC_SUPABASE_URL</code>,{" "}
              <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code>, <code>SUPABASE_SERVICE_ROLE_KEY</code>,{" "}
              <code>NEXT_PUBLIC_APP_URL</code>, and optional <code>GEMINI_API_KEY</code>) and{" "}
              <code>apps/worker/.env</code>.
            </li>
            <li>
              Start <code>npm run dev:web</code> and <code>npm run dev:worker</code> in separate
              terminals.
            </li>
          </ol>
        </div>
      </section>

      <section className="ivory-card p-6 space-y-3">
        <h2 className="text-lg font-bold text-stone-900">2. Claim Verification Precedence</h2>
        <p className="text-sm text-stone-600">
          Every claim evaluates its latest completed required, enabled tests on the current test
          definition SHA-256 hash:
        </p>
        <ul className="list-disc pl-5 text-sm text-stone-700 space-y-1">
          <li>
            <strong>Failed:</strong> At least one required test failed (<code>assertion_failed</code>,{" "}
            <code>element_not_found</code>, or <code>navigation_error</code>).
          </li>
          <li>
            <strong>Inconclusive:</strong> No required test failed, but at least one run hit{" "}
            <code>timeout</code>, <code>browser_crash</code>, <code>infrastructure_error</code>,
            or <code>invalid_definition</code>.
          </li>
          <li>
            <strong>Verified:</strong> Every linked required test passed on the latest test
            definition version.
          </li>
          <li>
            <strong>Partially Verified:</strong> At least one required test passed while others
            remain untested or edited since last execution.
          </li>
          <li>
            <strong>Untested:</strong> Zero required enabled tests linked (vacuous-truth guard) or
            no completed runs yet.
          </li>
        </ul>
      </section>

      <section className="ivory-card p-6 space-y-3">
        <h2 className="text-lg font-bold text-stone-900">3. Constrained JSON DSL Actions</h2>
        <p className="text-sm text-stone-600">
          Tests use accessible locators (<code>role</code>, <code>label</code>,{" "}
          <code>placeholder</code>, <code>text</code>, <code>testId</code>) and must include at
          least one assertion step:
        </p>
        <div className="grid gap-2 sm:grid-cols-3 text-xs font-mono">
          {[
            "navigate (url)",
            "click (target)",
            "fill (target, value)",
            "select (target, value)",
            "waitFor (target, timeoutMs)",
            "assertText (target?, value)",
            "assertUrl (value)",
            "assertVisible (target)",
            "screenshot (label?)",
          ].map((item) => (
            <div
              key={item}
              className="rounded-lg border border-[#e7dfd1] bg-[#faf7f2] px-3 py-2 text-stone-800"
            >
              {item}
            </div>
          ))}
        </div>
      </section>

      <section className="ivory-card p-6 space-y-3">
        <h2 className="text-lg font-bold text-stone-900">4. GitHub Actions CI Trigger</h2>
        <p className="text-sm text-stone-700">
          Generate a scoped <code>pt_ci_...</code> token inside your project overview, save it as{" "}
          <code>PROOFTRAIL_CI_TOKEN</code> in GitHub Secrets, and use{" "}
          <code>Only1Dev/Proof_Trail/.github/actions/verify@main</code> in your workflow to post
          Claim Coverage directly to <code>$GITHUB_STEP_SUMMARY</code>.
        </p>
      </section>

      <section className="ivory-card p-6 space-y-2">
        <h2 className="text-lg font-bold text-stone-900">5. Security &amp; Integrity Boundaries</h2>
        <p className="text-sm text-stone-700">
          PROOFTRAIL never clones or executes untrusted repository code, rejects arbitrary
          JavaScript, blocks loopback/RFC1918/metadata SSRF targets via pre-launch DNS resolution
          and redirect inspection, isolates each run in a fresh Chromium{" "}
          <code>BrowserContext</code>, and stores evidence privately with SHA-256 digests and
          15-minute signed URLs.
        </p>
        <p className="text-xs text-stone-500 pt-2">
          Maintainer contact:{" "}
          <a href="mailto:work.shivamaroraa@gmail.com" className="underline text-amber-900">
            work.shivamaroraa@gmail.com
          </a>{" "}
          &middot;{" "}
          <Link href="/terms" className="underline text-amber-900">
            Terms &amp; Conditions
          </Link>{" "}
          &middot;{" "}
          <Link href="/privacy" className="underline text-amber-900">
            Privacy Policy
          </Link>
        </p>
      </section>
    </div>
  );
}

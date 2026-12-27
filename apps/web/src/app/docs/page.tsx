import Link from "next/link";

export default function DocsPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <div>
        <Link href="/dashboard" className="text-xs font-semibold text-blue-600 hover:underline">
          &larr; Back to Dashboard
        </Link>
        <h1 className="mt-2 text-3xl font-bold text-slate-900">PROOFTRAIL Documentation</h1>
        <p className="mt-2 text-sm text-slate-600">
          How PROOFTRAIL verifies product feature claims with constrained Playwright workflows and
          tamper-evident SHA-256 evidence.
        </p>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
        <h2 className="text-lg font-bold text-slate-900">1. Claim Verification Precedence</h2>
        <p className="text-sm text-slate-600">
          Every claim evaluates its latest completed required, enabled tests on the current test
          definition SHA-256 hash:
        </p>
        <ul className="list-disc pl-5 text-sm text-slate-700 space-y-1">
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

      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
        <h2 className="text-lg font-bold text-slate-900">2. Constrained JSON DSL Actions</h2>
        <p className="text-sm text-slate-600">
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
            <div key={item} className="rounded border border-slate-200 bg-slate-50 px-3 py-2">
              {item}
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-2">
        <h2 className="text-lg font-bold text-slate-900">3. Security &amp; Integrity Boundaries</h2>
        <p className="text-sm text-slate-600">
          PROOFTRAIL rejects arbitrary JavaScript, blocks loopback/RFC1918/metadata SSRF targets via
          pre-launch DNS resolution and redirect inspection, isolates each run in a fresh Chromium{" "}
          <code>BrowserContext</code>, and stores evidence privately with SHA-256 digests and
          15-minute signed URLs.
        </p>
      </section>
    </div>
  );
}

import Link from "next/link";
import { Mail, Scale, ShieldAlert } from "lucide-react";

export const metadata = {
  title: "Terms & Conditions — PROOFTRAIL",
  description:
    "Terms of use, authorized testing rules, open-source MIT license, and verification disclaimers for PROOFTRAIL.",
};

export default function TermsPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <Link href="/" className="text-xs font-semibold text-amber-800 hover:underline">
          &larr; Back to Home
        </Link>
        <h1 className="mt-2 flex items-center gap-2.5 text-3xl font-bold text-stone-900">
          <Scale className="h-7 w-7 text-amber-700" />
          Terms &amp; Conditions
        </h1>
        <p className="mt-2 text-sm text-stone-600">
          Effective Date: December 30, 2026 &middot; Open-Source Project (MIT License)
        </p>
      </div>

      <section className="ivory-card p-6 space-y-3">
        <h2 className="text-lg font-bold text-stone-900">1. Open-Source License &amp; Self-Hosting</h2>
        <p className="text-sm leading-relaxed text-stone-700">
          PROOFTRAIL is open-source software released under the <strong>MIT License</strong> at{" "}
          <a
            href="https://github.com/Only1Dev/Proof_Trail"
            target="_blank"
            rel="noreferrer"
            className="font-medium text-amber-800 underline"
          >
            github.com/Only1Dev/Proof_Trail
          </a>
          . You are free to inspect, fork, self-host, and modify the source code in accordance with
          the MIT License. Hosted demo instances are provided &ldquo;as is&rdquo; without SLA or
          uptime guarantees.
        </p>
      </section>

      <section className="ivory-card p-6 space-y-3">
        <h2 className="text-lg font-bold text-stone-900">2. Authorized Testing Only</h2>
        <p className="text-sm leading-relaxed text-stone-700">
          By creating a project or triggering a Playwright run or page scan, you represent and
          warrant that:
        </p>
        <ul className="list-disc pl-5 text-sm text-stone-700 space-y-1.5">
          <li>
            You own the target web application and GitHub repository, or hold explicit authorization
            from the owner to run automated browser workflows against the specified URL.
          </li>
          <li>
            You will not attempt to bypass SSRF protections, probe private networks, cloud metadata
            endpoints, or use PROOFTRAIL for denial-of-service, credential stuffing, or unauthorized
            scraping.
          </li>
          <li>
            You will use dedicated demo/test accounts in step definitions rather than real personal
            or production customer credentials.
          </li>
        </ul>
      </section>

      <section className="ivory-card p-6 space-y-3">
        <h2 className="text-lg font-bold text-stone-900 flex items-center gap-2">
          <ShieldAlert className="h-5 w-5 text-amber-700" />
          3. Verification Scope &amp; No Warranty
        </h2>
        <p className="text-sm leading-relaxed text-stone-700">
          PROOFTRAIL establishes <strong>what an isolated Playwright browser observed</strong> at a
          recorded timestamp under a specific frozen JSON test definition. A &ldquo;Verified&rdquo;
          status or SHA-256-checksummed screenshot does <strong>not</strong> constitute a security
          audit, penetration test, accessibility certification, or guarantee that an application is
          bug-free outside the tested flows.
        </p>
      </section>

      <section className="ivory-card p-6 space-y-3">
        <h2 className="text-lg font-bold text-stone-900">4. Public Reports &amp; Content Responsibility</h2>
        <p className="text-sm leading-relaxed text-stone-700">
          Projects and evidence artifacts are private by default. When you enable a public report
          link, you are responsible for ensuring that screenshots, logs, and claim descriptions do not
          expose confidential data or third-party secrets.
        </p>
      </section>

      <section className="ivory-card p-6 space-y-2">
        <h2 className="text-lg font-bold text-stone-900 flex items-center gap-2">
          <Mail className="h-5 w-5 text-amber-700" />
          5. Maintainer Contact
        </h2>
        <p className="text-sm text-stone-700">
          Questions, security disclosures, or takedown requests:{" "}
          <a
            href="mailto:work.shivamaroraa@gmail.com"
            className="font-semibold text-amber-900 underline"
          >
            work.shivamaroraa@gmail.com
          </a>{" "}
          or via{" "}
          <a
            href="https://github.com/Only1Dev/Proof_Trail/issues"
            target="_blank"
            rel="noreferrer"
            className="font-semibold text-amber-900 underline"
          >
            GitHub Issues
          </a>
          .
        </p>
      </section>
    </div>
  );
}

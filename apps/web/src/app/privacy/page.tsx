import Link from "next/link";
import { Lock } from "lucide-react";

export const metadata = {
  title: "Privacy Policy — PROOFTRAIL",
  description:
    "How PROOFTRAIL handles authentication, private evidence storage, CI tokens, and optional AI step drafting.",
};

export default function PrivacyPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <Link href="/" className="text-xs font-semibold text-amber-800 hover:underline">
          &larr; Back to Home
        </Link>
        <h1 className="mt-2 flex items-center gap-2.5 text-3xl font-bold text-stone-900">
          <Lock className="h-7 w-7 text-amber-700" />
          Privacy &amp; Data Handling
        </h1>
        <p className="mt-2 text-sm text-stone-600">
          Last Updated: December 30, 2026
        </p>
      </div>

      <section className="ivory-card p-6 space-y-3">
        <h2 className="text-lg font-bold text-stone-900">1. Data We Store</h2>
        <ul className="list-disc pl-5 text-sm text-stone-700 space-y-1.5">
          <li>
            <strong>Account Data:</strong> Email address managed by Supabase Auth for project
            ownership and Row Level Security (RLS) isolation.
          </li>
          <li>
            <strong>Project &amp; Test Metadata:</strong> Application URLs, public GitHub repository
            URLs, feature claims, structured JSON DSL steps, and execution summaries.
          </li>
          <li>
            <strong>Evidence Artifacts:</strong> Playwright screenshots and <code>trace.zip</code>{" "}
            files stored in a <strong>private</strong> Supabase Storage bucket with SHA-256
            checksums and short-lived (15-minute) signed URLs.
          </li>
          <li>
            <strong>CI Tokens:</strong> Project CI tokens (<code>pt_ci_...</code>) are stored
            strictly as one-way SHA-256 hashes; plaintext tokens are shown once at creation and
            cannot be recovered.
          </li>
        </ul>
      </section>

      <section className="ivory-card p-6 space-y-3">
        <h2 className="text-lg font-bold text-stone-900">2. Optional AI Drafting</h2>
        <p className="text-sm leading-relaxed text-stone-700">
          When you click <strong>Draft Steps with Gemini</strong>, only the selected claim
          description, target path, and sanitized page element labels are sent to Gemini with{" "}
          <code>store: false</code>. Never include real passwords or personal data in test prompts.
          The Live Page Element Scanner and GitHub README Claim Discovery run with zero AI.
        </p>
      </section>

      <section className="ivory-card p-6 space-y-2">
        <h2 className="text-lg font-bold text-stone-900">3. Deletion &amp; Contact</h2>
        <p className="text-sm text-stone-700">
          You can delete projects, revoke CI tokens, or disable public report slugs directly in the
          dashboard. For account or data removal inquiries on the hosted demo, contact{" "}
          <a
            href="mailto:work.shivamaroraa@gmail.com"
            className="font-semibold text-amber-900 underline"
          >
            work.shivamaroraa@gmail.com
          </a>
          .
        </p>
      </section>
    </div>
  );
}

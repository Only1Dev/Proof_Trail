import Link from "next/link";
import { Github, Mail, ShieldCheck } from "lucide-react";

export function Footer() {
  return (
    <footer className="mt-16 border-t border-[#e7dfd1] bg-[#faf7f2]/80 backdrop-blur-sm">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 text-xs text-stone-600 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="space-y-1">
          <div className="flex items-center gap-2 font-semibold text-stone-900">
            <ShieldCheck className="h-4 w-4 text-amber-700" />
            <span>PROOFTRAIL</span>
            <span className="rounded-full border border-[#dfd5c5] bg-[#fffdf9] px-2 py-0.5 text-[10px] font-medium text-stone-700">
              MIT Open Source
            </span>
          </div>
          <p className="text-stone-500">
            Claim-to-evidence Playwright verification ledger. Records observed browser runs; not a security guarantee.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 font-medium text-stone-700">
          <Link href="/docs" className="transition-colors hover:text-stone-950">
            Documentation
          </Link>
          <Link href="/terms" className="transition-colors hover:text-stone-950">
            Terms &amp; Conditions
          </Link>
          <Link href="/privacy" className="transition-colors hover:text-stone-950">
            Privacy
          </Link>
          <a
            href="https://github.com/Only1Dev/Proof_Trail"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 transition-colors hover:text-stone-950"
          >
            <Github className="h-3.5 w-3.5" />
            GitHub
          </a>
          <a
            href="mailto:work.shivamaroraa@gmail.com"
            className="inline-flex items-center gap-1 text-amber-900 transition-colors hover:text-stone-950"
          >
            <Mail className="h-3.5 w-3.5" />
            work.shivamaroraa@gmail.com
          </a>
        </div>
      </div>
    </footer>
  );
}

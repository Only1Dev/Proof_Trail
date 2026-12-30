import Link from "next/link";
import { ShieldCheck, Sparkles } from "lucide-react";
import { createServerSupabase } from "@/lib/supabase/server";
import { SignOutButton } from "./SignOutButton";

export async function Navbar() {
  const supabase = await createServerSupabase();
  let userEmail: string | null = null;
  if (supabase) {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    userEmail = user?.email ?? null;
  }

  return (
    <header className="sticky top-0 z-30 border-b border-[#e7dfd1] bg-[#faf7f2]/85 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
        <div className="flex items-center gap-6">
          <Link
            href="/"
            className="group flex items-center gap-2 font-bold tracking-tight text-stone-900 transition-colors"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-amber-600 to-stone-900 text-amber-50 shadow-sm transition-transform duration-200 group-hover:scale-105">
              <ShieldCheck className="h-4 w-4" />
            </span>
            <span>PROOFTRAIL</span>
            <Sparkles className="h-3.5 w-3.5 text-amber-600/80 transition-transform duration-300 group-hover:rotate-12" />
          </Link>
          <nav className="hidden items-center gap-5 text-sm font-medium text-stone-600 sm:flex">
            <Link
              href="/dashboard"
              className="transition-colors hover:text-stone-900"
            >
              Dashboard
            </Link>
            <Link href="/docs" className="transition-colors hover:text-stone-900">
              Docs
            </Link>
          </nav>
        </div>

        <div className="flex items-center gap-3 text-sm">
          {userEmail ? (
            <>
              <span className="hidden text-xs text-stone-500 sm:inline">{userEmail}</span>
              <Link
                href="/dashboard"
                className="rounded-lg bg-stone-900 px-3 py-1.5 text-xs font-semibold text-amber-50 shadow-sm transition-all hover:bg-stone-800 hover:shadow"
              >
                Projects
              </Link>
              <SignOutButton />
            </>
          ) : (
            <>
              <Link
                href="/login"
                className="rounded-lg px-3 py-1.5 font-medium text-stone-700 transition-colors hover:bg-amber-100/50"
              >
                Log in
              </Link>
              <Link
                href="/signup"
                className="rounded-lg bg-stone-900 px-3.5 py-1.5 font-semibold text-amber-50 shadow-sm transition-all hover:bg-stone-800 hover:shadow"
              >
                Get Started
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

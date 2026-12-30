"use client";

import Link from "next/link";
import { useState } from "react";
import { GoogleSignInButton } from "@/components/GoogleSignInButton";
import { createBrowserSupabase } from "@/lib/supabase/client";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [magicLoading, setMagicLoading] = useState(false);

  function getSafeNextPath(): string {
    if (typeof window === "undefined") return "/dashboard";
    const next = new URLSearchParams(window.location.search).get("next");
    return next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      const supabase = createBrowserSupabase();
      const { data, error: authErr } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (authErr) {
        setError(authErr.message);
        return;
      }
      if (!data.session) {
        setError("Unable to start session. Please confirm your email or try a magic link.");
        return;
      }
      // Full navigation ensures middleware & Server Components receive the fresh auth cookies
      window.location.assign(getSafeNextPath());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to sign in.");
    } finally {
      setLoading(false);
    }
  }

  async function handleMagicLink() {
    setError(null);
    setInfo(null);
    if (!email.trim()) {
      setError("Enter your email address first to receive a sign-in link.");
      return;
    }
    setMagicLoading(true);
    try {
      const supabase = createBrowserSupabase();
      const nextPath = encodeURIComponent(getSafeNextPath());
      const { error: otpErr } = await supabase.auth.signInWithOtp({
        email: email.trim(),
        options: {
          shouldCreateUser: false,
          emailRedirectTo: `${window.location.origin}/auth/callback?next=${nextPath}`,
        },
      });
      if (otpErr) {
        setError(otpErr.message);
        return;
      }
      setInfo("Sign-in link sent! Check your email inbox.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to send sign-in link.");
    } finally {
      setMagicLoading(false);
    }
  }

  return (
    <div className="ivory-card mx-auto max-w-md p-8">
      <h1 className="text-xl font-bold text-stone-900">Sign in to PROOFTRAIL</h1>
      <p className="mt-1 text-sm text-stone-600">
        Access your projects, feature claims, and verification runs.
      </p>

      <div className="mt-6">
        <GoogleSignInButton nextPath={getSafeNextPath()} onError={setError} />
      </div>

      <form onSubmit={handleSubmit} className="mt-4 space-y-4">
        <div>
          <label htmlFor="email" className="block text-sm font-medium text-stone-700">
            Email
          </label>
          <input
            id="email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1 w-full rounded-lg border border-[#dfd5c5] bg-[#faf7f2] px-3 py-2 text-sm text-stone-900 focus:border-amber-700 focus:outline-none"
            placeholder="dev@example.com"
          />
        </div>
        <div>
          <label htmlFor="password" className="block text-sm font-medium text-stone-700">
            Password
          </label>
          <input
            id="password"
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1 w-full rounded-lg border border-[#dfd5c5] bg-[#faf7f2] px-3 py-2 text-sm text-stone-900 focus:border-amber-700 focus:outline-none"
          />
        </div>

        {error && (
          <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
            {error}
          </div>
        )}
        {info && (
          <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
            {info}
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="w-full rounded-xl bg-stone-900 py-2.5 text-sm font-semibold text-amber-50 shadow-sm transition-all hover:bg-stone-800 disabled:opacity-60"
        >
          {loading ? "Signing in..." : "Sign in"}
        </button>

        <button
          type="button"
          disabled={magicLoading}
          onClick={handleMagicLink}
          className="w-full rounded-xl border border-[#dfd5c5] bg-[#faf7f2] py-2 text-xs font-semibold text-stone-800 transition-colors hover:bg-amber-50 disabled:opacity-60"
        >
          {magicLoading ? "Sending link..." : "Send one-click sign-in link to email"}
        </button>
      </form>

      <p className="mt-5 text-center text-sm text-stone-600">
        No account yet?{" "}
        <Link href="/signup" className="font-semibold text-amber-900 underline-offset-2 hover:underline">
          Create one
        </Link>
      </p>
    </div>
  );
}

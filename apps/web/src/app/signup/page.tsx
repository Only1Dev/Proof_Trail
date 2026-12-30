"use client";

import Link from "next/link";
import { useState } from "react";
import { GoogleSignInButton } from "@/components/GoogleSignInButton";
import { createBrowserSupabase } from "@/lib/supabase/client";

export default function SignupPage() {
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      const supabase = createBrowserSupabase();
      const { data, error: authErr } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback`,
          data: { display_name: displayName.trim() || email.split("@")[0] },
        },
      });
      if (authErr) {
        setError(authErr.message);
        return;
      }
      // Supabase returns an empty identities array when email enumeration protection is on for an existing user
      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        setError("An account with this email already exists. Please sign in instead.");
        return;
      }
      if (data.session) {
        window.location.assign("/dashboard");
      } else {
        setInfo("Account created! Check your email inbox to confirm your address before signing in.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to register.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="ivory-card mx-auto max-w-md p-8">
      <h1 className="text-xl font-bold text-stone-900">Create PROOFTRAIL account</h1>
      <p className="mt-1 text-sm text-stone-600">
        Start mapping product feature claims to real Playwright evidence.
      </p>

      <div className="mt-6">
        <GoogleSignInButton nextPath="/dashboard" onError={setError} />
      </div>

      <form onSubmit={handleSubmit} className="mt-4 space-y-4">
        <div>
          <label htmlFor="displayName" className="block text-sm font-medium text-stone-700">
            Display Name
          </label>
          <input
            id="displayName"
            type="text"
            required
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="mt-1 w-full rounded-lg border border-[#dfd5c5] bg-[#faf7f2] px-3 py-2 text-sm text-stone-900 focus:border-amber-700 focus:outline-none"
            placeholder="Alex (JIIT)"
          />
        </div>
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
            minLength={6}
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
          {loading ? "Creating account..." : "Create Account"}
        </button>
      </form>

      <p className="mt-5 text-center text-sm text-stone-600">
        Already registered?{" "}
        <Link href="/login" className="font-semibold text-amber-900 underline-offset-2 hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}

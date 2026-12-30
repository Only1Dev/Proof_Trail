"use client";

import { useEffect, useState } from "react";
import { ShieldCheck, Sparkles } from "lucide-react";

const SESSION_KEY = "prooftrail_intro_seen_v1";

const LOADING_MESSAGES = [
  "Loading backend...",
  "Connecting verification ledger...",
  "Initializing Playwright engine...",
  "Preparing evidence workspace...",
];

/**
 * 3-second dark-cosmos opening loader using starlight.mp4 in its native dark setting,
 * then dissolves smoothly into the clean Warm Ivory workspace.
 */
export function CosmicSplash() {
  const [phase, setPhase] = useState<"hidden" | "visible" | "fading">("hidden");
  const [progress, setProgress] = useState(0);
  const [stepIndex, setStepIndex] = useState(0);

  useEffect(() => {
    try {
      const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (prefersReduced || sessionStorage.getItem(SESSION_KEY) === "1") {
        return;
      }
      sessionStorage.setItem(SESSION_KEY, "1");
      setPhase("visible");

      const totalMs = 3000;
      const start = performance.now();
      let rafId = 0;

      const tick = (now: number) => {
        const elapsed = now - start;
        const pct = Math.min(100, Math.round((elapsed / totalMs) * 100));
        setProgress(pct);
        const idx = Math.min(
          LOADING_MESSAGES.length - 1,
          Math.floor((elapsed / totalMs) * LOADING_MESSAGES.length),
        );
        setStepIndex(idx);
        if (elapsed < totalMs) {
          rafId = requestAnimationFrame(tick);
        }
      };

      rafId = requestAnimationFrame(tick);

      const fadeTimer = setTimeout(() => setPhase("fading"), 3000);
      const hideTimer = setTimeout(() => setPhase("hidden"), 3500);
      return () => {
        cancelAnimationFrame(rafId);
        clearTimeout(fadeTimer);
        clearTimeout(hideTimer);
      };
    } catch {
      return;
    }
  }, []);

  if (phase === "hidden") return null;

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-[#0a0806] transition-opacity duration-500 ${
        phase === "fading" ? "pointer-events-none opacity-0" : "opacity-100"
      }`}
    >
      <video
        src="/media/starlight.mp4"
        autoPlay
        loop
        muted
        playsInline
        className="absolute inset-0 h-full w-full object-cover opacity-75"
      />
      <div className="absolute inset-0 bg-gradient-to-b from-black/45 via-black/35 to-[#0a0806]/85" />

      <div className="relative z-10 flex w-full max-w-xs flex-col items-center px-6 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-300/35 bg-amber-500/15 text-amber-200 shadow-[0_0_40px_rgba(245,158,11,0.3)] backdrop-blur-md">
          <ShieldCheck className="h-7 w-7" />
        </div>
        <div className="mt-4 flex items-center gap-2 text-2xl font-bold tracking-tight text-amber-50">
          <span>PROOFTRAIL</span>
          <Sparkles className="h-4 w-4 text-amber-400" />
        </div>
        <p className="mt-1.5 text-xs tracking-wide text-amber-100/75 uppercase">
          Claim-to-Evidence Verification Ledger
        </p>

        <div className="mt-6 w-full space-y-2">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/15">
            <div
              className="h-full rounded-full bg-gradient-to-r from-amber-500 via-amber-200 to-amber-400 transition-[width] duration-75 ease-out"
              style={{ width: `${progress}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] font-medium text-amber-100/80">
            <span>{LOADING_MESSAGES[stepIndex]}</span>
            <span className="font-mono text-amber-200/90">{progress}%</span>
          </div>
        </div>
      </div>
    </div>
  );
}

# PROOFTRAIL — 4-Minute Live Demo & Judging Script

1. **Hook (30s):** Open an existing repo test summary vs. PROOFTRAIL. Point out the gap: *"12 tests passed tells a judge nothing about whether participant CSV export works or whether 3 claimed features have zero tests."*
2. **Controlled Target App (30s):** Open `apps/demo-target` (`JIIT EventHub`) and show that registration/listing work while **Export CSV** intentionally returns `HTTP 500`.
3. **Create Project & Seed Claims (45s):**
   - Sign in on PROOFTRAIL (`/login`).
   - Create a project pointing to the deployed `demo-target` URL.
   - Click **Seed EventHub Demo (C1–C6)** to populate 6 product claims (`C1`–`C6`) and 5 constrained JSON tests (`C6` intentionally left with 0 tests).
4. **Live Playwright Execution (60s):**
   - Click **Verify All Tests** on Project Overview.
   - Open one queued/running execution (`/projects/[id]/runs/[runId]`) and watch live polling transition `queued -> running -> passed / failed`.
   - Open `C5` (`Export participants CSV`): highlight `Assertion Failure (Product)` vs `Infrastructure Error`, the `HTTP 500` failed request log, console errors, and `failure.png` screenshot + `trace.zip`.
5. **Hero Payoff — Public Verification Report (45s):**
   - Enable **Shareable Verification Report** and open `/report/[publicSlug]` in an incognito window.
   - Show the honest breakdown: `4 Verified`, `1 Failed (C5)`, `1 Untested (C6)` + SHA-256 checksums + explicit **Limitations of Verification** banner.
   - Emphasize security: constrained JSON DSL (no arbitrary JS), DNS/IP SSRF guard, and private Storage signed URLs.

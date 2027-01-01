# PROOFTRAIL

> **Don't just claim it works. Show the evidence.**

PROOFTRAIL is an open-source, claim-first software verification platform that turns any deployed web application URL into independently executed Playwright tests, actionable developer diagnostics, and SHA-256-checksummed visual evidence.

- **Live App:** [prooftrail-web-flame.vercel.app](https://prooftrail-web-flame.vercel.app)
- **Repository:** [github.com/Only1Dev/Proof_Trail](https://github.com/Only1Dev/Proof_Trail)
- **Contact:** [work.shivamaroraa@gmail.com](mailto:work.shivamaroraa@gmail.com)
- **Built for:** Inner Circle Hack '26 — JIIT

---

## Why PROOFTRAIL Exists

Conventional test suites report *passed vs. failed tests* (`12 passed, 2 failed`), leaving evaluators, judges, clients, and open-source users guessing:
- **Which advertised features** were actually verified?
- **Which features** have **zero** tests (`Untested`)?
- Did a check fail because the **product broke**, or because the **host rate-limited / challenged / timed out** (`Inconclusive`)?

PROOFTRAIL flips reporting from **test-suite-centric** to **claim-centric**:

```text
Feature Claim  -->  Constrained JSON Test  -->  Isolated Playwright Run  -->  SHA-256 Evidence  -->  Honest Verdict
```

---

## Key Features

- **1-Click URL-to-Report Verification:** Paste any deployed URL (or optional GitHub repo link) — no Playwright scripts, CLI setup, or secret tokens required.
- **Depth-2 SPA Exploration & Smart Discovery:** Scans real headings, inputs, buttons, modals, and internal routes — skipping utility/theme toggles and exploring one level deeper into workspace screens. Uses optional **Gemini (`gemini-helium`)** claim discovery with deterministic fallback when no API key is set.
- **Claim-First Coverage Ledger:** Tracks `Verified`, `Failed`, `Partially verified`, `Untested`, and `Inconclusive` statuses with strict precedence and vacuous-truth protection (`0` linked tests never report `Verified`).
- **Developer Diagnostics & Recommended Fixes:** Aggregates **console errors**, **failed network requests (`HTTP 4xx/5xx`, CORS)**, and **step timings (`ms`)** — plus a **direct-route `HTTP 404` probe** that catches SPA deep-link/refresh bugs (e.g. missing `vercel.json` rewrites) even when in-app link clicks pass.
- **Zero-Code Constrained Test DSL:** Visual step builder (`navigate`, `click`, `fill`, `select`, `waitFor`, `assertText`, `assertUrl`, `assertVisible`, `screenshot`) using accessible locators (`role`, `label`, `placeholder`, `text`, `testId`). Zero arbitrary JS or shell execution.
- **Honest Failure Classification:** Separates real product failures (`assertion_failed`, `element_not_found`, `navigation_error`) from transient hosting/infrastructure issues (`HTTP 429`, `502/503/504`, timeouts, Cloudflare bot challenges) marked **`Inconclusive`**.
- **Tamper-Evident Public Reports & Auth:** One-click **Google OAuth** + Email/Password via Supabase Auth, private-by-default evidence with optional read-only public report links (`/report/[publicSlug]`), SHA-256 artifact checksums, downloadable `trace.zip`, and a **30-day Recently Deleted** safety net.
- **SSRF & Sandbox Guardrails:** DNS pre-resolution checks, private/reserved IPv4 & IPv6 CIDR blocking, redirect inspection, per-step/overall timeouts, and isolated `BrowserContext` cleanup.

---

## Architecture

```text
apps/web (Next.js + Tailwind on Vercel)  --->  Supabase (PostgreSQL + Auth + RLS + Private Storage)
                                                    ^
                                                    | atomic lease RPC (FOR UPDATE SKIP LOCKED)
apps/worker (Playwright Docker on Railway)  --------+---> Target Web Application (HTTPS)
```

| Package / App | Responsibility |
| :--- | :--- |
| `packages/shared` | Zod DSL schemas, claim verification precedence engine, SSRF CIDR/host validators, API contracts |
| `apps/web` | Next.js App Router dashboard, visual step builder, execution monitor, diagnostics report UI, Google OAuth |
| `apps/worker` | Persistent Playwright Chromium daemon, depth-2 SPA scanner, DNS/SSRF guard, Storage uploader, lease reaper |
| `apps/demo-target` | Controlled JIIT EventHub app with working registration/listing flows and a deliberately broken CSV export (`HTTP 500`) |
| `supabase/migrations` | Normalized Postgres schema, strict owner RLS policies, private `evidence` bucket, worker queue RPCs, soft delete |

---

## Quickstart (Local Development)

### 1. Prerequisites
- Node.js `>= 22.0.0`
- npm `>= 10`
- A free [Supabase](https://supabase.com) project (PostgreSQL, Auth, Storage)

### 2. Install & Verify Locally (No Cloud Keys Needed)

```bash
npm install
npm run typecheck
npm test
npm run demo:local
```

`npm test` validates the shared DSL, SSRF rules, claim precedence logic, README parser, demo target endpoints, CI script, and runs a full Playwright integration suite.  
`npm run demo:local` boots `apps/demo-target`, executes all 5 EventHub Playwright workflows + 1 unlinked claim (`C6`), and generates a real local HTML report with SHA-256 screenshots and `trace.zip` files in `output/local-demo/report.html`.

### 3. Configure Supabase & Environment Variables

1. Run the SQL migrations in `supabase/migrations/` in order:
   - `001_schema.sql`
   - `002_rls_and_storage.sql`
   - `003_worker_rpc.sql`
   - `004_ci_tokens.sql`
   - `005_page_scans.sql`
   - `006_soft_delete.sql`
   *(or paste `supabase/COMBINED_SETUP.sql` inside your Supabase SQL Editor).*
2. *(Optional)* Enable **Google OAuth** under **Supabase → Authentication → Providers → Google**, and add `https://<your-domain>/auth/callback` to **URL Configuration → Redirect URLs**.
3. Copy `.env.example` into:
   - `apps/web/.env.local` (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_APP_URL`, optional `GEMINI_API_KEY`)
   - `apps/worker/.env` (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `ALLOW_LOCAL_TARGETS=true` only for local dev)

### 4. Start All Services

```bash
# Terminal 1: Sample demo target (http://127.0.0.1:3005)
npm run dev:demo

# Terminal 2: Next.js web app (http://localhost:3000)
npm run dev:web

# Terminal 3: Playwright execution worker
npm run dev:worker
```

---

## Production Deployment

- **Frontend (`apps/web`) & Demo Target (`apps/demo-target`):** Deployed on Vercel Hobby.
- **Database, Auth & Private Storage:** Supabase Free (`500 MB` DB, `1 GB` Storage).
- **24/7 Playwright Worker (`apps/worker`):** Deployed via [`apps/worker/Dockerfile`](apps/worker/Dockerfile) on **Railway** (`>= 1 GB` RAM recommended, `MAX_CONCURRENT_RUNS=1`, `ALLOW_LOCAL_TARGETS=false`).

See [docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md) and [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) for full details.

---

## GitHub Actions & CI/CD Trigger

For apps behind staging auth, firewalls, or anti-bot challenges, GitHub Actions runs build/deploy inside GitHub's runner and invokes `.github/actions/verify/action.yml`:

1. On any PROOFTRAIL project overview page, expand **Advanced: Automated GitHub Actions CI/CD**, generate a scoped **Project CI Token** (`pt_ci_...`), and store it as the `PROOFTRAIL_CI_TOKEN` GitHub secret.
2. Add `.github/workflows/prooftrail.yml` referencing `Only1Dev/Proof_Trail/.github/actions/verify@main`.
3. PROOFTRAIL enqueues the project's tests (`POST /api/ci/trigger`), polls until the Playwright worker completes (`GET /api/ci/runs/[id]`), writes the Claim Coverage table to `$GITHUB_STEP_SUMMARY`, and enforces the quality gate.

---

## Verification Boundaries & Honest Limitations

PROOFTRAIL proves **what the Playwright browser observed at a recorded timestamp under a specific frozen JSON test definition**. It does **not** bypass CAPTCHAs or Cloudflare anti-bot challenges, and it does **not** certify an application as bug-free or penetration-tested. See [SECURITY.md](./SECURITY.md) for the complete threat model.

---

## Contributing & License

Contributions are welcome — see [CONTRIBUTING.md](./CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md).  
Licensed under the **MIT License** — see [LICENSE](./LICENSE).

# PROOFTRAIL

> **Don't just claim it works. Show the evidence.**

PROOFTRAIL is an open-source, claim-first software verification platform that connects advertised application workflows to independently executed Playwright tests, immutable step-by-step telemetry, and SHA-256-checksummed visual evidence.

---

## Why PROOFTRAIL Exists

Conventional test suites report *passed vs. failed tests* (`12 passed, 2 failed`), leaving evaluators, judges, clients, and open-source users guessing:
- **Which product claims** were actually verified?
- **Which advertised features** have **zero** tests (`Untested`)?
- Did a check fail because the **product broke**, or because the **test browser crashed / timed out** (`Inconclusive`)?

PROOFTRAIL flips reporting from **test-suite-centric** to **claim-centric**:

```text
Feature Claim  -->  Constrained JSON Test  -->  Isolated Playwright Run  -->  SHA-256 Evidence  -->  Honest Verdict
```

---

## Key Features

- **Claim-First Coverage Ledger:** Tracks `Verified`, `Failed`, `Partially verified`, `Untested`, and `Inconclusive` statuses with strict precedence and vacuous-truth protection (`0` linked tests never report `Verified`).
- **Zero-Code Constrained Test DSL:** Visual step builder (`navigate`, `click`, `fill`, `select`, `waitFor`, `assertText`, `assertUrl`, `assertVisible`, `screenshot`) using accessible locators (`role`, `label`, `placeholder`, `text`, `testId`). Zero arbitrary JS or shell execution.
- **Immutable Run Snapshots:** Every execution snapshots `steps_json`, `definition_sha256`, `target_url_snapshot`, and linked claims (`run_claim_links`) so later edits never rewrite historical verdicts.
- **Honest Failure Classification:** Separates product failures (`assertion_failed`, `element_not_found`, `navigation_error`) from infrastructure faults (`timeout`, `browser_crash`, `infrastructure_error`, `invalid_definition`).
- **Tamper-Evident Public Verification Reports:** Owner-controlled shareable report URL (`/report/[publicSlug]`) with short-lived signed Storage URLs, SHA-256 artifact checksums, console/network failures, and downloadable `trace.zip`.
- **SSRF & Sandbox Guardrails:** DNS pre-resolution checks, private/reserved IPv4 & IPv6 CIDR blocking, redirect inspection, per-step/overall timeouts, and isolated `BrowserContext` cleanup.

---

## Architecture

```text
apps/web (Next.js + Tailwind)  --->  Supabase (PostgreSQL + Auth + RLS + Private Storage)
                                           ^
                                           | atomic lease RPC (`FOR UPDATE SKIP LOCKED`)
apps/worker (Node.js + Playwright Docker) -+---> Target Web Application (HTTPS)
```

| Package / App | Responsibility |
| :--- | :--- |
| `packages/shared` | Zod DSL schemas, claim verification precedence engine, SSRF CIDR/host validators, API contracts |
| `apps/web` | Next.js App Router dashboard, visual step builder, execution monitor, sanitized public report UI |
| `apps/worker` | Persistent Playwright execution daemon, DNS/SSRF guard, direct Storage uploader, lease reaper |
| `apps/demo-target` | Sample JIIT EventHub app with working registration/listing flows and a deliberately broken CSV export (`HTTP 500`) |
| `supabase/migrations` | Normalized Postgres tables, strict owner RLS policies, private `evidence` bucket, worker queue RPCs |

---

## Quickstart (Local Development)

### 1. Prerequisites
- Node.js `>= 22.0.0`
- npm `>= 10`
- A free [Supabase](https://supabase.com) project (for PostgreSQL, Auth, and Storage)

### 2. Install & Verify Locally (No Cloud Keys Needed!)

```bash
npm install
npm run typecheck
npm test
npm run demo:local
```

`npm test` validates the shared DSL, SSRF rules, claim precedence logic, demo target endpoints, and runs a full Playwright integration suite.  
`npm run demo:local` boots `apps/demo-target`, executes all 5 EventHub Playwright workflows + 1 unlinked claim (`C6`), and generates a real local HTML report with SHA-256 screenshots and `trace.zip` files in `output/local-demo/report.html`.

### 3. Configure Supabase & Environment Variables

1. Run the SQL files in `supabase/migrations/` in order (`001_schema.sql`, `002_rls_and_storage.sql`, `003_worker_rpc.sql`, `004_ci_tokens.sql`, `005_page_scans.sql`) — or paste `supabase/COMBINED_SETUP.sql` — inside your Supabase SQL Editor.
2. Copy `.env.example` into:
   - `apps/web/.env.local` (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_APP_URL`)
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

## Deployment Notes & Resource Guidance

- **Frontend (`apps/web`) & Demo Target (`apps/demo-target`):** Deploy cleanly to Vercel Hobby (`$0`).
- **Database, Auth & Private Evidence Storage:** Supabase Free (`500 MB` DB, `1 GB` Storage — sufficient for ~400+ screenshot+trace runs).
- **Playwright Worker (`apps/worker`):** Deploy via `apps/worker/Dockerfile`. Avoid `512 MB` free container tiers for Playwright—headroom of **`>= 1 GB` RAM** with `MAX_CONCURRENT_RUNS=1` prevents Chromium `OOMKilled` errors.

---

## GitHub Actions & CI/CD Trigger

Instead of cloning or executing untrusted repository code on PROOFTRAIL servers, GitHub Actions runs build/deploy in GitHub's own runner and invokes the official composite action (`.github/actions/verify/action.yml`):

1. On any PROOFTRAIL project overview page, generate a scoped **Project CI Token** (`pt_ci_...`) and add it to your repository as the `PROOFTRAIL_CI_TOKEN` secret.
2. Add `.github/workflows/prooftrail.yml` referencing `Only1Dev/Proof_Trail/.github/actions/verify@main` (optionally passing a preview `target-url`).
3. PROOFTRAIL enqueues the project's tests (`POST /api/ci/trigger`), polls until the Playwright worker completes (`GET /api/ci/runs/[id]`), writes the Claim Coverage table to `$GITHUB_STEP_SUMMARY`, and enforces the quality gate (`fail-on-failure: "true"`).

---

## Verification Boundaries & Honest Limitations

PROOFTRAIL proves **what the Playwright browser observed at a recorded timestamp under a specific frozen JSON test definition**. It does **not** prove an application is bug-free, accessible across all viewports/browsers, or secure against penetration attacks. See [SECURITY.md](./SECURITY.md) for the complete threat model.

---

## License

MIT — see [LICENSE](./LICENSE).

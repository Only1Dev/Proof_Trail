# PROOFTRAIL Architecture & Threat Model

## System Overview

PROOFTRAIL separates **claim & report orchestration** (`apps/web` on Next.js) from **untrusted browser execution** (`apps/worker` running isolated Playwright Chromium sessions).

```mermaid
flowchart LR
    User["Developer / Reviewer"] -->|"HTTPS"| Web["apps/web (Next.js App + API)"]
    Web -->|"Auth & RLS Queries"| DB["Supabase PostgreSQL"]
    Web -->|"Signed Read URLs"| Storage["Supabase Private Storage"]
    Worker["apps/worker (Playwright Docker)"] -->|"Atomic Lease RPC"| DB
    Worker -->|"SSRF-Checked HTTPS"| Target["Deployed Web Application"]
    Worker -->|"Direct Upload + SHA-256"| Storage
```

## Core Design Principles

1. **PostgreSQL as Lightweight Queue (`003_worker_rpc.sql`)**
   - `claim_next_test_run()` uses `FOR UPDATE SKIP LOCKED` with a lease expiration (`lease_expires_at`).
   - `renew_run_lease()` sends periodic heartbeats during active Playwright runs.
   - `reap_stale_runs()` transitions crashed or timed-out runs to `inconclusive` (`infrastructure_error` / `timeout`).

2. **Immutable Execution Snapshots**
   - Queuing a run freezes `target_url_snapshot`, `steps_snapshot_json`, `definition_sha256`, `definition_version`, and `run_claim_links`.
   - Editing a test case or claim later increments `definition_version` and marks stale verifications for re-execution without tampering with historical evidence.

3. **Claim Verification Precedence (`packages/shared/src/status.ts`)**
   - `0` enabled required tests -> `untested` (prevents vacuous truth).
   - Tests with `0` assertion steps are rejected before saving or running.
   - Precedence: `failed` > `inconclusive` > `verified` > `partially_verified` > `untested`.

4. **Security & Isolation**
   - **Constrained DSL:** Only approved ARIA/accessible actions; no arbitrary JavaScript or shell execution.
   - **Multi-Layer SSRF Protection:** Syntax validation + DNS resolution checks (`dns.lookup({ all: true })`) + private/loopback/metadata CIDR blocking + Playwright subresource/redirect checks.
   - **Private Storage:** Evidence objects are never public; signed URLs expire in 15 minutes and are minted server-side only for the owner or when `projects.is_public_report = true`.

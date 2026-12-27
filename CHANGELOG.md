# Changelog

## 0.1.0 (2026-12-27)
- Initial open-source release for Inner Circle Hack '26 (JIIT).
- Added `@prooftrail/shared` with constrained Zod JSON test DSL, deterministic claim verification precedence engine (`verified`, `failed`, `partially_verified`, `untested`, `inconclusive`), and SSRF host/CIDR validator.
- Added `supabase/migrations` (`001_schema.sql`, `002_rls_and_storage.sql`, `003_worker_rpc.sql`) with owner-scoped RLS, private `evidence` bucket, and `FOR UPDATE SKIP LOCKED` worker RPCs.
- Added `@prooftrail/worker` Playwright execution daemon with DNS resolution & redirect SSRF defense, SHA-256 artifact hashing, `trace.zip` recording, and lease heartbeats.
- Added `@prooftrail/web` Next.js App Router dashboard, claims manager, visual test builder, live execution monitor, and public verification report viewer.
- Added `@prooftrail/demo-target` controlled EventHub target application with working registration/event flows and a deliberately failing `/api/export` endpoint (`HTTP 500`).

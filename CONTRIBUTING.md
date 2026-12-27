# Contributing to PROOFTRAIL

Thank you for contributing to PROOFTRAIL!

## Workspace Structure
- `packages/shared` — Zod DSL schemas, claim verification precedence engine, SSRF core validators, shared DTO types.
- `apps/web` — Next.js App Router dashboard, visual test builder, execution monitor, and public verification reports.
- `apps/worker` — Standalone Node.js + Playwright execution worker.
- `apps/demo-target` — Controlled EventHub sample application with working and deliberately broken flows.
- `supabase/migrations` — Normalized PostgreSQL schema, Row Level Security policies, private storage bucket, and worker RPCs.

## Local Development Checks
Before opening a pull request, ensure all checks pass:

```bash
npm install
npm run typecheck
npm test
npm run build
```

## Non-Negotiable Engineering Rules
1. Never introduce arbitrary user JavaScript execution or shell execution in test definitions.
2. Never hardcode passing results or fabricate execution evidence.
3. Keep all verification statuses honest (`untested`, `verified`, `failed`, `partially_verified`, `inconclusive`).
4. Never commit `.env*` secrets or expose `SUPABASE_SERVICE_ROLE_KEY` to client bundles.

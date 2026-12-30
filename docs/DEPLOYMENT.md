# Deploying PROOFTRAIL (Zero-Cost Hackathon Stack)

## 1. Supabase (Database, Auth, Private Storage)
1. Create a free project at [supabase.com](https://supabase.com).
2. In **SQL Editor**, run in order:
   - `supabase/migrations/001_schema.sql`
   - `supabase/migrations/002_rls_and_storage.sql`
   - `supabase/migrations/003_worker_rpc.sql`
   - `supabase/migrations/004_ci_tokens.sql`
   - `supabase/migrations/005_page_scans.sql`
   (Or run `supabase/COMBINED_SETUP.sql` once.)
3. Copy from **Project Settings → API**:
   - `Project URL` (`NEXT_PUBLIC_SUPABASE_URL` / `SUPABASE_URL`)
   - `anon` key (`NEXT_PUBLIC_SUPABASE_ANON_KEY`)
   - `service_role` key (`SUPABASE_SERVICE_ROLE_KEY`) — **keep strictly server/worker-side**.

## 2. Demo Target App (`apps/demo-target` → Vercel)
1. Import this repo on Vercel as a new project with **Root Directory** = `apps/demo-target`.
2. Set `DEMO_SESSION_SECRET` to a random 32+ character string.
3. Deploy and note the live HTTPS URL (e.g., `https://prooftrail-demo.vercel.app`).

## 3. Main Web App (`apps/web` → Vercel)
1. Import this repo on Vercel with **Root Directory** = `apps/web` (leave Build Command as `npm run build` or monorepo root install).
2. Set environment variables:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `NEXT_PUBLIC_APP_URL` = your deployed Vercel URL
   - *(Optional)* `GEMINI_API_KEY` — enables **Optional Gemini Step Drafter** in the Visual Test Builder (`gemini-helium`)
   - *(Optional)* `GITHUB_TOKEN` — increases GitHub API rate limits for README claim discovery & commit SHA pinning
3. Deploy and add the deployed URL to Supabase **Authentication → URL Configuration → Site URL**.

## 4. Playwright Worker (`apps/worker` → Railway / Docker Host)
> **RAM Requirement:** Allocate **`>= 1 GB` RAM** (e.g., Railway 30-day Trial or Hobby `$5/mo`). `512 MB` free tiers risk Chromium `OOMKilled` crashes.

1. Deploy using `apps/worker/Dockerfile` with **Root Directory** = `/` (repository root, because the Dockerfile copies `packages/shared` + `apps/worker`).
2. Set worker environment variables:
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `MAX_CONCURRENT_RUNS=1`
   - `ALLOW_LOCAL_TARGETS=false`
3. Verify startup logs show `[worker:worker-...] Started (maxConcurrent=1, ...)`.

## 5. GitHub Actions CI Trigger
1. Ensure `supabase/migrations/004_ci_tokens.sql` has been applied in Supabase.
2. In your PROOFTRAIL project overview, generate a scoped CI token (`pt_ci_...`) and add it to your target repository secrets as `PROOFTRAIL_CI_TOKEN`.
3. Use `Only1Dev/Proof_Trail/.github/actions/verify@main` in `.github/workflows/prooftrail.yml` (copyable from the project overview page).

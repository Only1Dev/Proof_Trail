# Supabase Database Setup

Run the migrations below **in order** using either the Supabase SQL Editor or the Supabase CLI (`supabase db push`):

1. `migrations/001_schema.sql` — Creates normalized tables (`profiles`, `projects`, `claims`, `test_cases`, `claim_test_links`, `verification_runs`, `test_runs`, `run_claim_links`, `test_results`, `evidence`), indexes, and `updated_at` triggers.
2. `migrations/002_rls_and_storage.sql` — Creates the `on_auth_user_created` profile trigger, enables strict Row Level Security across every table, and creates the **private** `evidence` storage bucket (`public = false`).
3. `migrations/003_worker_rpc.sql` — Creates `service_role`-only worker functions (`claim_next_test_run`, `renew_run_lease`, `sync_verification_run_status`, `reap_stale_runs`) with `FOR UPDATE SKIP LOCKED`.
4. `migrations/004_ci_tokens.sql` — Adds scoped `project_ci_tokens` table (SHA-256 token hashes + owner RLS) and CI provenance columns (`trigger_source`, `git_sha`, `git_ref`, `target_url_override`) on `verification_runs`.
5. `migrations/005_page_scans.sql` — Adds `page_scans` table and `claim_next_page_scan` worker RPC for the zero-AI Live Page Element Scanner.
6. `migrations/006_soft_delete.sql` — Adds `deleted_at` column on `projects` for 30-day Recently Deleted retention and recovery.

Or paste `COMBINED_SETUP.sql` in one shot to run all 6 migrations together.

-- === supabase\migrations\001_schema.sql ===
-- PROOFTRAIL Initial Normalized Schema
-- Run via Supabase SQL Editor or `supabase db push`

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text NOT NULL DEFAULT 'Developer',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 100),
  description text NOT NULL DEFAULT '',
  application_url text NOT NULL,
  github_url text,
  is_public_report boolean NOT NULL DEFAULT false,
  public_slug text UNIQUE,
  public_enabled_at timestamptz,
  verification_policy_json jsonb NOT NULL DEFAULT '{"requireFreshDefinition":true,"requireAssertions":true,"treatInconclusiveAsBlocking":true}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  code text NOT NULL CHECK (code ~ '^[A-Za-z0-9_-]{1,20}$'),
  title text NOT NULL CHECK (char_length(title) BETWEEN 2 AND 160),
  description text NOT NULL DEFAULT '',
  expected_behaviour text NOT NULL,
  priority text NOT NULL DEFAULT 'high' CHECK (priority IN ('critical', 'high', 'medium', 'low')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, code)
);

CREATE TABLE IF NOT EXISTS public.test_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120),
  description text NOT NULL DEFAULT '',
  steps_json jsonb NOT NULL,
  definition_version integer NOT NULL DEFAULT 1 CHECK (definition_version >= 1),
  definition_sha256 text NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.claim_test_links (
  claim_id uuid NOT NULL REFERENCES public.claims(id) ON DELETE CASCADE,
  test_case_id uuid NOT NULL REFERENCES public.test_cases(id) ON DELETE CASCADE,
  required_for_verification boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (claim_id, test_case_id)
);

CREATE TABLE IF NOT EXISTS public.verification_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  triggered_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'passed', 'failed', 'inconclusive')),
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  summary_json jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.test_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  verification_run_id uuid REFERENCES public.verification_runs(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  test_case_id uuid REFERENCES public.test_cases(id) ON DELETE SET NULL,
  test_name_snapshot text NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'passed', 'failed', 'inconclusive')),
  error_category text NOT NULL DEFAULT 'none' CHECK (
    error_category IN (
      'none',
      'assertion_failed',
      'element_not_found',
      'navigation_error',
      'timeout',
      'browser_crash',
      'infrastructure_error',
      'invalid_definition'
    )
  ),
  target_url_snapshot text NOT NULL,
  steps_snapshot_json jsonb NOT NULL,
  definition_sha256 text NOT NULL,
  definition_version integer NOT NULL DEFAULT 1,
  worker_id text,
  lease_expires_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  environment_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  error_summary text,
  console_errors_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  failed_requests_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Frozen mapping of which claims a run evaluated at execution start
CREATE TABLE IF NOT EXISTS public.run_claim_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  test_run_id uuid NOT NULL REFERENCES public.test_runs(id) ON DELETE CASCADE,
  claim_id uuid REFERENCES public.claims(id) ON DELETE SET NULL,
  claim_code_snapshot text NOT NULL,
  claim_title_snapshot text NOT NULL,
  required_for_verification boolean NOT NULL DEFAULT true,
  UNIQUE (test_run_id, claim_id)
);

CREATE TABLE IF NOT EXISTS public.test_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  test_run_id uuid NOT NULL REFERENCES public.test_runs(id) ON DELETE CASCADE,
  step_index integer NOT NULL CHECK (step_index >= 0),
  action text NOT NULL,
  status text NOT NULL CHECK (status IN ('passed', 'failed', 'skipped')),
  duration_ms integer NOT NULL DEFAULT 0 CHECK (duration_ms >= 0),
  actual_result text NOT NULL,
  expected_result text NOT NULL,
  error_category text NOT NULL DEFAULT 'none',
  error_message text,
  executed_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  test_run_id uuid NOT NULL REFERENCES public.test_runs(id) ON DELETE CASCADE,
  test_result_id uuid REFERENCES public.test_results(id) ON DELETE SET NULL,
  evidence_type text NOT NULL CHECK (evidence_type IN ('screenshot', 'trace')),
  file_name text NOT NULL,
  storage_path text NOT NULL,
  size_bytes bigint NOT NULL DEFAULT 0 CHECK (size_bytes >= 0),
  sha256 text NOT NULL,
  captured_at timestamptz NOT NULL DEFAULT now(),
  metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_projects_owner ON public.projects(owner_id);
CREATE INDEX IF NOT EXISTS idx_claims_project ON public.claims(project_id, code);
CREATE INDEX IF NOT EXISTS idx_test_cases_project ON public.test_cases(project_id);
CREATE INDEX IF NOT EXISTS idx_claim_test_links_test ON public.claim_test_links(test_case_id);
CREATE INDEX IF NOT EXISTS idx_verification_runs_project ON public.verification_runs(project_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_test_runs_queue ON public.test_runs(status, created_at ASC) WHERE status IN ('queued', 'running');
CREATE INDEX IF NOT EXISTS idx_test_runs_project ON public.test_runs(project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_test_runs_case ON public.test_runs(test_case_id, completed_at DESC);
CREATE INDEX IF NOT EXISTS idx_run_claim_links_claim ON public.run_claim_links(claim_id);
CREATE INDEX IF NOT EXISTS idx_test_results_run ON public.test_results(test_run_id, step_index);
CREATE INDEX IF NOT EXISTS idx_evidence_run ON public.evidence(test_run_id);

-- Updated_at triggers
DROP TRIGGER IF EXISTS trg_projects_updated_at ON public.projects;
CREATE TRIGGER trg_projects_updated_at BEFORE UPDATE ON public.projects FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_claims_updated_at ON public.claims;
CREATE TRIGGER trg_claims_updated_at BEFORE UPDATE ON public.claims FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_test_cases_updated_at ON public.test_cases;
CREATE TRIGGER trg_test_cases_updated_at BEFORE UPDATE ON public.test_cases FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- === supabase\migrations\002_rls_and_storage.sql ===
-- PROOFTRAIL Row Level Security, Auto-Profile Trigger, and Private Storage Bucket

-- 1. Create profile automatically when a Supabase user signs up
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, display_name)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data ->> 'display_name', split_part(NEW.email, '@', 1), 'Developer')
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Backfill profiles for any auth users created before migrations ran
INSERT INTO public.profiles (id, display_name)
SELECT
  u.id,
  COALESCE(u.raw_user_meta_data ->> 'display_name', split_part(u.email, '@', 1), 'Developer')
FROM auth.users u
ON CONFLICT (id) DO NOTHING;

-- 2. Enable RLS on all tables (deny by default)
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.test_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.claim_test_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.test_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.run_claim_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.test_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.evidence ENABLE ROW LEVEL SECURITY;

-- Profiles: users can view/update only their own profile
DROP POLICY IF EXISTS "profiles_select_own" ON public.profiles;
CREATE POLICY "profiles_select_own" ON public.profiles
  FOR SELECT USING (auth.uid() = id);
DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own" ON public.profiles
  FOR UPDATE USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

-- Projects: owner full CRUD
DROP POLICY IF EXISTS "projects_owner_all" ON public.projects;
CREATE POLICY "projects_owner_all" ON public.projects
  FOR ALL USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

-- Helper check pattern: project belongs to auth.uid()
DROP POLICY IF EXISTS "claims_owner_all" ON public.claims;
CREATE POLICY "claims_owner_all" ON public.claims
  FOR ALL
  USING (EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.owner_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.owner_id = auth.uid()));

DROP POLICY IF EXISTS "test_cases_owner_all" ON public.test_cases;
CREATE POLICY "test_cases_owner_all" ON public.test_cases
  FOR ALL
  USING (EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.owner_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.owner_id = auth.uid()));

DROP POLICY IF EXISTS "claim_test_links_owner_all" ON public.claim_test_links;
CREATE POLICY "claim_test_links_owner_all" ON public.claim_test_links
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.claims c
      JOIN public.projects p ON p.id = c.project_id
      WHERE c.id = claim_id AND p.owner_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.claims c
      JOIN public.projects p ON p.id = c.project_id
      WHERE c.id = claim_id AND p.owner_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "verification_runs_owner_all" ON public.verification_runs;
CREATE POLICY "verification_runs_owner_all" ON public.verification_runs
  FOR ALL
  USING (EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.owner_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.owner_id = auth.uid()));

DROP POLICY IF EXISTS "test_runs_owner_select_insert" ON public.test_runs;
CREATE POLICY "test_runs_owner_select_insert" ON public.test_runs
  FOR SELECT
  USING (EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.owner_id = auth.uid()));

DROP POLICY IF EXISTS "test_runs_owner_insert" ON public.test_runs;
CREATE POLICY "test_runs_owner_insert" ON public.test_runs
  FOR INSERT
  WITH CHECK (EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.owner_id = auth.uid()));

DROP POLICY IF EXISTS "run_claim_links_owner_select_insert" ON public.run_claim_links;
CREATE POLICY "run_claim_links_owner_select_insert" ON public.run_claim_links
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.test_runs r
      JOIN public.projects p ON p.id = r.project_id
      WHERE r.id = test_run_id AND p.owner_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "run_claim_links_owner_insert" ON public.run_claim_links;
CREATE POLICY "run_claim_links_owner_insert" ON public.run_claim_links
  FOR INSERT
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.test_runs r
      JOIN public.projects p ON p.id = r.project_id
      WHERE r.id = test_run_id AND p.owner_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "test_results_owner_select" ON public.test_results;
CREATE POLICY "test_results_owner_select" ON public.test_results
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.test_runs r
      JOIN public.projects p ON p.id = r.project_id
      WHERE r.id = test_run_id AND p.owner_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "evidence_owner_select" ON public.evidence;
CREATE POLICY "evidence_owner_select" ON public.evidence
  FOR SELECT
  USING (EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.owner_id = auth.uid()));

-- 3. Private Evidence Storage Bucket (never public; server issues short-lived signed URLs)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'evidence',
  'evidence',
  false,
  26214400,
  ARRAY['image/png', 'application/zip', 'application/json']
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 26214400,
  allowed_mime_types = ARRAY['image/png', 'application/zip', 'application/json'];

-- Storage path convention: <project_id>/<test_run_id>/<filename>
DROP POLICY IF EXISTS "evidence_bucket_owner_read" ON storage.objects;
CREATE POLICY "evidence_bucket_owner_read" ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'evidence'
    AND EXISTS (
      SELECT 1 FROM public.projects p
      WHERE p.id::text = (storage.foldername(name))[1]
        AND p.owner_id = auth.uid()
    )
  );

-- === supabase\migrations\003_worker_rpc.sql ===
-- PROOFTRAIL Worker Queue & Lease Recovery RPCs
-- Intended to be executed with SUPABASE_SERVICE_ROLE_KEY inside apps/worker

CREATE OR REPLACE FUNCTION public.claim_next_test_run(
  p_worker_id text,
  p_lease_seconds integer DEFAULT 90
)
RETURNS SETOF public.test_runs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  claimed_row public.test_runs%ROWTYPE;
BEGIN
  SELECT tr.*
  INTO claimed_row
  FROM public.test_runs tr
  WHERE tr.status = 'queued'
  ORDER BY tr.created_at ASC
  FOR UPDATE SKIP LOCKED
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  UPDATE public.test_runs
  SET
    status = 'running',
    worker_id = p_worker_id,
    started_at = now(),
    lease_expires_at = now() + make_interval(secs => p_lease_seconds)
  WHERE id = claimed_row.id
  RETURNING * INTO claimed_row;

  IF claimed_row.verification_run_id IS NOT NULL THEN
    UPDATE public.verification_runs
    SET status = 'running'
    WHERE id = claimed_row.verification_run_id
      AND status = 'queued';
  END IF;

  RETURN NEXT claimed_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.renew_run_lease(
  p_run_id uuid,
  p_worker_id text,
  p_lease_seconds integer DEFAULT 90
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  updated_count integer;
BEGIN
  UPDATE public.test_runs
  SET lease_expires_at = now() + make_interval(secs => p_lease_seconds)
  WHERE id = p_run_id
    AND worker_id = p_worker_id
    AND status = 'running';

  GET DIAGNOSTICS updated_count = ROW_COUNT;
  RETURN updated_count > 0;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_verification_run_status(
  p_verification_run_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  total_cnt integer;
  active_cnt integer;
  passed_cnt integer;
  failed_cnt integer;
  inconclusive_cnt integer;
  final_status text;
BEGIN
  IF p_verification_run_id IS NULL THEN
    RETURN;
  END IF;

  SELECT
    COUNT(*),
    COUNT(*) FILTER (WHERE status IN ('queued', 'running')),
    COUNT(*) FILTER (WHERE status = 'passed'),
    COUNT(*) FILTER (WHERE status = 'failed'),
    COUNT(*) FILTER (WHERE status = 'inconclusive')
  INTO total_cnt, active_cnt, passed_cnt, failed_cnt, inconclusive_cnt
  FROM public.test_runs
  WHERE verification_run_id = p_verification_run_id;

  IF total_cnt = 0 OR active_cnt > 0 THEN
    RETURN;
  END IF;

  IF failed_cnt > 0 THEN
    final_status := 'failed';
  ELSIF inconclusive_cnt > 0 THEN
    final_status := 'inconclusive';
  ELSE
    final_status := 'passed';
  END IF;

  UPDATE public.verification_runs
  SET
    status = final_status,
    completed_at = now(),
    summary_json = jsonb_build_object(
      'total', total_cnt,
      'passed', passed_cnt,
      'failed', failed_cnt,
      'inconclusive', inconclusive_cnt
    )
  WHERE id = p_verification_run_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.reap_stale_runs()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  reaped_count integer := 0;
  v_run_id uuid;
  affected_verification_ids uuid[];
BEGIN
  WITH expired_running AS (
    UPDATE public.test_runs
    SET
      status = 'inconclusive',
      error_category = 'infrastructure_error',
      error_summary = 'Worker lease expired before completion (worker crashed or restarted).',
      completed_at = now()
    WHERE status = 'running'
      AND lease_expires_at IS NOT NULL
      AND lease_expires_at < now()
    RETURNING verification_run_id
  ),
  expired_queued AS (
    UPDATE public.test_runs
    SET
      status = 'inconclusive',
      error_category = 'timeout',
      error_summary = 'Queued run exceeded 15-minute wait budget without worker pickup.',
      completed_at = now()
    WHERE status = 'queued'
      AND created_at < now() - interval '15 minutes'
    RETURNING verification_run_id
  ),
  combined AS (
    SELECT verification_run_id FROM expired_running
    UNION ALL
    SELECT verification_run_id FROM expired_queued
  )
  SELECT COUNT(*), ARRAY_AGG(DISTINCT verification_run_id)
  INTO reaped_count, affected_verification_ids
  FROM combined;

  IF affected_verification_ids IS NOT NULL THEN
    FOREACH v_run_id IN ARRAY affected_verification_ids LOOP
      PERFORM public.sync_verification_run_status(v_run_id);
    END LOOP;
  END IF;

  RETURN reaped_count;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_next_test_run(text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.renew_run_lease(uuid, text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_verification_run_status(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.reap_stale_runs() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.claim_next_test_run(text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.renew_run_lease(uuid, text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.sync_verification_run_status(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.reap_stale_runs() TO service_role;

-- === supabase\migrations\004_ci_tokens.sql ===
-- PROOFTRAIL Phase 2: Scoped CI Tokens & GitHub Actions Trigger Metadata

CREATE TABLE IF NOT EXISTS public.project_ci_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  token_prefix text NOT NULL,
  token_hash text NOT NULL UNIQUE,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  last_used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_project_ci_tokens_project ON public.project_ci_tokens(project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_project_ci_tokens_hash ON public.project_ci_tokens(token_hash) WHERE revoked_at IS NULL;

ALTER TABLE public.project_ci_tokens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "project_ci_tokens_owner_all" ON public.project_ci_tokens;
CREATE POLICY "project_ci_tokens_owner_all" ON public.project_ci_tokens
  FOR ALL
  USING (EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.owner_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.owner_id = auth.uid()));

ALTER TABLE public.verification_runs
  ADD COLUMN IF NOT EXISTS trigger_source text NOT NULL DEFAULT 'manual' CHECK (trigger_source IN ('manual', 'github_actions')),
  ADD COLUMN IF NOT EXISTS git_sha text,
  ADD COLUMN IF NOT EXISTS git_ref text,
  ADD COLUMN IF NOT EXISTS target_url_override text;

-- === supabase\migrations\005_page_scans.sql ===
-- PROOFTRAIL Live Page Element Scanner (Zero-AI Playwright DOM Inspection)
-- Enables Test Builder to safely discover accessible buttons, inputs, links, and headings via apps/worker

CREATE TABLE IF NOT EXISTS public.page_scans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  requested_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  target_url text NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'completed', 'failed')),
  worker_id text,
  lease_expires_at timestamptz,
  result_json jsonb,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_page_scans_project_created
  ON public.page_scans (project_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_page_scans_status_created
  ON public.page_scans (status, created_at ASC);

ALTER TABLE public.page_scans ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS page_scans_owner_all ON public.page_scans;
CREATE POLICY page_scans_owner_all
  ON public.page_scans
  FOR ALL
  USING (
    EXISTS (
      SELECT 1 FROM public.projects p
      WHERE p.id = project_id AND p.owner_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.projects p
      WHERE p.id = project_id AND p.owner_id = auth.uid()
    )
  );

CREATE OR REPLACE FUNCTION public.claim_next_page_scan(
  p_worker_id text,
  p_lease_seconds integer DEFAULT 45
)
RETURNS SETOF public.page_scans
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  claimed_row public.page_scans%ROWTYPE;
BEGIN
  -- Reap stale scans that outlived their lease
  UPDATE public.page_scans
  SET
    status = 'failed',
    error_message = 'Page scan lease expired before completion.',
    completed_at = now(),
    lease_expires_at = null
  WHERE status = 'running'
    AND lease_expires_at IS NOT NULL
    AND lease_expires_at < now();

  SELECT ps.*
  INTO claimed_row
  FROM public.page_scans ps
  WHERE ps.status = 'queued'
  ORDER BY ps.created_at ASC
  FOR UPDATE SKIP LOCKED
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  UPDATE public.page_scans
  SET
    status = 'running',
    worker_id = p_worker_id,
    lease_expires_at = now() + make_interval(secs => p_lease_seconds)
  WHERE id = claimed_row.id
  RETURNING * INTO claimed_row;

  RETURN NEXT claimed_row;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_next_page_scan(text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_next_page_scan(text, integer) TO service_role;

-- === supabase\migrations\006_soft_delete.sql ===
-- PROOFTRAIL 30-Day Soft Delete ("Recently Deleted") for Projects
ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_projects_owner_deleted
  ON public.projects (owner_id, deleted_at, created_at DESC);


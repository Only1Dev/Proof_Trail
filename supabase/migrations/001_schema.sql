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

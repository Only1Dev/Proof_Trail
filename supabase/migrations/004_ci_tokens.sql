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

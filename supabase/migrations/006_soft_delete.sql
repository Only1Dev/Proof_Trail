-- PROOFTRAIL 30-Day Soft Delete ("Recently Deleted") for Projects
ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_projects_owner_deleted
  ON public.projects (owner_id, deleted_at, created_at DESC);

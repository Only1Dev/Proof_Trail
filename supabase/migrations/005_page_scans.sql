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

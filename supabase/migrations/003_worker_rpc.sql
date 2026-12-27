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

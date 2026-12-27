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

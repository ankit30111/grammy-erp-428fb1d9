-- 1. Training programs: more details, editable after creation (Ankit, 19 Dec 2026).
ALTER TABLE public.training_programs
  ADD COLUMN IF NOT EXISTS objectives text,
  ADD COLUMN IF NOT EXISTS topics text,
  ADD COLUMN IF NOT EXISTS audience text,
  ADD COLUMN IF NOT EXISTS venue text,
  ADD COLUMN IF NOT EXISTS assessment text,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
COMMENT ON COLUMN public.training_programs.objectives IS 'What the trainee should be able to do afterwards';
COMMENT ON COLUMN public.training_programs.topics IS 'Topics covered, one per line';
COMMENT ON COLUMN public.training_programs.audience IS 'Who should attend (department, role, new joiners)';
COMMENT ON COLUMN public.training_programs.assessment IS 'How completion is checked (test, practical, sign-off)';
DROP TRIGGER IF EXISTS trg_touch_updated_at ON public.training_programs;
CREATE TRIGGER trg_touch_updated_at BEFORE UPDATE ON public.training_programs
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- 2. Software release history for everyone signed in: what changed in each approved version,
--    without file paths (downloads stay in R&D, where the software is uploaded and tested).
CREATE OR REPLACE VIEW public.software_release_notes AS
SELECT r.id, r.part_id, r.version, r.approved_at, r.activated_at, r.details, r.decision_note, r.status,
       bv.version AS bom_version, au.full_name AS approved_by_name,
       (r.status = 'APPROVED' AND r.activated_at = max(r.activated_at) FILTER (WHERE r.status = 'APPROVED') OVER (PARTITION BY r.part_id)) AS in_production
  FROM public.software_releases r
  LEFT JOIN public.item_versions bv ON bv.id = r.bom_version_id
  LEFT JOIN public.user_accounts au ON au.id = r.approved_by
 WHERE r.kind = 'BRAND' AND r.approved_at IS NOT NULL AND public.has_role();
COMMENT ON VIEW public.software_release_notes IS 'Approved software versions of each brand code with what changed; no files. Readable by anyone signed in.';
REVOKE ALL ON public.software_release_notes FROM anon, PUBLIC;
GRANT SELECT ON public.software_release_notes TO authenticated;

-- Training: modules, test series, sessions, results and skills (Ankit, 20 Dec 2026).
--   program  -> modules (written lesson, video link, files / videos)
--            -> test questions (multiple choice, marks, pass mark on the program)
--            -> sessions (date, trainer, venue, signed attendance sheet)
--   employee_training: one row per employee and program = where that person stands (enrolled,
--   completed, failed), with score, answers or the scanned answer sheet, and the attempt count.
--   Passing gives the program's skill (with expiry if set) on the employee's record.
-- Tests are taken on screen (HR opens it for the employee; marked by the database) or on paper
-- (HR enters the marks and uploads the sheet).

ALTER TABLE public.training_programs
  ADD COLUMN IF NOT EXISTS skill_id uuid REFERENCES public.skills(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS pass_mark int NOT NULL DEFAULT 60 CHECK (pass_mark BETWEEN 1 AND 100),
  ADD COLUMN IF NOT EXISTS skill_valid_months int CHECK (skill_valid_months IS NULL OR skill_valid_months > 0),
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS public.training_modules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id uuid NOT NULL REFERENCES public.training_programs(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (btrim(title) <> ''),
  content text,
  video_url text,
  sort int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.training_module_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  module_id uuid NOT NULL REFERENCES public.training_modules(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'FILE' CHECK (kind IN ('FILE', 'VIDEO')),
  file_path text NOT NULL,
  file_name text NOT NULL,
  file_size bigint,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.training_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id uuid NOT NULL REFERENCES public.training_programs(id) ON DELETE CASCADE,
  question text NOT NULL CHECK (btrim(question) <> ''),
  options text[] NOT NULL CHECK (array_length(options, 1) BETWEEN 2 AND 6),
  correct_index int NOT NULL,
  marks int NOT NULL DEFAULT 1 CHECK (marks > 0),
  sort int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (correct_index >= 0 AND correct_index < array_length(options, 1))
);
CREATE TABLE IF NOT EXISTS public.training_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id uuid NOT NULL REFERENCES public.training_programs(id) ON DELETE CASCADE,
  session_date date NOT NULL,
  trainer_name text,
  venue text,
  notes text,
  attendance_path text,
  attendance_name text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS training_modules_program_idx ON public.training_modules(program_id);
CREATE INDEX IF NOT EXISTS training_questions_program_idx ON public.training_questions(program_id);
CREATE INDEX IF NOT EXISTS training_sessions_program_idx ON public.training_sessions(program_id);

ALTER TABLE public.employee_training
  ADD COLUMN IF NOT EXISTS session_id uuid REFERENCES public.training_sessions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS mode text CHECK (mode IS NULL OR mode IN ('SCREEN', 'PAPER')),
  ADD COLUMN IF NOT EXISTS answers jsonb,
  ADD COLUMN IF NOT EXISTS max_score numeric,
  ADD COLUMN IF NOT EXISTS passed boolean,
  ADD COLUMN IF NOT EXISTS attempts int NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS answer_sheet_path text,
  ADD COLUMN IF NOT EXISTS answer_sheet_name text,
  ADD COLUMN IF NOT EXISTS recorded_by uuid,
  ADD COLUMN IF NOT EXISTS recorded_at timestamptz;

DROP TRIGGER IF EXISTS trg_touch_updated_at ON public.training_modules;
CREATE TRIGGER trg_touch_updated_at BEFORE UPDATE ON public.training_modules FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Access: the HR module, like the rest of HR.
ALTER TABLE public.training_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.training_module_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.training_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.training_sessions ENABLE ROW LEVEL SECURITY;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['training_modules','training_module_files','training_questions','training_sessions'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_hr', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (public.auth_user_can_access_module(''hr'')) WITH CHECK (public.auth_user_can_access_module(''hr''))', t || '_hr', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
  END LOOP;
END $$;

INSERT INTO storage.buckets (id, name, public) VALUES ('training-materials', 'training-materials', false) ON CONFLICT (id) DO NOTHING;
DROP POLICY IF EXISTS training_materials_read ON storage.objects;
DROP POLICY IF EXISTS training_materials_insert ON storage.objects;
DROP POLICY IF EXISTS training_materials_delete ON storage.objects;
CREATE POLICY training_materials_read ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'training-materials' AND public.auth_user_can_access_module('hr'));
CREATE POLICY training_materials_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'training-materials' AND public.auth_user_can_access_module('hr'));
CREATE POLICY training_materials_delete ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'training-materials' AND public.auth_user_can_access_module('hr'));

-- The test as the trainee sees it: questions and options, no answers.
CREATE OR REPLACE FUNCTION public.training_test_paper(p_program uuid)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  IF NOT public.auth_user_can_access_module('hr') THEN RAISE EXCEPTION 'HR access needed' USING ERRCODE = '42501'; END IF;
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id', q.id, 'question', q.question, 'options', to_jsonb(q.options), 'marks', q.marks) ORDER BY q.sort, q.created_at)
                     FROM public.training_questions q WHERE q.program_id = p_program), '[]'::jsonb);
END $function$;

-- Record one employee's result for a session. On screen: the database marks the answers
-- ({question id: chosen option index}). On paper: HR gives the marks. Passing gives the skill.
CREATE OR REPLACE FUNCTION public.training_record_result(p_session uuid, p_employee uuid, p_mode text,
  p_answers jsonb DEFAULT NULL, p_score numeric DEFAULT NULL, p_sheet_path text DEFAULT NULL, p_sheet_name text DEFAULT NULL)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE s public.training_sessions; p public.training_programs; v_max numeric; v_score numeric; v_pct numeric; v_pass boolean;
BEGIN
  IF NOT public.auth_user_can_access_module('hr') THEN RAISE EXCEPTION 'HR access needed' USING ERRCODE = '42501'; END IF;
  SELECT * INTO s FROM public.training_sessions WHERE id = p_session;
  IF s.id IS NULL THEN RAISE EXCEPTION 'That session no longer exists'; END IF;
  SELECT * INTO p FROM public.training_programs WHERE id = s.program_id;
  IF NOT EXISTS (SELECT 1 FROM public.employees WHERE id = p_employee) THEN RAISE EXCEPTION 'Unknown employee'; END IF;
  SELECT sum(marks) INTO v_max FROM public.training_questions WHERE program_id = p.id;

  IF p_mode = 'SCREEN' THEN
    IF v_max IS NULL THEN RAISE EXCEPTION 'This program has no test questions yet'; END IF;
    SELECT coalesce(sum(q.marks), 0) INTO v_score FROM public.training_questions q
     WHERE q.program_id = p.id AND (p_answers ->> q.id::text) = q.correct_index::text;
  ELSIF p_mode = 'PAPER' THEN
    v_max := coalesce(v_max, 100);   -- no questions in the ERP: marks are out of 100
    IF p_score IS NULL OR p_score < 0 OR p_score > v_max THEN RAISE EXCEPTION 'Marks must be between 0 and %', v_max; END IF;
    v_score := p_score;
  ELSE
    RAISE EXCEPTION 'Mode must be SCREEN or PAPER';
  END IF;
  v_pct := round(v_score * 100 / v_max, 1);
  v_pass := v_pct >= p.pass_mark;

  INSERT INTO public.employee_training (employee_id, training_program_id, session_id, enrollment_date, completion_date, status,
       score, max_score, passed, mode, answers, attempts, answer_sheet_path, answer_sheet_name, recorded_by, recorded_at)
  VALUES (p_employee, p.id, s.id, s.session_date, CASE WHEN v_pass THEN s.session_date END, CASE WHEN v_pass THEN 'completed' ELSE 'failed' END,
          v_score, v_max, v_pass, p_mode, CASE WHEN p_mode = 'SCREEN' THEN p_answers END, 1,
          p_sheet_path, p_sheet_name, auth.uid(), now())
  ON CONFLICT (employee_id, training_program_id) DO UPDATE SET
       session_id = EXCLUDED.session_id, completion_date = EXCLUDED.completion_date, status = EXCLUDED.status,
       score = EXCLUDED.score, max_score = EXCLUDED.max_score, passed = EXCLUDED.passed, mode = EXCLUDED.mode,
       answers = EXCLUDED.answers, attempts = public.employee_training.attempts + 1,
       answer_sheet_path = coalesce(EXCLUDED.answer_sheet_path, public.employee_training.answer_sheet_path),
       answer_sheet_name = coalesce(EXCLUDED.answer_sheet_name, public.employee_training.answer_sheet_name),
       recorded_by = EXCLUDED.recorded_by, recorded_at = EXCLUDED.recorded_at;

  IF v_pass AND p.skill_id IS NOT NULL THEN
    INSERT INTO public.employee_skills (employee_id, skill_id, skill_level, acquired_date, certified, certification_expiry)
    VALUES (p_employee, p.skill_id, 'beginner', s.session_date, true,
            CASE WHEN p.skill_valid_months IS NOT NULL THEN (s.session_date + make_interval(months => p.skill_valid_months))::date END)
    ON CONFLICT (employee_id, skill_id) DO UPDATE SET certified = true, acquired_date = EXCLUDED.acquired_date,
       certification_expiry = EXCLUDED.certification_expiry;
  END IF;
  RETURN jsonb_build_object('score', v_score, 'max', v_max, 'pct', v_pct, 'passed', v_pass, 'pass_mark', p.pass_mark);
END $function$;

-- Delete a program only while nobody has a result in it; otherwise archive it.
CREATE OR REPLACE FUNCTION public.training_program_delete(p_id uuid)
 RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_name text; v_n int;
BEGIN
  IF NOT public.auth_user_can_access_module('hr') THEN RAISE EXCEPTION 'HR access needed' USING ERRCODE = '42501'; END IF;
  SELECT program_name INTO v_name FROM public.training_programs WHERE id = p_id;
  IF v_name IS NULL THEN RAISE EXCEPTION 'That program no longer exists'; END IF;
  SELECT count(*) INTO v_n FROM public.employee_training WHERE training_program_id = p_id AND score IS NOT NULL;
  IF v_n > 0 THEN
    RAISE EXCEPTION '% employee result(s) are recorded in %. Archive it instead, so their training history stays.', v_n, v_name;
  END IF;
  DELETE FROM public.training_programs WHERE id = p_id;
  RETURN v_name;
END $function$;

REVOKE ALL ON FUNCTION public.training_test_paper(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.training_record_result(uuid, uuid, text, jsonb, numeric, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.training_program_delete(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.training_test_paper(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.training_record_result(uuid, uuid, text, jsonb, numeric, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.training_program_delete(uuid) TO authenticated;

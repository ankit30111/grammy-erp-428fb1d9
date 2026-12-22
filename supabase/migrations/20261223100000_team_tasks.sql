-- Team tasks: work given to a person, mostly from meetings (Samarth, 23 Dec 2026).
--   * My Tasks so far showed only what the records themselves say is pending. These are tasks a
--     person was given: owner, due date, status, remarks, and the meeting they came from.
--   * Everyone sees and updates their own tasks. The heads (task_heads: Akshay, Anmol, Ankit,
--     Samarth) see and change every task. Being a task head gives no other right in the ERP.
--   * An owner without an ERP login keeps their name on the task; the heads look after it.
--   * team_tasks_import adds the tasks of one meeting and never adds the same task twice. It only
--     adds: it never changes or closes a task that is already there.

CREATE TABLE IF NOT EXISTS public.task_heads (
  user_id uuid PRIMARY KEY REFERENCES public.user_accounts(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.task_heads IS 'People who may see, add and change every team task. Gives no other right.';

INSERT INTO public.task_heads (user_id)
SELECT id FROM public.user_accounts WHERE username IN ('akshaym', 'anmolm', 'ankitm', 'samarthm')
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS public.team_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (btrim(title) <> ''),
  assignee_id uuid REFERENCES public.user_accounts(id) ON DELETE SET NULL,
  assignee_name text NOT NULL CHECK (btrim(assignee_name) <> ''),
  due_date date,
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'IN_PROGRESS', 'CLOSED')),
  remarks text,
  source text NOT NULL DEFAULT 'MANUAL' CHECK (source IN ('MANUAL', 'MEETING')),
  meeting_id text,
  meeting_title text,
  meeting_date date,
  source_key text,
  created_by uuid DEFAULT auth.uid(),
  updated_by uuid,
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.team_tasks IS 'A task given to a person, by hand or from a meeting. Shown in My Tasks.';
CREATE INDEX IF NOT EXISTS team_tasks_assignee_idx ON public.team_tasks (assignee_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS team_tasks_source_key_idx ON public.team_tasks (meeting_id, source_key);

CREATE OR REPLACE FUNCTION public.is_task_head()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.task_heads h JOIN public.user_accounts u ON u.id = h.user_id
                  WHERE h.user_id = auth.uid() AND u.is_active);
$$;

CREATE OR REPLACE FUNCTION public.team_tasks_stamp()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  NEW.updated_at := now();
  NEW.updated_by := auth.uid();
  IF NEW.status <> 'CLOSED' THEN NEW.closed_at := NULL;
  ELSIF TG_OP = 'INSERT' OR OLD.status <> 'CLOSED' THEN NEW.closed_at := now();
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_team_tasks_stamp ON public.team_tasks;
CREATE TRIGGER trg_team_tasks_stamp BEFORE INSERT OR UPDATE ON public.team_tasks
  FOR EACH ROW EXECUTE FUNCTION public.team_tasks_stamp();

ALTER TABLE public.task_heads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_tasks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.task_heads, public.team_tasks FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.team_tasks TO authenticated;
GRANT ALL ON public.task_heads, public.team_tasks TO service_role;

DROP POLICY IF EXISTS team_tasks_read ON public.team_tasks;
CREATE POLICY team_tasks_read ON public.team_tasks FOR SELECT TO authenticated
  USING ((SELECT public.is_task_head()) OR (assignee_id = (SELECT auth.uid()) AND (SELECT public.has_role())));
DROP POLICY IF EXISTS team_tasks_add ON public.team_tasks;
CREATE POLICY team_tasks_add ON public.team_tasks FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.is_task_head()));
DROP POLICY IF EXISTS team_tasks_change ON public.team_tasks;
CREATE POLICY team_tasks_change ON public.team_tasks FOR UPDATE TO authenticated
  USING ((SELECT public.is_task_head())) WITH CHECK ((SELECT public.is_task_head()));
DROP POLICY IF EXISTS team_tasks_remove ON public.team_tasks;
CREATE POLICY team_tasks_remove ON public.team_tasks FOR DELETE TO authenticated
  USING ((SELECT public.is_task_head()));

-- The owner of a task (not a head) may change its status and remarks, nothing else.
CREATE OR REPLACE FUNCTION public.team_task_progress(p_id uuid, p_status text, p_remarks text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF p_status NOT IN ('OPEN', 'IN_PROGRESS', 'CLOSED') THEN RAISE EXCEPTION 'Unknown status %', p_status; END IF;
  UPDATE public.team_tasks SET status = p_status, remarks = coalesce(p_remarks, remarks)
   WHERE id = p_id AND (public.is_task_head() OR (assignee_id = auth.uid() AND public.has_role()));
  IF NOT FOUND THEN RAISE EXCEPTION 'This task is not yours to change'; END IF;
END $$;

-- Who a task can be given to (for the heads' owner list).
CREATE OR REPLACE FUNCTION public.team_task_people()
RETURNS TABLE (id uuid, full_name text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT u.id, coalesce(nullif(btrim(u.full_name), ''), u.username) FROM public.user_accounts u
   WHERE u.is_active AND public.is_task_head() ORDER BY 2;
$$;

-- p_tasks: [{ "key", "title", "owner", "due_date", "remarks" }]. Owner is matched to a login by full
-- name, else by first name when only one login has it.
CREATE OR REPLACE FUNCTION public.team_tasks_import(p_meeting_id text, p_meeting_title text, p_meeting_date date, p_tasks jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  t record; v_owner text; v_id uuid; v_n int; v_added jsonb := '[]'; v_skipped jsonb := '[]';
BEGIN
  IF NOT public.is_task_head() THEN RAISE EXCEPTION 'Only a task head can add meeting tasks'; END IF;
  IF coalesce(btrim(p_meeting_id), '') = '' THEN RAISE EXCEPTION 'The meeting id is missing'; END IF;
  IF jsonb_typeof(p_tasks) IS DISTINCT FROM 'array' OR jsonb_array_length(p_tasks) > 200 THEN
    RAISE EXCEPTION 'Give a list of up to 200 tasks';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('team_tasks_import'));
  FOR t IN SELECT * FROM jsonb_to_recordset(p_tasks) AS x(key text, title text, owner text, due_date date, remarks text) LOOP
    IF coalesce(btrim(t.title), '') = '' OR coalesce(btrim(t.key), '') = '' THEN RAISE EXCEPTION 'Every task needs a key and a title'; END IF;
    v_owner := coalesce(nullif(btrim(t.owner), ''), 'Not assigned');
    v_id := NULL;
    SELECT count(*), (array_agg(u.id))[1] INTO v_n, v_id FROM public.user_accounts u
     WHERE u.is_active AND lower(btrim(u.full_name)) = lower(v_owner);
    IF v_n <> 1 THEN
      SELECT count(*), (array_agg(u.id))[1] INTO v_n, v_id FROM public.user_accounts u
       WHERE u.is_active AND position(' ' in v_owner) = 0
         AND lower(split_part(btrim(u.full_name), ' ', 1)) = CASE lower(v_owner) WHEN 'sam' THEN 'samarth' ELSE lower(v_owner) END;
      IF v_n <> 1 THEN v_id := NULL; END IF;
    END IF;
    IF v_id IS NOT NULL THEN SELECT u.full_name INTO v_owner FROM public.user_accounts u WHERE u.id = v_id; END IF;

    IF EXISTS (SELECT 1 FROM public.team_tasks x
                WHERE (x.meeting_id = p_meeting_id AND x.source_key = t.key)
                   OR (x.status <> 'CLOSED' AND lower(btrim(x.title)) = lower(btrim(t.title)) AND lower(x.assignee_name) = lower(v_owner))) THEN
      v_skipped := v_skipped || jsonb_build_object('title', t.title, 'owner', v_owner);
    ELSE
      INSERT INTO public.team_tasks (title, assignee_id, assignee_name, due_date, remarks, source, meeting_id, meeting_title, meeting_date, source_key)
      VALUES (btrim(t.title), v_id, v_owner, t.due_date, nullif(btrim(t.remarks), ''), 'MEETING', p_meeting_id, p_meeting_title, p_meeting_date, t.key);
      v_added := v_added || jsonb_build_object('title', t.title, 'owner', v_owner, 'has_login', v_id IS NOT NULL);
    END IF;
  END LOOP;
  RETURN jsonb_build_object('added', v_added, 'already_there', v_skipped);
END $$;

-- The bell and "Waiting for you" also count the person's own open tasks.
CREATE OR REPLACE FUNCTION public.my_tasks()
RETURNS TABLE (key text, area text, title text, waiting integer, oldest date, link text)
LANGUAGE sql STABLE SET search_path = public
AS $$
  SELECT * FROM public.my_tasks_core()
  UNION ALL
  SELECT 'flag-level', 'Quality', 'Flagged parts: choose the inspection level', count(*)::int, min(raised_at)::date, '/quality/capa?tab=raised'
    FROM public.iqc_flags WHERE status = 'OPEN' AND level IS NULL AND (public.has_role('quality') OR public.can_approve())
  HAVING count(*) > 0
  UNION ALL
  SELECT 'flag-capa', 'Quality', 'Vendor CAPAs awaited (inspection raised)', count(*)::int, min(raised_at)::date, '/quality/capa?tab=raised'
    FROM public.iqc_flags WHERE status = 'OPEN' AND capa_status IN ('AWAITED','REJECTED') AND (public.has_role('quality') OR public.can_approve())
  HAVING count(*) > 0
  UNION ALL
  SELECT 'flag-release', 'Approvals', 'CAPA accepted: decide on normal inspection', count(*)::int, min(updated_at)::date, '/quality/capa?tab=raised'
    FROM public.iqc_flags WHERE status = 'OPEN' AND capa_status = 'ACCEPTED' AND public.is_qa_head()
  HAVING count(*) > 0
  UNION ALL
  SELECT 'team-tasks', 'Given to you', 'Tasks given to you', count(*)::int, min(created_at)::date, '/my-tasks'
    FROM public.team_tasks WHERE status <> 'CLOSED' AND assignee_id = auth.uid()
  HAVING count(*) > 0
$$;

REVOKE EXECUTE ON FUNCTION public.is_task_head(), public.team_tasks_stamp(), public.team_task_progress(uuid, text, text),
  public.team_task_people(), public.team_tasks_import(text, text, date, jsonb), public.my_tasks() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_task_head(), public.team_task_progress(uuid, text, text),
  public.team_task_people(), public.team_tasks_import(text, text, date, jsonb), public.my_tasks() TO authenticated, service_role;

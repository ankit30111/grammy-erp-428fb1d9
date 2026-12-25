-- Urgent tasks: marked by a person, or because the task itself says so. No task is closed, moved or reworded by this file.

/* "Urgent", "ASAP", "top priority" said in the text; "not urgent" is not. */
CREATE OR REPLACE FUNCTION public.says_urgent(p text) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT regexp_replace(lower(coalesce(p, '')), '\m(not|non|no longer|isn.t)[ -]+(so |very |that )?(urgent|asap)\M', '', 'g') ~ '\m(urgent|urgently|asap|top priority|high priority|highest priority)\M' $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'team_tasks' AND column_name = 'is_urgent') THEN
    ALTER TABLE public.team_tasks ADD COLUMN is_urgent boolean NOT NULL DEFAULT false;
    UPDATE public.team_tasks SET is_urgent = true WHERE status <> 'CLOSED' AND public.says_urgent(concat_ws(' ', title, remarks));
  END IF;
END $$;
COMMENT ON COLUMN public.team_tasks.is_urgent IS 'Shown in red and above all other tasks. Set by a person, or when the task was added and its text says urgent.';

-- One click in the list: the heads, and the owner of the task a sub-task belongs to.
CREATE OR REPLACE FUNCTION public.team_task_urgent(p_id uuid, p_urgent boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.team_tasks SET is_urgent = coalesce(p_urgent, false) WHERE id = p_id AND (public.is_task_head() OR (parent_id IS NOT NULL AND public.owns_team_task(parent_id)));
  IF NOT FOUND THEN RAISE EXCEPTION 'Only a head can mark this task as urgent' USING ERRCODE = '42501'; END IF;
END $$;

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
  FOR t IN SELECT * FROM jsonb_to_recordset(p_tasks) AS x(key text, title text, owner text, due_date date, remarks text, urgent boolean) LOOP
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
      INSERT INTO public.team_tasks (title, is_urgent, assignee_id, assignee_name, due_date, remarks, source, meeting_id, meeting_title, meeting_date, source_key)
      VALUES (btrim(t.title), coalesce(t.urgent, false) OR public.says_urgent(concat_ws(' ', t.title, t.remarks)), v_id, v_owner, t.due_date, nullif(btrim(t.remarks), ''), 'MEETING', p_meeting_id, p_meeting_title, p_meeting_date, t.key);
      v_added := v_added || jsonb_build_object('title', t.title, 'owner', v_owner, 'has_login', v_id IS NOT NULL);
    END IF;
  END LOOP;
  RETURN jsonb_build_object('added', v_added, 'already_there', v_skipped);
END $$;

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
  SELECT 'team-tasks', 'Given to you', 'Tasks given to you' || CASE WHEN count(*) FILTER (WHERE is_urgent) > 0 THEN ', ' || count(*) FILTER (WHERE is_urgent) || ' urgent' ELSE '' END, count(*)::int, min(created_at)::date, '/my-tasks'
    FROM public.team_tasks WHERE status <> 'CLOSED' AND assignee_id = auth.uid() AND NOT waiting
  HAVING count(*) > 0
  UNION ALL
  -- The step before was closed: tell the next person.
  SELECT 'task-ready', 'Given to you', CASE WHEN count(*) = 1 THEN 'Your turn: ' || min(title) ELSE 'Steps that are your turn now' END,
         count(*)::int, min(ready_at)::date, '/my-tasks'
    FROM public.team_tasks WHERE status = 'OPEN' AND ready_at IS NOT NULL AND assignee_id = auth.uid()
  HAVING count(*) > 0
  UNION ALL
  -- The next person has no login: the owner of the task is told instead.
  SELECT 'task-tell', 'Given to you', CASE WHEN count(*) = 1 THEN 'Tell ' || min(s.assignee_name) || ', it is their turn: ' || min(s.title) ELSE 'Next steps of people without a login' END,
         count(*)::int, min(s.ready_at)::date, '/my-tasks'
    FROM public.team_tasks s JOIN public.team_tasks p ON p.id = s.parent_id
   WHERE s.status = 'OPEN' AND s.ready_at IS NOT NULL AND s.assignee_id IS NULL AND p.assignee_id = auth.uid()
  HAVING count(*) > 0
  UNION ALL
  SELECT 'task-finish', 'Given to you', CASE WHEN count(*) = 1 THEN 'All sub-tasks are done, close the task: ' || min(p.title) ELSE 'Tasks with every sub-task done: close them' END,
         count(*)::int, min(p.updated_at)::date, '/my-tasks'
    FROM public.team_tasks p
   WHERE p.status <> 'CLOSED' AND p.assignee_id = auth.uid()
     AND EXISTS (SELECT 1 FROM public.team_tasks s WHERE s.parent_id = p.id)
     AND NOT EXISTS (SELECT 1 FROM public.team_tasks s WHERE s.parent_id = p.id AND s.status <> 'CLOSED')
  HAVING count(*) > 0
  UNION ALL
  SELECT 'plan-order', 'Purchase', 'Parts to order for production plans', count(*)::int, min(l.needed_on), '/purchase?tab=material-shortages&for=plans'
    FROM public.plan_lines(NULL) l WHERE l.to_order > 0 AND NOT l.count_first AND public.has_role('purchase')
  HAVING count(*) > 0
  UNION ALL
  SELECT 'stock-confirm', 'Store', 'Old stock to count and confirm', count(*)::int, min(t.created_at)::date, '/store?tab=stock-reconciliation&show=old'
    FROM public.stock_to_confirm t WHERE t.confirmed_at IS NULL AND public.has_role('store')
  HAVING count(*) > 0
  UNION ALL
  SELECT 'wire-change', 'Wires', CASE WHEN count(*) = 1 THEN min(n.message) ELSE 'Wire changes to read' END, count(*)::int, min(n.from_date), '/my-tasks'
    FROM public.part_notices_open() n
   WHERE NOT n.is_read AND (public.has_role('purchase') OR public.has_role('store') OR public.has_role('production') OR public.has_role('rnd'))
  HAVING count(*) > 0
$$;

REVOKE ALL ON FUNCTION public.says_urgent(text), public.team_task_urgent(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.says_urgent(text), public.team_task_urgent(uuid, boolean) TO authenticated, service_role;

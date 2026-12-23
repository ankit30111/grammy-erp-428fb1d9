-- Sub-tasks (Samarth, 23 Dec 2026).
--   * One owner per task, the person who is accountable. The owner (or a head) splits it into sub-tasks
--     and gives each one to a person. One level only.
--   * Each sub-task has its own status. A task cannot be closed while a sub-task is open.
--   * A sub-task can wait for another one. When that one is closed, the next person gets it in the bell
--     ("Your turn"). If they have no login, the owner of the task is told instead.

ALTER TABLE public.team_tasks
  ADD COLUMN IF NOT EXISTS parent_id uuid REFERENCES public.team_tasks(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS depends_on uuid REFERENCES public.team_tasks(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS waiting boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ready_at timestamptz;
CREATE INDEX IF NOT EXISTS team_tasks_parent_idx ON public.team_tasks (parent_id);
CREATE INDEX IF NOT EXISTS team_tasks_depends_idx ON public.team_tasks (depends_on);
COMMENT ON COLUMN public.team_tasks.parent_id IS 'Set on a sub-task: the task it is a part of.';
COMMENT ON COLUMN public.team_tasks.depends_on IS 'The sub-task that has to be closed first.';
COMMENT ON COLUMN public.team_tasks.waiting IS 'OWNED BY trg_team_tasks_rules: true while depends_on is not closed.';
COMMENT ON COLUMN public.team_tasks.ready_at IS 'OWNED BY trg_team_tasks_rules: when the wait ended. Empty again once the step is started.';

CREATE OR REPLACE FUNCTION public.team_tasks_rules()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE p public.team_tasks%ROWTYPE; d public.team_tasks%ROWTYPE; v_cur uuid; v_n int; i int := 0;
BEGIN
  IF NEW.parent_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.parent_id IS DISTINCT FROM OLD.parent_id) THEN
    SELECT * INTO p FROM public.team_tasks WHERE id = NEW.parent_id;
    IF p.parent_id IS NOT NULL OR NEW.parent_id = NEW.id OR EXISTS (SELECT 1 FROM public.team_tasks x WHERE x.parent_id = NEW.id) THEN
      RAISE EXCEPTION 'A sub-task cannot have its own sub-tasks';
    END IF;
    IF p.status = 'CLOSED' THEN RAISE EXCEPTION 'This task is closed. Reopen it before adding a sub-task'; END IF;
  END IF;
  IF NEW.parent_id IS NULL THEN NEW.depends_on := NULL; END IF;

  NEW.waiting := false;
  IF NEW.depends_on IS NOT NULL THEN
    SELECT * INTO d FROM public.team_tasks WHERE id = NEW.depends_on;
    IF d.id = NEW.id OR d.parent_id IS DISTINCT FROM NEW.parent_id THEN
      RAISE EXCEPTION 'A step can only wait for another step of the same task';
    END IF;
    v_cur := d.depends_on;
    WHILE v_cur IS NOT NULL AND i < 500 LOOP
      IF v_cur = NEW.id THEN RAISE EXCEPTION 'These steps would wait for each other'; END IF;
      SELECT x.depends_on INTO v_cur FROM public.team_tasks x WHERE x.id = v_cur;
      i := i + 1;
    END LOOP;
    NEW.waiting := d.status <> 'CLOSED';
    IF NEW.waiting AND NEW.status <> 'OPEN' AND (TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status) THEN
      RAISE EXCEPTION 'This step waits for "%". Close that one first', d.title;
    END IF;
  END IF;
  IF NEW.waiting OR NEW.status <> 'OPEN' THEN NEW.ready_at := NULL;
  ELSIF TG_OP = 'UPDATE' AND OLD.waiting THEN NEW.ready_at := now();
  END IF;

  IF NEW.status = 'CLOSED' AND TG_OP = 'UPDATE' AND OLD.status <> 'CLOSED' THEN
    SELECT count(*) INTO v_n FROM public.team_tasks x WHERE x.parent_id = NEW.id AND x.status <> 'CLOSED';
    IF v_n > 0 THEN
      RAISE EXCEPTION '% of its sub-tasks % still open. Close them first', v_n, CASE WHEN v_n = 1 THEN 'is' ELSE 'are' END;
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_team_tasks_rules ON public.team_tasks;
CREATE TRIGGER trg_team_tasks_rules BEFORE INSERT OR UPDATE ON public.team_tasks
  FOR EACH ROW EXECUTE FUNCTION public.team_tasks_rules();

-- A closed step frees the ones waiting for it; a started step puts its task in progress.
CREATE OR REPLACE FUNCTION public.team_tasks_chain()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF (NEW.status = 'CLOSED') IS DISTINCT FROM (OLD.status = 'CLOSED') THEN
    UPDATE public.team_tasks SET waiting = waiting WHERE depends_on = NEW.id;
  END IF;
  IF NEW.parent_id IS NOT NULL THEN
    UPDATE public.team_tasks SET status = 'IN_PROGRESS'
     WHERE id = NEW.parent_id AND ((status = 'OPEN' AND NEW.status <> 'OPEN') OR (status = 'CLOSED' AND NEW.status <> 'CLOSED'));
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_team_tasks_chain ON public.team_tasks;
CREATE TRIGGER trg_team_tasks_chain AFTER UPDATE ON public.team_tasks
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION public.team_tasks_chain();

-- Whether the signed-in person owns this task. Used in the rules below, where the table cannot ask itself.
CREATE OR REPLACE FUNCTION public.owns_team_task(p_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.team_tasks t WHERE t.id = p_id AND t.assignee_id = auth.uid() AND t.parent_id IS NULL) AND public.has_role();
$$;

DROP POLICY IF EXISTS team_tasks_read ON public.team_tasks;
CREATE POLICY team_tasks_read ON public.team_tasks FOR SELECT TO authenticated
  USING ((SELECT public.is_task_head()) OR (assignee_id = (SELECT auth.uid()) AND (SELECT public.has_role()))
         OR (parent_id IS NOT NULL AND public.owns_team_task(parent_id)));
DROP POLICY IF EXISTS team_tasks_add ON public.team_tasks;
CREATE POLICY team_tasks_add ON public.team_tasks FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.is_task_head()) OR (parent_id IS NOT NULL AND public.owns_team_task(parent_id)));
DROP POLICY IF EXISTS team_tasks_change ON public.team_tasks;
CREATE POLICY team_tasks_change ON public.team_tasks FOR UPDATE TO authenticated
  USING ((SELECT public.is_task_head()) OR (parent_id IS NOT NULL AND public.owns_team_task(parent_id)))
  WITH CHECK ((SELECT public.is_task_head()) OR (parent_id IS NOT NULL AND public.owns_team_task(parent_id)));
DROP POLICY IF EXISTS team_tasks_remove ON public.team_tasks;
CREATE POLICY team_tasks_remove ON public.team_tasks FOR DELETE TO authenticated
  USING ((SELECT public.is_task_head()) OR (parent_id IS NOT NULL AND public.owns_team_task(parent_id)));

-- Status and remarks: the person it was given to, the owner of its task, or a head.
CREATE OR REPLACE FUNCTION public.team_task_progress(p_id uuid, p_status text, p_remarks text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF p_status NOT IN ('OPEN', 'IN_PROGRESS', 'CLOSED') THEN RAISE EXCEPTION 'Unknown status %', p_status; END IF;
  UPDATE public.team_tasks SET status = p_status, remarks = coalesce(p_remarks, remarks)
   WHERE id = p_id AND (public.is_task_head() OR (assignee_id = auth.uid() AND public.has_role())
                        OR (parent_id IS NOT NULL AND public.owns_team_task(parent_id)));
  IF NOT FOUND THEN RAISE EXCEPTION 'This task is not yours to change'; END IF;
END $$;

-- Who a task can be given to: for the heads, and for anyone who owns a task and may split it.
CREATE OR REPLACE FUNCTION public.team_task_people()
RETURNS TABLE (id uuid, full_name text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT u.id, coalesce(nullif(btrim(u.full_name), ''), u.username) FROM public.user_accounts u
   WHERE u.is_active AND (public.is_task_head()
          OR (public.has_role() AND EXISTS (SELECT 1 FROM public.team_tasks t WHERE t.assignee_id = auth.uid() AND t.parent_id IS NULL)))
   ORDER BY 2;
$$;

-- What a person needs to know about a sub-task given to them: the task it belongs to, its owner, and the
-- step before. They cannot read those rows themselves.
CREATE OR REPLACE FUNCTION public.team_task_context()
RETURNS TABLE (id uuid, parent_title text, owner_name text, after_title text, after_name text, steps integer, steps_done integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT t.id, p.title, p.assignee_name, d.title, d.assignee_name,
         (SELECT count(*)::int FROM public.team_tasks s WHERE s.parent_id = p.id),
         (SELECT count(*)::int FROM public.team_tasks s WHERE s.parent_id = p.id AND s.status = 'CLOSED')
    FROM public.team_tasks t JOIN public.team_tasks p ON p.id = t.parent_id LEFT JOIN public.team_tasks d ON d.id = t.depends_on
   WHERE t.assignee_id = auth.uid() AND public.has_role();
$$;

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
  SELECT 'plan-order', 'Purchase', 'Parts to order for production plans', count(*)::int, min(l.needed_on), '/purchase?tab=material-shortages'
    FROM public.plan_lines(NULL) l WHERE l.to_order > 0 AND NOT l.count_first AND public.has_role('purchase')
  HAVING count(*) > 0
  UNION ALL
  SELECT 'stock-confirm', 'Store', 'Old stock to count and confirm', count(*)::int, min(t.created_at)::date, '/store?tab=confirm-stock'
    FROM public.stock_to_confirm t WHERE t.confirmed_at IS NULL AND public.has_role('store')
  HAVING count(*) > 0
$$;

REVOKE ALL ON FUNCTION public.team_tasks_rules(), public.team_tasks_chain() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.owns_team_task(uuid), public.team_task_context(), public.team_task_people(),
  public.team_task_progress(uuid, text, text), public.my_tasks() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owns_team_task(uuid), public.team_task_context(), public.team_task_people(),
  public.team_task_progress(uuid, text, text), public.my_tasks() TO authenticated, service_role;

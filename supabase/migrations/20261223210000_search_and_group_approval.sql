-- The search box in the top bar, and approving several purchase orders at once (Samarth, 23 Dec 2026).

-- 1. Search ---------------------------------------------------------------------------------
-- One question to every record type. It runs as the signed-in person, so nobody finds a record they
-- may not open. Every typed word has to be in the record; a code is also found without its dashes.
CREATE OR REPLACE FUNCTION public.search_everything(p_q text)
RETURNS TABLE (kind text, id uuid, code text, title text, note text, place integer)
LANGUAGE plpgsql STABLE SET search_path = public AS $$
#variable_conflict use_column
DECLARE
  t text := btrim(regexp_replace(coalesce(p_q, ''), '\s+', ' ', 'g'));
  esc text; w text[]; pre text; bare text;
BEGIN
  IF length(t) < 2 OR NOT public.has_role(NULL) THEN RETURN; END IF;
  esc := replace(replace(replace(t, '\', '\\'), '%', '\%'), '_', '\_');
  w := ARRAY(SELECT '%' || x || '%' FROM unnest(string_to_array(esc, ' ')) x);
  pre := esc || '%';
  bare := lower(regexp_replace(t, '[^A-Za-z0-9]', '', 'g'));
  RETURN QUERY
  WITH hit AS (
    SELECT CASE WHEN p.source_type = 'MODEL' THEN 'model' ELSE 'part' END AS k, p.id AS i, p.part_code AS c, btrim(p.name) AS n,
           CASE p.source_type::text WHEN 'FINISHED_GOOD' THEN 'Finished good' WHEN 'ASSEMBLED_STOCKED' THEN 'Sub-assembly' WHEN 'MODEL' THEN 'Model' ELSE 'Purchase part' END AS s,
           concat_ws(' ', p.part_code, replace(p.part_code, '-', ''), p.name) AS hay
      FROM public.parts p WHERE p.is_active
    UNION ALL SELECT 'vendor', v.id, v.vendor_code, v.name, concat_ws(', ', v.contact_person_name, v.location), concat_ws(' ', v.vendor_code, replace(v.vendor_code, '-', ''), v.name, v.contact_person_name, v.supplies)
      FROM public.vendors v WHERE v.is_active
    UNION ALL SELECT 'customer', cu.id, cu.customer_code, cu.name, cu.contact_person_name, concat_ws(' ', cu.customer_code, cu.name, cu.contact_person_name) FROM public.customers cu WHERE cu.is_active
    UNION ALL SELECT 'po', o.id, o.po_number, v.name, CASE o.status::text WHEN 'PENDING_APPROVAL' THEN 'To approve' WHEN 'CANCELLED' THEN 'Cancelled' WHEN 'RECEIVED' THEN 'Received' ELSE 'Approved' END, concat_ws(' ', o.po_number, v.name)
      FROM public.purchase_orders o JOIN public.vendors v ON v.id = o.vendor_id
    UNION ALL SELECT 'plan', pl.id, pl.plan_number, btrim(p.name), trim_scale(pl.quantity)::text || ' pcs', concat_ws(' ', pl.plan_number, p.part_code, p.name, pl.container_number)
      FROM public.production_plans pl JOIN public.parts p ON p.id = pl.part_id WHERE pl.status <> 'CANCELLED'
    UNION ALL SELECT 'customer_po', cp.id, cp.po_number, cu.name, CASE cp.status WHEN 'OPEN' THEN 'Confirmed' ELSE 'Cancelled' END, concat_ws(' ', cp.po_number, cu.name)
      FROM public.customer_pos cp JOIN public.customers cu ON cu.id = cp.customer_id
    UNION ALL SELECT 'complaint', cc.id, cc.complaint_number, concat_ws(', ', cu.name, p.part_code), CASE WHEN cc.status = 'CLOSED' THEN 'Closed' ELSE 'Open' END, concat_ws(' ', cc.complaint_number, cc.serial_number, cu.name, p.part_code)
      FROM public.customer_complaints cc LEFT JOIN public.customers cu ON cu.id = cc.customer_id LEFT JOIN public.parts p ON p.id = cc.part_id
    UNION ALL SELECT 'grn', g.id, g.grn_number, v.name, to_char(g.received_date, 'DD-MM-YYYY'), concat_ws(' ', g.grn_number, v.name) FROM public.grn g LEFT JOIN public.vendors v ON v.id = g.vendor_id
    UNION ALL SELECT 'container', ic.id, ic.container_number, coalesce(ic.shipping_line, 'Import container'), NULL, concat_ws(' ', ic.container_number, ic.shipping_line, ic.vessel_name, ic.bl_number) FROM public.import_containers ic
    UNION ALL SELECT 'employee', e.id, e.employee_code, btrim(concat_ws(' ', e.first_name, e.last_name)), concat_ws(', ', e.position, e.department), concat_ws(' ', e.employee_code, e.first_name, e.last_name, e.position, e.department) FROM public.employees e
    UNION ALL SELECT 'task', tt.id, NULL, tt.title, tt.assignee_name, concat_ws(' ', tt.title, tt.assignee_name) FROM public.team_tasks tt WHERE tt.status <> 'CLOSED'
  ), ranked AS (
    SELECT h.k, h.i, h.c, h.n, h.s,
           CASE WHEN lower(regexp_replace(coalesce(h.c, ''), '[^A-Za-z0-9]', '', 'g')) = bare THEN 0 WHEN h.c ILIKE pre THEN 1 WHEN h.n ILIKE pre THEN 2 ELSE 3 END AS r
      FROM hit h WHERE h.hay ILIKE ALL (w)
  ), few AS (
    SELECT x.*, row_number() OVER (PARTITION BY x.k ORDER BY x.r, x.c NULLS LAST, x.n) AS rn, min(x.r) OVER (PARTITION BY x.k) AS best FROM ranked x
  )
  SELECT f.k, f.i, f.c, f.n, nullif(f.s, ''), (f.best * 100 + f.rn)::integer FROM few f WHERE f.rn <= 6 ORDER BY f.best, f.k, f.rn;
END $$;
REVOKE ALL ON FUNCTION public.search_everything(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_everything(text) TO authenticated, service_role;
COMMENT ON FUNCTION public.search_everything(text) IS 'Search box in the top bar: up to six records of every kind, only those the person may read.';

-- 2. Approve several purchase orders ----------------------------------------------------------
-- The same two records a single approval writes, for all of them or for none.
CREATE OR REPLACE FUNCTION public.approve_purchase_orders(p_ids uuid[])
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_n integer;
BEGIN
  IF NOT public.can_approve() THEN
    RAISE EXCEPTION 'Only Admin or Management can approve purchase orders' USING ERRCODE = '42501';
  END IF;
  IF coalesce(array_length(p_ids, 1), 0) = 0 THEN RAISE EXCEPTION 'Choose at least one purchase order'; END IF;
  PERFORM 1 FROM public.purchase_orders o WHERE o.id = ANY (p_ids) FOR UPDATE;
  IF EXISTS (SELECT 1 FROM unnest(p_ids) x(id) LEFT JOIN public.purchase_orders o ON o.id = x.id WHERE o.status IS DISTINCT FROM 'PENDING_APPROVAL' OR NOT public.in_plant(o.plant_id)) THEN
    RAISE EXCEPTION 'One of these purchase orders is no longer waiting for approval. Reload the page';
  END IF;
  INSERT INTO public.approval_workflows (workflow_type, reference_id, status, reviewed_by, reviewed_at, comments)
  SELECT 'PURCHASE_ORDER', x, 'APPROVED', auth.uid(), now(), 'Purchase order approved' FROM (SELECT DISTINCT unnest(p_ids)) d(x);
  UPDATE public.purchase_orders SET status = 'APPROVED', approved_by = auth.uid(), approved_at = now() WHERE id = ANY (p_ids);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END $$;
REVOKE ALL ON FUNCTION public.approve_purchase_orders(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_purchase_orders(uuid[]) TO authenticated, service_role;
COMMENT ON FUNCTION public.approve_purchase_orders(uuid[]) IS 'Admin or Management approves the chosen purchase orders together.';

-- 3. The access rule of task_heads, written down ------------------------------------------------
-- Nobody has rights on this table; the System Map asks for a rule on every table all the same.
DROP POLICY IF EXISTS task_heads_read ON public.task_heads;
CREATE POLICY task_heads_read ON public.task_heads FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));

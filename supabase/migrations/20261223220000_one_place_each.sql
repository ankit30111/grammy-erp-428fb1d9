-- One place for each thing (Samarth, 23 Dec 2026): "Don't make it like the same thing done in two places."
--
--   Projections        only on the Projections page. The Plan Board is gone.
--   Counting stock     only under Store, Stock Reconciliation, old stock included. Confirm Stock is gone.
--   Creating a PO      only under Purchase, Create PO, for plans, for projections and by hand.
--   A container        its number and dates are entered in Import Tracking; a linked plan follows them.
--   A purchase order   one window for approving, changing and following it, from Approvals and from Purchase.
--
-- Nothing is removed from the database: no table, no column, no record.

-- 1. Create PO: imported purchases too ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.plan_create_pos(p_plant uuid, p_orders jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE v_import boolean; o jsonb; i jsonb; v_po public.purchase_orders%ROWTYPE; v_out jsonb := '[]'::jsonb; v_n int;
BEGIN
  IF NOT public.has_role('purchase') THEN
    RAISE EXCEPTION 'Only Purchase can create purchase orders' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_orders) <> 'array' OR jsonb_array_length(p_orders) = 0 THEN
    RAISE EXCEPTION 'There is no purchase order to create';
  END IF;
  FOR o IN SELECT * FROM jsonb_array_elements(p_orders) LOOP
    v_import := coalesce((o->>'is_import')::boolean, false);
    INSERT INTO public.purchase_orders (po_number, plant_id, vendor_id, status, notes, currency, po_date, promised_delivery_date, is_import, origin_country, promised_loading_date, created_by)
    VALUES ('', p_plant, (o->>'vendor_id')::uuid, 'PENDING_APPROVAL', nullif(btrim(o->>'notes'), ''), coalesce(nullif(upper(btrim(o->>'currency')), ''), 'INR'), public.ist_today(),
            nullif(o->>'delivery_date', '')::date, v_import, CASE WHEN v_import THEN nullif(btrim(o->>'origin_country'), '') END,
            CASE WHEN v_import THEN nullif(o->>'loading_date', '')::date END, auth.uid())
    RETURNING * INTO v_po;
    v_n := 0;
    FOR i IN SELECT * FROM jsonb_array_elements(o->'items') LOOP
      IF coalesce((i->>'quantity')::numeric, 0) <= 0 THEN CONTINUE; END IF;
      INSERT INTO public.purchase_order_items (purchase_order_id, part_id, quantity, unit_price, production_plan_id)
      VALUES (v_po.id, (i->>'part_id')::uuid, (i->>'quantity')::numeric, coalesce((i->>'unit_price')::numeric, 0), nullif(o->>'plan_id', '')::uuid);
      v_n := v_n + 1;
    END LOOP;
    IF v_n = 0 THEN RAISE EXCEPTION 'A purchase order has no quantity on it'; END IF;
    v_out := v_out || to_jsonb(v_po.po_number);
  END LOOP;
  RETURN v_out;
END $$;

-- 2. A linked plan follows its container -----------------------------------------------------------
-- The arrival used to be copied into the plan once, when the two were linked. Now a new date or number
-- in Import Tracking reaches the plan by itself, so nobody enters an arrival twice.
CREATE OR REPLACE FUNCTION public.container_updates_plans()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.production_plans p
     SET container_number = NEW.container_number,
         needed_on = coalesce(NEW.factory_arrival_date, NEW.eta, NEW.planned_factory, p.needed_on),
         received_on = NEW.factory_arrival_date
   WHERE p.import_container_id = NEW.id AND p.with_container AND p.status = 'OPEN'
     AND (p.container_number, p.needed_on, p.received_on) IS DISTINCT FROM
         (NEW.container_number, coalesce(NEW.factory_arrival_date, NEW.eta, NEW.planned_factory, p.needed_on), NEW.factory_arrival_date);
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.container_updates_plans() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_container_updates_plans ON public.import_containers;
CREATE TRIGGER trg_container_updates_plans AFTER UPDATE OF container_number, eta, planned_factory, factory_arrival_date ON public.import_containers
  FOR EACH ROW EXECUTE FUNCTION public.container_updates_plans();

-- 3. The waiting list leads to the exact tab ---------------------------------------------------------
CREATE OR REPLACE FUNCTION public.my_tasks_core()
 RETURNS TABLE(key text, area text, title text, waiting integer, oldest date, link text)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
DECLARE
  n integer;
  d date;
  today date := public.ist_today();
BEGIN
  IF NOT public.has_role(NULL) THEN
    RETURN;
  END IF;

  IF public.has_role('quality') THEN
    SELECT count(*), min(g.received_date) INTO n, d FROM public.grn_items gi JOIN public.grn g ON g.id = gi.grn_id WHERE gi.iqc_outcome = 'PENDING';
    IF n > 0 THEN RETURN QUERY SELECT 'iqc', 'Quality', 'Received lines waiting for incoming inspection', n, d, '/quality/iqc'; END IF;

    SELECT count(*), min(o.completed_at)::date INTO n, d FROM public.production_orders o WHERE o.status = 'COMPLETED';
    IF n > 0 THEN RETURN QUERY SELECT 'oqc', 'Quality', 'Vouchers waiting for final inspection', n, d, '/quality/oqc'; END IF;

    SELECT count(*), min(c.due_date) INTO n, d FROM public.capa c WHERE c.status = 'OPEN' AND c.due_date < today;
    IF n > 0 THEN RETURN QUERY SELECT 'capa-due', 'Quality', 'Corrective actions past their due date', n, d, '/quality/capa'; END IF;
  END IF;

  IF public.has_role('store') THEN
    SELECT count(*), min(o.planned_date) INTO n, d FROM public.production_orders o WHERE o.status = 'PLANNED';
    IF n > 0 THEN RETURN QUERY SELECT 'kits', 'Store', 'Vouchers waiting for a kit', n, d, '/store?tab=production-vouchers'; END IF;

    SELECT count(*), min(gi.iqc_at)::date INTO n, d FROM public.grn_items gi
    WHERE gi.iqc_outcome <> 'PENDING' AND gi.store_confirmed_at IS NULL AND coalesce(gi.iqc_accepted_quantity, 0) > 0;
    IF n > 0 THEN RETURN QUERY SELECT 'store-count', 'Store', 'Inspected lots to count into the store', n, d, '/store?tab=grn-receiving'; END IF;

    SELECT count(*), min(m.created_at)::date INTO n, d FROM public.material_requests m
    WHERE m.status NOT IN ('SENT', 'REJECTED', 'CANCELLED', 'CLOSED');
    IF n > 0 THEN RETURN QUERY SELECT 'requests', 'Store', 'Extra material requests to issue', n, d, '/store?tab=material-requests'; END IF;

    SELECT count(*), min(kr.created_at)::date INTO n, d FROM public.kit_returns kr WHERE kr.verified_at IS NULL;
    IF n > 0 THEN RETURN QUERY SELECT 'returns', 'Store', 'Returns from production to count', n, d, '/store?tab=returns'; END IF;

    SELECT count(DISTINCT c.id), min(coalesce(c.factory_arrival_date, c.port_out_date)) INTO n, d
    FROM public.import_containers c JOIN public.container_materials m ON m.container_id = c.id
    WHERE c.current_status IN ('PORTED_OUT', 'AT_FACTORY') AND m.grn_item_id IS NULL AND m.purchase_order_item_id IS NOT NULL;
    IF n > 0 THEN RETURN QUERY SELECT 'containers-in', 'Store', 'Containers to receive from their packing list', n, d, '/grn?mode=container'; END IF;
  END IF;

  IF public.has_role('production') THEN
    SELECT count(*), min(k.sent_at)::date INTO n, d FROM public.kit_preparation k WHERE k.status = 'SENT';
    IF n > 0 THEN RETURN QUERY SELECT 'kit-receipt', 'Production', 'Kits sent to the line, waiting to be counted', n, d, '/production?tab=kit-receipt'; END IF;

    SELECT count(*), min(x.completed_at)::date INTO n, d FROM (
      SELECT o.id, o.completed_at FROM public.production_orders o
      WHERE o.status IN ('COMPLETED', 'OQC_PASSED', 'OQC_FAILED') AND o.completed_at > now() - interval '60 days'
        AND EXISTS (SELECT 1 FROM public.kit_return_lines(o.id) k WHERE k.expected_back > 0)) x;
    IF n > 0 THEN RETURN QUERY SELECT 'returns-due', 'Production', 'Finished vouchers with material still on the line', n, d, '/production?tab=completed'; END IF;
  END IF;

  IF public.has_role('purchase') THEN
    SELECT count(*), min(s.needed_on) INTO n, d FROM public.shortage_lines(NULL) s WHERE s.to_order > 0;
    IF n > 0 THEN RETURN QUERY SELECT 'to-order', 'Purchase', 'Parts to order for projections', n, d, '/purchase?tab=material-shortages&for=projections'; END IF;

    SELECT count(DISTINCT o.id), min(o.promised_delivery_date) INTO n, d FROM public.purchase_orders o JOIN public.purchase_order_items i ON i.purchase_order_id = o.id
    WHERE o.status IN ('APPROVED', 'PARTIALLY_RECEIVED') AND o.promised_delivery_date < today AND i.quantity > i.received_quantity AND i.closed_at IS NULL;
    IF n > 0 THEN RETURN QUERY SELECT 'po-late', 'Purchase', 'Purchase orders past their promised date', n, d, '/purchase?tab=purchase-orders'; END IF;

    SELECT count(*), min(coalesce(c.eta, c.planned_factory)) INTO n, d FROM public.import_containers c
    WHERE c.current_status <> 'AT_FACTORY' AND coalesce(c.eta, c.planned_factory) < today;
    IF n > 0 THEN RETURN QUERY SELECT 'containers-late', 'Purchase', 'Containers later than expected', n, d, '/container-tracking?tab=containers'; END IF;
  END IF;

  IF public.has_role('planning') THEN
    SELECT count(*), min(p.month) INTO n, d FROM public.projections p WHERE p.quantity > p.scheduled_quantity AND p.status <> 'CANCELLED';
    IF n > 0 THEN RETURN QUERY SELECT 'unscheduled', 'Planning', 'Projections not fully scheduled', n, d, '/planning'; END IF;
  END IF;

  IF public.has_role('rnd') THEN
    SELECT count(*), min(e.created_at)::date INTO n, d FROM public.ecns e WHERE e.status = 'DRAFT';
    IF n > 0 THEN RETURN QUERY SELECT 'rnd-ecn', 'R&D', 'Engineering changes being prepared or sent back', n, d, '/approvals?tab=rnd'; END IF;

    SELECT count(*), min(s.created_at)::date INTO n, d FROM public.software_releases s WHERE s.status = 'TESTING';
    IF n > 0 THEN RETURN QUERY SELECT 'rnd-sw', 'R&D', 'Software waiting for the R&D check', n, d, '/approvals?tab=rnd'; END IF;
  END IF;

  IF public.can_approve() THEN
    SELECT count(*), min(o.created_at)::date INTO n, d FROM public.purchase_orders o WHERE o.status = 'PENDING_APPROVAL';
    IF n > 0 THEN RETURN QUERY SELECT 'ap-po', 'Approvals', 'Purchase orders to approve', n, d, '/approvals?tab=purchase-orders'; END IF;

    SELECT (SELECT count(*) FROM public.parts WHERE approval_status = 'PENDING')
         + (SELECT count(*) FROM public.vendors WHERE approval_status = 'PENDING' AND is_active)
         + (SELECT count(*) FROM public.customers WHERE approval_status = 'PENDING') INTO n;
    IF n > 0 THEN RETURN QUERY SELECT 'ap-masters', 'Approvals', 'New parts, vendors and customers to approve', n, NULL::date, '/approvals?tab=masters'; END IF;

    SELECT count(*), min(e.submitted_at)::date INTO n, d FROM public.ecns e WHERE e.status = 'SUBMITTED';
    IF n > 0 THEN RETURN QUERY SELECT 'ap-ecn', 'Approvals', 'Engineering changes to approve', n, d, '/approvals?tab=management'; END IF;

    SELECT count(*), min(s.rd_checked_at)::date INTO n, d FROM public.software_releases s WHERE s.status = 'RD_CHECKED';
    IF n > 0 THEN RETURN QUERY SELECT 'ap-sw', 'Approvals', 'Software releases to approve', n, d, '/approvals?tab=management'; END IF;

    SELECT count(*) INTO n FROM public.bom_change_requests b WHERE b.status = 'PENDING';
    IF n > 0 THEN RETURN QUERY SELECT 'ap-bom', 'Approvals', 'BOM changes to approve', n, NULL::date, '/approvals?tab=masters'; END IF;

    SELECT count(*), min(c.updated_at)::date INTO n, d FROM public.capa c WHERE c.status = 'SUBMITTED';
    IF n > 0 THEN RETURN QUERY SELECT 'ap-capa', 'Approvals', 'Corrective actions to review', n, d, '/approvals?tab=capa-approvals'; END IF;
  END IF;
END $function$;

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
  SELECT 'plan-order', 'Purchase', 'Parts to order for production plans', count(*)::int, min(l.needed_on), '/purchase?tab=material-shortages&for=plans'
    FROM public.plan_lines(NULL) l WHERE l.to_order > 0 AND NOT l.count_first AND public.has_role('purchase')
  HAVING count(*) > 0
  UNION ALL
  SELECT 'stock-confirm', 'Store', 'Old stock to count and confirm', count(*)::int, min(t.created_at)::date, '/store?tab=stock-reconciliation&show=old'
    FROM public.stock_to_confirm t WHERE t.confirmed_at IS NULL AND public.has_role('store')
  HAVING count(*) > 0
$$;

-- 4. The message of a stock entry names the page where stock is counted --------------------------------
CREATE OR REPLACE FUNCTION public.stock_entry(p_plant uuid, p_part uuid, p_kind text, p_quantity numeric, p_note text DEFAULT NULL)
RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_main uuid; v_rej uuid; v_code text; v_have numeric; v_ref uuid := gen_random_uuid(); v_moves jsonb; v_sign int;
  v_note text := nullif(btrim(p_note), '');
BEGIN
  IF NOT (public.in_plant(p_plant) AND public.has_role('store')) THEN
    RAISE EXCEPTION 'Only Store can make a stock entry' USING ERRCODE = '42501';
  END IF;
  IF p_kind IS NULL OR p_kind NOT IN ('REJECTED', 'CONSUMED', 'SPARE_IN', 'SPARE_OUT') THEN
    RAISE EXCEPTION 'Unknown kind of entry';
  END IF;
  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Quantity must be more than zero';
  END IF;
  SELECT part_code INTO v_code FROM public.parts WHERE id = p_part AND source_type NOT IN ('FINISHED_GOOD', 'MODEL');
  IF v_code IS NULL THEN RAISE EXCEPTION 'Choose a part that is kept in the store'; END IF;
  SELECT id INTO v_main FROM public.stock_locations WHERE plant_id = p_plant AND code = 'MAIN' AND is_active;
  SELECT id INTO v_rej FROM public.stock_locations WHERE plant_id = p_plant AND code = 'REJECT' AND is_active;
  IF v_main IS NULL OR v_rej IS NULL THEN RAISE EXCEPTION 'This plant has no main or reject store'; END IF;

  SELECT coalesce(sum(qty_delta), 0) INTO v_have FROM public.stock_ledger WHERE plant_id = p_plant AND part_id = p_part AND location_id = v_main;
  IF p_kind <> 'SPARE_IN' AND v_have < p_quantity THEN
    IF EXISTS (SELECT 1 FROM public.stock_to_confirm t WHERE t.plant_id = p_plant AND t.part_id = p_part AND t.confirmed_at IS NULL) THEN
      RAISE EXCEPTION 'Count % first, under Stock Reconciliation. The ERP shows % until then', v_code, trim_scale(v_have);
    END IF;
    RAISE EXCEPTION 'Only % of % in the store', trim_scale(v_have), v_code;
  END IF;
  v_sign := CASE WHEN p_kind = 'SPARE_IN' THEN 1 ELSE -1 END;
  v_moves := jsonb_build_array(jsonb_build_object('plant_id', p_plant, 'part_id', p_part, 'location_id', v_main,
    'qty_delta', v_sign * p_quantity, 'movement_type', p_kind, 'reason_code', p_kind, 'reference_type', 'STOCK_ENTRY',
    'reference_id', v_ref, 'notes', v_note));
  IF p_kind = 'REJECTED' THEN
    v_moves := v_moves || jsonb_build_object('plant_id', p_plant, 'part_id', p_part, 'location_id', v_rej,
      'qty_delta', p_quantity, 'movement_type', p_kind, 'reason_code', p_kind, 'reference_type', 'STOCK_ENTRY',
      'reference_id', v_ref, 'notes', v_note);
  END IF;
  PERFORM public.post_stock_movements(v_moves);
  RETURN v_have + v_sign * p_quantity;
END $$;

COMMENT ON TABLE public.stock_to_confirm IS 'Stock figures from the December Excel file, used by plans until the part is counted (Store, Stock Reconciliation).';

-- 5. One purchase order: change it, reject it ------------------------------------------------------------
-- Header and lines are saved together or not at all. The rules stay where they are: only Purchase may
-- write, and a new vendor, date, quantity or price sends an approved PO back to Approvals.
CREATE OR REPLACE FUNCTION public.change_purchase_order(p_id uuid, p_vendor uuid, p_delivery date, p_notes text, p_lines jsonb DEFAULT '[]')
RETURNS text LANGUAGE plpgsql SET search_path = public AS $$
DECLARE v_status public.po_status; l jsonb;
BEGIN
  IF NOT public.has_role('purchase') THEN
    RAISE EXCEPTION 'Only Purchase can change a purchase order' USING ERRCODE = '42501';
  END IF;
  UPDATE public.purchase_orders SET vendor_id = p_vendor, promised_delivery_date = p_delivery, notes = nullif(btrim(p_notes), '')
   WHERE id = p_id AND status <> 'CANCELLED' RETURNING status INTO v_status;
  IF v_status IS NULL THEN RAISE EXCEPTION 'This purchase order is cancelled or not there any more. Reload the page'; END IF;
  FOR l IN SELECT * FROM jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) LOOP
    IF coalesce((l->>'quantity')::numeric, 0) <= 0 OR coalesce((l->>'unit_price')::numeric, -1) < 0 THEN
      RAISE EXCEPTION 'Every line needs a quantity, and a price cannot be below zero';
    END IF;
    UPDATE public.purchase_order_items SET quantity = (l->>'quantity')::numeric, unit_price = (l->>'unit_price')::numeric
     WHERE id = (l->>'id')::uuid AND purchase_order_id = p_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'A line of this purchase order is not there any more. Reload the page'; END IF;
  END LOOP;
  SELECT status INTO v_status FROM public.purchase_orders WHERE id = p_id;
  RETURN v_status::text;
END $$;
REVOKE ALL ON FUNCTION public.change_purchase_order(uuid, uuid, date, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.change_purchase_order(uuid, uuid, date, text, jsonb) TO authenticated, service_role;
COMMENT ON FUNCTION public.change_purchase_order(uuid, uuid, date, text, jsonb) IS 'Purchase changes vendor, delivery date, note and lines of one purchase order, all together.';

CREATE OR REPLACE FUNCTION public.reject_purchase_order(p_id uuid, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v public.purchase_orders%ROWTYPE; v_reason text := nullif(btrim(p_reason), '');
BEGIN
  IF NOT public.can_approve() THEN
    RAISE EXCEPTION 'Only Admin or Management can reject a purchase order' USING ERRCODE = '42501';
  END IF;
  IF v_reason IS NULL THEN RAISE EXCEPTION 'Write why it is rejected'; END IF;
  SELECT * INTO v FROM public.purchase_orders WHERE id = p_id FOR UPDATE;
  IF v.id IS NULL OR NOT public.in_plant(v.plant_id) OR v.status <> 'PENDING_APPROVAL' THEN
    RAISE EXCEPTION 'This purchase order is no longer waiting for approval. Reload the page';
  END IF;
  IF EXISTS (SELECT 1 FROM public.purchase_order_items i WHERE i.purchase_order_id = p_id AND i.received_quantity > 0) THEN
    RAISE EXCEPTION 'Material has already come in on %. Approve it, then close the pending lines short', v.po_number;
  END IF;
  INSERT INTO public.approval_workflows (workflow_type, reference_id, status, reviewed_by, reviewed_at, rejection_reason, comments)
  VALUES ('PURCHASE_ORDER', p_id, 'REJECTED', auth.uid(), now(), v_reason, v_reason);
  UPDATE public.purchase_orders SET status = 'CANCELLED' WHERE id = p_id;
END $$;
REVOKE ALL ON FUNCTION public.reject_purchase_order(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reject_purchase_order(uuid, text) TO authenticated, service_role;
COMMENT ON FUNCTION public.reject_purchase_order(uuid, text) IS 'Admin or Management rejects a waiting purchase order. Purchase sees the reason on the PO.';

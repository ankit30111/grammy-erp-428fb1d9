-- Container stages in the order they really happen (Ankit, 30 Nov 2026):
--   Ordered > Loaded > Shipped > In transit > Arrived at Indian port > Indian customs
--   > Customs cleared, ported out > At factory.
-- Before this, "Indian customs" came before arrival and "Customs cleared" was the arrival.
-- No container had been entered yet, so no record changes meaning.
--
-- The order now lives in container_stage_order(), not in the enum's own order, because an
-- enum value cannot be moved. container_set_stage is rewritten with a fixed UPDATE instead of
-- a command built as text, which also clears Lovable's "commands built as the owner" finding
-- for it.

-- Runs on its own first: a new enum value cannot be used in the same transaction.
-- ALTER TYPE public.container_status ADD VALUE IF NOT EXISTS 'PORTED_OUT' BEFORE 'AT_FACTORY';

ALTER TABLE public.import_containers ADD COLUMN IF NOT EXISTS port_out_date date;
COMMENT ON COLUMN public.import_containers.arrived_date IS 'Arrived at the Indian port';
COMMENT ON COLUMN public.import_containers.india_custom_date IS 'Entered Indian customs';
COMMENT ON COLUMN public.import_containers.port_out_date IS 'Customs cleared and the container left the port';

CREATE OR REPLACE FUNCTION public.container_stage_order()
RETURNS public.container_status[] LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$ SELECT ARRAY['ORDERED','LOADED','SHIPPED','IN_TRANSIT','ARRIVED','INDIA_CUSTOM','PORTED_OUT','AT_FACTORY']::public.container_status[] $$;
REVOKE EXECUTE ON FUNCTION public.container_stage_order() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.container_stage_order() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.container_set_stage(p_id uuid, p_stage public.container_status, p_date date DEFAULT NULL)
RETURNS public.container_status LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  c public.import_containers%ROWTYPE;
  stages constant public.container_status[] := public.container_stage_order();
  v_old int;
  v_new int;
  v_date date := coalesce(p_date, public.ist_today());
  v_fwd boolean;
  v_stage public.container_status;   -- the stage whose date is set (forward) or cleared (undo)
  v_val date;
BEGIN
  IF NOT public.has_role('purchase') THEN
    RAISE EXCEPTION 'Only Purchase can move a container';
  END IF;
  SELECT * INTO c FROM public.import_containers WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Container not found';
  END IF;

  v_old := array_position(stages, c.current_status);
  v_new := array_position(stages, p_stage);
  IF v_new = v_old THEN
    RETURN c.current_status;
  END IF;
  IF v_new < v_old - 1 THEN
    RAISE EXCEPTION 'A container can go back only one stage at a time';
  END IF;
  v_fwd := v_new > v_old;
  IF v_fwd AND v_date > public.ist_today() THEN
    RAISE EXCEPTION 'The date cannot be in the future';
  END IF;
  v_stage := CASE WHEN v_fwd THEN p_stage ELSE c.current_status END;
  v_val := CASE WHEN v_fwd THEN v_date END;

  -- One fixed command: only the date of v_stage changes; every other date keeps its value.
  UPDATE public.import_containers SET
    current_status       = p_stage,
    loaded_date          = CASE WHEN v_stage = 'LOADED'       THEN v_val ELSE loaded_date END,
    shipped_date         = CASE WHEN v_stage = 'SHIPPED'      THEN v_val ELSE shipped_date END,
    in_transit_date      = CASE WHEN v_stage = 'IN_TRANSIT'   THEN v_val ELSE in_transit_date END,
    arrived_date         = CASE WHEN v_stage = 'ARRIVED'      THEN v_val ELSE arrived_date END,
    india_custom_date    = CASE WHEN v_stage = 'INDIA_CUSTOM' THEN v_val ELSE india_custom_date END,
    port_out_date        = CASE WHEN v_stage = 'PORTED_OUT'   THEN v_val ELSE port_out_date END,
    factory_arrival_date = CASE WHEN v_stage = 'AT_FACTORY'   THEN v_val ELSE factory_arrival_date END,
    updated_at           = now()
  WHERE id = p_id;

  PERFORM public.container_log(p_id, 'STAGE', p_stage, v_val, NULL,
    CASE WHEN v_fwd THEN NULL ELSE 'Undone: ' || c.current_status::text END, NULL, 'ERP');
  RETURN p_stage;
END $$;
REVOKE EXECUTE ON FUNCTION public.container_set_stage(uuid, public.container_status, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.container_set_stage(uuid, public.container_status, date) TO authenticated, service_role;

-- Time per leg: at sea (shipped to arrival), in customs (arrival to port out), port to factory.
CREATE OR REPLACE VIEW public.import_container_times WITH (security_invoker = true) AS
SELECT c.id AS container_id,
       c.container_number,
       c.shipping_line,
       c.current_status,
       c.ordered_date,
       c.loaded_date,
       c.shipped_date,
       c.india_custom_date,
       c.arrived_date,
       c.factory_arrival_date,
       c.planned_factory,
       c.loaded_date - c.ordered_date AS days_to_load,
       coalesce(c.arrived_date, c.india_custom_date) - coalesce(c.shipped_date, c.loaded_date) AS days_at_sea,
       c.factory_arrival_date - coalesce(c.port_out_date, c.india_custom_date, c.arrived_date) AS days_port_to_factory,
       c.factory_arrival_date - c.loaded_date AS days_loaded_to_factory,
       c.factory_arrival_date - c.planned_factory AS days_late,
       c.port_out_date,
       c.port_out_date - c.arrived_date AS days_in_customs
  FROM public.import_containers c;

-- Store's task "containers to receive": once a container has left the port.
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
    IF n > 0 THEN RETURN QUERY SELECT 'kits', 'Store', 'Vouchers waiting for a kit', n, d, '/store'; END IF;

    SELECT count(*), min(gi.iqc_at)::date INTO n, d FROM public.grn_items gi
    WHERE gi.iqc_outcome <> 'PENDING' AND gi.store_confirmed_at IS NULL AND coalesce(gi.iqc_accepted_quantity, 0) > 0;
    IF n > 0 THEN RETURN QUERY SELECT 'store-count', 'Store', 'Inspected lots to count into the store', n, d, '/store'; END IF;

    SELECT count(*), min(m.created_at)::date INTO n, d FROM public.material_requests m
    WHERE m.status NOT IN ('SENT', 'REJECTED', 'CANCELLED', 'CLOSED');
    IF n > 0 THEN RETURN QUERY SELECT 'requests', 'Store', 'Extra material requests to issue', n, d, '/store'; END IF;

    SELECT count(*), min(kr.created_at)::date INTO n, d FROM public.kit_returns kr WHERE kr.verified_at IS NULL;
    IF n > 0 THEN RETURN QUERY SELECT 'returns', 'Store', 'Returns from production to count', n, d, '/store?tab=returns'; END IF;

    SELECT count(DISTINCT c.id), min(coalesce(c.factory_arrival_date, c.port_out_date)) INTO n, d
    FROM public.import_containers c JOIN public.container_materials m ON m.container_id = c.id
    WHERE c.current_status IN ('PORTED_OUT', 'AT_FACTORY') AND m.grn_item_id IS NULL AND m.purchase_order_item_id IS NOT NULL;
    IF n > 0 THEN RETURN QUERY SELECT 'containers-in', 'Store', 'Containers to receive from their packing list', n, d, '/grn'; END IF;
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
    IF n > 0 THEN RETURN QUERY SELECT 'to-order', 'Purchase', 'Parts to order', n, d, '/purchase?tab=create-po'; END IF;

    SELECT count(DISTINCT o.id), min(o.promised_delivery_date) INTO n, d FROM public.purchase_orders o JOIN public.purchase_order_items i ON i.purchase_order_id = o.id
    WHERE o.status IN ('APPROVED', 'PARTIALLY_RECEIVED') AND o.promised_delivery_date < today AND i.quantity > i.received_quantity;
    IF n > 0 THEN RETURN QUERY SELECT 'po-late', 'Purchase', 'Purchase orders past their promised date', n, d, '/purchase?tab=purchase-orders'; END IF;

    SELECT count(*), min(coalesce(c.eta, c.planned_factory)) INTO n, d FROM public.import_containers c
    WHERE c.current_status <> 'AT_FACTORY' AND coalesce(c.eta, c.planned_factory) < today;
    IF n > 0 THEN RETURN QUERY SELECT 'containers-late', 'Purchase', 'Containers later than expected', n, d, '/container-tracking?tab=containers'; END IF;
  END IF;

  IF public.has_role('planning') THEN
    SELECT count(*), min(p.month) INTO n, d FROM public.projections p WHERE p.quantity > p.scheduled_quantity;
    IF n > 0 THEN RETURN QUERY SELECT 'unscheduled', 'Planning', 'Projections not fully scheduled', n, d, '/planning'; END IF;
  END IF;

  IF public.has_role('rnd') THEN
    SELECT count(*), min(e.created_at)::date INTO n, d FROM public.ecns e WHERE e.status = 'DRAFT';
    IF n > 0 THEN RETURN QUERY SELECT 'rnd-ecn', 'R&D', 'Engineering changes being prepared or sent back', n, d, '/approvals'; END IF;

    SELECT count(*), min(s.created_at)::date INTO n, d FROM public.software_releases s WHERE s.status = 'TESTING';
    IF n > 0 THEN RETURN QUERY SELECT 'rnd-sw', 'R&D', 'Software waiting for the R&D check', n, d, '/approvals'; END IF;
  END IF;

  IF public.can_approve() THEN
    SELECT count(*), min(o.created_at)::date INTO n, d FROM public.purchase_orders o WHERE o.status = 'PENDING_APPROVAL';
    IF n > 0 THEN RETURN QUERY SELECT 'ap-po', 'Approvals', 'Purchase orders to approve', n, d, '/approvals'; END IF;

    SELECT (SELECT count(*) FROM public.parts WHERE approval_status = 'PENDING')
         + (SELECT count(*) FROM public.vendors WHERE approval_status = 'PENDING' AND is_active)
         + (SELECT count(*) FROM public.customers WHERE approval_status = 'PENDING') INTO n;
    IF n > 0 THEN RETURN QUERY SELECT 'ap-masters', 'Approvals', 'New parts, vendors and customers to approve', n, NULL::date, '/approvals'; END IF;

    SELECT count(*), min(e.submitted_at)::date INTO n, d FROM public.ecns e WHERE e.status = 'SUBMITTED';
    IF n > 0 THEN RETURN QUERY SELECT 'ap-ecn', 'Approvals', 'Engineering changes to approve', n, d, '/approvals'; END IF;

    SELECT count(*), min(s.rd_checked_at)::date INTO n, d FROM public.software_releases s WHERE s.status = 'RD_CHECKED';
    IF n > 0 THEN RETURN QUERY SELECT 'ap-sw', 'Approvals', 'Software releases to approve', n, d, '/approvals'; END IF;

    SELECT count(*) INTO n FROM public.bom_change_requests b WHERE b.status = 'PENDING';
    IF n > 0 THEN RETURN QUERY SELECT 'ap-bom', 'Approvals', 'BOM changes to approve', n, NULL::date, '/approvals'; END IF;

    SELECT count(*), min(c.updated_at)::date INTO n, d FROM public.capa c WHERE c.status = 'SUBMITTED';
    IF n > 0 THEN RETURN QUERY SELECT 'ap-capa', 'Approvals', 'Corrective actions to review', n, d, '/approvals'; END IF;
  END IF;
END $function$;

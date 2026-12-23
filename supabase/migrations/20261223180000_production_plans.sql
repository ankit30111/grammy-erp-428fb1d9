-- Production plans: what we are building next, with or without a container.
--
--   A plan = a product (or a sub-assembly), a quantity and a date. A container is optional:
--     with a container     the date is the day it reaches the factory
--     without a container  the date is the day production starts, from stock and purchase orders
--   Parts for a plan are due parts_days before that date, and IQC on them iqc_days before.
--
--   plan_lines() works out, plan by plan in date order, what each plan needs, what the store and
--   IQC already have, what is on order, and what still has to be ordered or made here.
--   Projections and their shortage list (shortage_lines) stay as they were.
--
-- Nothing existing is removed. New columns are empty for every record made before today.

-- 1. The plan -------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS public.production_plan_seq;

CREATE TABLE IF NOT EXISTS public.production_plans (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_number         text NOT NULL UNIQUE DEFAULT 'PLAN-' || lpad(nextval('public.production_plan_seq')::text, 3, '0'),
  plant_id            uuid NOT NULL REFERENCES public.plants(id),
  part_id             uuid NOT NULL REFERENCES public.parts(id),
  quantity            numeric NOT NULL CHECK (quantity > 0),
  needed_on           date NOT NULL,
  with_container      boolean NOT NULL DEFAULT false,
  container_number    text,
  import_container_id uuid REFERENCES public.import_containers(id) ON DELETE SET NULL,
  received_on         date,
  parts_days          integer NOT NULL DEFAULT 7 CHECK (parts_days BETWEEN 0 AND 365),
  iqc_days            integer NOT NULL DEFAULT 4 CHECK (iqc_days BETWEEN 0 AND 365),
  status              text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLOSED', 'CANCELLED')),
  notes               text,
  created_by          uuid DEFAULT auth.uid(),
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CHECK (with_container OR (container_number IS NULL AND import_container_id IS NULL AND received_on IS NULL))
);
CREATE INDEX IF NOT EXISTS production_plans_open_idx ON public.production_plans (plant_id, needed_on) WHERE status = 'OPEN';
COMMENT ON TABLE public.production_plans IS 'What we are building next: a product, a quantity and a date, with or without a container. Drives the shortage list per plan.';
COMMENT ON COLUMN public.production_plans.needed_on IS 'With a container: the day it reaches the factory. Without: the day production starts.';
COMMENT ON COLUMN public.production_plans.received_on IS 'The day the container''s material was received. Empty = still expected, so its China parts are not short yet.';

ALTER TABLE public.production_plans ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS production_plans_read ON public.production_plans;
CREATE POLICY production_plans_read ON public.production_plans FOR SELECT TO authenticated USING (public.in_plant(plant_id));
DROP POLICY IF EXISTS production_plans_add ON public.production_plans;
CREATE POLICY production_plans_add ON public.production_plans FOR INSERT TO authenticated
  WITH CHECK (public.in_plant(plant_id) AND (public.has_role('planning') OR public.has_role('purchase')));
DROP POLICY IF EXISTS production_plans_change ON public.production_plans;
CREATE POLICY production_plans_change ON public.production_plans FOR UPDATE TO authenticated
  USING (public.in_plant(plant_id) AND (public.has_role('planning') OR public.has_role('purchase')))
  WITH CHECK (public.in_plant(plant_id) AND (public.has_role('planning') OR public.has_role('purchase')));
REVOKE ALL ON public.production_plans FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.production_plans TO authenticated;
GRANT ALL ON public.production_plans TO service_role;
REVOKE ALL ON SEQUENCE public.production_plan_seq FROM PUBLIC, anon;
GRANT USAGE ON SEQUENCE public.production_plan_seq TO authenticated, service_role;

DROP TRIGGER IF EXISTS trg_audit_production_plans ON public.production_plans;
CREATE TRIGGER trg_audit_production_plans AFTER INSERT OR UPDATE OR DELETE ON public.production_plans
  FOR EACH ROW EXECUTE FUNCTION public.audit_state_transition('status');
DROP TRIGGER IF EXISTS trg_touch_updated_at ON public.production_plans;
CREATE TRIGGER trg_touch_updated_at BEFORE UPDATE ON public.production_plans
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- 2. What belongs to a plan ------------------------------------------------------
ALTER TABLE public.purchase_order_items ADD COLUMN IF NOT EXISTS production_plan_id uuid REFERENCES public.production_plans(id) ON DELETE SET NULL;
ALTER TABLE public.purchase_order_items ADD COLUMN IF NOT EXISTS closed_at timestamptz;
ALTER TABLE public.production_schedules ADD COLUMN IF NOT EXISTS production_plan_id uuid REFERENCES public.production_plans(id) ON DELETE SET NULL;
ALTER TABLE public.production_orders    ADD COLUMN IF NOT EXISTS production_plan_id uuid REFERENCES public.production_plans(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS purchase_order_items_plan_idx ON public.purchase_order_items (production_plan_id) WHERE production_plan_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS production_orders_plan_idx ON public.production_orders (production_plan_id) WHERE production_plan_id IS NOT NULL;
COMMENT ON COLUMN public.purchase_order_items.production_plan_id IS 'The plan this line was ordered for. Empty = general stock, used by whichever plan needs it first.';
COMMENT ON COLUMN public.purchase_order_items.closed_at IS 'Closed short: the pending quantity will not come and is no longer counted as on order.';

-- 3. Old stock that still has to be counted ---------------------------------------
-- A figure brought from the Excel file. It is used in plan_lines() until somebody counts the part;
-- the stock ledger itself changes only when the count is posted.
CREATE TABLE IF NOT EXISTS public.stock_to_confirm (
  plant_id     uuid NOT NULL REFERENCES public.plants(id),
  part_id      uuid NOT NULL REFERENCES public.parts(id),
  quantity     numeric NOT NULL CHECK (quantity >= 0),
  known        boolean NOT NULL DEFAULT true,
  note         text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  confirmed_at timestamptz,
  confirmed_by uuid,
  PRIMARY KEY (plant_id, part_id)
);
COMMENT ON COLUMN public.stock_to_confirm.known IS 'False when no earlier figure exists for the part: count it before ordering it.';
COMMENT ON TABLE public.stock_to_confirm IS 'Stock figures from the December Excel file, used by plans until the part is counted (Store, Confirm Stock).';
ALTER TABLE public.stock_to_confirm ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS stock_to_confirm_read ON public.stock_to_confirm;
CREATE POLICY stock_to_confirm_read ON public.stock_to_confirm FOR SELECT TO authenticated USING (public.in_plant(plant_id));
REVOKE ALL ON public.stock_to_confirm FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.stock_to_confirm TO authenticated;
GRANT ALL ON public.stock_to_confirm TO service_role;

-- Any posted count of a part confirms it, from whichever screen it was posted.
CREATE OR REPLACE FUNCTION public.stock_count_confirms()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.stock_to_confirm SET confirmed_at = now(), confirmed_by = auth.uid()
   WHERE plant_id = NEW.plant_id AND part_id = NEW.part_id AND confirmed_at IS NULL;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.stock_count_confirms() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_stock_count_confirms ON public.stock_ledger;
CREATE TRIGGER trg_stock_count_confirms AFTER INSERT ON public.stock_ledger
  FOR EACH ROW WHEN (NEW.reference_type = 'STOCK_COUNT') EXECUTE FUNCTION public.stock_count_confirms();

-- Post the counts of old stock. The counted figure becomes the main-store stock. Quantity shown at
-- IQC with no receipt behind it (old stock booked before GRNs) is part of the same count, so it is
-- cleared. A real receipt waiting for IQC is left alone.
CREATE OR REPLACE FUNCTION public.confirm_old_stock(p_plant uuid, p_lines jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  l jsonb; v_part uuid; v_quar uuid; v_q numeric; v_real numeric; v_n int := 0; v_res jsonb;
BEGIN
  IF NOT (public.in_plant(p_plant) AND public.has_role('store')) THEN
    RAISE EXCEPTION 'Only Store can confirm stock' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_lines) <> 'array' OR jsonb_array_length(p_lines) = 0 THEN
    RAISE EXCEPTION 'Enter at least one count';
  END IF;
  SELECT id INTO v_quar FROM public.stock_locations WHERE plant_id = p_plant AND code = 'QUAR' AND is_active;

  FOR l IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
    v_part := (l->>'part_id')::uuid;
    IF NOT EXISTS (SELECT 1 FROM public.stock_to_confirm t WHERE t.plant_id = p_plant AND t.part_id = v_part AND t.confirmed_at IS NULL) THEN
      RAISE EXCEPTION '% has already been counted. Reload the page', (SELECT part_code FROM public.parts WHERE id = v_part);
    END IF;
    SELECT coalesce(sum(s.qty_delta), 0) INTO v_q FROM public.stock_ledger s
     WHERE s.plant_id = p_plant AND s.part_id = v_part AND s.location_id = v_quar;
    SELECT coalesce(sum(gi.received_quantity), 0) INTO v_real FROM public.grn_items gi JOIN public.grn g ON g.id = gi.grn_id
     WHERE g.plant_id = p_plant AND gi.part_id = v_part AND gi.iqc_outcome = 'PENDING';
    IF v_q > v_real THEN
      PERFORM public.post_stock_movements(jsonb_build_array(jsonb_build_object(
        'plant_id', p_plant, 'part_id', v_part, 'location_id', v_quar, 'qty_delta', v_real - v_q,
        'movement_type', 'STOCK_RECONCILIATION', 'reason_code', 'OTHER', 'reference_type', 'STOCK_COUNT',
        'reference_number', 'OLD-STOCK', 'notes', 'Old stock without a receipt, now counted into the main store')));
    END IF;
  END LOOP;

  v_res := public.post_stock_count(p_plant, (
    SELECT jsonb_agg(x || jsonb_build_object('reason', 'OPENING_STOCK', 'remarks', coalesce(nullif(btrim(x->>'remarks'), ''), 'Old stock confirmed')))
      FROM jsonb_array_elements(p_lines) x), NULL);
  -- A count that matches the ledger writes no ledger line, so confirm those here.
  UPDATE public.stock_to_confirm t SET confirmed_at = now(), confirmed_by = auth.uid()
   WHERE t.plant_id = p_plant AND t.confirmed_at IS NULL
     AND t.part_id IN (SELECT (x->>'part_id')::uuid FROM jsonb_array_elements(p_lines) x);
  RETURN v_res || jsonb_build_object('confirmed', jsonb_array_length(p_lines));
END $$;
REVOKE ALL ON FUNCTION public.confirm_old_stock(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_old_stock(uuid, jsonb) TO authenticated, service_role;

-- 4. One entry for material that moves without a PO or a voucher ---------------------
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
      RAISE EXCEPTION 'Count % first, under Confirm Stock. The ERP shows % until then', v_code, trim_scale(v_have);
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
REVOKE ALL ON FUNCTION public.stock_entry(uuid, uuid, text, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.stock_entry(uuid, uuid, text, numeric, text) TO authenticated, service_role;

-- 5. What each plan still needs ------------------------------------------------------
-- Plans are served in date order. For each part: the store first, then what waits for IQC, then
-- POs made for this plan, then POs made for no plan. Packs made here use finished packs first;
-- the rest becomes a need for their own parts. China parts of a container still on the way are
-- shown as "in the kit", not as short.
CREATE OR REPLACE FUNCTION public.plan_lines(p_plant uuid DEFAULT NULL)
RETURNS TABLE (
  plan_id uuid, part_id uuid, part_code text, name text, category text, uom text, source text,
  need numeric, in_store numeric, at_iqc numeric, on_order numeric, in_kit numeric, to_make numeric, to_order numeric,
  vendor_id uuid, vendor_name text, unit_price numeric, counted boolean, count_first boolean, needed_on date)
LANGUAGE plpgsql STABLE SET search_path = public AS $$
#variable_conflict use_column
DECLARE
  v_free jsonb; v_iqc jsonb; v_pool jsonb; v_own jsonb; v_need jsonb;
  pl record; r record; c record;
  n numeric; t numeric; v_left numeric; k text; v_known boolean;
BEGIN
  IF NOT public.has_role(NULL) THEN
    RAISE EXCEPTION 'Not permitted';
  END IF;

  -- Main store. A part whose old stock is not counted yet uses the brought-forward figure plus
  -- everything booked since. What vouchers outside the plans hold is not free. Sub-assemblies being
  -- built for stock count as coming in.
  SELECT coalesce(jsonb_object_agg(x.pid::text, x.q), '{}'::jsonb) INTO v_free FROM (
    SELECT s.pid, sum(s.q) AS q FROM (
      SELECT sb.part_id AS pid, sb.quantity AS q
        FROM public.stock_balance sb JOIN public.stock_locations sl ON sl.id = sb.location_id
       WHERE sl.location_type = 'STORE' AND (p_plant IS NULL OR sb.plant_id = p_plant)
         AND NOT EXISTS (SELECT 1 FROM public.stock_to_confirm f WHERE f.plant_id = sb.plant_id AND f.part_id = sb.part_id AND f.confirmed_at IS NULL)
      UNION ALL
      SELECT f.part_id, f.quantity + coalesce((
               SELECT sum(g.qty_delta) FROM public.stock_ledger g JOIN public.stock_locations sl ON sl.id = g.location_id
                WHERE g.plant_id = f.plant_id AND g.part_id = f.part_id AND sl.location_type = 'STORE' AND g.created_at > f.created_at), 0)
        FROM public.stock_to_confirm f
       WHERE f.confirmed_at IS NULL AND (p_plant IS NULL OR f.plant_id = p_plant)
      UNION ALL
      SELECT h.part_id, -h.quantity
        FROM public.stock_holds h LEFT JOIN public.production_orders o ON o.id = h.production_order_id
        LEFT JOIN public.production_plans pp ON pp.id = o.production_plan_id AND pp.status = 'OPEN'
       WHERE h.status = 'ACTIVE' AND pp.id IS NULL AND (p_plant IS NULL OR h.plant_id = p_plant)
      UNION ALL
      SELECT o.part_id, o.quantity
        FROM public.production_orders o JOIN public.parts p ON p.id = o.part_id
       WHERE p.source_type = 'ASSEMBLED_STOCKED' AND o.parent_order_id IS NULL
         AND o.status NOT IN ('OQC_PASSED', 'OQC_FAILED', 'CANCELLED') AND (p_plant IS NULL OR o.plant_id = p_plant)
    ) s GROUP BY s.pid) x;

  SELECT coalesce(jsonb_object_agg(x.pid::text, x.q), '{}'::jsonb) INTO v_iqc FROM (
    -- Old stock shown at IQC without a receipt is already in the brought-forward figure of a part
    -- that is not counted yet, so for those parts only real receipts count here.
    SELECT y.pid, sum(y.q) AS q FROM (
      SELECT sb.part_id AS pid, sb.quantity AS q
        FROM public.stock_balance sb JOIN public.stock_locations sl ON sl.id = sb.location_id
       WHERE sl.location_type = 'QUARANTINE' AND (p_plant IS NULL OR sb.plant_id = p_plant)
         AND NOT EXISTS (SELECT 1 FROM public.stock_to_confirm f WHERE f.plant_id = sb.plant_id AND f.part_id = sb.part_id AND f.confirmed_at IS NULL)
      UNION ALL
      SELECT gi.part_id, gi.received_quantity
        FROM public.grn_items gi JOIN public.grn g ON g.id = gi.grn_id
        JOIN public.stock_to_confirm f ON f.plant_id = g.plant_id AND f.part_id = gi.part_id AND f.confirmed_at IS NULL
       WHERE gi.iqc_outcome = 'PENDING' AND (p_plant IS NULL OR g.plant_id = p_plant)
    ) y GROUP BY y.pid) x;

  -- Purchase orders, counted from the moment they are made so nothing is ordered twice.
  -- A line made for a plan that is closed goes back to the general pool.
  SELECT coalesce(jsonb_object_agg(x.k, x.q) FILTER (WHERE x.own), '{}'::jsonb),
         coalesce(jsonb_object_agg(x.k, x.q) FILTER (WHERE NOT x.own), '{}'::jsonb) INTO v_own, v_pool
    FROM (
      SELECT (pp.id IS NOT NULL) AS own, coalesce(pp.id::text || '|', '') || i.part_id::text AS k,
             sum(i.quantity - i.received_quantity) AS q
        FROM public.purchase_order_items i
        JOIN public.purchase_orders o ON o.id = i.purchase_order_id
        LEFT JOIN public.production_plans pp ON pp.id = i.production_plan_id AND pp.status = 'OPEN'
       WHERE o.status IN ('PENDING_APPROVAL', 'APPROVED', 'PARTIALLY_RECEIVED')
         AND i.quantity > i.received_quantity AND i.closed_at IS NULL
         AND (p_plant IS NULL OR o.plant_id = p_plant)
       GROUP BY 1, 2) x;

  FOR pl IN
    SELECT p.* FROM public.production_plans p
     WHERE p.status = 'OPEN' AND (p_plant IS NULL OR p.plant_id = p_plant)
     ORDER BY p.needed_on, p.created_at
  LOOP
    -- On a voucher: what the store still has to issue to it.
    SELECT coalesce(jsonb_object_agg(x.pid::text, x.q), '{}'::jsonb) INTO v_need FROM (
      SELECT h.part_id AS pid, sum(h.quantity) AS q
        FROM public.stock_holds h JOIN public.production_orders o ON o.id = h.production_order_id
       WHERE h.status = 'ACTIVE' AND o.production_plan_id = pl.id GROUP BY h.part_id) x;
    -- Not on a voucher yet.
    SELECT greatest(pl.quantity - coalesce(sum(o.quantity), 0), 0) INTO v_left FROM public.production_orders o
     WHERE o.production_plan_id = pl.id AND o.part_id = pl.part_id AND o.status NOT IN ('CANCELLED', 'OQC_FAILED');
    IF v_left > 0 THEN
      FOR c IN SELECT b.child_part_id AS cid, coalesce(b.quantity, 0) AS q FROM public.bom b WHERE b.parent_part_id = pl.part_id AND b.is_active LOOP
        v_need := jsonb_set(v_need, ARRAY[c.cid::text], to_jsonb(coalesce((v_need ->> c.cid::text)::numeric, 0) + v_left * c.q));
      END LOOP;
    END IF;

    -- Parents before their children, so a pack is netted against finished packs first.
    FOR r IN
      WITH RECURSIVE tree AS (
        SELECT b.child_part_id AS pid, 1 AS lvl FROM public.bom b WHERE b.parent_part_id = pl.part_id AND b.is_active
        UNION ALL
        SELECT x.key::uuid, 1 FROM jsonb_each(v_need) x
        UNION ALL
        SELECT b.child_part_id, tree.lvl + 1 FROM tree JOIN public.bom b ON b.parent_part_id = tree.pid AND b.is_active WHERE tree.lvl < 12
      ), lv AS (SELECT tree.pid, max(tree.lvl) AS lvl FROM tree GROUP BY tree.pid)
      SELECT p.id AS pid, p.part_code AS code, p.name AS pname, p.category AS cat, coalesce(p.uom, 'PCS') AS unit,
             p.source_type::text AS st, p.unit_price AS price, pv.vid, pv.vname,
             CASE WHEN p.source_type = 'ASSEMBLED_STOCKED' THEN 'MADE'
                  WHEN p.sourcing_type IN ('LOCAL', 'IMPORTED') THEN p.sourcing_type
                  WHEN pv.vid IS NULL THEN ''
                  WHEN pv.vname ILIKE '%china%' THEN 'IMPORTED' ELSE 'LOCAL' END AS src
        FROM lv JOIN public.parts p ON p.id = lv.pid
        LEFT JOIN LATERAL (
          SELECT v.id AS vid, v.name AS vname FROM public.part_vendors x JOIN public.vendors v ON v.id = x.vendor_id
           WHERE x.part_id = p.id ORDER BY x.is_primary DESC NULLS LAST, x.created_at LIMIT 1) pv ON true
       ORDER BY lv.lvl, p.part_code
    LOOP
      k := r.pid::text;
      n := coalesce((v_need ->> k)::numeric, 0);
      IF n <= 0 THEN CONTINUE; END IF;

      IF r.st NOT IN ('PURCHASED', 'ASSEMBLED_STOCKED') THEN
        -- Put together on the line, never kept in the store: only its parts matter.
        FOR c IN SELECT b.child_part_id AS cid, coalesce(b.quantity, 0) AS q FROM public.bom b WHERE b.parent_part_id = r.pid AND b.is_active LOOP
          v_need := jsonb_set(v_need, ARRAY[c.cid::text], to_jsonb(coalesce((v_need ->> c.cid::text)::numeric, 0) + n * c.q));
        END LOOP;
        CONTINUE;
      END IF;

      IF r.unit = 'PCS' THEN n := ceil(round(n, 6)); END IF;
      SELECT f.known INTO v_known FROM public.stock_to_confirm f WHERE f.part_id = r.pid AND f.plant_id = pl.plant_id AND f.confirmed_at IS NULL;
      plan_id := pl.id; part_id := r.pid; part_code := r.code; name := r.pname; category := r.cat; uom := r.unit;
      source := r.src; vendor_id := r.vid; vendor_name := r.vname; unit_price := r.price; need := n;
      needed_on := pl.needed_on - pl.parts_days;
      counted := v_known IS NULL;

      t := least(greatest(coalesce((v_free ->> k)::numeric, 0), 0), n);
      in_store := t; n := n - t;
      IF t > 0 THEN v_free := jsonb_set(v_free, ARRAY[k], to_jsonb((v_free ->> k)::numeric - t)); END IF;
      t := least(greatest(coalesce((v_iqc ->> k)::numeric, 0), 0), n);
      at_iqc := t; n := n - t;
      IF t > 0 THEN v_iqc := jsonb_set(v_iqc, ARRAY[k], to_jsonb((v_iqc ->> k)::numeric - t)); END IF;
      t := least(coalesce((v_own ->> (pl.id::text || '|' || k))::numeric, 0), n);
      on_order := t; n := n - t;
      t := least(coalesce((v_pool ->> k)::numeric, 0), n);
      on_order := on_order + t; n := n - t;
      IF t > 0 THEN v_pool := jsonb_set(v_pool, ARRAY[k], to_jsonb((v_pool ->> k)::numeric - t)); END IF;

      in_kit := 0; to_make := 0; to_order := 0;
      IF n > 0 THEN
        IF r.st = 'ASSEMBLED_STOCKED' THEN
          to_make := n;
          FOR c IN SELECT b.child_part_id AS cid, coalesce(b.quantity, 0) AS q FROM public.bom b WHERE b.parent_part_id = r.pid AND b.is_active LOOP
            v_need := jsonb_set(v_need, ARRAY[c.cid::text], to_jsonb(coalesce((v_need ->> c.cid::text)::numeric, 0) + n * c.q));
          END LOOP;
        ELSIF r.src = 'IMPORTED' AND pl.with_container AND pl.received_on IS NULL THEN
          in_kit := n;
        ELSE
          to_order := n;
        END IF;
      END IF;
      -- Short on paper, but nobody has counted it: an unknown figure, or old China material.
      count_first := to_order > 0 AND v_known IS NOT NULL AND (NOT v_known OR r.src <> 'LOCAL');
      RETURN NEXT;
    END LOOP;
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.plan_lines(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.plan_lines(uuid) TO authenticated, service_role;
COMMENT ON FUNCTION public.plan_lines(uuid) IS 'Shortage list per open production plan, in date order: need, in store, at IQC, on order, in the China kit, to make here, to order.';

-- Where each plan stands, counted from the records.
CREATE OR REPLACE FUNCTION public.plan_progress(p_plant uuid DEFAULT NULL)
RETURNS TABLE (
  plan_id uuid, parts integer, ready integer, waiting_iqc integer, ordered integer, in_kit integer, to_make integer,
  to_order integer, count_first integer, no_source integer, no_vendor integer, not_counted integer,
  pos_to_approve integer, po_lines_open integer, po_lines_late integer, iqc_lines integer, count_lines integer,
  vouchered numeric, built numeric, passed numeric, fg_ready numeric)
LANGUAGE sql STABLE SET search_path = public AS $$
  WITH l AS (
    SELECT x.plan_id, count(*) AS parts,
      count(*) FILTER (WHERE x.to_order = 0 AND x.to_make = 0 AND x.in_kit = 0 AND x.on_order = 0 AND x.at_iqc = 0) AS ready,
      count(*) FILTER (WHERE x.to_order = 0 AND x.to_make = 0 AND x.in_kit = 0 AND x.on_order = 0 AND x.at_iqc > 0) AS waiting_iqc,
      count(*) FILTER (WHERE x.to_order = 0 AND x.to_make = 0 AND x.in_kit = 0 AND x.on_order > 0) AS ordered,
      count(*) FILTER (WHERE x.in_kit > 0) AS in_kit, count(*) FILTER (WHERE x.to_make > 0) AS to_make,
      count(*) FILTER (WHERE x.to_order > 0 AND NOT x.count_first) AS to_order, count(*) FILTER (WHERE x.count_first) AS count_first,
      count(*) FILTER (WHERE x.to_order > 0 AND NOT x.count_first AND x.source = '') AS no_source,
      count(*) FILTER (WHERE x.to_order > 0 AND NOT x.count_first AND x.source <> '' AND x.vendor_id IS NULL) AS no_vendor,
      count(*) FILTER (WHERE NOT x.counted) AS not_counted
      FROM public.plan_lines(p_plant) x GROUP BY x.plan_id
  ), po AS (
    SELECT i.production_plan_id AS pid,
      count(DISTINCT o.id) FILTER (WHERE o.status = 'PENDING_APPROVAL') AS to_approve,
      count(*) FILTER (WHERE o.status IN ('APPROVED', 'PARTIALLY_RECEIVED') AND i.quantity > i.received_quantity AND i.closed_at IS NULL) AS open,
      count(*) FILTER (WHERE o.status IN ('APPROVED', 'PARTIALLY_RECEIVED') AND i.quantity > i.received_quantity AND i.closed_at IS NULL
                         AND coalesce(o.promised_delivery_date, p.needed_on - p.parts_days) < public.ist_today()) AS late
      FROM public.purchase_order_items i JOIN public.purchase_orders o ON o.id = i.purchase_order_id
      JOIN public.production_plans p ON p.id = i.production_plan_id
     GROUP BY i.production_plan_id
  ), gr AS (
    SELECT i.production_plan_id AS pid, count(*) FILTER (WHERE g.iqc_outcome = 'PENDING') AS iqc,
      count(*) FILTER (WHERE g.iqc_outcome <> 'PENDING' AND g.store_confirmed_at IS NULL AND g.iqc_accepted_quantity > 0) AS cnt
      FROM public.grn_items g JOIN public.purchase_order_items i ON i.id = g.purchase_order_item_id
     WHERE i.production_plan_id IS NOT NULL GROUP BY i.production_plan_id
  ), pr AS (
    SELECT o.production_plan_id AS pid, sum(o.quantity) FILTER (WHERE o.status NOT IN ('CANCELLED', 'OQC_FAILED')) AS vouchered,
      sum(CASE WHEN o.status IN ('COMPLETED', 'OQC_PASSED') THEN coalesce(nullif(o.produced_quantity, 0), o.quantity) ELSE o.produced_quantity END)
        FILTER (WHERE o.status NOT IN ('CANCELLED', 'OQC_FAILED')) AS built,
      sum(coalesce(nullif(o.produced_quantity, 0), o.quantity)) FILTER (WHERE o.status = 'OQC_PASSED') AS passed
      FROM public.production_orders o JOIN public.production_plans p ON p.id = o.production_plan_id AND p.part_id = o.part_id
     GROUP BY o.production_plan_id
  ), fg AS (
    SELECT o.production_plan_id AS pid, sum(f.quantity_available) AS q
      FROM public.finished_goods_inventory f JOIN public.production_orders o ON o.id = f.production_order_id
     WHERE o.production_plan_id IS NOT NULL GROUP BY o.production_plan_id
  )
  SELECT p.id, coalesce(l.parts, 0)::int, coalesce(l.ready, 0)::int, coalesce(l.waiting_iqc, 0)::int, coalesce(l.ordered, 0)::int,
         coalesce(l.in_kit, 0)::int, coalesce(l.to_make, 0)::int, coalesce(l.to_order, 0)::int, coalesce(l.count_first, 0)::int, coalesce(l.no_source, 0)::int,
         coalesce(l.no_vendor, 0)::int, coalesce(l.not_counted, 0)::int, coalesce(po.to_approve, 0)::int, coalesce(po.open, 0)::int,
         coalesce(po.late, 0)::int, coalesce(gr.iqc, 0)::int, coalesce(gr.cnt, 0)::int,
         coalesce(pr.vouchered, 0), coalesce(pr.built, 0), coalesce(pr.passed, 0), coalesce(fg.q, 0)
    FROM public.production_plans p
    LEFT JOIN l ON l.plan_id = p.id LEFT JOIN po ON po.pid = p.id LEFT JOIN gr ON gr.pid = p.id
    LEFT JOIN pr ON pr.pid = p.id LEFT JOIN fg ON fg.pid = p.id
   WHERE p_plant IS NULL OR p.plant_id = p_plant
$$;
REVOKE ALL ON FUNCTION public.plan_progress(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.plan_progress(uuid) TO authenticated, service_role;

-- 6. Several POs in one step: all of them or none --------------------------------------
-- p_orders = [{ vendor_id, plan_id|null, delivery_date|null, notes|null, items: [{ part_id, quantity, unit_price }] }]
CREATE OR REPLACE FUNCTION public.plan_create_pos(p_plant uuid, p_orders jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE o jsonb; i jsonb; v_po public.purchase_orders%ROWTYPE; v_out jsonb := '[]'::jsonb; v_n int;
BEGIN
  IF NOT public.has_role('purchase') THEN
    RAISE EXCEPTION 'Only Purchase can create purchase orders' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_orders) <> 'array' OR jsonb_array_length(p_orders) = 0 THEN
    RAISE EXCEPTION 'There is no purchase order to create';
  END IF;
  FOR o IN SELECT * FROM jsonb_array_elements(p_orders) LOOP
    INSERT INTO public.purchase_orders (po_number, plant_id, vendor_id, status, notes, currency, po_date, promised_delivery_date, created_by)
    VALUES ('', p_plant, (o->>'vendor_id')::uuid, 'PENDING_APPROVAL', nullif(btrim(o->>'notes'), ''), 'INR', public.ist_today(),
            nullif(o->>'delivery_date', '')::date, auth.uid())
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
REVOKE ALL ON FUNCTION public.plan_create_pos(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.plan_create_pos(uuid, jsonb) TO authenticated, service_role;

-- Link PO lines to a plan, or close the pending quantity of a line. Neither changes what was
-- ordered, so an approved PO stays approved.
CREATE OR REPLACE FUNCTION public.po_line_set(p_item uuid, p_plan uuid DEFAULT NULL, p_link boolean DEFAULT false, p_close boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NOT public.has_role('purchase') THEN
    RAISE EXCEPTION 'Only Purchase can change a purchase order' USING ERRCODE = '42501';
  END IF;
  UPDATE public.purchase_order_items SET
    production_plan_id = CASE WHEN p_link THEN p_plan ELSE production_plan_id END,
    closed_at = CASE WHEN p_close THEN now() ELSE closed_at END
  WHERE id = p_item;
  IF NOT FOUND THEN RAISE EXCEPTION 'That PO line does not exist'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.po_line_set(uuid, uuid, boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.po_line_set(uuid, uuid, boolean, boolean) TO authenticated, service_role;

-- 7. Where a part comes from, and its usual vendor ------------------------------------------
-- Same people who may edit parts today (Admin, Management, R&D).
CREATE OR REPLACE FUNCTION public.parts_set_supply(p_parts uuid[], p_source text DEFAULT NULL, p_vendor uuid DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SET search_path = public AS $$
DECLARE v uuid; n int := 0;
BEGIN
  IF NOT public.can_edit_masters() THEN
    RAISE EXCEPTION 'Only Management or R&D can change where a part comes from' USING ERRCODE = '42501';
  END IF;
  IF p_source IS NOT NULL AND p_source NOT IN ('LOCAL', 'IMPORTED') THEN RAISE EXCEPTION 'Choose India or China'; END IF;
  FOREACH v IN ARRAY coalesce(p_parts, '{}') LOOP
    IF p_source IS NOT NULL THEN
      UPDATE public.parts SET sourcing_type = p_source WHERE id = v AND source_type = 'PURCHASED' AND sourcing_type IS DISTINCT FROM p_source;
    END IF;
    IF p_vendor IS NOT NULL THEN
      UPDATE public.part_vendors SET is_primary = false WHERE part_id = v AND vendor_id <> p_vendor AND is_primary;
      UPDATE public.part_vendors SET is_primary = true WHERE part_id = v AND vendor_id = p_vendor;
      IF NOT FOUND THEN INSERT INTO public.part_vendors (part_id, vendor_id, is_primary) VALUES (v, p_vendor, true); END IF;
    END IF;
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.parts_set_supply(uuid[], text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.parts_set_supply(uuid[], text, uuid) TO authenticated, service_role;

-- 8. A voucher from a plan --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.schedule_plan(
  p_plan uuid, p_quantity numeric, p_date date, p_line_id uuid DEFAULT NULL, p_subassemblies jsonb DEFAULT '[]'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE pl public.production_plans%ROWTYPE; v_left numeric; v_sched uuid; v_order public.production_orders%ROWTYPE; v_subs jsonb;
BEGIN
  SELECT * INTO pl FROM public.production_plans WHERE id = p_plan FOR UPDATE;
  IF pl.id IS NULL THEN RAISE EXCEPTION 'Plan not found'; END IF;
  IF pl.status <> 'OPEN' THEN RAISE EXCEPTION '% is closed', pl.plan_number; END IF;
  IF p_quantity IS NULL OR p_quantity <= 0 THEN RAISE EXCEPTION 'Quantity must be more than zero'; END IF;
  SELECT pl.quantity - coalesce(sum(o.quantity), 0) INTO v_left FROM public.production_orders o
   WHERE o.production_plan_id = pl.id AND o.part_id = pl.part_id AND o.status NOT IN ('CANCELLED', 'OQC_FAILED');
  IF p_quantity > v_left THEN RAISE EXCEPTION 'Only % left to schedule on %', trim_scale(v_left), pl.plan_number; END IF;

  INSERT INTO public.production_schedules (plant_id, production_plan_id, part_id, production_line_id, scheduled_date, quantity, status, notes, created_by)
  VALUES (pl.plant_id, pl.id, pl.part_id, p_line_id, p_date, p_quantity, 'PLANNED', pl.plan_number, auth.uid())
  RETURNING id INTO v_sched;
  INSERT INTO public.production_orders (plant_id, production_schedule_id, production_plan_id, part_id, quantity, planned_date, voucher_number, status, created_by)
  VALUES (pl.plant_id, v_sched, pl.id, pl.part_id, p_quantity, p_date, '', 'PLANNED', auth.uid())
  RETURNING * INTO v_order;
  v_subs := public.issue_child_vouchers(pl.plant_id, pl.part_id, v_order.id, p_date, p_subassemblies);
  -- The packs built for this voucher belong to the same plan.
  UPDATE public.production_orders SET production_plan_id = pl.id WHERE id IN (SELECT (x->>'order_id')::uuid FROM jsonb_array_elements(v_subs) x);
  UPDATE public.production_schedules SET production_plan_id = pl.id WHERE id IN (SELECT (x->>'schedule_id')::uuid FROM jsonb_array_elements(v_subs) x);
  RETURN jsonb_build_object('schedule_id', v_sched, 'order_id', v_order.id, 'voucher_number', v_order.voucher_number, 'subassemblies', v_subs);
END $$;
REVOKE ALL ON FUNCTION public.schedule_plan(uuid, numeric, date, uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schedule_plan(uuid, numeric, date, uuid, jsonb) TO authenticated, service_role;

-- 9. Existing rules, each with one small addition ------------------------------------------------
-- A finished good may now be scheduled from a plan as well as from a projection.
CREATE OR REPLACE FUNCTION public.schedule_projection_rule()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE p record; v_msg text; v_versions text;
BEGIN
  SELECT source_type, part_code, is_active, brand_relevant, branded_from INTO p
    FROM public.parts WHERE id = NEW.part_id;
  IF NOT p.is_active THEN
    RAISE EXCEPTION '% is no longer active, so it cannot be scheduled', p.part_code;
  END IF;
  IF NEW.is_pilot THEN
    RAISE EXCEPTION 'Pilot builds from R&D are switched off while R&D is a trial. Schedule it as a normal voucher.';
  END IF;
  IF NEW.projection_id IS NULL AND NOT NEW.is_pilot THEN
    IF p.source_type = 'FINISHED_GOOD' AND NEW.production_plan_id IS NULL THEN
      RAISE EXCEPTION '% is a finished good: schedule it from a production plan or a customer projection', p.part_code;
    END IF;
    IF p.source_type NOT IN ('ASSEMBLED_STOCKED', 'FINISHED_GOOD') THEN
      RAISE EXCEPTION '% is not built here, so it cannot be scheduled', p.part_code;
    END IF;
  END IF;
  IF p.brand_relevant AND p.branded_from IS NULL THEN
    SELECT string_agg(part_code, ', ' ORDER BY part_code) INTO v_versions
      FROM public.parts WHERE branded_from = NEW.part_id AND is_active;
    RAISE EXCEPTION '% is printed per brand (or has a printed part inside), so it is built per brand. Schedule %.',
      p.part_code, coalesce(v_versions, 'its brand version - tick the brand under Branding first');
  END IF;
  IF p.source_type = 'ASSEMBLED_STOCKED' AND NOT EXISTS (
    SELECT 1 FROM public.bom b WHERE b.parent_part_id = NEW.part_id AND b.is_active
  ) THEN
    RAISE EXCEPTION '% has no BOM yet. Add its bill of materials before scheduling it', p.part_code;
  END IF;
  IF p.source_type = 'FINISHED_GOOD' THEN
    SELECT string_agg(message, ' ') INTO v_msg FROM public.brand_sync_issues
     WHERE part_id = NEW.part_id AND kind = 'GAP';
    IF v_msg IS NULL AND EXISTS (
      SELECT 1 FROM public.bom b JOIN public.parts c ON c.id = b.child_part_id
       WHERE b.parent_part_id = NEW.part_id AND b.is_active AND c.brand_relevant AND c.branded_from IS NULL
    ) THEN
      v_msg := p.part_code || ' uses a part that is printed per brand, and its brand version is missing. Check Branding on its parts.';
    END IF;
    IF v_msg IS NOT NULL THEN
      RAISE EXCEPTION '%', v_msg;
    END IF;
  END IF;
  RETURN NEW;
END $function$;

-- PO lines closed short are no longer on order, and a cancelled projection needs nothing.
-- Two conditions added, nothing else changed.
CREATE OR REPLACE FUNCTION public.shortage_lines(p_plant uuid DEFAULT NULL)
RETURNS TABLE (
  part_id uuid, part_code text, name text, category text, uom text,
  for_vouchers numeric, for_projections numeric,
  in_store numeric, at_iqc numeric, on_order numeric,
  shortage numeric, to_order numeric, needed_on date,
  vendor_id uuid, vendor_name text, unit_price numeric, currency text,
  sources jsonb, pending_pos jsonb)
LANGUAGE plpgsql STABLE SET search_path = public AS $$
#variable_conflict use_column
DECLARE
  d jsonb := '{}'::jsonb;   -- gross demand per part, filled level by level
  r record;
  c record;
  g numeric;
  v_free numeric;
  v_net numeric;
BEGIN
  IF NOT public.has_role(NULL) THEN
    RAISE EXCEPTION 'Not permitted';
  END IF;

  -- Demand that is not on a voucher yet: what each projection still has to build.
  FOR r IN
    SELECT pr.part_id AS pid, sum(pr.quantity - greatest(pr.vouchered_quantity, pr.produced_quantity)) AS q
    FROM public.projections pr
    WHERE pr.quantity - greatest(pr.vouchered_quantity, pr.produced_quantity) > 0 AND pr.status <> 'CANCELLED'
    GROUP BY pr.part_id
  LOOP
    d := jsonb_set(d, ARRAY[r.pid::text], to_jsonb(r.q));
  END LOOP;

  -- Walk the BOM from the top down, parents always before their children.
  FOR r IN
    WITH RECURSIVE lv AS (
      SELECT p.id AS pid, 0 AS lvl
      FROM public.parts p
      WHERE EXISTS (SELECT 1 FROM public.bom b WHERE b.parent_part_id = p.id AND b.is_active)
        AND NOT EXISTS (SELECT 1 FROM public.bom b WHERE b.child_part_id = p.id AND b.is_active)
      UNION ALL
      SELECT b.child_part_id, lv.lvl + 1
      FROM lv JOIN public.bom b ON b.parent_part_id = lv.pid AND b.is_active
      WHERE lv.lvl < 12
    )
    SELECT lv.pid, p.source_type::text AS st, max(lv.lvl) AS lvl
    FROM lv JOIN public.parts p ON p.id = lv.pid
    WHERE p.source_type <> 'PURCHASED'
    GROUP BY lv.pid, p.source_type
    ORDER BY max(lv.lvl)
  LOOP
    g := coalesce((d ->> r.pid::text)::numeric, 0);
    IF r.st = 'ASSEMBLED_STOCKED' THEN
      -- A stocked sub-assembly: use what is free first. Free = in store + being
      -- built for stock - held by open vouchers. A negative figure is held
      -- beyond what exists, so it still has to be built.
      SELECT coalesce((SELECT sum(sb.quantity) FROM public.stock_balance sb JOIN public.stock_locations sl ON sl.id = sb.location_id
                        WHERE sb.part_id = r.pid AND sl.location_type = 'STORE' AND (p_plant IS NULL OR sb.plant_id = p_plant)), 0)
           + coalesce((SELECT sum(o.quantity) FROM public.production_orders o
                        WHERE o.part_id = r.pid AND o.parent_order_id IS NULL AND o.status NOT IN ('OQC_PASSED', 'OQC_FAILED', 'CANCELLED')
                          AND (p_plant IS NULL OR o.plant_id = p_plant)), 0)
           - coalesce((SELECT sum(h.quantity) FROM public.stock_holds h
                        WHERE h.part_id = r.pid AND h.status = 'ACTIVE' AND (p_plant IS NULL OR h.plant_id = p_plant)), 0)
        INTO v_free;
      v_net := CASE WHEN v_free >= 0 THEN greatest(g - v_free, 0) ELSE g - v_free END;
    ELSE
      v_net := g;
    END IF;
    IF v_net > 0 THEN
      FOR c IN SELECT b.child_part_id AS cid, coalesce(b.quantity, 0) AS q FROM public.bom b WHERE b.parent_part_id = r.pid AND b.is_active LOOP
        d := jsonb_set(d, ARRAY[c.cid::text], to_jsonb(coalesce((d ->> c.cid::text)::numeric, 0) + v_net * c.q));
      END LOOP;
    END IF;
  END LOOP;

  RETURN QUERY
  WITH RECURSIVE
  hold AS (
    SELECT h.part_id AS pid, sum(h.quantity) AS q, min(h.needed_on) AS needed,
           jsonb_agg(jsonb_build_object('label', coalesce(o.voucher_number || ' ' || fp.part_code, h.source::text), 'customer', 'Voucher', 'quantity', h.quantity, 'needed_on', h.needed_on)
                     ORDER BY h.needed_on) AS src
    FROM public.stock_holds h
    LEFT JOIN public.production_orders o ON o.id = h.production_order_id
    LEFT JOIN public.parts fp ON fp.id = o.part_id
    WHERE h.status = 'ACTIVE' AND (p_plant IS NULL OR h.plant_id = p_plant)
    GROUP BY h.part_id
  ),
  -- Which projection needs which part (before sub-assembly stock is used up).
  ex AS (
    SELECT pr.id AS proj, b.child_part_id AS pid,
           (pr.quantity - greatest(pr.vouchered_quantity, pr.produced_quantity)) * coalesce(b.quantity, 0) AS q, 1 AS depth
    FROM public.projections pr
    JOIN public.bom b ON b.parent_part_id = pr.part_id AND b.is_active
    WHERE pr.quantity - greatest(pr.vouchered_quantity, pr.produced_quantity) > 0 AND pr.status <> 'CANCELLED'
    UNION ALL
    SELECT ex.proj, b.child_part_id, ex.q * coalesce(b.quantity, 0), ex.depth + 1
    FROM ex JOIN public.bom b ON b.parent_part_id = ex.pid AND b.is_active
    WHERE ex.depth < 12
  ),
  proj AS (
    SELECT x.pid, min(pr.month) AS needed,
           jsonb_agg(jsonb_build_object('label', fp.part_code || ' ' || fp.name, 'customer', cu.name, 'quantity', x.q, 'needed_on', pr.month) ORDER BY pr.month) AS src
    FROM (SELECT ex.proj, ex.pid, sum(ex.q) AS q FROM ex GROUP BY ex.proj, ex.pid) x
    JOIN public.projections pr ON pr.id = x.proj
    JOIN public.parts fp ON fp.id = pr.part_id
    LEFT JOIN public.customers cu ON cu.id = pr.customer_id
    GROUP BY x.pid
  ),
  stock AS (
    SELECT sb.part_id AS pid,
           sum(sb.quantity) FILTER (WHERE sl.location_type = 'STORE') AS store,
           sum(sb.quantity) FILTER (WHERE sl.location_type = 'QUARANTINE') AS iqc
    FROM public.stock_balance sb
    JOIN public.stock_locations sl ON sl.id = sb.location_id
    WHERE p_plant IS NULL OR sb.plant_id = p_plant
    GROUP BY sb.part_id
  ),
  po AS (
    SELECT i.part_id AS pid,
           sum(greatest(i.quantity - i.received_quantity, 0)) FILTER (WHERE o.status IN ('APPROVED', 'PARTIALLY_RECEIVED')) AS q,
           jsonb_agg(jsonb_build_object(
             'po_number', o.po_number, 'status', o.status, 'vendor', v.name, 'is_import', o.is_import,
             'pending', greatest(i.quantity - i.received_quantity, 0),
             'expected', o.promised_delivery_date,
             'on_the_way', (SELECT coalesce(sum(m.quantity), 0) FROM public.container_materials m
                             JOIN public.import_containers ic ON ic.id = m.container_id
                            WHERE m.purchase_order_item_id = i.id AND ic.current_status <> 'AT_FACTORY'))
             ORDER BY o.po_date) AS list
    FROM public.purchase_order_items i
    JOIN public.purchase_orders o ON o.id = i.purchase_order_id
    JOIN public.vendors v ON v.id = o.vendor_id
    WHERE o.status IN ('PENDING_APPROVAL', 'APPROVED', 'PARTIALLY_RECEIVED')
      AND i.quantity > i.received_quantity
      AND i.closed_at IS NULL
      AND (p_plant IS NULL OR o.plant_id = p_plant)
    GROUP BY i.part_id
  ),
  base AS (
    SELECT p.id AS pid,
           coalesce(hold.q, 0) AS fv,
           coalesce((d ->> p.id::text)::numeric, 0) AS fp,
           coalesce(stock.store, 0) AS st,
           coalesce(stock.iqc, 0) AS iq,
           coalesce(po.q, 0) AS oo
    FROM public.parts p
    LEFT JOIN hold ON hold.pid = p.id
    LEFT JOIN stock ON stock.pid = p.id
    LEFT JOIN po ON po.pid = p.id
    WHERE p.source_type = 'PURCHASED'
      AND (coalesce(hold.q, 0) > 0 OR coalesce((d ->> p.id::text)::numeric, 0) > 0)
  )
  SELECT p.id, p.part_code, p.name, p.category, coalesce(p.uom, 'PCS'),
         b.fv, b.fp, b.st, b.iq, b.oo,
         greatest(b.fv + b.fp - b.st - b.iq, 0),
         greatest(b.fv + b.fp - b.st - b.iq - b.oo, 0),
         least(hold.needed, proj.needed),
         pv.vendor_id, pv.vendor_name, p.unit_price, p.currency,
         coalesce(hold.src, '[]'::jsonb) || coalesce(proj.src, '[]'::jsonb),
         coalesce(po.list, '[]'::jsonb)
  FROM base b
  JOIN public.parts p ON p.id = b.pid
  LEFT JOIN hold ON hold.pid = p.id
  LEFT JOIN proj ON proj.pid = p.id
  LEFT JOIN po ON po.pid = p.id
  LEFT JOIN LATERAL (
    SELECT x.vendor_id, v.name AS vendor_name
    FROM public.part_vendors x JOIN public.vendors v ON v.id = x.vendor_id
    WHERE x.part_id = p.id
    ORDER BY x.is_primary DESC, x.created_at
    LIMIT 1
  ) pv ON true
  ORDER BY greatest(b.fv + b.fp - b.st - b.iq, 0) DESC, p.part_code;
END $$;

-- The same two conditions in the task list.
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

-- Two new tasks: parts to order for plans, and old stock to confirm.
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
  UNION ALL
  SELECT 'plan-order', 'Purchase', 'Parts to order for production plans', count(*)::int, min(l.needed_on), '/purchase?tab=material-shortages'
    FROM public.plan_lines(NULL) l WHERE l.to_order > 0 AND NOT l.count_first AND public.has_role('purchase')
  HAVING count(*) > 0
  UNION ALL
  SELECT 'stock-confirm', 'Store', 'Old stock to count and confirm', count(*)::int, min(t.created_at)::date, '/store?tab=confirm-stock'
    FROM public.stock_to_confirm t WHERE t.confirmed_at IS NULL AND public.has_role('store')
  HAVING count(*) > 0
$$;

-- A cancelled projection cannot be scheduled.
CREATE OR REPLACE FUNCTION public.schedule_finished_good(
  p_plant_id uuid, p_projection_id uuid, p_quantity numeric, p_date date,
  p_line_id uuid DEFAULT NULL, p_subassemblies jsonb DEFAULT '[]'::jsonb
) RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  pr      public.projections%ROWTYPE;
  v_left  numeric;
  v_sched uuid;
  v_order public.production_orders%ROWTYPE;
  v_subs  jsonb;
BEGIN
  SELECT * INTO pr FROM public.projections WHERE id = p_projection_id;
  IF pr.id IS NULL THEN
    RAISE EXCEPTION 'Projection not found';
  END IF;
  IF pr.status = 'CANCELLED' THEN
    RAISE EXCEPTION 'This projection is cancelled. Bring it back before scheduling it';
  END IF;
  v_left := pr.quantity - coalesce(pr.scheduled_quantity, 0);
  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Quantity must be more than zero';
  END IF;
  IF p_quantity > v_left THEN
    RAISE EXCEPTION 'Only % left to schedule on this projection', v_left;
  END IF;

  INSERT INTO public.production_schedules (plant_id, projection_id, part_id, production_line_id,
    scheduled_date, quantity, status, created_by)
  VALUES (p_plant_id, pr.id, pr.part_id, p_line_id, p_date, p_quantity, 'PLANNED', auth.uid())
  RETURNING id INTO v_sched;

  INSERT INTO public.production_orders (plant_id, production_schedule_id, projection_id, part_id,
    quantity, planned_date, voucher_number, status, created_by)
  VALUES (p_plant_id, v_sched, pr.id, pr.part_id, p_quantity, p_date, '', 'PLANNED', auth.uid())
  RETURNING * INTO v_order;

  v_subs := public.issue_child_vouchers(p_plant_id, pr.part_id, v_order.id, p_date, p_subassemblies);

  RETURN jsonb_build_object('schedule_id', v_sched, 'order_id', v_order.id,
                            'voucher_number', v_order.voucher_number, 'subassemblies', v_subs);
END $function$;

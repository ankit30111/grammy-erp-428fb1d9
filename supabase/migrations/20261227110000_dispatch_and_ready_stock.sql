-- Dispatches to customers, finished stock and daily production without a voucher, and what is still to do for every customer PO.
-- Only adds. No part, BOM, PO, plan or stock figure is changed by this file. Shortages change only where a product is dispatched or ready.

-- 1. What went out ------------------------------------------------------------------------------------------------
ALTER TABLE public.dispatch_orders ADD COLUMN IF NOT EXISTS invoice_date date, ADD COLUMN IF NOT EXISTS note text;
CREATE TABLE IF NOT EXISTS public.dispatch_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), dispatch_order_id uuid NOT NULL REFERENCES public.dispatch_orders(id) ON DELETE CASCADE,
  part_id uuid NOT NULL REFERENCES public.parts(id), customer_po_id uuid REFERENCES public.customer_pos(id),
  quantity numeric NOT NULL CHECK (quantity > 0), packing text, from_stock numeric NOT NULL DEFAULT 0 CHECK (from_stock >= 0 AND from_stock <= quantity),
  created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS dispatch_lines_order_idx ON public.dispatch_lines (dispatch_order_id);
CREATE INDEX IF NOT EXISTS dispatch_lines_po_idx ON public.dispatch_lines (customer_po_id, part_id);
COMMENT ON TABLE public.dispatch_lines IS 'One product on a dispatch, and the customer PO it is for. from_stock = how much of it the ERP had in stock and took out; the rest was ready before the ERP knew about it.';

-- 2. What was made or is ready, without a voucher -------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.product_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), plant_id uuid NOT NULL REFERENCES public.plants(id), part_id uuid NOT NULL REFERENCES public.parts(id),
  kind text NOT NULL CHECK (kind IN ('COUNTED', 'MADE')), quantity numeric NOT NULL CHECK (quantity >= 0), before numeric, made_on date NOT NULL DEFAULT public.ist_today(), note text,
  fg_lot_id uuid REFERENCES public.finished_goods_inventory(id) ON DELETE SET NULL, parts_used jsonb NOT NULL DEFAULT '[]',
  created_by uuid DEFAULT auth.uid(), created_at timestamptz NOT NULL DEFAULT now(), cancelled_at timestamptz, cancelled_by uuid);
CREATE INDEX IF NOT EXISTS product_entries_day_idx ON public.product_entries (plant_id, made_on DESC);
COMMENT ON TABLE public.product_entries IS 'Finished stock that was counted (COUNTED, the whole quantity) and production of a day (MADE, added), both without a voucher.';
ALTER TABLE public.finished_goods_inventory ALTER COLUMN production_order_id DROP NOT NULL;

ALTER TABLE public.dispatch_lines ENABLE ROW LEVEL SECURITY; ALTER TABLE public.product_entries ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS dispatch_lines_read ON public.dispatch_lines;
CREATE POLICY dispatch_lines_read ON public.dispatch_lines FOR SELECT TO authenticated USING ((SELECT public.has_role(NULL)));
DROP POLICY IF EXISTS product_entries_read ON public.product_entries;
CREATE POLICY product_entries_read ON public.product_entries FOR SELECT TO authenticated USING ((SELECT public.has_role(NULL)) AND public.in_plant(plant_id));
REVOKE ALL ON public.dispatch_lines, public.product_entries FROM anon, authenticated; GRANT SELECT ON public.dispatch_lines, public.product_entries TO authenticated; GRANT ALL ON public.dispatch_lines, public.product_entries TO service_role;

-- 3. The sums: every screen reads them from here ----------------------------------------------------------------------
/* Finished pieces in stock. Products: the lots of Finished Goods. Boards, packs and parts: the main store, without what vouchers hold.
   A part whose old stock is not counted yet: only what was booked since. */
CREATE OR REPLACE FUNCTION public.ready_stock(p_plant uuid DEFAULT NULL) RETURNS TABLE (part_id uuid, quantity numeric, counted boolean) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT x.part_id, greatest(sum(x.q), 0), bool_and(x.known) FROM (
    SELECT f.part_id, f.quantity_available AS q, true AS known FROM public.finished_goods_inventory f WHERE p_plant IS NULL OR f.plant_id = p_plant
    UNION ALL
    SELECT b.part_id, b.quantity, true FROM public.stock_balance b JOIN public.stock_locations l ON l.id = b.location_id
     WHERE l.location_type::text = 'STORE' AND (p_plant IS NULL OR b.plant_id = p_plant) AND NOT EXISTS (SELECT 1 FROM public.stock_to_confirm t WHERE t.plant_id = b.plant_id AND t.part_id = b.part_id AND t.confirmed_at IS NULL)
    UNION ALL
    SELECT t.part_id, coalesce((SELECT sum(g.qty_delta) FROM public.stock_ledger g JOIN public.stock_locations l ON l.id = g.location_id WHERE g.plant_id = t.plant_id AND g.part_id = t.part_id AND l.location_type::text = 'STORE' AND g.created_at > t.created_at), 0), false
      FROM public.stock_to_confirm t WHERE t.confirmed_at IS NULL AND (p_plant IS NULL OR t.plant_id = p_plant)
    UNION ALL
    SELECT h.part_id, -h.quantity, true FROM public.stock_holds h WHERE h.status::text = 'ACTIVE' AND (p_plant IS NULL OR h.plant_id = p_plant)) x
   WHERE public.has_role(NULL) GROUP BY x.part_id $$;

/* Per customer PO and product: ordered, dispatched, left to dispatch, in a plan, and what no plan and no ready stock covers yet.
   A dispatch first uses the pieces that are in no plan, then the plans by date. */
CREATE OR REPLACE FUNCTION public.customer_po_sums() RETURNS TABLE (po_id uuid, part_id uuid, status text, ordered numeric, sent numeric, left_to_send numeric, linked numeric, unlinked_left numeric, first_due date)
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT p.id, l.part_id, p.status, l.q, coalesce(s.q, 0), greatest(l.q - coalesce(s.q, 0), 0), coalesce(k.q, 0), CASE WHEN p.status = 'OPEN' THEN greatest(greatest(l.q - coalesce(k.q, 0), 0) - coalesce(s.q, 0), 0) ELSE 0 END, l.due
    FROM public.customer_pos p JOIN (SELECT customer_po_id, part_id, sum(quantity) AS q, min(due_on) AS due FROM public.customer_po_lines GROUP BY 1, 2) l ON l.customer_po_id = p.id
    LEFT JOIN (SELECT d.customer_po_id, d.part_id, sum(d.quantity) AS q FROM public.dispatch_lines d JOIN public.dispatch_orders o ON o.id = d.dispatch_order_id WHERE o.status::text <> 'CANCELLED' GROUP BY 1, 2) s ON s.customer_po_id = p.id AND s.part_id = l.part_id
    LEFT JOIN (SELECT customer_po_id, part_id, sum(quantity) AS q FROM public.customer_po_plans GROUP BY 1, 2) k ON k.customer_po_id = p.id AND k.part_id = l.part_id $$;

-- The lines of open POs with what is still to be dispatched on each, earliest delivery first.
CREATE OR REPLACE FUNCTION public.customer_po_open_lines() RETURNS TABLE (customer_po_id uuid, part_id uuid, due_on date, quantity numeric) LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT x.customer_po_id, x.part_id, x.due_on, greatest(least(x.quantity, x.upto - x.sent), 0) FROM (
    SELECT l.customer_po_id, l.part_id, l.due_on, l.quantity, sum(l.quantity) OVER (PARTITION BY l.customer_po_id, l.part_id ORDER BY l.due_on, l.id) AS upto, s.sent
      FROM public.customer_po_lines l JOIN public.customer_po_sums() s ON s.po_id = l.customer_po_id AND s.part_id = l.part_id WHERE s.status = 'OPEN') x $$;

/* Every open plan: dispatched for it, passed on vouchers, being built, taken from ready stock, and what is left to build.
   kept = passed pieces of this plan that are still here. */
CREATE OR REPLACE FUNCTION public.plan_cover(p_plant uuid DEFAULT NULL) RETURNS TABLE (plan_id uuid, part_id uuid, quantity numeric, sent numeric, kept numeric, building numeric, from_ready numeric, to_build numeric)
LANGUAGE sql STABLE SET search_path = '' AS $$
  WITH pl AS (SELECT p.id, p.part_id, p.quantity, p.needed_on, p.created_at, p.status FROM public.production_plans p WHERE p.status <> 'CANCELLED' AND (p_plant IS NULL OR p.plant_id = p_plant)),
  links AS (SELECT k.production_plan_id AS pid, k.quantity AS q, greatest(s.sent - greatest(s.ordered - s.linked, 0), 0) AS out,
              coalesce(sum(k.quantity) OVER (PARTITION BY k.customer_po_id, k.part_id ORDER BY a.needed_on, a.created_at, a.id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS earlier
              FROM public.customer_po_plans k JOIN public.production_plans a ON a.id = k.production_plan_id JOIN public.customer_po_sums() s ON s.po_id = k.customer_po_id AND s.part_id = k.part_id),
  sent AS (SELECT pid, sum(greatest(least(q, out - earlier), 0)) AS q FROM links GROUP BY pid),
  made AS (SELECT o.production_plan_id AS pid, sum(o.quantity) FILTER (WHERE o.status::text = 'OQC_PASSED') AS passed, sum(o.quantity) FILTER (WHERE o.status::text <> 'OQC_PASSED') AS building
             FROM public.production_orders o JOIN pl ON pl.id = o.production_plan_id AND pl.part_id = o.part_id WHERE o.status::text NOT IN ('CANCELLED', 'OQC_FAILED') GROUP BY 1),
  a AS (SELECT pl.*, coalesce(sent.q, 0) AS sent, greatest(coalesce(made.passed, 0) - coalesce(sent.q, 0), 0) AS kept, coalesce(made.building, 0) AS building,
               greatest(pl.quantity - coalesce(made.building, 0) - greatest(coalesce(sent.q, 0), coalesce(made.passed, 0)), 0) AS rest
          FROM pl LEFT JOIN sent ON sent.pid = pl.id LEFT JOIN made ON made.pid = pl.id WHERE pl.status = 'OPEN'),
  -- ready stock that no plan made itself and no unplanned order is waiting for
  pool AS (SELECT r.part_id, greatest(r.quantity - coalesce((SELECT sum(a.kept) FROM a WHERE a.part_id = r.part_id), 0) - coalesce((SELECT sum(s.unlinked_left) FROM public.customer_po_sums() s WHERE s.part_id = r.part_id), 0), 0) AS q FROM public.ready_stock(p_plant) r WHERE r.part_id IN (SELECT a.part_id FROM a)),
  b AS (SELECT a.*, greatest(least(a.rest, coalesce(pool.q, 0) - coalesce(sum(a.rest) OVER (PARTITION BY a.part_id ORDER BY a.needed_on, a.created_at, a.id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0)), 0) AS from_ready FROM a LEFT JOIN pool ON pool.part_id = a.part_id)
  SELECT b.id, b.part_id, b.quantity, b.sent, b.kept, b.building, b.from_ready, b.rest - b.from_ready FROM b $$;

-- For the screens: every product of every PO with what is ready for it and what still needs a plan. Ready pieces go to the earliest delivery.
CREATE OR REPLACE FUNCTION public.customer_po_progress(p_plant uuid DEFAULT NULL) RETURNS TABLE (po_id uuid, part_id uuid, ordered numeric, sent numeric, left_to_send numeric, ready numeric, to_plan numeric, first_due date)
LANGUAGE sql STABLE SET search_path = '' AS $$
  WITH s AS (SELECT x.*, p.created_at FROM public.customer_po_sums() x JOIN public.customer_pos p ON p.id = x.po_id WHERE public.has_role(NULL)),
  r AS (SELECT q.part_id, q.quantity, greatest(q.quantity - coalesce((SELECT sum(c.kept) FROM public.plan_cover(p_plant) c WHERE c.part_id = q.part_id), 0), 0) AS free FROM public.ready_stock(p_plant) q),
  w AS (SELECT s.*, coalesce(r.free, 0) AS free, coalesce(r.quantity, 0) AS stock,
          coalesce(sum(CASE WHEN s.status = 'OPEN' THEN s.unlinked_left END) OVER (PARTITION BY s.part_id ORDER BY s.first_due, s.created_at, s.po_id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS before_me,
          coalesce(sum(CASE WHEN s.status = 'OPEN' THEN s.left_to_send END) OVER (PARTITION BY s.part_id ORDER BY s.first_due, s.created_at, s.po_id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS out_before
          FROM s LEFT JOIN r ON r.part_id = s.part_id)
  SELECT w.po_id, w.part_id, w.ordered, w.sent, w.left_to_send, CASE WHEN w.status = 'OPEN' THEN greatest(least(w.left_to_send, w.stock - w.out_before), 0) ELSE 0 END,
         greatest(w.unlinked_left - greatest(w.free - w.before_me, 0), 0), w.first_due FROM w $$;

-- One line per product that is ordered, planned or ready.
CREATE OR REPLACE FUNCTION public.product_position(p_plant uuid DEFAULT NULL) RETURNS TABLE (part_id uuid, part_code text, name text, uom text, ready numeric, counted boolean, to_send numeric, building numeric, to_build numeric, to_plan numeric, first_due date)
LANGUAGE sql STABLE SET search_path = '' AS $$
  WITH r AS (SELECT * FROM public.ready_stock(p_plant)), o AS (SELECT g.part_id, sum(g.left_to_send) AS q, sum(g.to_plan) AS tp, min(g.first_due) FILTER (WHERE g.left_to_send > 0) AS due FROM public.customer_po_progress(p_plant) g JOIN public.customer_pos c ON c.id = g.po_id AND c.status = 'OPEN' GROUP BY 1),
  c AS (SELECT x.part_id, sum(x.building) AS b, sum(x.to_build) AS t FROM public.plan_cover(p_plant) x GROUP BY 1)
  SELECT p.id, p.part_code, p.name, coalesce(p.uom, 'PCS'), coalesce(r.quantity, 0), coalesce(r.counted, true), coalesce(o.q, 0), coalesce(c.b, 0), coalesce(c.t, 0), coalesce(o.tp, 0), o.due
    FROM public.parts p LEFT JOIN r ON r.part_id = p.id LEFT JOIN o ON o.part_id = p.id LEFT JOIN c ON c.part_id = p.id
   WHERE public.has_role(NULL) AND (o.part_id IS NOT NULL OR c.part_id IS NOT NULL OR (p.source_type::text = 'FINISHED_GOOD' AND r.quantity > 0) OR EXISTS (SELECT 1 FROM public.product_entries e WHERE e.part_id = p.id AND e.cancelled_at IS NULL))
   ORDER BY o.due NULLS LAST, p.part_code $$;

-- 4. Entering it ----------------------------------------------------------------------------------------------------
/* Finished stock. MADE adds the production of a day; COUNTED says how many are ready right now, all together.
   p_use_parts: what the parts list needs is taken out of the store, as far as it was counted and is there. */
CREATE OR REPLACE FUNCTION public.product_enter(p_plant uuid, p_part uuid, p_kind text, p_quantity numeric, p_day date DEFAULT NULL, p_note text DEFAULT NULL, p_use_parts boolean DEFAULT false, p_again boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE p public.parts; v_id uuid := gen_random_uuid(); v_main uuid; v_have numeric := 0; v_day date := coalesce(p_day, public.ist_today()); v_lot uuid; v_used jsonb := '[]'; v_missed text[] := '{}'; v_take numeric; v_more numeric; r record; v_no text;
BEGIN
  IF NOT (public.in_plant(p_plant) AND (public.has_role('production') OR public.has_role('store') OR public.has_role('planning') OR public.has_role('quality'))) THEN RAISE EXCEPTION 'Only Production, Store, Planning or Quality can enter this' USING ERRCODE = '42501'; END IF;
  SELECT * INTO p FROM public.parts WHERE id = p_part AND is_active AND source_type::text <> 'MODEL';
  IF p.id IS NULL THEN RAISE EXCEPTION 'Choose a product'; END IF;
  IF p_kind IS NULL OR p_kind NOT IN ('COUNTED', 'MADE') THEN RAISE EXCEPTION 'Unknown kind of entry'; END IF;
  IF p_quantity IS NULL OR p_quantity < 0 OR (p_kind = 'MADE' AND p_quantity = 0) THEN RAISE EXCEPTION 'Enter a quantity'; END IF;
  IF v_day > public.ist_today() THEN RAISE EXCEPTION 'The day is in the future'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('product_enter' || p_part::text));
  IF p_kind = 'MADE' AND NOT coalesce(p_again, false) AND EXISTS (SELECT 1 FROM public.product_entries e WHERE e.part_id = p_part AND e.plant_id = p_plant AND e.kind = 'MADE' AND e.made_on = v_day AND e.quantity = p_quantity AND e.cancelled_at IS NULL) THEN
    RAISE EXCEPTION '% of % are entered for this day already. Tick that these are more if it is meant', trim_scale(p_quantity), p.part_code; END IF;
  SELECT id INTO v_main FROM public.stock_locations WHERE plant_id = p_plant AND code = 'MAIN' AND is_active;
  v_no := 'MADE-' || to_char(v_day, 'YYYYMMDD');

  IF p.source_type::text = 'FINISHED_GOOD' THEN
    SELECT coalesce(sum(quantity_available), 0) INTO v_have FROM public.finished_goods_inventory WHERE plant_id = p_plant AND part_id = p_part;
    v_more := CASE WHEN p_kind = 'MADE' THEN p_quantity ELSE p_quantity - v_have END;
    IF v_more > 0 THEN
      INSERT INTO public.finished_goods_inventory (plant_id, part_id, quantity_in, lot_number) VALUES (p_plant, p_part, v_more, CASE WHEN p_kind = 'MADE' THEN v_no ELSE 'COUNTED-' || to_char(v_day, 'YYYYMMDD') END) RETURNING id INTO v_lot;
    ELSIF v_more < 0 THEN
      v_more := -v_more; -- fewer than the ERP thought: off the newest entries without a voucher
      FOR r IN SELECT * FROM public.finished_goods_inventory WHERE plant_id = p_plant AND part_id = p_part AND production_order_id IS NULL AND quantity_available > 0 ORDER BY created_at DESC FOR UPDATE LOOP
        EXIT WHEN v_more <= 0; v_take := least(v_more, r.quantity_available); v_more := v_more - v_take;
        IF r.quantity_in - v_take > 0 THEN UPDATE public.finished_goods_inventory SET quantity_in = quantity_in - v_take, updated_at = now() WHERE id = r.id; ELSE DELETE FROM public.finished_goods_inventory WHERE id = r.id; END IF;
      END LOOP;
      IF v_more > 0 THEN RAISE EXCEPTION 'The ERP has % of % from vouchers. Dispatch them first, or check the count', trim_scale(v_have), p.part_code; END IF;
    END IF;
  ELSE
    IF v_main IS NULL THEN RAISE EXCEPTION 'No main store is set up for this plant'; END IF;
    SELECT coalesce(sum(qty_delta), 0) INTO v_have FROM public.stock_ledger WHERE plant_id = p_plant AND part_id = p_part AND location_id = v_main;
    IF p_kind = 'MADE' THEN
      IF p.source_type::text = 'PURCHASED' THEN RAISE EXCEPTION '% is a bought part. Enter it as ready stock, or receive it with a GRN', p.part_code; END IF;
      PERFORM public.post_stock_movements(jsonb_build_array(jsonb_build_object('plant_id', p_plant, 'part_id', p_part, 'location_id', v_main, 'qty_delta', p_quantity, 'movement_type', 'MADE', 'reason_code', 'MADE', 'reference_type', 'PRODUCT_ENTRY', 'reference_id', v_id, 'reference_number', v_no, 'notes', nullif(btrim(p_note), ''))));
    ELSE
      PERFORM public.post_stock_count(p_plant, jsonb_build_array(jsonb_build_object('part_id', p_part, 'counted', p_quantity, 'reason', 'OPENING_STOCK', 'remarks', coalesce(nullif(btrim(p_note), ''), 'Ready stock counted'))), NULL);
      UPDATE public.stock_to_confirm SET confirmed_at = now(), confirmed_by = auth.uid() WHERE plant_id = p_plant AND part_id = p_part AND confirmed_at IS NULL;
    END IF;
  END IF;

  IF p_kind = 'MADE' AND coalesce(p_use_parts, false) AND v_main IS NOT NULL THEN
    FOR r IN WITH RECURSIVE t AS (
        SELECT b.child_part_id AS pid, coalesce(b.quantity, 0) * p_quantity AS q, 1 AS lvl FROM public.bom b WHERE b.parent_part_id = p_part AND b.is_active
        UNION ALL SELECT b.child_part_id, t.q * coalesce(b.quantity, 0), t.lvl + 1 FROM t JOIN public.parts x ON x.id = t.pid AND x.source_type::text = 'ASSEMBLED_INLINE' JOIN public.bom b ON b.parent_part_id = t.pid AND b.is_active WHERE t.lvl < 12)
      SELECT x.id, x.part_code, sum(t.q) AS q FROM t JOIN public.parts x ON x.id = t.pid AND x.source_type::text IN ('PURCHASED', 'ASSEMBLED_STOCKED') GROUP BY x.id, x.part_code HAVING sum(t.q) > 0 ORDER BY x.part_code LOOP
      -- A part that was never counted has no figure to take from; its count will set it right.
      IF EXISTS (SELECT 1 FROM public.stock_to_confirm s WHERE s.plant_id = p_plant AND s.part_id = r.id AND s.confirmed_at IS NULL) THEN v_missed := v_missed || r.part_code; CONTINUE; END IF;
      SELECT greatest(coalesce((SELECT sum(g.qty_delta) FROM public.stock_ledger g WHERE g.plant_id = p_plant AND g.part_id = r.id AND g.location_id = v_main), 0) - coalesce((SELECT sum(h.quantity) FROM public.stock_holds h WHERE h.plant_id = p_plant AND h.part_id = r.id AND h.status::text = 'ACTIVE'), 0), 0) INTO v_take;
      v_take := least(v_take, r.q); IF v_take < r.q THEN v_missed := v_missed || r.part_code; END IF;
      IF v_take > 0 THEN
        PERFORM public.post_stock_movements(jsonb_build_array(jsonb_build_object('plant_id', p_plant, 'part_id', r.id, 'location_id', v_main, 'qty_delta', -v_take, 'movement_type', 'USED_TO_MAKE', 'reason_code', 'USED_TO_MAKE', 'reference_type', 'PRODUCT_ENTRY', 'reference_id', v_id, 'reference_number', p.part_code, 'notes', format('For %s x %s', trim_scale(p_quantity), p.part_code))));
        v_used := v_used || jsonb_build_object('part_id', r.id, 'part_code', r.part_code, 'quantity', v_take);
      END IF;
    END LOOP;
  END IF;
  INSERT INTO public.product_entries (id, plant_id, part_id, kind, quantity, before, made_on, note, fg_lot_id, parts_used) VALUES (v_id, p_plant, p_part, p_kind, p_quantity, v_have, v_day, nullif(btrim(p_note), ''), v_lot, v_used);
  RETURN jsonb_build_object('id', v_id, 'before', v_have, 'parts_used', jsonb_array_length(v_used), 'missed', to_jsonb(v_missed));
END $$;

-- Takes the production of a day back, with the parts it used. A count is corrected by counting again.
CREATE OR REPLACE FUNCTION public.product_entry_cancel(p_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE e public.product_entries; p public.parts; v_main uuid; v_left numeric; m jsonb;
BEGIN
  SELECT * INTO e FROM public.product_entries WHERE id = p_id FOR UPDATE; SELECT * INTO p FROM public.parts WHERE id = e.part_id;
  IF e.id IS NULL OR NOT (public.in_plant(e.plant_id) AND (public.has_role('production') OR public.has_role('store') OR public.has_role('planning') OR public.has_role('quality'))) THEN RAISE EXCEPTION 'Only Production, Store, Planning or Quality can change this' USING ERRCODE = '42501'; END IF;
  IF e.cancelled_at IS NOT NULL THEN RETURN; END IF;
  IF e.kind <> 'MADE' THEN RAISE EXCEPTION 'A count is corrected by counting again'; END IF;
  SELECT id INTO v_main FROM public.stock_locations WHERE plant_id = e.plant_id AND code = 'MAIN' AND is_active;
  IF p.source_type::text = 'FINISHED_GOOD' THEN
    SELECT quantity_available INTO v_left FROM public.finished_goods_inventory WHERE id = e.fg_lot_id FOR UPDATE;
    IF coalesce(v_left, 0) < e.quantity OR EXISTS (SELECT 1 FROM public.dispatch_order_items WHERE finished_goods_inventory_id = e.fg_lot_id) THEN RAISE EXCEPTION 'Some of these % are dispatched or counted already. Cancel that dispatch first, or count the stock again', p.part_code; END IF;
    DELETE FROM public.finished_goods_inventory WHERE id = e.fg_lot_id;
  ELSE
    SELECT coalesce(sum(qty_delta), 0) INTO v_left FROM public.stock_ledger WHERE plant_id = e.plant_id AND part_id = e.part_id AND location_id = v_main;
    IF v_left < e.quantity THEN RAISE EXCEPTION 'Only % of % are left in the store, so % cannot be taken back', trim_scale(v_left), p.part_code, trim_scale(e.quantity); END IF;
    PERFORM public.post_stock_movements(jsonb_build_array(jsonb_build_object('plant_id', e.plant_id, 'part_id', e.part_id, 'location_id', v_main, 'qty_delta', -e.quantity, 'movement_type', 'MADE', 'reason_code', 'TAKEN_BACK', 'reference_type', 'PRODUCT_ENTRY', 'reference_id', e.id, 'notes', 'Entry taken back')));
  END IF;
  FOR m IN SELECT * FROM jsonb_array_elements(e.parts_used) LOOP
    PERFORM public.post_stock_movements(jsonb_build_array(jsonb_build_object('plant_id', e.plant_id, 'part_id', m->>'part_id', 'location_id', v_main, 'qty_delta', (m->>'quantity')::numeric, 'movement_type', 'USED_TO_MAKE', 'reason_code', 'TAKEN_BACK', 'reference_type', 'PRODUCT_ENTRY', 'reference_id', e.id, 'reference_number', p.part_code, 'notes', 'Entry taken back')));
  END LOOP;
  UPDATE public.product_entries SET cancelled_at = now(), cancelled_by = auth.uid() WHERE id = p_id;
END $$;

CREATE OR REPLACE FUNCTION public.may_dispatch(p_plant uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$ SELECT public.in_plant(p_plant) AND (public.has_role('sales') OR public.has_role('store') OR public.has_role('planning')) $$;

/* A dispatch. The invoice may come later. What the ERP has in stock is taken out; more than that is accepted, because it was ready before the ERP.
   p_lines: [{part_id, customer_po_id, quantity, packing}]. p_again: the same dispatch or more than ordered, on purpose. */
CREATE OR REPLACE FUNCTION public.dispatch_save(p_plant uuid, p_customer uuid, p_date date, p_lines jsonb, p_invoice text DEFAULT NULL, p_invoice_date date DEFAULT NULL, p_vehicle text DEFAULT NULL, p_note text DEFAULT NULL, p_again boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_id uuid; v_no text; v_main uuid; v_day date := coalesce(p_date, public.ist_today()); l record; r record; p public.parts; v_have numeric; v_take numeric; v_rest numeric; v_open numeric; v_line uuid; v_twin text; v_out numeric := 0; v_all numeric := 0; v_done uuid[];
BEGIN
  IF NOT public.may_dispatch(p_plant) THEN RAISE EXCEPTION 'Only Sales, Store or Planning can enter a dispatch' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.customers WHERE id = p_customer) THEN RAISE EXCEPTION 'Choose the customer'; END IF;
  IF v_day > public.ist_today() THEN RAISE EXCEPTION 'The day is in the future'; END IF;
  IF jsonb_typeof(p_lines) IS DISTINCT FROM 'array' OR jsonb_array_length(p_lines) = 0 THEN RAISE EXCEPTION 'Enter what was dispatched'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('dispatch_save' || p_customer::text));
  CREATE TEMP TABLE IF NOT EXISTS _dl (part_id uuid, po uuid, q numeric, packing text) ON COMMIT DROP; DELETE FROM _dl WHERE true;
  INSERT INTO _dl SELECT (x->>'part_id')::uuid, nullif(x->>'customer_po_id', '')::uuid, sum((x->>'quantity')::numeric), string_agg(nullif(btrim(x->>'packing'), ''), ' + ') FROM jsonb_array_elements(p_lines) x GROUP BY 1, 2;
  IF EXISTS (SELECT 1 FROM _dl WHERE part_id IS NULL OR NOT coalesce(q > 0, false)) THEN RAISE EXCEPTION 'Every line needs a product and a quantity'; END IF;
  FOR l IN SELECT d.*, a.part_code, c.po_number, c.customer_id, c.status FROM _dl d JOIN public.parts a ON a.id = d.part_id LEFT JOIN public.customer_pos c ON c.id = d.po WHERE d.po IS NOT NULL LOOP
    IF l.customer_id IS DISTINCT FROM p_customer THEN RAISE EXCEPTION 'That PO is of another customer'; END IF;
    IF l.status = 'CANCELLED' THEN RAISE EXCEPTION '% is cancelled', l.po_number; END IF;
    SELECT s.left_to_send INTO v_open FROM public.customer_po_sums() s WHERE s.po_id = l.po AND s.part_id = l.part_id;
    IF v_open IS NULL THEN RAISE EXCEPTION '% is not on %', l.part_code, l.po_number; END IF;
    IF l.q > v_open AND NOT coalesce(p_again, false) THEN RAISE EXCEPTION 'Only % of % are left to dispatch on %, not %. Tick that more was sent if it is right', trim_scale(v_open), l.part_code, l.po_number, trim_scale(l.q); END IF;
  END LOOP;
  IF NOT coalesce(p_again, false) THEN
    SELECT o.dispatch_number INTO v_twin FROM public.dispatch_orders o WHERE o.customer_id = p_customer AND o.dispatch_date = v_day AND o.status::text <> 'CANCELLED'
       AND (SELECT jsonb_object_agg(k, q) FROM (SELECT d.part_id::text AS k, sum(d.quantity) AS q FROM public.dispatch_lines d WHERE d.dispatch_order_id = o.id GROUP BY 1) a) = (SELECT jsonb_object_agg(k, q) FROM (SELECT part_id::text AS k, sum(q) AS q FROM _dl GROUP BY 1) b) LIMIT 1;
    IF v_twin IS NOT NULL THEN RAISE EXCEPTION '% of that day has the same products and quantities. Tick that this is a second dispatch if it is meant', v_twin; END IF;
  END IF;
  SELECT id INTO v_main FROM public.stock_locations WHERE plant_id = p_plant AND code = 'MAIN' AND is_active;
  INSERT INTO public.dispatch_orders (plant_id, customer_id, dispatch_date, invoice_number, invoice_date, vehicle_number, note, status, gate_out_at, created_by)
  VALUES (p_plant, p_customer, v_day, nullif(btrim(p_invoice), ''), p_invoice_date, nullif(upper(btrim(p_vehicle)), ''), nullif(btrim(p_note), ''), 'GATE_OUT', now(), auth.uid()) RETURNING id, dispatch_number INTO v_id, v_no;
  FOR l IN SELECT * FROM _dl ORDER BY part_id LOOP
    SELECT * INTO p FROM public.parts WHERE id = l.part_id; v_rest := l.q;
    INSERT INTO public.dispatch_lines (dispatch_order_id, part_id, customer_po_id, quantity, packing) VALUES (v_id, l.part_id, l.po, l.q, l.packing) RETURNING id INTO v_line;
    IF p.source_type::text = 'FINISHED_GOOD' THEN
      FOR r IN SELECT f.id, f.quantity_available AS a FROM public.finished_goods_inventory f WHERE f.plant_id = p_plant AND f.part_id = l.part_id AND f.quantity_available > 0 ORDER BY f.created_at FOR UPDATE LOOP
        EXIT WHEN v_rest <= 0; v_take := least(v_rest, r.a); v_rest := v_rest - v_take;
        INSERT INTO public.dispatch_order_items (dispatch_order_id, finished_goods_inventory_id, quantity) VALUES (v_id, r.id, v_take);
      END LOOP;
    ELSIF v_main IS NOT NULL THEN
      -- Not counted yet: only what was booked since the old figure.
      SELECT CASE WHEN t.id IS NULL THEN greatest(coalesce((SELECT sum(g.qty_delta) FROM public.stock_ledger g WHERE g.plant_id = p_plant AND g.part_id = l.part_id AND g.location_id = v_main), 0), 0)
                  ELSE least(greatest(coalesce((SELECT sum(g.qty_delta) FROM public.stock_ledger g WHERE g.plant_id = p_plant AND g.part_id = l.part_id AND g.location_id = v_main AND g.created_at > t.created_at), 0), 0),
                             greatest(coalesce((SELECT sum(g.qty_delta) FROM public.stock_ledger g WHERE g.plant_id = p_plant AND g.part_id = l.part_id AND g.location_id = v_main), 0), 0)) END INTO v_have
        FROM (SELECT 1) one LEFT JOIN LATERAL (SELECT s.part_id AS id, s.created_at FROM public.stock_to_confirm s WHERE s.plant_id = p_plant AND s.part_id = l.part_id AND s.confirmed_at IS NULL LIMIT 1) t ON true;
      v_take := least(v_rest, v_have); v_rest := v_rest - v_take;
      IF v_take > 0 THEN PERFORM public.post_stock_movements(jsonb_build_array(jsonb_build_object('plant_id', p_plant, 'part_id', l.part_id, 'location_id', v_main, 'qty_delta', -v_take, 'movement_type', 'DISPATCHED', 'reason_code', 'DISPATCHED', 'reference_type', 'DISPATCH', 'reference_id', v_id, 'reference_number', v_no, 'notes', (SELECT name FROM public.customers WHERE id = p_customer)))); END IF;
    END IF;
    UPDATE public.dispatch_lines SET from_stock = l.q - v_rest WHERE id = v_line; v_out := v_out + v_rest; v_all := v_all + l.q;
  END LOOP;
  SELECT array_agg(DISTINCT d.po) INTO v_done FROM _dl d JOIN public.customer_pos c ON c.id = d.po AND c.status = 'OPEN' WHERE NOT EXISTS (SELECT 1 FROM public.customer_po_sums() s WHERE s.po_id = d.po AND s.left_to_send > 0);
  RETURN jsonb_build_object('id', v_id, 'number', v_no, 'quantity', v_all, 'not_in_stock', v_out, 'complete', coalesce(to_jsonb(v_done), '[]'));
END $$;

-- The invoice, the vehicle or a note, whenever they are known.
CREATE OR REPLACE FUNCTION public.dispatch_details(p_id uuid, p_invoice text, p_invoice_date date, p_vehicle text, p_note text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.dispatch_orders o SET invoice_number = nullif(btrim(p_invoice), ''), invoice_date = p_invoice_date, vehicle_number = nullif(upper(btrim(p_vehicle)), ''), note = nullif(btrim(p_note), ''), updated_at = now() WHERE o.id = p_id AND public.may_dispatch(o.plant_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'Only Sales, Store or Planning can change a dispatch' USING ERRCODE = '42501'; END IF;
END $$;

-- Entered by mistake, or came back: the pieces that were taken out of stock go back in, and the PO is open for them again.
CREATE OR REPLACE FUNCTION public.dispatch_cancel(p_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE o public.dispatch_orders; l record; v_main uuid;
BEGIN
  SELECT * INTO o FROM public.dispatch_orders WHERE id = p_id FOR UPDATE;
  IF o.id IS NULL OR NOT public.may_dispatch(o.plant_id) THEN RAISE EXCEPTION 'Only Sales, Store or Planning can cancel a dispatch' USING ERRCODE = '42501'; END IF;
  IF o.status::text = 'CANCELLED' THEN RETURN; END IF;
  SELECT id INTO v_main FROM public.stock_locations WHERE plant_id = o.plant_id AND code = 'MAIN' AND is_active;
  UPDATE public.dispatch_orders SET status = 'CANCELLED', updated_at = now() WHERE id = p_id;
  DELETE FROM public.dispatch_order_items WHERE dispatch_order_id = p_id;
  FOR l IN SELECT d.part_id, sum(d.from_stock) AS q FROM public.dispatch_lines d JOIN public.parts a ON a.id = d.part_id AND a.source_type::text <> 'FINISHED_GOOD' WHERE d.dispatch_order_id = p_id GROUP BY 1 HAVING sum(d.from_stock) > 0 LOOP
    PERFORM public.post_stock_movements(jsonb_build_array(jsonb_build_object('plant_id', o.plant_id, 'part_id', l.part_id, 'location_id', v_main, 'qty_delta', l.q, 'movement_type', 'DISPATCHED', 'reason_code', 'TAKEN_BACK', 'reference_type', 'DISPATCH', 'reference_id', p_id, 'reference_number', o.dispatch_number, 'notes', 'Dispatch cancelled')));
  END LOOP;
END $$;

-- 5. Existing rules that now know about it -------------------------------------------------------------------------------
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
  n numeric; t numeric; v_left numeric; k text; v_known boolean; v_cover jsonb;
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

  -- What a plan does not have to build any more: dispatched, passed, on a voucher, or ready in stock.
  SELECT coalesce(jsonb_object_agg(x.plan_id::text, x.to_build), '{}'::jsonb) INTO v_cover FROM public.plan_cover(p_plant) x;
  -- Finished pieces that a plan counts on are not free for another product.
  FOR c IN SELECT x.part_id::text AS cid, sum(x.kept + x.from_ready) AS q FROM public.plan_cover(p_plant) x JOIN public.parts p ON p.id = x.part_id WHERE p.source_type = 'ASSEMBLED_STOCKED' GROUP BY x.part_id HAVING sum(x.kept + x.from_ready) > 0 LOOP
    v_free := jsonb_set(v_free, ARRAY[c.cid], to_jsonb(greatest(coalesce((v_free ->> c.cid)::numeric, 0) - c.q, 0)));
  END LOOP;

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
    v_left := coalesce((v_cover ->> pl.id::text)::numeric, pl.quantity);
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

CREATE OR REPLACE FUNCTION public.customer_po_plan_set(p_po uuid, p_part uuid, p_plan uuid, p_quantity numeric DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_plan public.production_plans%ROWTYPE; v_status text; v_ordered numeric; v_quantity numeric := p_quantity;
BEGIN
  IF NOT (public.has_role('planning') OR public.has_role('sales') OR public.has_role('purchase')) THEN
    RAISE EXCEPTION 'Only Planning, Sales or Purchase can link a customer PO to a plan' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_plan FROM public.production_plans WHERE id = p_plan;
  IF v_plan.id IS NULL OR public.in_plant(v_plan.plant_id) IS NOT TRUE THEN RAISE EXCEPTION 'Plan not found'; END IF;
  IF v_plan.status <> 'OPEN' THEN RAISE EXCEPTION '% is closed. Open it again to change its POs', v_plan.plan_number; END IF;
  IF p_quantity = 0 THEN
    DELETE FROM public.customer_po_plans WHERE customer_po_id = p_po AND part_id = p_part AND production_plan_id = p_plan;
    RETURN;
  END IF;
  IF p_part IS DISTINCT FROM v_plan.part_id THEN
    RAISE EXCEPTION '% builds %, so only a PO for that product can be linked to it', v_plan.plan_number, (SELECT part_code FROM public.parts WHERE id = v_plan.part_id);
  END IF;
  SELECT status INTO v_status FROM public.customer_pos WHERE id = p_po FOR UPDATE;
  IF v_status IS NULL THEN RAISE EXCEPTION 'That PO no longer exists'; END IF;
  IF v_status <> 'OPEN' THEN RAISE EXCEPTION 'This PO is %', lower(v_status); END IF;
  SELECT sum(quantity) INTO v_ordered FROM public.customer_po_lines WHERE customer_po_id = p_po AND part_id = p_part;
  IF v_ordered IS NULL THEN RAISE EXCEPTION 'This product is not on the PO'; END IF;
  IF v_quantity IS NULL THEN
    SELECT v_ordered - coalesce(sum(quantity), 0) INTO v_quantity FROM public.customer_po_plans
     WHERE customer_po_id = p_po AND part_id = p_part AND production_plan_id <> p_plan;
    IF v_quantity <= 0 THEN RAISE EXCEPTION 'All pieces of this product are already in a plan'; END IF;
    -- What was dispatched or is ready already stays outside, unless the plan was made for the whole order.
    SELECT least(v_quantity, greatest(v_plan.quantity - coalesce((SELECT sum(k.quantity) FROM public.customer_po_plans k WHERE k.production_plan_id = p_plan AND NOT (k.customer_po_id = p_po AND k.part_id = p_part)), 0),
                                      coalesce((SELECT g.to_plan FROM public.customer_po_progress(v_plan.plant_id) g WHERE g.po_id = p_po AND g.part_id = p_part), v_quantity))) INTO v_quantity;
  END IF;
  IF v_quantity < 0 THEN RAISE EXCEPTION 'Enter a quantity'; END IF;
  INSERT INTO public.customer_po_plans (customer_po_id, part_id, production_plan_id, quantity) VALUES (p_po, p_part, p_plan, v_quantity)
  ON CONFLICT (customer_po_id, part_id, production_plan_id) DO UPDATE SET quantity = EXCLUDED.quantity;
END $$;

CREATE OR REPLACE FUNCTION public.today_board()
RETURNS TABLE (kind text, area text, title text, detail text, due date, link text, po_id uuid) LANGUAGE sql STABLE SET search_path = '' AS $$
  WITH me AS (SELECT public.can_approve() AS head, public.has_role('purchase') AS buys, public.has_role('store') AS stores, public.has_role('planning') OR public.has_role('sales') AS plans),
  day AS (SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date AS d),
  -- open lines of approved orders, with the day they are needed: on the order, or else from the plan
  l AS (SELECT o.id, o.po_number, v.name AS vendor, p.part_code, coalesce(o.promised_delivery_date::date, pl.needed_on - pl.parts_days) AS due
          FROM public.purchase_orders o JOIN public.purchase_order_items i ON i.purchase_order_id = o.id JOIN public.parts p ON p.id = i.part_id
          LEFT JOIN public.vendors v ON v.id = o.vendor_id LEFT JOIN public.production_plans pl ON pl.id = i.production_plan_id
         WHERE o.status::text IN ('APPROVED', 'PARTIALLY_RECEIVED') AND i.closed_at IS NULL AND i.quantity > coalesce(i.received_quantity, 0)),
  po AS (SELECT id, po_number, vendor, min(due) AS due, count(*) AS n, string_agg(part_code, ', ' ORDER BY part_code) AS codes FROM l, day WHERE due IS NOT NULL AND due <= day.d + 7 GROUP BY id, po_number, vendor)
  SELECT CASE WHEN po.due < day.d THEN 'LATE' ELSE 'COMING' END, 'From vendors', coalesce(po.vendor, po.po_number), po.po_number || ', ' || CASE WHEN po.n = 1 THEN po.codes ELSE po.n || ' parts' END,
         po.due, '/purchase?tab=purchase-orders&open=' || po.id, po.id FROM po, day, me WHERE me.head OR me.buys OR me.stores
  UNION ALL
  SELECT CASE WHEN x.due < day.d THEN 'LATE' ELSE 'COMING' END, 'Containers', 'Container ' || x.container_number, coalesce(nullif(x.supplier_info, ''), 'Expected at the factory'), x.due, '/container-tracking?tab=containers', NULL
    FROM (SELECT c.*, coalesce(c.planned_factory, c.eta)::date AS due FROM public.import_containers c WHERE c.factory_arrival_date IS NULL AND c.current_status::text NOT IN ('RECEIVED', 'CANCELLED')) x, day, me
   WHERE x.due <= day.d + 7 AND (me.head OR me.buys OR me.stores)
  UNION ALL
  SELECT CASE WHEN c.due < day.d THEN 'LATE' ELSE 'COMING' END, 'To customers', c.customer, c.po_number || ', ' || c.what, c.due, '/customer-pos?open=' || c.id, NULL
    FROM (SELECT p.id, p.po_number, k.name AS customer, min(n.due_on) AS due, string_agg(a.part_code || ' ' || to_char(n.quantity, 'FM99G99G99G990'), ', ' ORDER BY n.due_on, a.part_code) AS what
            FROM public.customer_pos p JOIN public.customer_po_open_lines() n ON n.customer_po_id = p.id AND n.quantity > 0 JOIN public.parts a ON a.id = n.part_id JOIN public.customers k ON k.id = p.customer_id CROSS JOIN day
           WHERE p.status = 'OPEN' AND n.due_on <= day.d + 7 GROUP BY p.id, p.po_number, k.name) c, day, me WHERE me.head OR me.plans
  UNION ALL
  SELECT 'SHORT', 'For plans', p.plan_number || ' ' || a.part_code, s.n || CASE WHEN s.n = 1 THEN ' part to order' ELSE ' parts to order' END, s.due, '/purchase?tab=material-shortages&for=plans&plan=' || p.id, NULL
    FROM (SELECT x.plan_id, count(*) AS n, min(x.needed_on) AS due FROM public.plan_lines(NULL) x WHERE x.to_order > 0 AND NOT x.count_first GROUP BY x.plan_id) s
    JOIN public.production_plans p ON p.id = s.plan_id JOIN public.parts a ON a.id = p.part_id, me WHERE me.head OR me.buys OR me.plans
  ORDER BY 5, 3 $$;

DO $$ DECLARE f text; BEGIN
  FOREACH f IN ARRAY ARRAY['ready_stock(uuid)', 'customer_po_sums()', 'customer_po_open_lines()', 'plan_cover(uuid)', 'customer_po_progress(uuid)', 'product_position(uuid)', 'product_enter(uuid,uuid,text,numeric,date,text,boolean,boolean)', 'product_entry_cancel(uuid)', 'may_dispatch(uuid)',
    'dispatch_save(uuid,uuid,date,jsonb,text,date,text,text,boolean)', 'dispatch_details(uuid,text,date,text,text)', 'dispatch_cancel(uuid)'] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION public.' || f || ' FROM PUBLIC, anon'; EXECUTE 'GRANT EXECUTE ON FUNCTION public.' || f || ' TO authenticated, service_role'; END LOOP;
END $$;

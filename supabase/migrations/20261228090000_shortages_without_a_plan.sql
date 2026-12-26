-- Shortages of what is in no production plan: customer POs that are not planned, bought parts sold as they are, spare orders, vouchers without a plan.
-- Only functions. No stored figure is changed by this file, and the shortages of the plans stay exactly as they were.

-- Customer POs are served in the order they were received: PO date, then number (2701-4 before 2701-14 before 2701-18). Never by delivery date.
CREATE OR REPLACE FUNCTION public.po_order(p text) RETURNS numeric[] LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT coalesce(array_agg(m[1]::numeric ORDER BY n), '{}') FROM regexp_matches(coalesce(p, ''), '(\d{1,18})', 'g') WITH ORDINALITY AS x(m, n) $$;
-- The same as before, only the ready pieces now go to the POs in that order.
CREATE OR REPLACE FUNCTION public.customer_po_progress(p_plant uuid DEFAULT NULL) RETURNS TABLE (po_id uuid, part_id uuid, ordered numeric, sent numeric, left_to_send numeric, ready numeric, to_plan numeric, first_due date)
LANGUAGE sql STABLE SET search_path = '' AS $$
  WITH s AS (SELECT x.*, p.po_date, public.po_order(p.po_number) AS nr FROM public.customer_po_sums() x JOIN public.customer_pos p ON p.id = x.po_id WHERE public.has_role(NULL)),
  r AS (SELECT q.part_id, q.quantity, greatest(q.quantity - coalesce((SELECT sum(c.kept) FROM public.plan_cover(p_plant) c WHERE c.part_id = q.part_id), 0), 0) AS free FROM public.ready_stock(p_plant) q),
  w AS (SELECT s.*, coalesce(r.free, 0) AS free, coalesce(r.quantity, 0) AS stock,
          coalesce(sum(CASE WHEN s.status = 'OPEN' THEN s.unlinked_left END) OVER (PARTITION BY s.part_id ORDER BY s.po_date, s.nr, s.po_id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS before_me,
          coalesce(sum(CASE WHEN s.status = 'OPEN' THEN s.left_to_send END) OVER (PARTITION BY s.part_id ORDER BY s.po_date, s.nr, s.po_id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS out_before
          FROM s LEFT JOIN r ON r.part_id = s.part_id)
  SELECT w.po_id, w.part_id, w.ordered, w.sent, w.left_to_send, CASE WHEN w.status = 'OPEN' THEN greatest(least(w.left_to_send, w.stock - w.out_before), 0) ELSE 0 END,
         greatest(w.unlinked_left - greatest(w.free - w.before_me, 0), 0), w.first_due FROM w $$;

/* What is needed and in no open plan. kind: PO (a product we build, on customer POs), BOUGHT (a bought part on customer POs), SPARE (a spare order), VOUCHER (a voucher without a plan).
   id = the product, the spare order or the voucher. parts_by = when its parts have to be here. */
CREATE OR REPLACE FUNCTION public.loose_needs(p_plant uuid DEFAULT NULL) RETURNS TABLE (id uuid, kind text, part_id uuid, label text, detail text, quantity numeric, due date, parts_by date, has_list boolean)
LANGUAGE sql STABLE SET search_path = '' AS $$
  WITH po AS (
    SELECT s.part_id, a.part_code, a.name, a.source_type::text = 'PURCHASED' AS bought, p.po_number, p.po_date, s.first_due, CASE WHEN a.source_type::text = 'PURCHASED' THEN s.unlinked_left ELSE g.to_plan END AS q
      FROM public.customer_po_sums() s JOIN public.customer_po_progress(p_plant) g ON g.po_id = s.po_id AND g.part_id = s.part_id JOIN public.customer_pos p ON p.id = s.po_id JOIN public.parts a ON a.id = s.part_id WHERE s.status = 'OPEN')
  SELECT po.part_id, CASE WHEN po.bought THEN 'BOUGHT' ELSE 'PO' END, po.part_id, po.part_code || ' ' || po.name, CASE WHEN count(*) > 2 THEN count(*) || ' customer POs' ELSE string_agg(po.po_number, ', ' ORDER BY po.po_date, public.po_order(po.po_number)) END,
         sum(po.q), min(po.first_due), min(po.first_due) - CASE WHEN po.bought THEN 0 ELSE 7 END, po.bought OR EXISTS (SELECT 1 FROM public.bom b WHERE b.parent_part_id = po.part_id AND b.is_active)
    FROM po WHERE po.q > 0 GROUP BY po.part_id, po.part_code, po.name, po.bought
  UNION ALL
  SELECT o.id, 'SPARE', NULL, o.spare_order_number, coalesce(k.name, 'Spare order'), sum(i.quantity - i.issued_quantity), o.order_date, o.order_date, true
    FROM public.spare_orders o JOIN public.spare_order_items i ON i.spare_order_id = o.id AND i.quantity > i.issued_quantity LEFT JOIN public.customers k ON k.id = o.customer_id
   WHERE o.status NOT IN ('DISPATCHED', 'CANCELLED', 'CLOSED', 'COMPLETED') AND (p_plant IS NULL OR o.plant_id = p_plant) AND public.has_role(NULL) GROUP BY o.id, o.spare_order_number, o.order_date, k.name
  UNION ALL
  SELECT o.id, 'VOUCHER', o.part_id, o.voucher_number, a.part_code || ' ' || a.name, o.quantity, min(h.needed_on), min(h.needed_on), true
    FROM public.stock_holds h JOIN public.production_orders o ON o.id = h.production_order_id JOIN public.parts a ON a.id = o.part_id LEFT JOIN public.production_plans pp ON pp.id = o.production_plan_id AND pp.status = 'OPEN'
   WHERE h.status::text = 'ACTIVE' AND pp.id IS NULL AND (p_plant IS NULL OR h.plant_id = p_plant) AND public.has_role(NULL) GROUP BY o.id, o.voucher_number, o.quantity, a.part_code, a.name $$;
COMMENT ON FUNCTION public.loose_needs(uuid) IS 'What is needed and in no open production plan.';

-- The calculation of the plans, now one for both: p_loose = false gives the lines of the plans, true gives what is left over after them.
CREATE OR REPLACE FUNCTION public.need_lines(p_plant uuid, p_loose boolean)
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
    -- The plans take first, by date. What nobody planned comes after them.
    SELECT x.* FROM (
      SELECT p.id, p.plant_id, p.part_id, p.quantity, p.needed_on, p.parts_days, p.with_container, p.received_on, p.created_at, 'PLAN' AS kind, 0 AS ord FROM public.production_plans p
       WHERE p.status = 'OPEN' AND (p_plant IS NULL OR p.plant_id = p_plant)
      UNION ALL
      SELECT l.id, p_plant, l.part_id, l.quantity, l.parts_by, 0, false, NULL, NULL, l.kind, CASE l.kind WHEN 'VOUCHER' THEN 1 WHEN 'SPARE' THEN 2 ELSE 3 END FROM public.loose_needs(p_plant) l WHERE p_loose) x
     ORDER BY x.ord, x.needed_on, x.created_at, x.id
  LOOP
    IF pl.kind = 'SPARE' THEN
      SELECT coalesce(jsonb_object_agg(x.pid::text, x.q), '{}'::jsonb) INTO v_need FROM (
        SELECT i.part_id AS pid, sum(i.quantity - i.issued_quantity) AS q FROM public.spare_order_items i WHERE i.spare_order_id = pl.id AND i.quantity > i.issued_quantity GROUP BY 1) x;
    ELSIF pl.kind = 'BOUGHT' THEN
      v_need := jsonb_build_object(pl.part_id::text, pl.quantity);
    ELSIF pl.kind = 'VOUCHER' THEN
      SELECT coalesce(jsonb_object_agg(x.pid::text, x.q), '{}'::jsonb) INTO v_need FROM (
        SELECT h.part_id AS pid, sum(h.quantity) AS q FROM public.stock_holds h WHERE h.status = 'ACTIVE' AND h.production_order_id = pl.id AND (p_plant IS NULL OR h.plant_id = p_plant) GROUP BY 1) x;
      -- What it holds was taken off the free stock above: here it is its own.
      FOR c IN SELECT x.key AS cid, x.value::numeric AS q FROM jsonb_each_text(v_need) x LOOP
        v_free := jsonb_set(v_free, ARRAY[c.cid], to_jsonb(coalesce((v_free ->> c.cid)::numeric, 0) + c.q));
      END LOOP;
    ELSE
    -- On a voucher: what the store still has to issue to it.
    SELECT coalesce(jsonb_object_agg(x.pid::text, x.q), '{}'::jsonb) INTO v_need FROM (
      SELECT h.part_id AS pid, sum(h.quantity) AS q
        FROM public.stock_holds h JOIN public.production_orders o ON o.id = h.production_order_id
       WHERE h.status = 'ACTIVE' AND o.production_plan_id = pl.id GROUP BY h.part_id) x;
    END IF;
    -- Not on a voucher yet.
    v_left := CASE WHEN pl.kind = 'PLAN' THEN coalesce((v_cover ->> pl.id::text)::numeric, pl.quantity) WHEN pl.kind = 'PO' THEN pl.quantity ELSE 0 END;
    IF v_left > 0 THEN
      FOR c IN SELECT b.child_part_id AS cid, coalesce(b.quantity, 0) AS q FROM public.bom b WHERE b.parent_part_id = pl.part_id AND b.is_active LOOP
        v_need := jsonb_set(v_need, ARRAY[c.cid::text], to_jsonb(coalesce((v_need ->> c.cid::text)::numeric, 0) + v_left * c.q));
      END LOOP;
    END IF;

    -- Parents before their children, so a pack is netted against finished packs first.
    FOR r IN
      WITH RECURSIVE tree AS (
        SELECT b.child_part_id AS pid, 1 AS lvl FROM public.bom b WHERE b.parent_part_id = pl.part_id AND b.is_active AND pl.kind <> 'BOUGHT'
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
      SELECT f.known INTO v_known FROM public.stock_to_confirm f WHERE f.part_id = r.pid AND (pl.plant_id IS NULL OR f.plant_id = pl.plant_id) AND f.confirmed_at IS NULL LIMIT 1;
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
      IF (pl.kind = 'PLAN') <> p_loose THEN RETURN NEXT; END IF;
    END LOOP;
  END LOOP;
END $$;
COMMENT ON FUNCTION public.need_lines(uuid, boolean) IS 'Parts needed, in stock, on order and to order. Read through plan_lines() and loose_lines().';

CREATE OR REPLACE FUNCTION public.plan_lines(p_plant uuid DEFAULT NULL) RETURNS TABLE (plan_id uuid, part_id uuid, part_code text, name text, category text, uom text, source text, need numeric, in_store numeric, at_iqc numeric, on_order numeric, in_kit numeric, to_make numeric, to_order numeric, vendor_id uuid, vendor_name text, unit_price numeric, counted boolean, count_first boolean, needed_on date) LANGUAGE sql STABLE SET search_path = '' AS $$ SELECT * FROM public.need_lines(p_plant, false) $$;
-- The same columns. plan_id is the id from loose_needs().
CREATE OR REPLACE FUNCTION public.loose_lines(p_plant uuid DEFAULT NULL) RETURNS TABLE (plan_id uuid, part_id uuid, part_code text, name text, category text, uom text, source text, need numeric, in_store numeric, at_iqc numeric, on_order numeric, in_kit numeric, to_make numeric, to_order numeric, vendor_id uuid, vendor_name text, unit_price numeric, counted boolean, count_first boolean, needed_on date) LANGUAGE sql STABLE SET search_path = '' AS $$ SELECT * FROM public.need_lines(p_plant, true) $$;
COMMENT ON FUNCTION public.loose_lines(uuid) IS 'Shortages without a plan: what loose_needs() still needs after the open plans took their stock and orders.';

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
  SELECT 'loose-order', 'Purchase', 'Parts to order that are in no plan', count(*)::int, min(l.needed_on), '/purchase?tab=material-shortages&for=none'
    FROM public.loose_lines(NULL) l WHERE l.to_order > 0 AND NOT l.count_first AND public.has_role('purchase')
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

DO $$ DECLARE f text; BEGIN
  FOREACH f IN ARRAY ARRAY['loose_needs(uuid)', 'need_lines(uuid, boolean)', 'loose_lines(uuid)', 'plan_lines(uuid)'] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION public.' || f || ' FROM PUBLIC, anon'; EXECUTE 'GRANT EXECUTE ON FUNCTION public.' || f || ' TO authenticated, service_role'; END LOOP;
END $$;

-- A plan needs its month. The day may follow later: until then needed_on is the first of the month (the last for the running month) and day_known is false.
ALTER TABLE public.production_plans ADD COLUMN IF NOT EXISTS day_known boolean NOT NULL DEFAULT true;
COMMENT ON COLUMN public.production_plans.day_known IS 'False: only the month is decided. needed_on then holds the day the dates are counted from, and only the month is shown.';

-- GA/PL-2701-01 = company, plan, the month it is built in, number. A number once given stays, also when the month is changed.
CREATE OR REPLACE FUNCTION public.number_production_plan()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_company text; v_month text := to_char(coalesce(NEW.needed_on, (now() AT TIME ZONE 'Asia/Kolkata')::date), 'YYMM'); n integer;
BEGIN
  SELECT CASE WHEN p.code = 'GE' THEN 'GE' ELSE 'GA' END INTO v_company FROM public.plants p WHERE p.id = NEW.plant_id;
  INSERT INTO public.document_counters (doc_family, period_key, last_value) VALUES (coalesce(v_company, 'GA') || '/PL', v_month, 1)
  ON CONFLICT (doc_family, period_key) DO UPDATE SET last_value = public.document_counters.last_value + 1 RETURNING last_value INTO n;
  NEW.plan_number := coalesce(v_company, 'GA') || '/PL-' || v_month || '-' || lpad(n::text, 2, '0');
  RETURN NEW;
END $$;
COMMENT ON COLUMN public.production_plans.plan_number IS 'GA/PL-2701-01: company, plan, year and month of production, number. Given by the database.';

-- A date from Import Tracking is a real date.
CREATE OR REPLACE FUNCTION public.container_updates_plans()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_day date := coalesce(NEW.factory_arrival_date, NEW.eta, NEW.planned_factory);
BEGIN
  UPDATE public.production_plans p
     SET container_number = NEW.container_number, needed_on = coalesce(v_day, p.needed_on), day_known = p.day_known OR v_day IS NOT NULL, received_on = NEW.factory_arrival_date
   WHERE p.import_container_id = NEW.id AND p.with_container AND p.status = 'OPEN'
     AND (p.container_number, p.needed_on, p.day_known, p.received_on) IS DISTINCT FROM (NEW.container_number, coalesce(v_day, p.needed_on), p.day_known OR v_day IS NOT NULL, NEW.factory_arrival_date);
  RETURN NULL;
END $$;
NOTIFY pgrst, 'reload schema';

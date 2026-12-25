-- The day at a glance (what is late, short and coming) and a word when a price went up.
-- Only adds functions that read. No record is changed by this file.

/* What each part cost the last time it was ordered, and by how much a price is above that. p_lines: [{part_id, price, currency}].
   A part that was never ordered is compared with the price on the part itself. Only prices in the same currency are compared. */
CREATE OR REPLACE FUNCTION public.price_rises(p_lines jsonb, p_except uuid DEFAULT NULL)
RETURNS TABLE (part_id uuid, part_code text, price numeric, last_price numeric, percent numeric, currency text, po_number text, po_date date, vendor text) LANGUAGE sql STABLE SET search_path = '' AS $$
  WITH a AS (SELECT DISTINCT (x->>'part_id')::uuid AS part_id, (x->>'price')::numeric AS price, upper(coalesce(nullif(x->>'currency', ''), 'INR')) AS cur
               FROM jsonb_array_elements(coalesce(p_lines, '[]')) x WHERE coalesce((x->>'price')::numeric, 0) > 0),
  b AS (SELECT a.*, p.part_code, coalesce(l.unit_price, CASE WHEN upper(coalesce(p.currency, 'INR')) = a.cur THEN nullif(p.unit_price, 0) END) AS last, l.po_number, l.po_date, l.vendor
          FROM a JOIN public.parts p ON p.id = a.part_id
          LEFT JOIN LATERAL (SELECT i.unit_price, o.po_number, o.po_date::date AS po_date, v.name AS vendor
              FROM public.purchase_order_items i JOIN public.purchase_orders o ON o.id = i.purchase_order_id LEFT JOIN public.vendors v ON v.id = o.vendor_id
             WHERE i.part_id = a.part_id AND i.unit_price > 0 AND upper(coalesce(o.currency, 'INR')) = a.cur AND o.id IS DISTINCT FROM p_except
               AND o.status::text IN ('APPROVED', 'PARTIALLY_RECEIVED', 'RECEIVED')
             ORDER BY o.po_date DESC, o.created_at DESC LIMIT 1) l ON true)
  SELECT part_id, part_code, price, last, round((price - last) / last * 100, 1), cur, po_number, po_date, vendor FROM b WHERE last > 0 AND price > last ORDER BY 5 DESC, 2 $$;
COMMENT ON FUNCTION public.price_rises(jsonb, uuid) IS 'Prices above the last ordered price of the same part in the same currency.';

/* The same for orders that wait for approval. An order is not compared with itself. */
CREATE OR REPLACE FUNCTION public.po_price_rises(p_pos uuid[])
RETURNS TABLE (po_id uuid, part_id uuid, part_code text, price numeric, last_price numeric, percent numeric, currency text, po_number text, po_date date, vendor text) LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT o.id, r.part_id, r.part_code, r.price, r.last_price, r.percent, r.currency, r.po_number, r.po_date, r.vendor FROM public.purchase_orders o
   CROSS JOIN LATERAL public.price_rises((SELECT jsonb_agg(jsonb_build_object('part_id', i.part_id, 'price', i.unit_price, 'currency', o.currency)) FROM public.purchase_order_items i WHERE i.purchase_order_id = o.id), o.id) r
   WHERE o.id = ANY (p_pos) $$;

/* Late, short and coming up, one line each with the page where it is worked on. The rights of the person apply:
   everybody sees what the person may read anyway, and only what the department has to do with. */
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
            FROM public.customer_pos p JOIN public.customer_po_lines n ON n.customer_po_id = p.id JOIN public.parts a ON a.id = n.part_id JOIN public.customers k ON k.id = p.customer_id CROSS JOIN day
           WHERE p.status = 'OPEN' AND n.due_on <= day.d + 7 GROUP BY p.id, p.po_number, k.name) c, day, me WHERE me.head OR me.plans
  UNION ALL
  SELECT 'SHORT', 'For plans', p.plan_number || ' ' || a.part_code, s.n || CASE WHEN s.n = 1 THEN ' part to order' ELSE ' parts to order' END, s.due, '/purchase?tab=material-shortages&for=plans&plan=' || p.id, NULL
    FROM (SELECT x.plan_id, count(*) AS n, min(x.needed_on) AS due FROM public.plan_lines(NULL) x WHERE x.to_order > 0 AND NOT x.count_first GROUP BY x.plan_id) s
    JOIN public.production_plans p ON p.id = s.plan_id JOIN public.parts a ON a.id = p.part_id, me WHERE me.head OR me.buys OR me.plans
  ORDER BY 5, 3 $$;
COMMENT ON FUNCTION public.today_board() IS 'Dashboard, Today: what is late, what is short for the plans, and what comes in the next seven days.';

DO $$ DECLARE f text; BEGIN
  FOREACH f IN ARRAY ARRAY['price_rises(jsonb, uuid)', 'po_price_rises(uuid[])', 'today_board()'] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION public.' || f || ' FROM PUBLIC, anon'; EXECUTE 'GRANT EXECUTE ON FUNCTION public.' || f || ' TO authenticated, service_role'; END LOOP;
END $$;

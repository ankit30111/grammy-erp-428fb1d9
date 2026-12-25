-- Nothing is entered twice by mistake: a customer's PO, an order to a vendor, a vendor's invoice.
-- Only adds and replaces functions. No PO, GRN or stock figure is changed by this file.

-- "GE/PO-2701-59", "ge po 2701 59" and "GEPO270159" are one number.
CREATE OR REPLACE FUNCTION public.doc_key(p text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT upper(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]', '', 'g')) $$;

/* Open orders to the same vendor that have the same part in the same quantity. whole = the complete order is the same,
   for the same plan. before = it was there before this moment (not made together with it). */
CREATE OR REPLACE FUNCTION public.po_twins(p_vendor uuid, p_items jsonb, p_plan uuid DEFAULT NULL, p_except uuid DEFAULT NULL)
RETURNS TABLE (po_id uuid, po_number text, po_date date, status text, parts text, whole boolean, before boolean) LANGUAGE sql STABLE SET search_path = '' AS $$
  WITH a AS (SELECT (x->>'part_id')::uuid AS part_id, sum((x->>'quantity')::numeric) AS qty FROM jsonb_array_elements(coalesce(p_items, '[]')) x WHERE coalesce((x->>'quantity')::numeric, 0) > 0 GROUP BY 1),
  b AS (SELECT o.id, i.part_id, sum(i.quantity) AS qty, (array_agg(i.production_plan_id))[1] AS plan_id FROM public.purchase_orders o JOIN public.purchase_order_items i ON i.purchase_order_id = o.id
         WHERE o.vendor_id = p_vendor AND o.id IS DISTINCT FROM p_except AND o.status::text IN ('PENDING_APPROVAL', 'APPROVED', 'PARTIALLY_RECEIVED') GROUP BY o.id, i.part_id)
  SELECT o.id, o.po_number, o.po_date::date, o.status::text, string_agg(p.part_code || ' ' || trim(to_char(b.qty, 'FM999G999G990.###'), '.'), ', ' ORDER BY p.part_code),
         count(*) = (SELECT count(*) FROM a) AND count(*) = (SELECT count(*) FROM b y WHERE y.id = o.id) AND bool_and(b.plan_id IS NOT DISTINCT FROM p_plan), o.created_at < now()
    FROM b JOIN a USING (part_id, qty) JOIN public.purchase_orders o ON o.id = b.id JOIN public.parts p ON p.id = b.part_id
   GROUP BY o.id, o.po_number, o.po_date, o.status, o.created_at ORDER BY 6 DESC, o.created_at DESC $$;

-- A customer's PO that has the same products, quantities and dates under another number.
CREATE OR REPLACE FUNCTION public.customer_po_twins(p_customer uuid, p_lines jsonb, p_except uuid DEFAULT NULL) RETURNS TABLE (po_id uuid, po_number text, po_date date) LANGUAGE sql STABLE SET search_path = '' AS $$
  WITH a AS (SELECT array_agg((x->>'part_id') || '|' || trim_scale((x->>'quantity')::numeric) || '|' || (x->>'due_on')::date ORDER BY x->>'part_id') AS k FROM (SELECT x FROM jsonb_array_elements(coalesce(p_lines, '[]')) x WHERE coalesce((x->>'quantity')::numeric, 0) > 0 ORDER BY (x->>'part_id') || '|' || trim_scale((x->>'quantity')::numeric) || '|' || (x->>'due_on')::date) s)
  SELECT c.id, c.po_number, c.po_date FROM public.customer_pos c, a
   WHERE c.customer_id = p_customer AND c.status = 'OPEN' AND c.id IS DISTINCT FROM p_except AND a.k IS NOT NULL
     AND (SELECT array_agg(k ORDER BY k) FROM (SELECT l.part_id || '|' || trim_scale(l.quantity) || '|' || l.due_on AS k FROM public.customer_po_lines l WHERE l.customer_po_id = c.id) z) = (SELECT array_agg(v ORDER BY v) FROM unnest(a.k) v) $$;

-- A vendor's invoice that was received already. One invoice may cover two POs, so a person decides.
CREATE OR REPLACE FUNCTION public.invoice_twins(p_vendor uuid, p_invoice text, p_po uuid DEFAULT NULL) RETURNS TABLE (grn_id uuid, grn_number text, received_date date, po_number text, same_po boolean) LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT g.id, g.grn_number, g.received_date::date, o.po_number, g.purchase_order_id IS NOT DISTINCT FROM p_po FROM public.grn g LEFT JOIN public.purchase_orders o ON o.id = g.purchase_order_id
   WHERE g.vendor_id = p_vendor AND length(public.doc_key(p_invoice)) > 0 AND public.doc_key(g.invoice_number) = public.doc_key(p_invoice) ORDER BY 5 DESC, 3 DESC $$;

CREATE OR REPLACE FUNCTION public.customer_po_save(p_id uuid, p_customer uuid, p_number text, p_date date, p_notes text, p_lines jsonb, p_file text DEFAULT NULL, p_gstin text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE v_id uuid := p_id; v_n int;
BEGIN
  IF NOT (public.has_role('planning') OR public.has_role('sales')) THEN
    RAISE EXCEPTION 'Only Planning or Sales can log a customer PO' USING ERRCODE = '42501';
  END IF;
  IF p_customer IS NULL THEN RAISE EXCEPTION 'Choose the customer'; END IF;
  IF nullif(btrim(coalesce(p_number, '')), '') IS NULL THEN RAISE EXCEPTION 'Enter the PO number'; END IF;
  IF EXISTS (SELECT 1 FROM public.customer_pos c WHERE c.customer_id = p_customer AND public.doc_key(c.po_number) = public.doc_key(p_number) AND c.id IS DISTINCT FROM p_id) THEN
    RAISE EXCEPTION 'PO % of this customer is already logged', btrim(p_number);
  END IF;
  SELECT count(*) INTO v_n FROM jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) x WHERE coalesce((x->>'quantity')::numeric, 0) > 0;
  IF v_n = 0 THEN RAISE EXCEPTION 'Add at least one product with a quantity'; END IF;
  IF v_id IS NULL THEN
    INSERT INTO public.customer_pos (customer_id, po_number, po_date, notes, file_path, sender_gstin)
    VALUES (p_customer, btrim(p_number), coalesce(p_date, public.ist_today()), nullif(btrim(coalesce(p_notes, '')), ''), nullif(p_file, ''), nullif(p_gstin, '')) RETURNING id INTO v_id;
  ELSE
    UPDATE public.customer_pos SET customer_id = p_customer, po_number = btrim(p_number), po_date = coalesce(p_date, po_date), notes = nullif(btrim(coalesce(p_notes, '')), ''),
           file_path = coalesce(nullif(p_file, ''), file_path), sender_gstin = coalesce(nullif(p_gstin, ''), sender_gstin) WHERE id = v_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'That PO no longer exists'; END IF;
    DELETE FROM public.customer_po_lines WHERE customer_po_id = v_id;
  END IF;
  INSERT INTO public.customer_po_lines (customer_po_id, part_id, quantity, due_on, customer_item)
  SELECT v_id, (x->>'part_id')::uuid, (x->>'quantity')::numeric, (x->>'due_on')::date, nullif(left(btrim(coalesce(x->>'customer_item', '')), 300), '')
    FROM jsonb_array_elements(p_lines) x WHERE coalesce((x->>'quantity')::numeric, 0) > 0;
  -- A product taken off the PO is no longer planned for it.
  DELETE FROM public.customer_po_plans k WHERE k.customer_po_id = v_id AND NOT EXISTS (SELECT 1 FROM public.customer_po_lines l WHERE l.customer_po_id = v_id AND l.part_id = k.part_id);
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.plan_create_pos(p_plant uuid, p_orders jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE v_import boolean; o jsonb; i jsonb; v_po public.purchase_orders%ROWTYPE; v_out jsonb := '[]'::jsonb; v_n int; v_twin text;
BEGIN
  IF NOT public.has_role('purchase') THEN
    RAISE EXCEPTION 'Only Purchase can create purchase orders' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_orders) <> 'array' OR jsonb_array_length(p_orders) = 0 THEN
    RAISE EXCEPTION 'There is no purchase order to create';
  END IF;
  FOR o IN SELECT * FROM jsonb_array_elements(p_orders) LOOP
    v_import := coalesce((o->>'is_import')::boolean, false);
    -- The same order twice only when somebody says that it is meant.
    SELECT t.po_number INTO v_twin FROM public.po_twins((o->>'vendor_id')::uuid, o->'items', nullif(o->>'plan_id', '')::uuid) t WHERE t.whole AND t.before LIMIT 1;
    IF v_twin IS NOT NULL AND NOT coalesce((o->>'again')::boolean, false) THEN
      RAISE EXCEPTION '% has the same vendor, parts and quantities and is still open. Tick that this is a second order if it is meant', v_twin; END IF;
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

DO $$ DECLARE f text; BEGIN
  FOREACH f IN ARRAY ARRAY['po_twins(uuid, jsonb, uuid, uuid)', 'customer_po_twins(uuid, jsonb, uuid)', 'invoice_twins(uuid, text, uuid)', 'doc_key(text)'] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION public.' || f || ' FROM PUBLIC, anon'; EXECUTE 'GRANT EXECUTE ON FUNCTION public.' || f || ' TO authenticated, service_role'; END LOOP;
END $$;

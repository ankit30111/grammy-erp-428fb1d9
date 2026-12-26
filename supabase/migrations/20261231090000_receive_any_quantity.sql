-- Whatever came in can be received: more or less than ordered, and one delivery may fill several POs of the same part.
-- One GRN per PO, as for containers: every page that shows a PO's receipts goes on working. grn.delivery_id holds the GRNs of one delivery together.
-- Additive, safe to run twice. The website that is live now goes on working.

-- ── When something is suggested or asked. One row, changed here and nowhere else ──
CREATE TABLE IF NOT EXISTS public.receiving_settings (
  one boolean PRIMARY KEY DEFAULT true CHECK (one),
  close_percent numeric NOT NULL DEFAULT 5 CHECK (close_percent BETWEEN 0 AND 100),
  ask_percent numeric NOT NULL DEFAULT 100 CHECK (ask_percent > 0));
COMMENT ON TABLE public.receiving_settings IS 'One row. close_percent: a remainder up to this share of the order brings the suggestion to close the rest. ask_percent: a receipt that is more than this share of the order above what was pending asks for one extra tick. Both only suggest or ask, nothing is ever refused or closed because of them.';
INSERT INTO public.receiving_settings DEFAULT VALUES ON CONFLICT DO NOTHING;
ALTER TABLE public.receiving_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS receiving_settings_read ON public.receiving_settings;
CREATE POLICY receiving_settings_read ON public.receiving_settings FOR SELECT TO authenticated USING (public.has_role(NULL));
DROP POLICY IF EXISTS receiving_settings_change ON public.receiving_settings;
CREATE POLICY receiving_settings_change ON public.receiving_settings FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
REVOKE ALL ON public.receiving_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE ON public.receiving_settings TO authenticated;
GRANT ALL ON public.receiving_settings TO service_role;

-- ── How far a PO line is received. They come along wherever a PO line is read ──
ALTER TABLE public.purchase_order_items
  ADD COLUMN IF NOT EXISTS received_percent numeric GENERATED ALWAYS AS (CASE WHEN received_quantity <= 0 THEN 0 ELSE least(100, greatest(1, floor(received_quantity * 100 / quantity))) END) STORED,
  ADD COLUMN IF NOT EXISTS over_quantity numeric GENERATED ALWAYS AS (greatest(received_quantity - quantity, 0)) STORED,
  ADD COLUMN IF NOT EXISTS over_percent numeric GENERATED ALWAYS AS (CASE WHEN received_quantity > quantity THEN greatest(1, round((received_quantity - quantity) * 100 / quantity)) ELSE 0 END) STORED;
COMMENT ON COLUMN public.purchase_order_items.received_percent IS 'How much of the ordered quantity came in, 0 to 100. Worked out by the database.';
COMMENT ON COLUMN public.purchase_order_items.over_quantity IS 'How much more than ordered came in. Worked out by the database.';
COMMENT ON COLUMN public.purchase_order_items.over_percent IS 'The same as a share of the order. Worked out by the database.';

ALTER TABLE public.grn ADD COLUMN IF NOT EXISTS delivery_id uuid;
COMMENT ON COLUMN public.grn.delivery_id IS 'The GRNs that were made from one delivery have the same one. The form makes it, so a second click on Create GRN makes nothing new.';
CREATE INDEX IF NOT EXISTS grn_delivery_idx ON public.grn (delivery_id) WHERE delivery_id IS NOT NULL;

-- ── A receipt is never refused ──
-- What came in may be more than was ordered, on every PO. Only lowering the ordered quantity below what is received is refused.
CREATE OR REPLACE FUNCTION public.po_item_not_below_received() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF coalesce(OLD.received_quantity, 0) > 0 THEN
      RAISE EXCEPTION 'This line already has % received and cannot be removed', OLD.received_quantity;
    END IF;
    RETURN OLD;
  END IF;
  IF NEW.quantity IS DISTINCT FROM OLD.quantity AND NEW.quantity < coalesce(NEW.received_quantity, 0) THEN
    RAISE EXCEPTION 'Quantity cannot be less than the % already received on this line', NEW.received_quantity;
  END IF;
  RETURN NEW;
END $function$;

-- Two receipts on one line at the same moment: the second waits and then counts both. A receipt moved to another line is taken off the old one.
CREATE OR REPLACE FUNCTION public.recalc_po_item_received() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
DECLARE iid uuid;
BEGIN
  FOR iid IN SELECT DISTINCT x FROM unnest(ARRAY[CASE WHEN TG_OP <> 'DELETE' THEN NEW.purchase_order_item_id END, CASE WHEN TG_OP <> 'INSERT' THEN OLD.purchase_order_item_id END]) x WHERE x IS NOT NULL ORDER BY 1 LOOP
    PERFORM 1 FROM public.purchase_order_items WHERE id = iid FOR UPDATE;
    UPDATE public.purchase_order_items i
       SET received_quantity = coalesce((SELECT sum(g.received_quantity) FROM public.grn_items g WHERE g.purchase_order_item_id = i.id), 0), updated_at = now()
     WHERE i.id = iid;
  END LOOP;
  RETURN NULL;
END $function$;

-- ── What came in, laid over the POs ──
-- p_lines: [{item: PO line on the paper, quantity: what came in, split: {other PO line: quantity} or nothing}].
-- Without a split: the PO on the paper first, then the other open POs of the same vendor for the same part in the order they were made
-- (PO date, then number, never the delivery date). With a split: the others get what is said there. What is left over stays on the PO on the paper.
-- p_except: a GRN that is being changed, so its own quantities do not count.
CREATE OR REPLACE FUNCTION public.grn_split(p_lines jsonb, p_except uuid DEFAULT NULL)
RETURNS TABLE(item uuid, po_item uuid, po_id uuid, po_number text, po_date date, chosen boolean, older boolean, ordered numeric, received numeric, pending numeric, gets numeric,
  total_after numeric, percent int, still numeric, over numeric, over_percent int, closed boolean, nearly boolean, unsure boolean, other_price boolean)
LANGUAGE plpgsql STABLE SET search_path TO 'public' AS $function$
DECLARE
  s public.receiving_settings%ROWTYPE; l record; c record; me record;
  used jsonb := '{}';    -- what this delivery puts on a PO line so far, first the own POs of all lines
  a jsonb; v_rest numeric; v_give numeric; v_before numeric;
BEGIN
  SELECT * INTO s FROM public.receiving_settings;
  FOR l IN SELECT (x->>'item')::uuid AS id, greatest(coalesce((x->>'quantity')::numeric, 0), 0) AS q FROM jsonb_array_elements(coalesce(p_lines, '[]')) x LOOP
    SELECT greatest(i.quantity - i.received_quantity + coalesce((SELECT sum(g.received_quantity) FROM public.grn_items g WHERE g.purchase_order_item_id = i.id AND g.grn_id = p_except), 0), 0) INTO v_give
      FROM public.purchase_order_items i WHERE i.id = l.id;
    used := used || jsonb_build_object(l.id::text, coalesce((used->>l.id::text)::numeric, 0) + least(coalesce(v_give, 0), l.q));
  END LOOP;

  FOR l IN SELECT (x->>'item')::uuid AS id, greatest(coalesce((x->>'quantity')::numeric, 0), 0) AS q, CASE WHEN jsonb_typeof(x->'split') = 'object' THEN x->'split' END AS split
             FROM jsonb_array_elements(coalesce(p_lines, '[]')) WITH ORDINALITY AS e(x, n) ORDER BY n LOOP
    SELECT i.part_id, i.unit_price, o.vendor_id, o.plant_id, o.is_import, o.po_date AS made, public.po_order(o.po_number) AS nr INTO me
      FROM public.purchase_order_items i JOIN public.purchase_orders o ON o.id = i.purchase_order_id WHERE i.id = l.id;
    CONTINUE WHEN NOT FOUND;
    a := '{}';
    SELECT l.q - least(l.q, greatest(i.quantity - i.received_quantity + coalesce((SELECT sum(g.received_quantity) FROM public.grn_items g WHERE g.purchase_order_item_id = i.id AND g.grn_id = p_except), 0), 0))
      INTO v_rest FROM public.purchase_order_items i WHERE i.id = l.id;
    -- the others: what they get
    FOR c IN SELECT i.id, greatest(i.quantity - i.received_quantity, 0) AS free FROM public.purchase_order_items i JOIN public.purchase_orders o ON o.id = i.purchase_order_id
              WHERE i.part_id = me.part_id AND o.vendor_id = me.vendor_id AND o.plant_id = me.plant_id AND o.is_import = me.is_import AND i.id <> l.id
                AND o.status IN ('APPROVED', 'PARTIALLY_RECEIVED') AND i.closed_at IS NULL AND i.quantity > i.received_quantity
              ORDER BY o.po_date, public.po_order(o.po_number), o.po_number, i.created_at, i.id LOOP
      v_give := CASE WHEN l.split IS NOT NULL THEN greatest(coalesce((l.split->>c.id::text)::numeric, 0), 0) ELSE least(v_rest, greatest(c.free - coalesce((used->>c.id::text)::numeric, 0), 0)) END;
      a := a || jsonb_build_object(c.id::text, v_give); v_rest := v_rest - v_give;
    END LOOP;
    a := a || jsonb_build_object(l.id::text, l.q - coalesce((SELECT sum(v::numeric) FROM jsonb_each_text(a) e(k, v)), 0));

    FOR c IN SELECT i.id, i.quantity, i.closed_at, i.unit_price, o.id AS oid, o.po_number AS onr, o.po_date AS made, (a->>i.id::text)::numeric AS gets,
                    i.received_quantity - coalesce((SELECT sum(g.received_quantity) FROM public.grn_items g WHERE g.purchase_order_item_id = i.id AND g.grn_id = p_except), 0) AS had
               FROM public.purchase_order_items i JOIN public.purchase_orders o ON o.id = i.purchase_order_id WHERE a ? i.id::text
              ORDER BY i.id <> l.id, o.po_date, public.po_order(o.po_number), o.po_number, i.created_at, i.id LOOP
      -- another line of this delivery may put something on the same PO line
      v_before := CASE WHEN c.id = l.id THEN 0 ELSE coalesce((used->>c.id::text)::numeric, 0) END;
      item := l.id; po_item := c.id; po_id := c.oid; po_number := c.onr; po_date := c.made; chosen := c.id = l.id;
      older := NOT chosen AND (c.made, public.po_order(c.onr)) < (me.made, me.nr);
      ordered := c.quantity; received := c.had + v_before; pending := CASE WHEN c.closed_at IS NULL THEN greatest(c.quantity - received, 0) ELSE 0 END; gets := c.gets;
      total_after := received + gets; percent := CASE WHEN total_after <= 0 THEN 0 ELSE least(100, greatest(1, floor(total_after * 100 / c.quantity))) END;
      closed := c.closed_at IS NOT NULL; still := CASE WHEN closed THEN 0 ELSE greatest(c.quantity - total_after, 0) END;
      over := greatest(total_after - c.quantity, 0); over_percent := CASE WHEN over > 0 THEN greatest(1, round(over * 100 / c.quantity)) ELSE 0 END;
      nearly := gets > 0 AND still > 0 AND still <= c.quantity * s.close_percent / 100;
      unsure := gets - greatest(c.quantity - received, 0) > c.quantity * s.ask_percent / 100;
      other_price := NOT chosen AND c.unit_price IS DISTINCT FROM me.unit_price AND c.unit_price > 0 AND me.unit_price > 0;
      RETURN NEXT;
      IF NOT chosen THEN used := used || jsonb_build_object(c.id::text, coalesce((used->>c.id::text)::numeric, 0) + c.gets); END IF;
    END LOOP;
  END LOOP;
END $function$;
COMMENT ON FUNCTION public.grn_split(jsonb, uuid) IS 'Lays what came in over the PO on the paper and the other open POs of the vendor for the same part, and says how far each PO is then. Only reads.';

-- Everything of one delivery in one go: one GRN per PO, the stock into quarantine, and what the person closed.
-- p_shown: [{item, po_item, gets, total_after}] as the person saw it. When somebody received on these POs in the meantime nothing is saved and the form shows the new split.
CREATE OR REPLACE FUNCTION public.grn_receive(p_delivery uuid, p_po uuid, p_invoice text, p_date date, p_lines jsonb, p_shown jsonb, p_close uuid[] DEFAULT '{}', p_again boolean DEFAULT false, p_sure boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  o public.purchase_orders%ROWTYPE; g public.grn%ROWTYPE; r record; i record; v_quar uuid; v_item uuid; v_numbers text[] := '{}'; v_twin text; v_same jsonb; v_seen jsonb; got jsonb; v_close uuid;
BEGIN
  SELECT * INTO o FROM public.purchase_orders WHERE id = p_po;
  IF NOT FOUND OR NOT public.in_plant(o.plant_id) THEN RAISE EXCEPTION 'This purchase order is not there any more. Reload the page'; END IF;
  IF NOT public.has_role('store') THEN RAISE EXCEPTION 'Only Store can receive material' USING ERRCODE = '42501'; END IF;
  IF p_delivery IS NULL THEN RAISE EXCEPTION 'Reload the page and enter it again'; END IF;
  IF length(public.doc_key(p_invoice)) = 0 THEN RAISE EXCEPTION 'Enter the invoice number'; END IF;
  SELECT jsonb_object_agg((x->>'item') || (x->>'po_item'), (x->>'total_after')::numeric) INTO v_seen FROM jsonb_array_elements(coalesce(p_shown, '[]')) x WHERE x->>'total_after' IS NOT NULL;
  p_shown := coalesce((SELECT jsonb_object_agg(z.k, z.q) FROM (SELECT x->>'po_item' AS k, sum((x->>'gets')::numeric) AS q FROM jsonb_array_elements(coalesce(p_shown, '[]')) x GROUP BY 1) z WHERE z.q > 0), '{}');

  -- One delivery of a vendor after the other: the second click finds the first one, and the same invoice is found by both.
  PERFORM pg_advisory_xact_lock(hashtextextended('receive|' || o.vendor_id, 0));
  SELECT array_agg(DISTINCT x.grn_number ORDER BY x.grn_number), jsonb_object_agg(y.k, y.q) INTO v_numbers, v_same
    FROM public.grn x JOIN (SELECT gi.grn_id, gi.purchase_order_item_id::text AS k, sum(gi.received_quantity) AS q FROM public.grn_items gi GROUP BY 1, 2) y ON y.grn_id = x.id WHERE x.delivery_id = p_delivery;
  IF v_numbers IS NOT NULL THEN
    IF v_same = p_shown THEN RETURN jsonb_build_object('grn_numbers', to_jsonb(v_numbers), 'repeated', true); END IF;
    RAISE EXCEPTION 'This delivery is saved already: %. Change it under GRN Tracking', array_to_string(v_numbers, ', ');
  END IF;

  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_lines) x WHERE NOT EXISTS (SELECT 1 FROM public.purchase_order_items pi WHERE pi.id = (x->>'item')::uuid AND pi.purchase_order_id = p_po)) THEN
    RAISE EXCEPTION 'A line of % is not there any more. Reload the page', o.po_number;
  END IF;
  -- nobody else receives on these lines until this is saved
  PERFORM 1 FROM public.purchase_orders po WHERE po.vendor_id = o.vendor_id AND po.plant_id = o.plant_id AND EXISTS (SELECT 1 FROM public.purchase_order_items pi
    JOIN public.purchase_order_items z ON z.part_id = pi.part_id AND z.purchase_order_id = p_po WHERE pi.purchase_order_id = po.id) ORDER BY po.id FOR NO KEY UPDATE;
  PERFORM 1 FROM public.purchase_order_items pi JOIN public.purchase_orders po ON po.id = pi.purchase_order_id
    WHERE po.vendor_id = o.vendor_id AND po.plant_id = o.plant_id AND pi.part_id IN (SELECT z.part_id FROM public.purchase_order_items z WHERE z.purchase_order_id = p_po) ORDER BY pi.id FOR UPDATE OF pi;
  SELECT * INTO o FROM public.purchase_orders WHERE id = p_po;
  IF o.status NOT IN ('APPROVED', 'PARTIALLY_RECEIVED') THEN RAISE EXCEPTION '% is not approved, so nothing can be received on it', o.po_number; END IF;

  SELECT string_agg(DISTINCT x.grn_number, ', ') INTO v_twin FROM public.grn x WHERE x.vendor_id = o.vendor_id AND public.doc_key(x.invoice_number) = public.doc_key(p_invoice);
  IF v_twin IS NOT NULL AND NOT p_again THEN RAISE EXCEPTION 'Invoice % is received already: %. Tick that this is other material if it is meant', btrim(p_invoice), v_twin; END IF;

  IF EXISTS (SELECT 1 FROM public.grn_split(p_lines) s WHERE s.gets < 0) THEN RAISE EXCEPTION 'More is put on the other POs than came in'; END IF;
  SELECT jsonb_object_agg(s.po_item, s.q) INTO got FROM (SELECT z.po_item, sum(z.gets) AS q FROM public.grn_split(p_lines) z WHERE z.gets > 0 GROUP BY 1) s;
  IF got IS NULL THEN RAISE EXCEPTION 'Enter what came in'; END IF;
  IF got IS DISTINCT FROM p_shown OR EXISTS (SELECT 1 FROM public.grn_split(p_lines) s WHERE (v_seen->>(s.item::text || s.po_item::text))::numeric <> s.total_after) THEN RAISE EXCEPTION 'Something was received or changed on these POs in the meantime. Look at the new figures and save again' USING ERRCODE = 'PT409'; END IF;
  SELECT s.* INTO r FROM public.grn_split(p_lines) s WHERE s.unsure LIMIT 1;
  IF FOUND AND NOT p_sure THEN RAISE EXCEPTION 'Far more than ordered on %. Tick that the quantity is right', r.po_number; END IF;
  IF EXISTS (SELECT 1 FROM unnest(p_close) c WHERE NOT EXISTS (SELECT 1 FROM public.grn_split(p_lines) s WHERE s.po_item = c AND s.gets > 0)) THEN RAISE EXCEPTION 'Only a line that is received now can be closed here'; END IF;

  SELECT id INTO v_quar FROM public.stock_locations WHERE plant_id = o.plant_id AND code = 'QUAR' AND is_active;
  IF v_quar IS NULL THEN RAISE EXCEPTION 'This plant has no quarantine store'; END IF;
  v_numbers := '{}';
  FOR r IN SELECT po.id, po.po_number, bool_or(po.id = p_po) AS first FROM public.purchase_order_items pi JOIN public.purchase_orders po ON po.id = pi.purchase_order_id WHERE got ? pi.id::text
            GROUP BY po.id ORDER BY po.id <> p_po, po.po_date, public.po_order(po.po_number), po.po_number LOOP
    INSERT INTO public.grn (grn_number, plant_id, vendor_id, purchase_order_id, invoice_number, received_date, delivery_id, created_by)
    VALUES ('', o.plant_id, o.vendor_id, r.id, btrim(p_invoice), coalesce(p_date, public.ist_today()), p_delivery, auth.uid()) RETURNING * INTO g;
    v_numbers := v_numbers || g.grn_number;
    FOR i IN SELECT pi.id, pi.part_id, (got->>pi.id::text)::numeric AS q FROM public.purchase_order_items pi WHERE pi.purchase_order_id = r.id AND got ? pi.id::text ORDER BY pi.id LOOP
      INSERT INTO public.grn_items (grn_id, purchase_order_item_id, part_id, received_quantity, iqc_outcome) VALUES (g.id, i.id, i.part_id, i.q, 'PENDING') RETURNING id INTO v_item;
      PERFORM public.post_stock_movements(jsonb_build_array(jsonb_build_object('plant_id', o.plant_id, 'part_id', i.part_id, 'location_id', v_quar, 'qty_delta', i.q,
        'movement_type', 'GRN_RECEIPT', 'reason_code', 'GRN_RECEIPT', 'reference_type', 'GRN_ITEM_RECEIPT', 'reference_id', v_item, 'reference_number', g.grn_number,
        'notes', format('Received into quarantine via GRN %s', g.grn_number))));
    END LOOP;
  END LOOP;
  -- the same step as "Close short" on the PO, with its own right
  FOREACH v_close IN ARRAY coalesce(p_close, '{}') LOOP PERFORM public.po_line_set(v_close, NULL, false, true); END LOOP;
  RETURN jsonb_build_object('grn_numbers', to_jsonb(v_numbers), 'repeated', false);
END $function$;
COMMENT ON FUNCTION public.grn_receive(uuid, uuid, text, date, jsonb, jsonb, uuid[], boolean, boolean) IS 'Receives one delivery against a PO: one GRN per PO it fills, all or nothing. A second click with the same delivery makes nothing new.';

-- ── How far whole POs are, for the list and the window ──
CREATE OR REPLACE FUNCTION public.po_received(p_pos uuid[] DEFAULT NULL)
RETURNS TABLE(po_id uuid, percent int, over_lines int, nearly uuid[]) LANGUAGE sql STABLE SET search_path TO 'public' AS $function$
  SELECT i.purchase_order_id, CASE WHEN max(i.received_quantity) > 0 THEN greatest(1, floor(avg(i.received_percent)))::int ELSE 0 END, count(*) FILTER (WHERE i.over_quantity > 0)::int,
         coalesce(array_agg(i.id) FILTER (WHERE i.closed_at IS NULL AND i.received_quantity > 0 AND i.quantity > i.received_quantity AND i.quantity - i.received_quantity <= i.quantity * (SELECT close_percent FROM public.receiving_settings) / 100), '{}')
    FROM public.purchase_order_items i WHERE p_pos IS NULL OR i.purchase_order_id = ANY (p_pos) GROUP BY i.purchase_order_id
$function$;
COMMENT ON FUNCTION public.po_received(uuid[]) IS 'Per PO: how much came in (every line counts the same), on how many lines more than ordered, and the lines whose small rest could be closed.';

REVOKE ALL ON FUNCTION public.grn_split(jsonb, uuid), public.grn_receive(uuid, uuid, text, date, jsonb, jsonb, uuid[], boolean, boolean), public.po_received(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.grn_split(jsonb, uuid), public.grn_receive(uuid, uuid, text, date, jsonb, jsonb, uuid[], boolean, boolean), public.po_received(uuid[]) TO authenticated, service_role;

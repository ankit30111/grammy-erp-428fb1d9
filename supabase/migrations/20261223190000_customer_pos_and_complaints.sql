-- Customer POs, and two additions to customer complaints.
--
--   Customer POs      a confirmed order from a customer is logged with its lines and shown next to the
--                     projection for the same product and month (Plan Board).
--   Received at       a complaint receipt says which plant took it in: GE (Himachal) or GA (Murthal).
--   Parts used        a repaired complaint is closed only once the parts used in the repair are entered,
--                     so the customer can be told what the rework took.

-- 1. Confirmed POs from customers --------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.customer_pos (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES public.customers(id),
  po_number   text NOT NULL CHECK (btrim(po_number) <> ''),
  po_date     date NOT NULL DEFAULT public.ist_today(),
  status      text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CANCELLED')),
  notes       text,
  created_by  uuid DEFAULT auth.uid(),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (customer_id, po_number)
);
CREATE TABLE IF NOT EXISTS public.customer_po_lines (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_po_id uuid NOT NULL REFERENCES public.customer_pos(id) ON DELETE CASCADE,
  part_id        uuid NOT NULL REFERENCES public.parts(id),
  quantity       numeric NOT NULL CHECK (quantity > 0),
  due_on         date NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS customer_po_lines_po_idx ON public.customer_po_lines (customer_po_id);
CREATE INDEX IF NOT EXISTS customer_po_lines_part_idx ON public.customer_po_lines (part_id, due_on);
COMMENT ON TABLE public.customer_pos IS 'A confirmed purchase order received from a customer.';
COMMENT ON TABLE public.customer_po_lines IS 'One product, quantity and delivery date on a customer''s PO.';

ALTER TABLE public.customer_pos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_po_lines ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS customer_pos_read ON public.customer_pos;
CREATE POLICY customer_pos_read ON public.customer_pos FOR SELECT TO authenticated USING (public.has_role(NULL));
DROP POLICY IF EXISTS customer_pos_write ON public.customer_pos;
CREATE POLICY customer_pos_write ON public.customer_pos FOR ALL TO authenticated
  USING (public.has_role('planning') OR public.has_role('sales')) WITH CHECK (public.has_role('planning') OR public.has_role('sales'));
DROP POLICY IF EXISTS customer_po_lines_read ON public.customer_po_lines;
CREATE POLICY customer_po_lines_read ON public.customer_po_lines FOR SELECT TO authenticated USING (public.has_role(NULL));
DROP POLICY IF EXISTS customer_po_lines_write ON public.customer_po_lines;
CREATE POLICY customer_po_lines_write ON public.customer_po_lines FOR ALL TO authenticated
  USING (public.has_role('planning') OR public.has_role('sales')) WITH CHECK (public.has_role('planning') OR public.has_role('sales'));
REVOKE ALL ON public.customer_pos, public.customer_po_lines FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.customer_pos TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.customer_po_lines TO authenticated;
GRANT ALL ON public.customer_pos, public.customer_po_lines TO service_role;
DROP TRIGGER IF EXISTS trg_audit_customer_pos ON public.customer_pos;
CREATE TRIGGER trg_audit_customer_pos AFTER INSERT OR UPDATE OR DELETE ON public.customer_pos
  FOR EACH ROW EXECUTE FUNCTION public.audit_state_transition('status');
DROP TRIGGER IF EXISTS trg_touch_updated_at ON public.customer_pos;
CREATE TRIGGER trg_touch_updated_at BEFORE UPDATE ON public.customer_pos
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- A PO with its lines, saved in one step. p_id null = a new one.
-- p_lines = [{ part_id, quantity, due_on }]
CREATE OR REPLACE FUNCTION public.customer_po_save(p_id uuid, p_customer uuid, p_number text, p_date date, p_notes text, p_lines jsonb)
RETURNS uuid LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE v_id uuid := p_id; v_n int;
BEGIN
  IF NOT (public.has_role('planning') OR public.has_role('sales')) THEN
    RAISE EXCEPTION 'Only Planning or Sales can log a customer PO' USING ERRCODE = '42501';
  END IF;
  IF p_customer IS NULL THEN RAISE EXCEPTION 'Choose the customer'; END IF;
  IF nullif(btrim(coalesce(p_number, '')), '') IS NULL THEN RAISE EXCEPTION 'Enter the PO number'; END IF;
  IF EXISTS (SELECT 1 FROM public.customer_pos c WHERE c.customer_id = p_customer AND upper(c.po_number) = upper(btrim(p_number)) AND c.id IS DISTINCT FROM p_id) THEN
    RAISE EXCEPTION 'PO % of this customer is already logged', btrim(p_number);
  END IF;
  SELECT count(*) INTO v_n FROM jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) x WHERE coalesce((x->>'quantity')::numeric, 0) > 0;
  IF v_n = 0 THEN RAISE EXCEPTION 'Add at least one product with a quantity'; END IF;
  IF v_id IS NULL THEN
    INSERT INTO public.customer_pos (customer_id, po_number, po_date, notes)
    VALUES (p_customer, btrim(p_number), coalesce(p_date, public.ist_today()), nullif(btrim(coalesce(p_notes, '')), '')) RETURNING id INTO v_id;
  ELSE
    UPDATE public.customer_pos SET customer_id = p_customer, po_number = btrim(p_number), po_date = coalesce(p_date, po_date), notes = nullif(btrim(coalesce(p_notes, '')), '') WHERE id = v_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'That PO no longer exists'; END IF;
    DELETE FROM public.customer_po_lines WHERE customer_po_id = v_id;
  END IF;
  INSERT INTO public.customer_po_lines (customer_po_id, part_id, quantity, due_on)
  SELECT v_id, (x->>'part_id')::uuid, (x->>'quantity')::numeric, (x->>'due_on')::date
    FROM jsonb_array_elements(p_lines) x WHERE coalesce((x->>'quantity')::numeric, 0) > 0;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.customer_po_save(uuid, uuid, text, date, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.customer_po_save(uuid, uuid, text, date, text, jsonb) TO authenticated, service_role;

-- 2. Which plant took the complaint in ------------------------------------------------------
-- Empty on receipts made before today: plant_id was filled in by itself there, nobody chose it.
ALTER TABLE public.complaint_receipts ADD COLUMN IF NOT EXISTS received_at text CHECK (received_at IN ('GE', 'GA'));
COMMENT ON COLUMN public.complaint_receipts.received_at IS 'The plant that received it: GE = Grammy Electronics, Himachal. GA = Grammy Acoustics, Murthal.';

-- 3. Parts used in a repair -------------------------------------------------------------------
ALTER TABLE public.customer_complaints ADD COLUMN IF NOT EXISTS repaired boolean;
ALTER TABLE public.customer_complaints ADD COLUMN IF NOT EXISTS no_parts_used boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.customer_complaints.repaired IS 'Whether the unit was repaired. Asked when the complaint is closed.';
COMMENT ON COLUMN public.customer_complaints.no_parts_used IS 'Repaired without using any part (for example re-soldered).';
CREATE TABLE IF NOT EXISTS public.complaint_repair_parts (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  complaint_id uuid NOT NULL REFERENCES public.customer_complaints(id) ON DELETE CASCADE,
  part_id      uuid NOT NULL REFERENCES public.parts(id),
  quantity     numeric NOT NULL DEFAULT 1 CHECK (quantity > 0),
  created_by   uuid DEFAULT auth.uid(),
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (complaint_id, part_id)
);
COMMENT ON TABLE public.complaint_repair_parts IS 'A part used to repair a customer''s unit. A record for the customer; it does not move stock.';
ALTER TABLE public.complaint_repair_parts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS complaint_repair_parts_read ON public.complaint_repair_parts;
CREATE POLICY complaint_repair_parts_read ON public.complaint_repair_parts FOR SELECT TO authenticated USING (public.has_role(NULL));
DROP POLICY IF EXISTS complaint_repair_parts_write ON public.complaint_repair_parts;
CREATE POLICY complaint_repair_parts_write ON public.complaint_repair_parts FOR ALL TO authenticated
  USING (public.has_role('quality')) WITH CHECK (public.has_role('quality'));
REVOKE ALL ON public.complaint_repair_parts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.complaint_repair_parts TO authenticated;
GRANT ALL ON public.complaint_repair_parts TO service_role;

CREATE OR REPLACE FUNCTION public.repair_parts_locked()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.customer_complaints c WHERE c.id = coalesce(NEW.complaint_id, OLD.complaint_id) AND c.status = 'CLOSED') THEN
    RAISE EXCEPTION 'This complaint is closed. Reopen it to change the parts used';
  END IF;
  RETURN coalesce(NEW, OLD);
END $$;
REVOKE ALL ON FUNCTION public.repair_parts_locked() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_repair_parts_locked ON public.complaint_repair_parts;
CREATE TRIGGER trg_repair_parts_locked BEFORE INSERT OR UPDATE OR DELETE ON public.complaint_repair_parts
  FOR EACH ROW EXECUTE FUNCTION public.repair_parts_locked();

-- The existing complaint actions, each with its one addition.
CREATE OR REPLACE FUNCTION public.complaint_receipt_create(p_receipt jsonb, p_items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  r public.complaint_receipts; it jsonb; item public.complaint_receipt_items;
  serials text[]; i int; made int := 0; first_no text; last_no text; no text; cid uuid;
BEGIN
  IF NOT public.has_role('quality') THEN RAISE EXCEPTION 'Only Quality can receive complaints'; END IF;
  IF jsonb_array_length(COALESCE(p_items, '[]'::jsonb)) = 0 THEN RAISE EXCEPTION 'Add at least one product'; END IF;
  INSERT INTO public.complaint_receipts (customer_id, plant_id, received_at, receipt_type, customer_reference, receipt_date, purchase_date, notes)
  VALUES ((p_receipt->>'customer_id')::uuid, NULLIF(p_receipt->>'plant_id', '')::uuid, NULLIF(p_receipt->>'received_at', ''),
          COALESCE(NULLIF(p_receipt->>'receipt_type', ''), 'COMPLETE_PRODUCTS'), NULLIF(btrim(p_receipt->>'customer_reference'), ''),
          COALESCE(NULLIF(p_receipt->>'receipt_date', '')::date, public.ist_today()), NULLIF(p_receipt->>'purchase_date', '')::date,
          NULLIF(btrim(p_receipt->>'notes'), ''))
  RETURNING * INTO r;

  FOR it IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    INSERT INTO public.complaint_receipt_items (receipt_id, part_id, faulty_part_id, quantity, symptom, serial_numbers)
    VALUES (r.id, (it->>'part_id')::uuid, NULLIF(it->>'faulty_part_id', '')::uuid, COALESCE((it->>'quantity')::int, 1),
            NULLIF(btrim(it->>'symptom'), ''), NULLIF(btrim(it->>'serial_numbers'), ''))
    RETURNING * INTO item;
    IF r.receipt_type = 'FAULTY_PARTS_ONLY' AND item.faulty_part_id IS NULL THEN
      RAISE EXCEPTION 'Choose the faulty part for every line of a faulty-parts receipt';
    END IF;
    serials := ARRAY(SELECT btrim(s) FROM regexp_split_to_table(COALESCE(item.serial_numbers, ''), '[,;\s]+') s WHERE btrim(s) <> '');
    IF array_length(serials, 1) > item.quantity THEN
      RAISE EXCEPTION '% serial numbers given for a quantity of %', array_length(serials, 1), item.quantity;
    END IF;
    FOR i IN 1..item.quantity LOOP
      INSERT INTO public.customer_complaints (customer_id, plant_id, part_id, faulty_part_id, serial_number, received_date, purchase_date,
                                              quantity, complaint_details, receipt_id, receipt_item_id, created_by)
      VALUES (r.customer_id, r.plant_id, item.part_id, item.faulty_part_id, serials[i], r.receipt_date, r.purchase_date, 1,
              COALESCE(item.symptom, CASE r.receipt_type WHEN 'DATA_ONLY' THEN 'Data received for analysis'
                                                         WHEN 'FAULTY_PARTS_ONLY' THEN 'Faulty part received for analysis'
                                                         ELSE 'Product received for analysis' END),
              r.id, item.id, auth.uid())
      RETURNING id, complaint_number INTO cid, no;
      -- Only the part came back: it goes straight to IQC.
      IF r.receipt_type = 'FAULTY_PARTS_ONLY' THEN
        INSERT INTO public.customer_complaint_parts (complaint_id, part_id, quantity, problem)
        VALUES (cid, item.faulty_part_id, 1, COALESCE(item.symptom, 'Faulty part received from the customer'));
      END IF;
      first_no := COALESCE(first_no, no); last_no := no; made := made + 1;
    END LOOP;
  END LOOP;
  RETURN jsonb_build_object('receipt_id', r.id, 'receipt_number', r.receipt_number, 'complaints', made, 'first', first_no, 'last', last_no);
END $function$;

DROP FUNCTION IF EXISTS public.complaint_receipt_update(uuid, uuid, text, date, date, text);
CREATE OR REPLACE FUNCTION public.complaint_receipt_update(p_id uuid, p_customer_id uuid, p_reference text,
  p_receipt_date date, p_purchase_date date, p_notes text, p_received_at text DEFAULT NULL)
 RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_no text;
BEGIN
  IF NOT public.has_role('quality') THEN RAISE EXCEPTION 'Only Quality can change a complaint receipt' USING ERRCODE = '42501'; END IF;
  IF p_customer_id IS NULL THEN RAISE EXCEPTION 'Choose the customer'; END IF;
  IF p_receipt_date IS NULL THEN RAISE EXCEPTION 'Give the receipt date'; END IF;
  IF p_receipt_date > public.ist_today() THEN RAISE EXCEPTION 'The receipt date cannot be in the future'; END IF;
  IF p_purchase_date IS NOT NULL AND p_purchase_date > p_receipt_date THEN RAISE EXCEPTION 'The purchase date cannot be after the receipt date'; END IF;
  UPDATE public.complaint_receipts
     SET customer_id = p_customer_id, customer_reference = nullif(btrim(coalesce(p_reference, '')), ''),
         receipt_date = p_receipt_date, purchase_date = p_purchase_date, notes = nullif(btrim(coalesce(p_notes, '')), ''),
         received_at = coalesce(nullif(p_received_at, ''), received_at)
   WHERE id = p_id
  RETURNING receipt_number INTO v_no;
  IF v_no IS NULL THEN RAISE EXCEPTION 'That receipt no longer exists'; END IF;
  UPDATE public.customer_complaints
     SET customer_id = p_customer_id, received_date = p_receipt_date, purchase_date = p_purchase_date
   WHERE receipt_id = p_id;
  RETURN v_no;
END $function$;
REVOKE ALL ON FUNCTION public.complaint_receipt_update(uuid, uuid, text, date, date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complaint_receipt_update(uuid, uuid, text, date, date, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.complaints_stamp() RETURNS trigger
LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE v_type text;
BEGIN
  IF (NEW.cause IS DISTINCT FROM OLD.cause OR NEW.analysis IS DISTINCT FROM OLD.analysis) THEN
    NEW.analysed_by := auth.uid(); NEW.analysed_at := now();
    IF NEW.status = 'OPEN' THEN NEW.status := 'UNDER_REVIEW'; END IF;
  END IF;
  IF NEW.status = 'CLOSED' AND OLD.status IS DISTINCT FROM 'CLOSED' THEN
    IF NULLIF(btrim(NEW.resolution), '') IS NULL THEN
      RAISE EXCEPTION 'Write the resolution given to the customer before closing %', NEW.complaint_number;
    END IF;
    IF EXISTS (SELECT 1 FROM public.customer_complaint_parts WHERE complaint_id = NEW.id AND status <> 'CLOSED') THEN
      RAISE EXCEPTION '% still has parts under IQC analysis', NEW.complaint_number;
    END IF;
    -- A unit that came back is closed only with an answer on the repair and the parts it took.
    IF NEW.repaired IS NULL THEN
      SELECT receipt_type INTO v_type FROM public.complaint_receipts WHERE id = NEW.receipt_id;
      IF v_type IN ('FAULTY_PARTS_ONLY', 'DATA_ONLY') THEN
        NEW.repaired := false;
      ELSE
        RAISE EXCEPTION 'Say whether % was repaired before closing it', NEW.complaint_number;
      END IF;
    END IF;
    IF NEW.repaired AND NOT NEW.no_parts_used AND NOT EXISTS (SELECT 1 FROM public.complaint_repair_parts WHERE complaint_id = NEW.id) THEN
      RAISE EXCEPTION 'Enter the parts used to repair % before closing it', NEW.complaint_number;
    END IF;
    NEW.closed_by := auth.uid(); NEW.resolved_at := COALESCE(NEW.resolved_at, now());
  ELSIF NEW.status <> 'CLOSED' THEN
    NEW.closed_by := NULL;
  END IF;
  RETURN NEW;
END $$;

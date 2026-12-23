-- A customer's PO can be logged from its file (PDF, scan or photo). The file is read in the browser; the database
-- keeps the file, the sender's GST number and how the customer writes each product. With these the next PO of the
-- same customer finds its customer and products by itself.
ALTER TABLE public.customer_pos ADD COLUMN IF NOT EXISTS file_path text, ADD COLUMN IF NOT EXISTS sender_gstin text;
ALTER TABLE public.customer_po_lines ADD COLUMN IF NOT EXISTS customer_item text;
COMMENT ON COLUMN public.customer_pos.file_path IS 'The PO as received, in the storage bucket customer-pos.';
COMMENT ON COLUMN public.customer_pos.sender_gstin IS 'GST number on the PO; the next PO with it is of the same customer.';
COMMENT ON COLUMN public.customer_po_lines.customer_item IS 'How the customer writes this product on the PO; used to find it on the next PO.';

INSERT INTO storage.buckets (id, name, public) VALUES ('customer-pos', 'customer-pos', false) ON CONFLICT (id) DO NOTHING;
DROP POLICY IF EXISTS customer_pos_files_read ON storage.objects;
CREATE POLICY customer_pos_files_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'customer-pos' AND (public.has_role('planning') OR public.has_role('sales')));
DROP POLICY IF EXISTS customer_pos_files_add ON storage.objects;
CREATE POLICY customer_pos_files_add ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'customer-pos' AND (public.has_role('planning') OR public.has_role('sales')));
-- Only a file that no PO uses can go: the one left over when saving failed.
DROP POLICY IF EXISTS customer_pos_files_remove ON storage.objects;
CREATE POLICY customer_pos_files_remove ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'customer-pos' AND (public.has_role('planning') OR public.has_role('sales'))
         AND NOT EXISTS (SELECT 1 FROM public.customer_pos p WHERE p.file_path = objects.name));

-- The same function with two more fields; calls without them work as before.
-- p_lines = [{ part_id, quantity, due_on, customer_item }]
DROP FUNCTION IF EXISTS public.customer_po_save(uuid, uuid, text, date, text, jsonb);
CREATE OR REPLACE FUNCTION public.customer_po_save(p_id uuid, p_customer uuid, p_number text, p_date date, p_notes text, p_lines jsonb, p_file text DEFAULT NULL, p_gstin text DEFAULT NULL)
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
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.customer_po_save(uuid, uuid, text, date, text, jsonb, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.customer_po_save(uuid, uuid, text, date, text, jsonb, text, text) TO authenticated, service_role;
NOTIFY pgrst, 'reload schema';

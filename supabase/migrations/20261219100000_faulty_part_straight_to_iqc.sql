-- A faulty-parts-only receipt sends each part straight to IQC (Ankit, 19 Dec 2026): there is no
-- product for OQC to open, so the received part becomes the complaint's IQC line at once.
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
  INSERT INTO public.complaint_receipts (customer_id, plant_id, receipt_type, customer_reference, receipt_date, purchase_date, notes)
  VALUES ((p_receipt->>'customer_id')::uuid, NULLIF(p_receipt->>'plant_id', '')::uuid,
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

-- Faulty-parts complaints already open with nothing at IQC: send the received part now.
INSERT INTO public.customer_complaint_parts (complaint_id, part_id, quantity, problem)
SELECT c.id, c.faulty_part_id, 1, coalesce(nullif(c.complaint_details, 'Faulty part received for analysis'), 'Faulty part received from the customer')
  FROM public.customer_complaints c JOIN public.complaint_receipts r ON r.id = c.receipt_id
 WHERE r.receipt_type = 'FAULTY_PARTS_ONLY' AND c.faulty_part_id IS NOT NULL AND c.status <> 'CLOSED'
   AND NOT EXISTS (SELECT 1 FROM public.customer_complaint_parts p WHERE p.complaint_id = c.id);

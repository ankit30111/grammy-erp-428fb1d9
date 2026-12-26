-- The delivery note a dispatch is entered from: its number, and its file kept with the dispatch. Both optional.
-- Only adds. Needs 20261229090000_dispatch_invoice_file.sql before it. Run it as a whole.
ALTER TABLE public.dispatch_orders ADD COLUMN IF NOT EXISTS delivery_note_number text, ADD COLUMN IF NOT EXISTS delivery_note_path text;
COMMENT ON COLUMN public.dispatch_orders.delivery_note_number IS 'Number of our delivery note, packing list or challan for this dispatch.';
COMMENT ON COLUMN public.dispatch_orders.delivery_note_path IS 'The delivery note this dispatch was entered from, in the storage bucket dispatch-notes.';
CREATE INDEX IF NOT EXISTS dispatch_orders_note_path_idx ON public.dispatch_orders (delivery_note_path) WHERE delivery_note_path IS NOT NULL;

-- Read: who opens the page of the dispatches. Add: who may enter a dispatch. The same people as for the invoices.
INSERT INTO storage.buckets (id, name, public) VALUES ('dispatch-notes', 'dispatch-notes', false) ON CONFLICT (id) DO NOTHING;
DROP POLICY IF EXISTS dispatch_notes_read ON storage.objects;
CREATE POLICY dispatch_notes_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'dispatch-notes' AND ((SELECT public.has_role('commerce')) OR (SELECT public.has_role('sales')) OR (SELECT public.has_role('store')) OR (SELECT public.has_role('planning'))));
DROP POLICY IF EXISTS dispatch_notes_add ON storage.objects;
CREATE POLICY dispatch_notes_add ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'dispatch-notes' AND (public.has_role('sales') OR public.has_role('store') OR public.has_role('planning')));
-- Only a file of the last hour that no dispatch uses and that does not wait under Deleted: the one left over when saving failed.
DROP POLICY IF EXISTS dispatch_notes_remove ON storage.objects;
CREATE POLICY dispatch_notes_remove ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'dispatch-notes' AND (public.has_role('sales') OR public.has_role('store') OR public.has_role('planning'))
         AND created_at > now() - interval '1 hour' AND id <> ALL (public.binned_files())
         AND NOT EXISTS (SELECT 1 FROM public.dispatch_orders d WHERE d.delivery_note_path = objects.name));

DROP FUNCTION IF EXISTS public.dispatch_save(uuid, uuid, date, jsonb, text, date, text, text, boolean, text);
/* A dispatch. The invoice may come later. What the ERP has in stock is taken out; more than that is accepted, because it was ready before the ERP.
   p_lines: [{part_id, customer_po_id, quantity, packing}]. p_again: the same dispatch or more than ordered, on purpose. p_file: the invoice in the bucket dispatch-invoices, p_note_file: the delivery note in dispatch-notes. */
CREATE OR REPLACE FUNCTION public.dispatch_save(p_plant uuid, p_customer uuid, p_date date, p_lines jsonb, p_invoice text DEFAULT NULL, p_invoice_date date DEFAULT NULL, p_vehicle text DEFAULT NULL, p_note text DEFAULT NULL, p_again boolean DEFAULT false, p_file text DEFAULT NULL, p_delivery_note text DEFAULT NULL, p_note_file text DEFAULT NULL)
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
  INSERT INTO public.dispatch_orders (plant_id, customer_id, dispatch_date, invoice_number, invoice_date, vehicle_number, note, invoice_path, delivery_note_number, delivery_note_path, status, gate_out_at, created_by)
  VALUES (p_plant, p_customer, v_day, nullif(btrim(p_invoice), ''), p_invoice_date, nullif(upper(btrim(p_vehicle)), ''), nullif(btrim(p_note), ''), nullif(p_file, ''), nullif(btrim(p_delivery_note), ''), nullif(p_note_file, ''), 'GATE_OUT', now(), auth.uid()) RETURNING id, dispatch_number INTO v_id, v_no;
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

-- The papers, the vehicle or a note, whenever they are known. For p_file, p_delivery_note and p_note_file NULL leaves it as it is, '' takes it off.
DROP FUNCTION IF EXISTS public.dispatch_details(uuid, text, date, text, text, text);
CREATE OR REPLACE FUNCTION public.dispatch_details(p_id uuid, p_invoice text, p_invoice_date date, p_vehicle text, p_note text, p_file text DEFAULT NULL, p_delivery_note text DEFAULT NULL, p_note_file text DEFAULT NULL) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.dispatch_orders o SET invoice_number = nullif(btrim(p_invoice), ''), invoice_date = p_invoice_date, vehicle_number = nullif(upper(btrim(p_vehicle)), ''), note = nullif(btrim(p_note), ''),
         invoice_path = CASE WHEN p_file IS NULL THEN o.invoice_path ELSE nullif(p_file, '') END, delivery_note_number = CASE WHEN p_delivery_note IS NULL THEN o.delivery_note_number ELSE nullif(btrim(p_delivery_note), '') END,
         delivery_note_path = CASE WHEN p_note_file IS NULL THEN o.delivery_note_path ELSE nullif(p_note_file, '') END, updated_at = now() WHERE o.id = p_id AND public.may_dispatch(o.plant_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'Only Sales, Store or Planning can change a dispatch' USING ERRCODE = '42501'; END IF;
END $$;

-- Other dispatches to the same customer from this delivery note: most likely it was entered already.
CREATE OR REPLACE FUNCTION public.dispatch_note_twins(p_customer uuid, p_number text, p_except uuid DEFAULT NULL) RETURNS TABLE (id uuid, dispatch_number text, dispatch_date date) LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT o.id, o.dispatch_number, o.dispatch_date::date FROM public.dispatch_orders o
   WHERE o.customer_id = p_customer AND o.id IS DISTINCT FROM p_except AND o.status::text <> 'CANCELLED' AND length(public.doc_key(p_number)) > 0 AND public.doc_key(o.delivery_note_number) = public.doc_key(p_number)
   ORDER BY o.dispatch_date DESC, o.dispatch_number DESC $$;
COMMENT ON FUNCTION public.dispatch_note_twins(uuid, text, uuid) IS 'Dispatches to a customer that were entered from this delivery note already.';

DO $$ DECLARE f text; BEGIN
  FOREACH f IN ARRAY ARRAY['dispatch_save(uuid,uuid,date,jsonb,text,date,text,text,boolean,text,text,text)', 'dispatch_details(uuid,text,date,text,text,text,text,text)', 'dispatch_note_twins(uuid,text,uuid)'] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION public.' || f || ' FROM PUBLIC, anon'; EXECUTE 'GRANT EXECUTE ON FUNCTION public.' || f || ' TO authenticated, service_role'; END LOOP;
END $$;

-- The Files page
CREATE OR REPLACE FUNCTION public.file_places() RETURNS TABLE (t text, c text)
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  VALUES ('parts','image_url'), ('parts','specification_sheet_url'), ('parts','iqc_checklist_url'), ('parts','pqc_checklist_url'), ('parts','oqc_checklist_url'), ('parts','cir_sheet_url'),
         ('part_specifications','specification_sheet_url'), ('part_specifications','iqc_checklist_url'), ('customer_pos','file_path'), ('dispatch_orders','invoice_path'), ('dispatch_orders','delivery_note_path'), ('ics','datasheet_path'), ('employees','photo_path'),
         ('vendors','gst_certificate_url'), ('vendors','msme_certificate_url'), ('customers','gst_certificate_url'), ('customers','msme_certificate_url'), ('customers','brand_authorization_url'),
         ('customer_complaint_parts','rca_path'), ('customer_complaint_parts','capa_path'), ('iqc_flags','capa_path'), ('capa','document_url'), ('rca_reports','report_url'), ('approval_workflows','document_url'),
         ('grn_items','iqc_report_url'), ('pqc_reports','report_url'), ('plm_deliverables','file_url'), ('plm_gates','file_url'), ('plm_products','bis_letter_url'), ('plm_tests','report_url'),
         ('employee_training','answer_sheet_path'), ('training_sessions','attendance_path'), ('training_modules','video_url')
$$;

-- 20270103090000_files_like_a_drive.sql calls this list erp_files_stored: then it is changed there.
DO $do$ BEGIN EXECUTE format($view$
CREATE OR REPLACE VIEW public.%I WITH (security_invoker = true) AS
WITH o AS MATERIALIZED (  -- every store is read once: its access rule is asked for every file
  SELECT s.id, s.bucket_id AS b, s.name AS path, s.created_at, (s.metadata->>'size')::bigint AS size,
         split_part(s.name, '/', 1) AS top, split_part(s.name, '/', 2) AS second, f.base,
         -- "<id>_<time>_name.pdf" was uploaded as "name.pdf"
         regexp_replace(f.base, '^.*?[0-9]{13}[_-]+(.+)$', '\1') AS given,
         substring(s.name from '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}')::uuid AS uid
    FROM storage.objects s CROSS JOIN LATERAL (SELECT regexp_replace(s.name, '^.*/', '') AS base) f
   WHERE s.bucket_id NOT IN ('software-tools', 'work-files') AND left(f.base, 1) <> '.'
     AND (s.bucket_id NOT IN ('vendor-documents', 'customer-documents') OR (SELECT public.is_admin()))
     AND s.id <> ALL ((SELECT public.binned_files())::uuid[])
), pa AS MATERIALIZED (
  SELECT p.id, p.part_code, btrim(p.name) AS name, p.source_type, ARRAY[p.image_url, p.specification_sheet_url, p.iqc_checklist_url, p.pqc_checklist_url, p.oqc_checklist_url, p.cir_sheet_url] AS docs FROM public.parts p
), part_file AS MATERIALIZED (  -- which part a document is filed on; "now" = the one the part shows today
  SELECT DISTINCT ON (x.path) x.path, x.part_id, x.now
    FROM (
      SELECT pa.id AS part_id, d.path, true AS now FROM pa CROSS JOIN LATERAL unnest(pa.docs) d(path)
      UNION ALL SELECT v.part_id, d.path, false FROM public.part_specifications v CROSS JOIN LATERAL (VALUES (v.specification_sheet_url), (v.iqc_checklist_url)) d(path)
    ) x WHERE x.path <> '' ORDER BY x.path, x.now DESC
), software AS MATERIALIZED (  -- R&D sees every version, everybody else the ones in production
  SELECT d.path, d.what, d.name, h.part_id, h.model_id, h.version, h.ic_number, h.chipset, h.sha256,
         CASE WHEN h.in_production THEN 'In production' WHEN h.kind = 'BASE' THEN 'Base version' WHEN h.status = 'TESTING' THEN 'In testing'
              WHEN h.status = 'RD_CHECKED' THEN 'To approve' WHEN h.status = 'REJECTED' THEN 'Rejected' ELSE 'Old version' END AS state
    FROM public.software_release_history h
    CROSS JOIN LATERAL (VALUES (h.file_path, 'Software', h.file_name), (h.test_report_path, 'Software test report', NULL), (h.issue_list_path, 'Software issue list', NULL)) d(path, what, name)
   WHERE d.path <> ''
  UNION ALL
  SELECT s.file_path, 'Software', s.file_name, s.part_id, s.model_id, s.version, i.ic_number, NULL, s.sha256, 'In production'
    FROM public.software_in_production s LEFT JOIN public.ics i ON i.id = s.ic_id
   WHERE NOT public.can_edit_plm()
), named (oid, folder, what, kind, rec, code, title, state, name, sha256) AS (
  -- parts: photo, specification, checklists
  SELECT o.id, CASE o.top WHEN 'images' THEN 'Part photos' WHEN 'specifications' THEN 'Specification sheets' WHEN 'templates' THEN 'Templates' ELSE 'Checklists' END,
         CASE o.top WHEN 'images' THEN 'Photo' WHEN 'specifications' THEN 'Specification sheet' WHEN 'iqc_checklists' THEN 'IQC checklist' WHEN 'pqc_checklists' THEN 'PQC checklist'
                    WHEN 'oqc_checklists' THEN 'OQC checklist' WHEN 'cir_sheets' THEN 'CIR sheet' WHEN 'templates' THEN 'Template' ELSE 'Document' END,
         CASE WHEN pa.id IS NOT NULL THEN 'part' END, pa.id, pa.part_code, pa.name,
         CASE WHEN o.top = 'templates' OR f.now THEN NULL WHEN pa.id IS NULL THEN 'Not on any part' ELSE 'Older copy' END, NULL::text, NULL::text
    FROM o LEFT JOIN part_file f ON f.path = o.path LEFT JOIN pa ON pa.id = coalesce(f.part_id, o.uid)
   WHERE o.b = 'raw-material-documents'
  UNION ALL  -- software: the version, its IC, and whether it is the one in production
  SELECT o.id, 'Software', coalesce(s.what, 'Software'), CASE WHEN pa.source_type = 'MODEL' THEN 'model' WHEN pa.id IS NOT NULL THEN 'part' END, pa.id, coalesce(pa.part_code, o.top),
         concat_ws(', ', pa.name, 'v' || coalesce(s.version, o.second), nullif(concat_ws(' ', s.ic_number, s.chipset), '')), s.state, s.name, s.sha256
    FROM o LEFT JOIN software s ON s.path = o.path LEFT JOIN pa ON pa.id = coalesce(s.part_id, s.model_id)
   WHERE o.b = 'software-releases'
  UNION ALL  -- RCA and CAPA of a complaint, a vendor or a raised inspection
  SELECT o.id, 'RCA and CAPA', CASE WHEN o.base ILIKE 'rca%%' THEN 'RCA' ELSE 'CAPA' END, CASE WHEN c.id IS NOT NULL THEN 'complaint' WHEN pa.id IS NOT NULL THEN 'part' END, coalesce(c.id, pa.id),
         coalesce(c.complaint_number, pa.part_code, CASE WHEN o.top = 'complaints' THEN o.second END), pa.name, NULL, NULL, NULL
    FROM o LEFT JOIN public.customer_complaints c ON o.top = 'complaints' AND c.complaint_number = o.second
    LEFT JOIN public.iqc_flags f ON f.capa_path = o.path LEFT JOIN pa ON pa.id = f.part_id
   WHERE o.b = 'capa-documents' OR (o.b = 'iqc-reports' AND o.base NOT LIKE 'iqc-report%%')
  UNION ALL  -- IQC report of a received part
  SELECT o.id, 'IQC reports', 'IQC report', CASE WHEN g.id IS NOT NULL THEN 'grn' END, g.id, coalesce(g.grn_number, substring(o.base from '^iqc-report-(.+)-[0-9a-f]{8}-[0-9a-f]{4}-')),
         concat_ws(' ', pa.part_code, pa.name), CASE WHEN g.id IS NULL THEN 'GRN no longer here' END, NULL, NULL
    FROM o LEFT JOIN public.grn_items gi ON gi.id = o.uid LEFT JOIN public.grn g ON g.id = gi.grn_id LEFT JOIN pa ON pa.id = gi.part_id
   WHERE o.b = 'iqc-reports' AND o.base LIKE 'iqc-report%%'
  UNION ALL
  SELECT o.id, CASE o.b WHEN 'vendor-documents' THEN 'Vendor documents' ELSE 'Customer documents' END, coalesce(c.what, CASE WHEN o.base ILIKE 'gst%%' THEN 'GST certificate' WHEN o.base ILIKE 'msme%%' THEN 'MSME certificate' ELSE 'Document' END),
         c.kind, c.id, c.code, c.name, CASE WHEN c.id IS NULL THEN CASE o.b WHEN 'vendor-documents' THEN 'Not on any vendor' ELSE 'Not on any customer' END END, NULL, NULL
    FROM o LEFT JOIN public.certificate_files() c ON c.path = o.path
   WHERE o.b IN ('vendor-documents', 'customer-documents')
  UNION ALL
  SELECT o.id, 'Customer POs', 'Customer PO', CASE WHEN k.id IS NOT NULL THEN 'customer_po' END, k.id, k.po_number, c.name, CASE WHEN k.status = 'CANCELLED' THEN 'Cancelled' END,
         'PO ' || regexp_replace(k.po_number, '[\\/:*?"<>|]+', '-', 'g') || lower(substring(o.base from '\.[A-Za-z0-9]+$')), NULL
    FROM o LEFT JOIN public.customer_pos k ON k.file_path = o.path LEFT JOIN public.customers c ON c.id = k.customer_id
   WHERE o.b = 'customer-pos'
  UNION ALL  -- our invoice for a dispatch; one that was replaced or taken off stays here
  SELECT o.id, 'Invoices to customers', 'Invoice to a customer', CASE WHEN d.id IS NOT NULL THEN 'dispatch' END, d.id, coalesce(d.invoice_number, d.dispatch_number), concat_ws(', ', d.name, d.dispatch_number),
         CASE WHEN d.id IS NULL THEN 'Not on any dispatch' WHEN d.status::text = 'CANCELLED' THEN 'Cancelled' END,
         'Invoice ' || regexp_replace(coalesce(d.invoice_number, 'for ' || d.dispatch_number), '[\\/:*?"<>|]+', '-', 'g') || lower(substring(o.base from '\.[A-Za-z0-9]+$')), NULL
    FROM o LEFT JOIN LATERAL (SELECT x.id, x.dispatch_number, x.invoice_number, x.status, c.name FROM public.dispatch_orders x LEFT JOIN public.customers c ON c.id = x.customer_id
                               WHERE x.invoice_path = o.path ORDER BY x.status::text = 'CANCELLED', x.dispatch_date, x.id LIMIT 1) d ON true
   WHERE o.b = 'dispatch-invoices'
  UNION ALL  -- the delivery note a dispatch was entered from
  SELECT o.id, 'Delivery notes', 'Delivery note', CASE WHEN d.id IS NOT NULL THEN 'dispatch' END, d.id, coalesce(d.delivery_note_number, d.dispatch_number), concat_ws(', ', d.name, d.dispatch_number),
         CASE WHEN d.id IS NULL THEN 'Not on any dispatch' WHEN d.status::text = 'CANCELLED' THEN 'Cancelled' END,
         'Delivery note ' || regexp_replace(coalesce(d.delivery_note_number, 'for ' || d.dispatch_number), '[\\/:*?"<>|]+', '-', 'g') || lower(substring(o.base from '\.[A-Za-z0-9]+$')), NULL
    FROM o LEFT JOIN LATERAL (SELECT x.id, x.dispatch_number, x.delivery_note_number, x.status, c.name FROM public.dispatch_orders x LEFT JOIN public.customers c ON c.id = x.customer_id
                               WHERE x.delivery_note_path = o.path ORDER BY x.status::text = 'CANCELLED', x.dispatch_date, x.id LIMIT 1) d ON true
   WHERE o.b = 'dispatch-notes'
  UNION ALL
  SELECT o.id, 'R&D documents', initcap(btrim(replace(regexp_replace(o.base, '_?[0-9]{13}.*$', ''), '_', ' '))), CASE WHEN r.id IS NOT NULL THEN 'rnd' END, r.id, coalesce(r.product_code, o.second), r.name, NULL, NULL, NULL
    FROM o LEFT JOIN public.plm_products r ON r.product_code = o.second
   WHERE o.b = 'npd-specifications'
  UNION ALL
  SELECT o.id, 'IC datasheets', 'Datasheet', CASE WHEN i.id IS NOT NULL THEN 'ic' END, i.id, coalesce(i.ic_number, o.top), i.manufacturer, CASE WHEN i.id IS NULL THEN 'Older copy' END, i.datasheet_name, NULL
    FROM o LEFT JOIN public.ics i ON i.datasheet_path = o.path
   WHERE o.b = 'ic-datasheets'
  UNION ALL
  SELECT o.id, 'Training', 'Training file', CASE WHEN m.id IS NOT NULL THEN 'training' END, m.program_id, NULL, m.title, NULL, t.file_name, NULL
    FROM o LEFT JOIN public.training_module_files t ON t.file_path = o.path LEFT JOIN public.training_modules m ON m.id = t.module_id
   WHERE o.b = 'training-materials'
  UNION ALL
  SELECT o.id, 'Employee photos', 'Photo', CASE WHEN e.id IS NOT NULL THEN 'employee' END, e.id, coalesce(e.employee_code, o.top), btrim(concat_ws(' ', e.first_name, e.last_name)), CASE WHEN e.photo_path IS DISTINCT FROM o.path THEN 'Older copy' END, NULL, NULL
    FROM o LEFT JOIN public.employees e ON e.employee_code = o.top
   WHERE o.b = 'employee-photos'
  UNION ALL
  SELECT o.id, CASE WHEN o.b = 'product-documents' THEN 'Old product documents' WHEN o.b LIKE 'dash%%' THEN 'DASH documents' ELSE 'Other files' END, 'Document', NULL, NULL, NULL, NULL, NULL,
         regexp_replace(o.base, '(_url)?_[0-9]{13}', ''), NULL
    FROM o
   WHERE o.b NOT IN ('raw-material-documents', 'software-releases', 'capa-documents', 'iqc-reports', 'vendor-documents', 'customer-documents', 'customer-pos', 'dispatch-invoices', 'dispatch-notes', 'npd-specifications', 'ic-datasheets', 'training-materials', 'employee-photos')
)
SELECT o.id, n.folder, n.what,
       -- a name that says nothing ("17929269764.jpg", "upload-f879.pdf") becomes "P-061 Photo.jpg"
       CASE WHEN n.name IS NOT NULL THEN n.name
            WHEN o.given = o.base OR o.given ~ '^(upload[-_]?)?[0-9a-f_ ()-]*\.[A-Za-z0-9]+$'
              THEN regexp_replace(concat_ws(' ', n.code, n.what), '[\\/:*?"<>|]+', '-', 'g') || lower(coalesce(substring(o.base from '\.[A-Za-z0-9]+$'), ''))
            ELSE o.given END AS file_name,
       n.code, nullif(n.title, '') AS title, n.kind AS rec_kind, n.rec AS rec_id, n.state, o.b AS bucket, ARRAY[o.path] AS paths, n.sha256, o.size, o.created_at
  FROM named n JOIN o ON o.id = n.oid
UNION ALL
SELECT f.id, 'PC tools', 'PC tool', f.file_name, concat_ws(' ', t.tool_name, t.tool_version), concat_ws(', ', 'for ' || c.name, t.way), 'tool', t.id, NULL, 'software-tools', f.paths, f.sha256, f.file_size, f.created_at
  FROM public.chipset_tool_files f JOIN public.chipset_tools t ON t.id = f.tool_id JOIN public.chipsets c ON c.id = t.chipset_id
UNION ALL  -- work instructions and workflow charts: big files, kept in parts like the tools
SELECT f.id, 'Work instructions', CASE f.kind WHEN 'WORK_INSTRUCTION' THEN 'Work instruction' ELSE 'Workflow chart' END, f.file_name, pa.part_code, pa.name,
       CASE WHEN pa.source_type = 'MODEL' THEN 'model' ELSE 'part' END, pa.id,
       CASE WHEN EXISTS (SELECT 1 FROM public.part_work_files n WHERE n.kind = f.kind AND n.created_at > f.created_at
                          AND n.part_id IN (f.part_id, (SELECT m.model_id FROM public.parts m WHERE m.id = f.part_id))) THEN 'Older copy' END, 'work-files', f.paths, f.sha256, f.file_size, f.created_at
  FROM public.part_work_files f JOIN pa ON pa.id = f.part_id
$view$, CASE WHEN to_regclass('public.erp_files_stored') IS NULL THEN 'erp_files' ELSE 'erp_files_stored' END); END $do$;

NOTIFY pgrst, 'reload schema';

-- Files page: delete a file, put it back, delete it for good. A deleted file first goes to file_bin: it leaves the Files
-- page and the record that shows it (the photo of a part, the certificate of a vendor), and the file itself stays in its
-- store until an administrator deletes it for good. There are no backups, so nothing is lost by one wrong click.

CREATE TABLE IF NOT EXISTS public.file_bin (
  file_id uuid PRIMARY KEY,
  folder text NOT NULL, what text, file_name text NOT NULL, code text, title text, rec_kind text, rec_id uuid, state text,
  bucket text NOT NULL, paths text[] NOT NULL, sha256 text, size bigint, created_at timestamptz,
  refs jsonb NOT NULL DEFAULT '[]'::jsonb,
  deleted_at timestamptz NOT NULL DEFAULT now(),
  deleted_by uuid DEFAULT auth.uid(),
  deleted_by_name text
);
COMMENT ON TABLE public.file_bin IS 'Files deleted on the Files page. They stay in their store and can be put back until they are deleted for good.';
COMMENT ON COLUMN public.file_bin.refs IS 'Where the file was shown: {t, c, id} = column c of table t, {t, row} = the whole line of table t.';
ALTER TABLE public.file_bin ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.file_bin FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.file_bin TO authenticated;
GRANT ALL ON public.file_bin TO service_role;
DROP POLICY IF EXISTS file_bin_read ON public.file_bin;
CREATE POLICY file_bin_read ON public.file_bin FOR SELECT TO authenticated USING (public.is_admin());

-- The ids alone, for everybody: a deleted file is off the list for all.
CREATE OR REPLACE FUNCTION public.binned_files() RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$ SELECT coalesce(array_agg(b.file_id), '{}'::uuid[]) FROM public.file_bin b $$;
REVOKE ALL ON FUNCTION public.binned_files() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.binned_files() TO authenticated, service_role;
COMMENT ON FUNCTION public.binned_files() IS 'Ids of the files in file_bin, which erp_files leaves out.';

-- Every column that holds the path of an uploaded file. A new one belongs here too.
CREATE OR REPLACE FUNCTION public.file_places() RETURNS TABLE (t text, c text)
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  VALUES ('parts','image_url'), ('parts','specification_sheet_url'), ('parts','iqc_checklist_url'), ('parts','pqc_checklist_url'), ('parts','oqc_checklist_url'), ('parts','cir_sheet_url'),
         ('part_specifications','specification_sheet_url'), ('part_specifications','iqc_checklist_url'), ('customer_pos','file_path'), ('ics','datasheet_path'), ('employees','photo_path'),
         ('vendors','gst_certificate_url'), ('vendors','msme_certificate_url'), ('customers','gst_certificate_url'), ('customers','msme_certificate_url'), ('customers','brand_authorization_url'),
         ('customer_complaint_parts','rca_path'), ('customer_complaint_parts','capa_path'), ('iqc_flags','capa_path'), ('capa','document_url'), ('rca_reports','report_url'), ('approval_workflows','document_url'),
         ('grn_items','iqc_report_url'), ('pqc_reports','report_url'), ('plm_deliverables','file_url'), ('plm_gates','file_url'), ('plm_products','bis_letter_url'), ('plm_tests','report_url'),
         ('employee_training','answer_sheet_path'), ('training_sessions','attendance_path'), ('training_modules','video_url')
$$;
REVOKE ALL ON FUNCTION public.file_places() FROM PUBLIC, anon, authenticated;
COMMENT ON FUNCTION public.file_places() IS 'Every column that holds the path of an uploaded file, for deleting and putting back.';

/* ── delete ── */
CREATE OR REPLACE FUNCTION public.files_delete(p_ids uuid[]) RETURNS json
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE f record; pl record; v_refs jsonb; v_ids jsonb; v_done uuid[] := '{}'; v_kept jsonb := '[]'; v_who text; v_table text;
BEGIN
  IF NOT coalesce(public.is_admin(), false) THEN RAISE EXCEPTION 'Only an administrator can delete files'; END IF;
  SELECT coalesce(nullif(btrim(u.full_name), ''), u.username) INTO v_who FROM public.user_accounts u WHERE u.id = auth.uid();
  FOR f IN SELECT * FROM public.erp_files e WHERE e.id = ANY (p_ids) LOOP
    IF f.bucket = 'software-releases' AND f.state IS NOT NULL THEN
      v_kept := v_kept || jsonb_build_object('id', f.id, 'name', f.file_name, 'why', 'The software of a version is kept: speakers made with it can come back for repair.'); CONTINUE;
    END IF;
    v_refs := '[]';
    v_table := CASE f.bucket WHEN 'software-tools' THEN 'chipset_tool_files' WHEN 'work-files' THEN 'part_work_files' END;
    IF v_table IS NOT NULL THEN
      EXECUTE format('WITH d AS (DELETE FROM public.%I x WHERE x.id = $1 RETURNING x.*) SELECT coalesce(jsonb_agg(jsonb_build_object(''t'', %L, ''row'', to_jsonb(d))), ''[]'') FROM d', v_table, v_table) INTO v_refs USING f.id;
    ELSE
      IF f.bucket = 'training-materials' THEN
        WITH d AS (DELETE FROM public.training_module_files x WHERE x.file_path = f.paths[1] RETURNING x.*) SELECT coalesce(jsonb_agg(jsonb_build_object('t', 'training_module_files', 'row', to_jsonb(d))), '[]') INTO v_refs FROM d;
      END IF;
      FOR pl IN SELECT * FROM public.file_places() LOOP
        EXECUTE format('WITH u AS (UPDATE public.%I x SET %I = NULL WHERE x.%I = $1 RETURNING x.id) SELECT coalesce(jsonb_agg(jsonb_build_object(''t'', %L, ''c'', %L, ''id'', u.id)), ''[]'') FROM u', pl.t, pl.c, pl.c, pl.t, pl.c) INTO v_ids USING f.paths[1];
        v_refs := v_refs || v_ids;
      END LOOP;
    END IF;
    INSERT INTO public.file_bin (file_id, folder, what, file_name, code, title, rec_kind, rec_id, state, bucket, paths, sha256, size, created_at, refs, deleted_by_name)
      VALUES (f.id, f.folder, f.what, f.file_name, f.code, f.title, f.rec_kind, f.rec_id, f.state, f.bucket, f.paths, f.sha256, f.size, f.created_at, v_refs, v_who) ON CONFLICT (file_id) DO NOTHING;
    v_done := v_done || f.id;
  END LOOP;
  RETURN json_build_object('deleted', to_json(v_done), 'kept', v_kept);
END $$;

/* ── put back ── */
CREATE OR REPLACE FUNCTION public.files_put_back(p_ids uuid[]) RETURNS json
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE b public.file_bin; r jsonb; n integer; v_done uuid[] := '{}'; v_beside text[] := '{}'; v_all boolean;
BEGIN
  IF NOT coalesce(public.is_admin(), false) THEN RAISE EXCEPTION 'Only an administrator can put files back'; END IF;
  FOR b IN SELECT * FROM public.file_bin x WHERE x.file_id = ANY (p_ids) LOOP
    v_all := true;
    FOR r IN SELECT * FROM jsonb_array_elements(b.refs) LOOP
      IF r ? 'row' THEN
        IF (r->>'t') NOT IN ('chipset_tool_files', 'part_work_files', 'training_module_files') THEN RAISE EXCEPTION 'Unknown place %', r->>'t'; END IF;
        BEGIN
          EXECUTE format('INSERT INTO public.%I SELECT * FROM jsonb_populate_record(NULL::public.%I, $1) ON CONFLICT DO NOTHING', r->>'t', r->>'t') USING r->'row';
        EXCEPTION WHEN foreign_key_violation THEN RAISE EXCEPTION '% cannot be put back: % is no longer in the ERP. Download it from here instead.', b.file_name, coalesce(b.code, 'the record it was on'); END;
      ELSE
        IF NOT EXISTS (SELECT 1 FROM public.file_places() p WHERE p.t = r->>'t' AND p.c = r->>'c') THEN RAISE EXCEPTION 'Unknown place %', r->>'t'; END IF;
        EXECUTE format('UPDATE public.%I x SET %I = $1 WHERE x.id = $2 AND x.%I IS NULL', r->>'t', r->>'c', r->>'c') USING b.paths[1], (r->>'id')::uuid;
        GET DIAGNOSTICS n = ROW_COUNT; IF n = 0 THEN v_all := false; END IF; -- a newer file is there now
      END IF;
    END LOOP;
    DELETE FROM public.file_bin x WHERE x.file_id = b.file_id;
    v_done := v_done || b.file_id; IF NOT v_all THEN v_beside := v_beside || b.file_name; END IF;
  END LOOP;
  RETURN json_build_object('back', to_json(v_done), 'beside', to_json(v_beside));
END $$;

/* ── for good: the browser removes the file from the store, then its line goes too ── */
CREATE OR REPLACE FUNCTION public.files_forget(p_ids uuid[]) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE n integer;
BEGIN
  IF NOT coalesce(public.is_admin(), false) THEN RAISE EXCEPTION 'Only an administrator can delete files'; END IF;
  DELETE FROM public.file_bin b WHERE b.file_id = ANY (p_ids) AND NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = b.bucket AND o.name = ANY (b.paths));
  GET DIAGNOSTICS n = ROW_COUNT; RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.files_delete(uuid[]), public.files_put_back(uuid[]), public.files_forget(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.files_delete(uuid[]), public.files_put_back(uuid[]), public.files_forget(uuid[]) TO authenticated, service_role;
COMMENT ON FUNCTION public.files_delete(uuid[]) IS 'Files page, administrators: moves files to file_bin and takes them off the records that show them. The software of a version is kept.';
COMMENT ON FUNCTION public.files_put_back(uuid[]) IS 'Files page: a deleted file goes back to where it was. "beside" = a newer file has taken its place, so it is back as an older copy.';
COMMENT ON FUNCTION public.files_forget(uuid[]) IS 'Files page: clears the line of a file that was removed from its store.';

-- Only what is in file_bin can be removed from a store this way.
DROP POLICY IF EXISTS binned_files_remove ON storage.objects;
CREATE POLICY binned_files_remove ON storage.objects FOR DELETE TO authenticated
  USING ((SELECT public.is_admin()) AND EXISTS (SELECT 1 FROM public.file_bin b WHERE b.bucket = bucket_id AND name = ANY (b.paths)));

-- The list without the deleted ones. Otherwise as before.
CREATE OR REPLACE VIEW public.erp_files WITH (security_invoker = true) AS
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
  SELECT o.id, 'RCA and CAPA', CASE WHEN o.base ILIKE 'rca%' THEN 'RCA' ELSE 'CAPA' END, CASE WHEN c.id IS NOT NULL THEN 'complaint' WHEN pa.id IS NOT NULL THEN 'part' END, coalesce(c.id, pa.id),
         coalesce(c.complaint_number, pa.part_code, CASE WHEN o.top = 'complaints' THEN o.second END), pa.name, NULL, NULL, NULL
    FROM o LEFT JOIN public.customer_complaints c ON o.top = 'complaints' AND c.complaint_number = o.second
    LEFT JOIN public.iqc_flags f ON f.capa_path = o.path LEFT JOIN pa ON pa.id = f.part_id
   WHERE o.b = 'capa-documents' OR (o.b = 'iqc-reports' AND o.base NOT LIKE 'iqc-report%')
  UNION ALL  -- IQC report of a received part
  SELECT o.id, 'IQC reports', 'IQC report', CASE WHEN g.id IS NOT NULL THEN 'grn' END, g.id, coalesce(g.grn_number, substring(o.base from '^iqc-report-(.+)-[0-9a-f]{8}-[0-9a-f]{4}-')),
         concat_ws(' ', pa.part_code, pa.name), CASE WHEN g.id IS NULL THEN 'GRN no longer here' END, NULL, NULL
    FROM o LEFT JOIN public.grn_items gi ON gi.id = o.uid LEFT JOIN public.grn g ON g.id = gi.grn_id LEFT JOIN pa ON pa.id = gi.part_id
   WHERE o.b = 'iqc-reports' AND o.base LIKE 'iqc-report%'
  UNION ALL
  SELECT o.id, CASE o.b WHEN 'vendor-documents' THEN 'Vendor documents' ELSE 'Customer documents' END, coalesce(c.what, CASE WHEN o.base ILIKE 'gst%' THEN 'GST certificate' WHEN o.base ILIKE 'msme%' THEN 'MSME certificate' ELSE 'Document' END),
         c.kind, c.id, c.code, c.name, CASE WHEN c.id IS NULL THEN CASE o.b WHEN 'vendor-documents' THEN 'Not on any vendor' ELSE 'Not on any customer' END END, NULL, NULL
    FROM o LEFT JOIN public.certificate_files() c ON c.path = o.path
   WHERE o.b IN ('vendor-documents', 'customer-documents')
  UNION ALL
  SELECT o.id, 'Customer POs', 'Customer PO', CASE WHEN k.id IS NOT NULL THEN 'customer_po' END, k.id, k.po_number, c.name, CASE WHEN k.status = 'CANCELLED' THEN 'Cancelled' END,
         'PO ' || regexp_replace(k.po_number, '[\\/:*?"<>|]+', '-', 'g') || lower(substring(o.base from '\.[A-Za-z0-9]+$')), NULL
    FROM o LEFT JOIN public.customer_pos k ON k.file_path = o.path LEFT JOIN public.customers c ON c.id = k.customer_id
   WHERE o.b = 'customer-pos'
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
  SELECT o.id, CASE WHEN o.b = 'product-documents' THEN 'Old product documents' WHEN o.b LIKE 'dash%' THEN 'DASH documents' ELSE 'Other files' END, 'Document', NULL, NULL, NULL, NULL, NULL,
         regexp_replace(o.base, '(_url)?_[0-9]{13}', ''), NULL
    FROM o
   WHERE o.b NOT IN ('raw-material-documents', 'software-releases', 'capa-documents', 'iqc-reports', 'vendor-documents', 'customer-documents', 'customer-pos', 'npd-specifications', 'ic-datasheets', 'training-materials', 'employee-photos')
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
  FROM public.part_work_files f JOIN pa ON pa.id = f.part_id;

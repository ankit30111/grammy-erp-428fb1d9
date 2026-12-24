-- Work instruction and workflow chart of a finished good (Samarth, 24 Dec 2026).
--   Added, replaced and downloaded on the part's page. They can be very big: the storage takes 50 MB at a time,
--   so a bigger file is kept in parts and joined again when it is opened, like the PC tools.

-- 1. The files -----------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.part_work_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  part_id uuid NOT NULL REFERENCES public.parts(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('WORK_INSTRUCTION', 'WORKFLOW_CHART')),
  file_name text NOT NULL CHECK (btrim(file_name) <> ''),
  file_size bigint NOT NULL CHECK (file_size > 0),
  sha256 text NOT NULL,
  paths text[] NOT NULL CHECK (cardinality(paths) > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid DEFAULT auth.uid()
);
CREATE INDEX IF NOT EXISTS part_work_files_part_idx ON public.part_work_files (part_id, kind, created_at DESC);
COMMENT ON TABLE public.part_work_files IS 'Work instructions and workflow charts. On a finished good, or on its model when it is the same for all brands. The newest of a kind is in use, the others are older copies.';
COMMENT ON COLUMN public.part_work_files.part_id IS 'The finished good, or its model (JA-006) when it is for all brands. For a finished good the newest of the two holds.';
COMMENT ON COLUMN public.part_work_files.paths IS 'Where the file lies in the store work-files, part after part.';

ALTER TABLE public.part_work_files ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.part_work_files FROM anon;
GRANT SELECT, INSERT, DELETE ON public.part_work_files TO authenticated;
GRANT ALL ON public.part_work_files TO service_role;
DROP POLICY IF EXISTS part_work_files_read ON public.part_work_files;
CREATE POLICY part_work_files_read ON public.part_work_files FOR SELECT TO authenticated USING (public.has_role());
DROP POLICY IF EXISTS part_work_files_insert ON public.part_work_files;
CREATE POLICY part_work_files_insert ON public.part_work_files FOR INSERT TO authenticated WITH CHECK (public.can_edit_masters());
DROP POLICY IF EXISTS part_work_files_delete ON public.part_work_files;
CREATE POLICY part_work_files_delete ON public.part_work_files FOR DELETE TO authenticated USING (public.can_edit_masters());

INSERT INTO storage.buckets (id, name, public) VALUES ('work-files', 'work-files', false) ON CONFLICT (id) DO NOTHING;
DROP POLICY IF EXISTS work_files_read ON storage.objects;
CREATE POLICY work_files_read ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'work-files' AND public.has_role());
DROP POLICY IF EXISTS work_files_insert ON storage.objects;
CREATE POLICY work_files_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'work-files' AND public.can_edit_masters());
DROP POLICY IF EXISTS work_files_delete ON storage.objects;
CREATE POLICY work_files_delete ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'work-files' AND public.can_edit_masters());

-- 2. Is there room for it? -------------------------------------------------------------------------
-- The storage plan holds 1 GB for the whole ERP. When it is over, the plan can stop the ERP, so a big upload
-- is refused before it starts. Change the number here when the plan changes.
CREATE OR REPLACE FUNCTION public.storage_space() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('used', coalesce(sum((o.metadata->>'size')::bigint), 0), 'limit', 1073741824) FROM storage.objects o
$$;
REVOKE ALL ON FUNCTION public.storage_space() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.storage_space() TO authenticated, service_role;
COMMENT ON FUNCTION public.storage_space() IS 'Bytes used in the file stores and the limit of the storage plan (1 GB).';

-- 3. They show on the Files page and in Ctrl K as well -----------------------------------------------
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

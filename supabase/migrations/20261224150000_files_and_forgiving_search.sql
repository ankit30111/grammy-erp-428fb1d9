-- Every uploaded file in one list, and a search that forgives spelling (Samarth, 24 Dec 2026).
--   Nothing is copied: erp_files only lists what lies in the file stores, with the record it belongs to. It
--   runs as the signed-in person, so the access rules of every store and of every record hold here as well.

-- 1. All files ---------------------------------------------------------------------------------
-- Certificates of vendors and customers are for administrators only, as on the vendor's and customer's page.
CREATE OR REPLACE FUNCTION public.certificate_files()
RETURNS TABLE (path text, what text, kind text, id uuid, code text, name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT x.path, x.what, x.kind, x.id, x.code, x.name FROM (
    SELECT d.path, d.what, 'vendor' AS kind, v.id, v.vendor_code AS code, v.name FROM public.vendors v
      CROSS JOIN LATERAL (VALUES (v.gst_certificate_url, 'GST certificate'), (v.msme_certificate_url, 'MSME certificate')) d(path, what)
    UNION ALL
    SELECT d.path, d.what, 'customer', c.id, c.customer_code, c.name FROM public.customers c
      CROSS JOIN LATERAL (VALUES (c.gst_certificate_url, 'GST certificate'), (c.msme_certificate_url, 'MSME certificate'), (c.brand_authorization_url, 'Brand authorization')) d(path, what)
  ) x WHERE x.path <> '' AND public.is_admin()
$$;
REVOKE ALL ON FUNCTION public.certificate_files() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.certificate_files() TO authenticated, service_role;
COMMENT ON FUNCTION public.certificate_files() IS 'Certificate files of vendors and customers with their owner. Empty for everybody who is not an administrator.';

CREATE OR REPLACE VIEW public.erp_files WITH (security_invoker = true) AS
WITH o AS MATERIALIZED (  -- every store is read once: its access rule is asked for every file
  SELECT s.id, s.bucket_id AS b, s.name AS path, s.created_at, (s.metadata->>'size')::bigint AS size,
         split_part(s.name, '/', 1) AS top, split_part(s.name, '/', 2) AS second, f.base,
         -- "<id>_<time>_name.pdf" was uploaded as "name.pdf"
         regexp_replace(f.base, '^.*?[0-9]{13}[_-]+(.+)$', '\1') AS given,
         substring(s.name from '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}')::uuid AS uid
    FROM storage.objects s CROSS JOIN LATERAL (SELECT regexp_replace(s.name, '^.*/', '') AS base) f
   WHERE s.bucket_id <> 'software-tools' AND left(f.base, 1) <> '.'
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
  FROM public.chipset_tool_files f JOIN public.chipset_tools t ON t.id = f.tool_id JOIN public.chipsets c ON c.id = t.chipset_id;
REVOKE ALL ON public.erp_files FROM PUBLIC, anon;
GRANT SELECT ON public.erp_files TO authenticated, service_role;
COMMENT ON VIEW public.erp_files IS 'Every uploaded file with its folder, its readable name and the record it belongs to. Lists only what the person may read; the files stay where they are.';

-- 2. Forgiving search --------------------------------------------------------------------------
-- The same rules as src/lib/find.ts, for the search box in the top bar.
CREATE EXTENSION IF NOT EXISTS fuzzystrmatch WITH SCHEMA extensions;
DO $$ BEGIN
  GRANT EXECUTE ON FUNCTION extensions.levenshtein_less_equal(text, text, integer) TO authenticated;
EXCEPTION WHEN insufficient_privilege THEN NULL;  -- Supabase owns it and has already given it to everybody
END $$;

-- "J6" is also JA-006 and JS-006: the letters may go on for two more, zeros and dashes do not count.
CREATE OR REPLACE FUNCTION public.search_code_pattern(p_word text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT '\m' || m[1] || '[a-z]{0,2}[^a-z0-9]{0,2}0*' || m[2] || '(?![0-9])' || CASE WHEN m[3] <> '' THEN '[^a-z0-9]{0,2}' || m[3] ELSE '' END
    FROM regexp_match(lower(p_word), '^([a-z]{1,5})[^a-z0-9]{0,2}0*([1-9][0-9]{0,6})[^a-z0-9]{0,2}([a-z]{0,3})$') m
$$;
COMMENT ON FUNCTION public.search_code_pattern(text) IS 'Pattern of the codes a short code may mean: J6 = JA-006, JS-006. Empty when the word is not a code.';

-- Letters that sound alike become one letter: philips = filips, croma = kroma, woofer = voofer.
CREATE OR REPLACE FUNCTION public.search_sound(p_word text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT regexp_replace(translate(replace(replace(lower(p_word), 'ph', 'f'), 'ck', 'k'), 'cqzwy', 'kksvi'), '(.)\1+', '\1', 'g')
$$;
COMMENT ON FUNCTION public.search_sound(text) IS 'A word with letters that sound alike made the same, so that kroma finds Croma.';

-- The words of p_known that p_word was most likely meant to be. The end may be missing: it is still being typed.
CREATE OR REPLACE FUNCTION public.search_close_words(p_word text, p_known text[], p_with_number boolean DEFAULT false) RETURNS text[]
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  WITH w AS (SELECT public.search_sound(p_word) AS v),
  l AS (SELECT w.v, length(w.v) AS n, CASE WHEN length(w.v) >= 6 THEN 2 WHEN (length(p_word) >= 4 AND length(p_word) - length(w.v) <= 2) OR p_with_number THEN 1 ELSE 0 END AS far FROM w WHERE length(w.v) >= 2 AND length(p_word) >= CASE WHEN p_with_number THEN 2 ELSE 4 END),
  -- the word as typed, and with two neighbours changed places (recieve, receive)
  tries AS (SELECT l.v AS t, 0 AS cost FROM l UNION SELECT left(l.v, i - 1) || substr(l.v, i + 1, 1) || substr(l.v, i, 1) || substr(l.v, i + 2), 1 FROM l, generate_series(1, l.n - 1) i),
  known AS (SELECT DISTINCT k, public.search_sound(k) AS s FROM unnest(p_known) k WHERE length(k) >= CASE WHEN p_with_number THEN 2 ELSE 3 END),
  near AS (
    SELECT k.k, min(t.cost + least(extensions.levenshtein_less_equal(t.t, left(k.s, 60), 2),
                                   CASE WHEN length(k.s) > l.n AND NOT p_with_number THEN least(extensions.levenshtein_less_equal(t.t, left(k.s, l.n), 2), extensions.levenshtein_less_equal(t.t, left(k.s, l.n + 1), 2)) ELSE 9 END)) AS d
      FROM l, known k, tries t
     WHERE length(k.s) >= l.n - 2 AND (l.n >= 6 OR left(k.s, 1) = left(l.v, 1) OR p_with_number) AND t.cost <= l.far
     GROUP BY k.k)
  SELECT array_agg(near.k) FROM near, l WHERE near.d <= l.far AND near.d = (SELECT min(d) FROM near)
$$;
COMMENT ON FUNCTION public.search_close_words(text, text[], boolean) IS 'The known words closest to a misspelt one: recieve = receive.';
REVOKE ALL ON FUNCTION public.search_code_pattern(text), public.search_sound(text), public.search_close_words(text, text[], boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_code_pattern(text), public.search_sound(text), public.search_close_words(text, text[], boolean) TO authenticated, service_role;

-- What the search collects before it compares.
DO $$ BEGIN
  IF to_regtype('public.search_hit') IS NULL THEN CREATE TYPE public.search_hit AS (k text, i uuid, c text, n text, s text, hay text); END IF;
END $$;

-- The comparing, once for records and files. First what is written like that and codes meant by a short form;
-- only when there is little of both, what is spelt almost like it (place from 500 on).
CREATE OR REPLACE FUNCTION public.search_rank(p_q text, p_hits public.search_hit[])
RETURNS TABLE (kind text, id uuid, code text, title text, note text, place integer)
LANGUAGE plpgsql STABLE SET search_path = public AS $$
#variable_conflict use_column
DECLARE
  t text := btrim(regexp_replace(coalesce(p_q, ''), '\s+', ' ', 'g'));
  w text[]; lk text[]; cp text[]; cl text[]; whole text; pre text; bare text; kn text[]; m text[]; a text[]; i integer; n_good integer;
BEGIN
  IF length(t) < 2 THEN RETURN; END IF;
  w := string_to_array(lower(t), ' ');
  lk := ARRAY(SELECT '%' || replace(replace(replace(x, '\', '\\'), '%', '\%'), '_', '\_') || '%' FROM unnest(w) WITH ORDINALITY u(x, o) ORDER BY o);
  cp := ARRAY(SELECT coalesce(public.search_code_pattern(x), '') FROM unnest(w) WITH ORDINALITY u(x, o) ORDER BY o);
  pre := replace(replace(replace(lower(t), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  whole := '^' || substr(public.search_code_pattern(replace(t, ' ', '')), 3);  -- "ja 6" typed as two words is a code too
  bare := lower(regexp_replace(t, '[^A-Za-z0-9]', '', 'g'));

  -- a word fits as it is written, or as the short form of a code
  SELECT count(*) INTO n_good FROM unnest(p_hits) h
   WHERE NOT EXISTS (SELECT 1 FROM generate_subscripts(w, 1) x WHERE NOT (h.hay LIKE lk[x] OR (cp[x] <> '' AND h.hay ~ cp[x])));
  IF n_good < 5 THEN
    kn := ARRAY(SELECT DISTINCT y FROM unnest(p_hits) h, regexp_split_to_table(h.hay, '[^a-z]+') y WHERE length(y) >= 2);
    FOR i IN 1 .. array_length(w, 1) LOOP
      m := regexp_match(w[i], '^([a-z]+)[^a-z0-9]{0,2}0*([1-9][0-9]*)$');
      a := CASE WHEN m IS NOT NULL THEN public.search_close_words(m[1], kn, true) WHEN w[i] ~ '^[a-z]+$' THEN public.search_close_words(w[i], kn) END;
      cl[i] := CASE WHEN a IS NULL THEN '' WHEN m IS NOT NULL THEN '\m(' || array_to_string(a, '|') || ')[^a-z0-9]{0,2}0*' || m[2] || '(?![0-9])' ELSE '\m(' || array_to_string(a, '|') || ')\M' END;
    END LOOP;
  END IF;

  RETURN QUERY
  WITH fit AS (
    SELECT h.k, h.i, h.c, h.n, h.s, h.hay, h.o,
           NOT EXISTS (SELECT 1 FROM generate_subscripts(w, 1) x WHERE NOT (h.hay LIKE lk[x] OR (cp[x] <> '' AND h.hay ~ cp[x]))) AS good
      FROM unnest(p_hits) WITH ORDINALITY h(k, i, c, n, s, hay, o)
  ), ranked AS (
    SELECT f.k, f.i, f.c, f.n, f.s, f.o,
           CASE WHEN NOT f.good THEN 5 WHEN lower(regexp_replace(coalesce(f.c, ''), '[^A-Za-z0-9]', '', 'g')) = bare THEN 0 WHEN lower(f.c) LIKE pre THEN 1
                WHEN lower(f.c) ~ whole THEN 1 WHEN lower(f.n) LIKE pre THEN 2 ELSE 3 END AS r
      FROM fit f
     WHERE f.good OR (n_good < 5 AND NOT EXISTS (SELECT 1 FROM generate_subscripts(w, 1) x WHERE NOT (f.hay LIKE lk[x] OR (cp[x] <> '' AND f.hay ~ cp[x]) OR (cl[x] <> '' AND f.hay ~ cl[x]))))
  ), few AS (
    SELECT x.*, row_number() OVER (PARTITION BY x.k ORDER BY x.r, x.c NULLS LAST, CASE WHEN x.k <> 'file' THEN x.n END, x.o) AS rn, min(x.r) OVER (PARTITION BY x.k) AS best FROM ranked x
  )
  SELECT f.k, f.i, f.c, f.n, nullif(f.s, ''), (CASE WHEN f.r = 5 THEN 500 ELSE f.best * 100 END + f.rn)::integer FROM few f WHERE f.rn <= 6 ORDER BY f.best, f.k, f.rn;
END $$;

-- One question to every record type. It runs as the signed-in person, so nobody finds a record they may not open.
CREATE OR REPLACE FUNCTION public.search_everything(p_q text)
RETURNS TABLE (kind text, id uuid, code text, title text, note text, place integer)
LANGUAGE plpgsql STABLE SET search_path = public AS $$
#variable_conflict use_column
DECLARE v_hits public.search_hit[];
BEGIN
  IF length(btrim(coalesce(p_q, ''))) < 2 OR NOT public.has_role(NULL) THEN RETURN; END IF;
  SELECT array_agg(ROW(h.k, h.i, h.c, h.n, h.s, lower(h.hay))::public.search_hit) INTO v_hits FROM (
    SELECT CASE WHEN p.source_type = 'MODEL' THEN 'model' ELSE 'part' END AS k, p.id AS i, p.part_code AS c, btrim(p.name) AS n,
           CASE p.source_type::text WHEN 'FINISHED_GOOD' THEN 'Finished good' WHEN 'ASSEMBLED_STOCKED' THEN 'Sub-assembly' WHEN 'MODEL' THEN 'Model' ELSE 'Purchase part' END AS s,
           concat_ws(' ', p.part_code, replace(p.part_code, '-', ''), p.name) AS hay
      FROM public.parts p WHERE p.is_active
    UNION ALL SELECT 'vendor', v.id, v.vendor_code, v.name, concat_ws(', ', v.contact_person_name, v.location), concat_ws(' ', v.vendor_code, replace(v.vendor_code, '-', ''), v.name, v.contact_person_name, v.supplies)
      FROM public.vendors v WHERE v.is_active
    UNION ALL SELECT 'customer', cu.id, cu.customer_code, cu.name, cu.contact_person_name, concat_ws(' ', cu.customer_code, cu.name, cu.contact_person_name) FROM public.customers cu WHERE cu.is_active
    UNION ALL SELECT 'po', o.id, o.po_number, v.name, CASE o.status::text WHEN 'PENDING_APPROVAL' THEN 'To approve' WHEN 'CANCELLED' THEN 'Cancelled' WHEN 'RECEIVED' THEN 'Received' ELSE 'Approved' END, concat_ws(' ', o.po_number, v.name)
      FROM public.purchase_orders o JOIN public.vendors v ON v.id = o.vendor_id
    UNION ALL SELECT 'plan', pl.id, pl.plan_number, btrim(p.name), trim_scale(pl.quantity)::text || ' pcs', concat_ws(' ', pl.plan_number, p.part_code, p.name, pl.container_number)
      FROM public.production_plans pl JOIN public.parts p ON p.id = pl.part_id WHERE pl.status <> 'CANCELLED'
    UNION ALL SELECT 'customer_po', cp.id, cp.po_number, cu.name, CASE cp.status WHEN 'OPEN' THEN 'Confirmed' ELSE 'Cancelled' END, concat_ws(' ', cp.po_number, cu.name)
      FROM public.customer_pos cp JOIN public.customers cu ON cu.id = cp.customer_id
    UNION ALL SELECT 'complaint', cc.id, cc.complaint_number, concat_ws(', ', cu.name, p.part_code), CASE WHEN cc.status = 'CLOSED' THEN 'Closed' ELSE 'Open' END, concat_ws(' ', cc.complaint_number, cc.serial_number, cu.name, p.part_code)
      FROM public.customer_complaints cc LEFT JOIN public.customers cu ON cu.id = cc.customer_id LEFT JOIN public.parts p ON p.id = cc.part_id
    UNION ALL SELECT 'grn', g.id, g.grn_number, v.name, to_char(g.received_date, 'DD-MM-YYYY'), concat_ws(' ', g.grn_number, v.name) FROM public.grn g LEFT JOIN public.vendors v ON v.id = g.vendor_id
    UNION ALL SELECT 'container', ic.id, ic.container_number, coalesce(ic.shipping_line, 'Import container'), NULL, concat_ws(' ', ic.container_number, ic.shipping_line, ic.vessel_name, ic.bl_number) FROM public.import_containers ic
    UNION ALL SELECT 'employee', e.id, e.employee_code, btrim(concat_ws(' ', e.first_name, e.last_name)), concat_ws(', ', e.position, e.department), concat_ws(' ', e.employee_code, e.first_name, e.last_name, e.position, e.department) FROM public.employees e
    UNION ALL SELECT 'task', tt.id, NULL, tt.title, tt.assignee_name, concat_ws(' ', tt.title, tt.assignee_name) FROM public.team_tasks tt WHERE tt.status <> 'CLOSED'
  ) h;
  RETURN QUERY SELECT * FROM public.search_rank(p_q, v_hits);
END $$;

-- The same for files. Asked on its own, so that the records do not wait for the file stores.
CREATE OR REPLACE FUNCTION public.search_files(p_q text)
RETURNS TABLE (kind text, id uuid, code text, title text, note text, place integer)
LANGUAGE plpgsql STABLE SET search_path = public AS $$
#variable_conflict use_column
DECLARE v_hits public.search_hit[];
BEGIN
  IF length(btrim(coalesce(p_q, ''))) < 2 OR NOT public.has_role(NULL) THEN RETURN; END IF;
  SELECT array_agg(ROW('file', f.id, NULL, f.file_name, concat_ws(', ', f.code, f.what, f.state), lower(concat_ws(' ', f.file_name, f.what, f.folder, f.code, replace(f.code, '-', ''), f.title)))::public.search_hit
                   -- what is in use comes before old copies, new before old
                   ORDER BY f.state IS NOT NULL AND f.state <> 'In production', f.created_at DESC) INTO v_hits FROM public.erp_files f;
  RETURN QUERY SELECT * FROM public.search_rank(p_q, v_hits);
END $$;
REVOKE ALL ON FUNCTION public.search_rank(text, public.search_hit[]), public.search_files(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_rank(text, public.search_hit[]), public.search_files(text) TO authenticated, service_role;
COMMENT ON FUNCTION public.search_rank(text, public.search_hit[]) IS 'Compares what was typed with records or files: written like that, meant as a short code, or spelt almost like it (place from 500 on).';
COMMENT ON FUNCTION public.search_files(text) IS 'Search box in the top bar: up to six uploaded files, only those the person may read.';

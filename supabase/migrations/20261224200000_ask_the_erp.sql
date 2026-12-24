-- Ask the ERP in plain words (Samarth, 24 Dec 2026).
--   A small open model runs in the person's own browser and writes a question to the database; this file is all it
--   can reach. Every figure in an answer comes from the database, never from the model, and nothing is sent to an
--   AI company. It runs as the signed-in person: whoever cannot see something on a page cannot ask for it either.

CREATE SCHEMA IF NOT EXISTS ask;
GRANT USAGE ON SCHEMA ask TO authenticated, service_role;

CREATE OR REPLACE VIEW ask.vendors WITH (security_invoker = true) AS
  SELECT v.vendor_code AS code, btrim(v.name) AS vendor, v.supplies, v.location, v.contact_person_name AS contact_person, v.contact_number AS phone, v.email,
         (SELECT count(*)::int FROM public.part_vendors pv WHERE pv.vendor_id = v.id) AS parts_count
    FROM public.vendors v WHERE v.is_active;

CREATE OR REPLACE VIEW ask.customers WITH (security_invoker = true) AS
  SELECT c.customer_code AS code, btrim(c.name) AS customer, c.brand_name AS brand, c.contact_person_name AS contact_person, c.contact_number AS phone, c.email
    FROM public.customers c WHERE c.is_active;

CREATE OR REPLACE VIEW ask.parts WITH (security_invoker = true) AS
  SELECT p.part_code, btrim(p.name) AS part_name,
         CASE p.source_type::text WHEN 'PURCHASED' THEN 'Purchase part' WHEN 'FINISHED_GOOD' THEN 'Finished good' ELSE 'Sub-assembly' END AS type,
         c.name AS category, p.uom AS unit, CASE p.sourcing_type WHEN 'LOCAL' THEN 'India' WHEN 'IMPORTED' THEN 'China' END AS country, p.is_ccl AS critical,
         nullif(p.unit_price, 0) AS price, p.currency, v.main_vendor, coalesce(v.n, 0)::int AS vendor_count,
         coalesce((SELECT sum(b.quantity) FROM public.stock_balance b WHERE b.part_id = p.id), 0) AS stock,
         (p.specification_sheet_url IS NOT NULL) AS has_spec_sheet, (p.iqc_checklist_url IS NOT NULL) AS has_iqc_checklist
    FROM public.parts p LEFT JOIN public.part_categories c ON c.prefix = p.category
    LEFT JOIN LATERAL (SELECT count(*) AS n, (array_agg(btrim(ve.name) ORDER BY pv.is_primary DESC NULLS LAST, ve.name))[1] AS main_vendor
                         FROM public.part_vendors pv JOIN public.vendors ve ON ve.id = pv.vendor_id WHERE pv.part_id = p.id) v ON true
   WHERE p.is_active AND p.source_type::text <> 'MODEL';

CREATE OR REPLACE VIEW ask.part_vendors WITH (security_invoker = true) AS
  SELECT p.part_code, btrim(p.name) AS part_name, btrim(v.name) AS vendor, pv.is_primary AS is_main
    FROM public.part_vendors pv JOIN public.parts p ON p.id = pv.part_id JOIN public.vendors v ON v.id = pv.vendor_id WHERE p.is_active;

-- One row for each part on a purchase order.
CREATE OR REPLACE VIEW ask.purchases WITH (security_invoker = true) AS
  SELECT o.po_number, o.po_date, btrim(v.name) AS vendor, CASE o.status::text WHEN 'PENDING_APPROVAL' THEN 'To approve' WHEN 'PARTIALLY_RECEIVED' THEN 'Partly received' ELSE initcap(replace(o.status::text, '_', ' ')) END AS status,
         p.part_code, btrim(p.name) AS part_name, i.quantity AS ordered, coalesce(i.received_quantity, 0) AS received,
         CASE WHEN i.closed_at IS NOT NULL OR o.status::text IN ('CANCELLED', 'CLOSED') THEN 0 ELSE greatest(i.quantity - coalesce(i.received_quantity, 0), 0) END AS pending,
         nullif(i.unit_price, 0) AS unit_price, nullif(i.quantity * i.unit_price, 0) AS amount, o.promised_delivery_date AS delivery_due,
         g.first_on AS first_received_on, g.last_on AS last_received_on, (g.first_on - o.po_date) AS days_to_first_receipt, pl.plan_number
    FROM public.purchase_order_items i JOIN public.purchase_orders o ON o.id = i.purchase_order_id JOIN public.parts p ON p.id = i.part_id
    LEFT JOIN public.vendors v ON v.id = o.vendor_id LEFT JOIN public.production_plans pl ON pl.id = i.production_plan_id
    LEFT JOIN LATERAL (SELECT min(r.received_date) AS first_on, max(r.received_date) AS last_on FROM public.grn_items gi JOIN public.grn r ON r.id = gi.grn_id
                        WHERE gi.purchase_order_item_id = i.id OR (gi.purchase_order_item_id IS NULL AND r.purchase_order_id = o.id AND gi.part_id = i.part_id)) g ON true
   WHERE o.status::text <> 'CANCELLED';

-- One row for each part that came in on a GRN.
CREATE OR REPLACE VIEW ask.receipts WITH (security_invoker = true) AS
  SELECT g.grn_number, g.received_date, btrim(v.name) AS vendor, p.part_code, btrim(p.name) AS part_name, i.received_quantity AS quantity,
         CASE i.iqc_outcome::text WHEN 'PENDING' THEN 'Waiting' WHEN 'PARTIAL' THEN 'Segregated' ELSE initcap(i.iqc_outcome::text) END AS iqc_result,
         i.iqc_accepted_quantity AS accepted, i.iqc_rejected_quantity AS rejected, i.iqc_at::date AS iqc_date, g.invoice_number, o.po_number, o.po_date, (g.received_date - o.po_date) AS days_after_po
    FROM public.grn_items i JOIN public.grn g ON g.id = i.grn_id JOIN public.parts p ON p.id = i.part_id
    LEFT JOIN public.vendors v ON v.id = g.vendor_id LEFT JOIN public.purchase_orders o ON o.id = g.purchase_order_id;

CREATE OR REPLACE VIEW ask.projections WITH (security_invoker = true) AS
  SELECT r.month, btrim(c.name) AS customer, p.part_code AS product_code, btrim(p.name) AS product, r.quantity, coalesce(r.produced_quantity, 0) AS produced, greatest(r.quantity - coalesce(r.produced_quantity, 0), 0) AS open
    FROM public.projections r JOIN public.parts p ON p.id = r.part_id LEFT JOIN public.customers c ON c.id = r.customer_id WHERE r.status <> 'CANCELLED';

CREATE OR REPLACE VIEW ask.customer_orders WITH (security_invoker = true) AS
  SELECT o.po_number, o.po_date, btrim(c.name) AS customer, p.part_code AS product_code, btrim(p.name) AS product, l.quantity, l.due_on AS delivery_date, initcap(o.status) AS status
    FROM public.customer_po_lines l JOIN public.customer_pos o ON o.id = l.customer_po_id JOIN public.parts p ON p.id = l.part_id LEFT JOIN public.customers c ON c.id = o.customer_id WHERE o.status <> 'CANCELLED';

CREATE OR REPLACE VIEW ask.sales WITH (security_invoker = true) AS
  SELECT d.dispatch_number, d.dispatch_date, btrim(c.name) AS customer, p.part_code AS product_code, btrim(p.name) AS product, i.quantity, d.invoice_number, initcap(replace(d.status::text, '_', ' ')) AS status
    FROM public.dispatch_order_items i JOIN public.dispatch_orders d ON d.id = i.dispatch_order_id JOIN public.finished_goods_inventory f ON f.id = i.finished_goods_inventory_id
    JOIN public.parts p ON p.id = f.part_id LEFT JOIN public.customers c ON c.id = d.customer_id WHERE d.status::text <> 'CANCELLED';

CREATE OR REPLACE VIEW ask.plans WITH (security_invoker = true) AS
  SELECT l.plan_number, p.part_code AS product_code, btrim(p.name) AS product, l.quantity, l.needed_on, l.container_number, l.received_on AS container_received_on, initcap(l.status) AS status
    FROM public.production_plans l JOIN public.parts p ON p.id = l.part_id;

CREATE OR REPLACE VIEW ask.production WITH (security_invoker = true) AS
  SELECT o.voucher_number, o.planned_date, p.part_code AS product_code, btrim(p.name) AS product, o.quantity AS planned, coalesce(o.produced_quantity, 0) AS produced, initcap(replace(o.status::text, '_', ' ')) AS status, o.completed_at::date AS completed_on
    FROM public.production_orders o JOIN public.parts p ON p.id = o.part_id;

CREATE OR REPLACE VIEW ask.stock WITH (security_invoker = true) AS
  SELECT p.part_code, btrim(p.name) AS part_name, c.name AS category, CASE l.code WHEN 'MAIN' THEN 'Main store' WHEN 'QUAR' THEN 'Waiting for IQC' WHEN 'REJECT' THEN 'Rejected' ELSE l.name END AS store, b.quantity, p.uom AS unit
    FROM public.stock_balance b JOIN public.parts p ON p.id = b.part_id JOIN public.stock_locations l ON l.id = b.location_id LEFT JOIN public.part_categories c ON c.prefix = p.category WHERE b.quantity <> 0;

CREATE OR REPLACE VIEW ask.stock_moves WITH (security_invoker = true) AS
  SELECT s.created_at::date AS moved_on, p.part_code, btrim(p.name) AS part_name, s.qty_delta AS quantity, initcap(replace(s.movement_type, '_', ' ')) AS reason, s.reference_number AS reference
    FROM public.stock_ledger s JOIN public.parts p ON p.id = s.part_id;

-- Everything inside a product, also inside its sub-assemblies; quantity for one product.
CREATE OR REPLACE VIEW ask.bom WITH (security_invoker = true) AS
  WITH RECURSIVE t AS (
    SELECT b.parent_part_id AS root, b.child_part_id AS part, b.quantity, 1 AS level, ARRAY[b.parent_part_id, b.child_part_id] AS way FROM public.bom b JOIN public.parts r ON r.id = b.parent_part_id AND r.is_active WHERE b.is_active
    UNION ALL
    SELECT t.root, b.child_part_id, t.quantity * b.quantity, t.level + 1, t.way || b.child_part_id FROM t JOIN public.bom b ON b.parent_part_id = t.part AND b.is_active WHERE NOT b.child_part_id = ANY (t.way) AND t.level < 6
  )
  SELECT r.part_code AS product_code, btrim(r.name) AS product, p.part_code, btrim(p.name) AS part_name, t.quantity, p.uom AS unit, t.level,
         CASE p.source_type::text WHEN 'PURCHASED' THEN 'Purchase part' ELSE 'Sub-assembly' END AS type, CASE p.sourcing_type WHEN 'LOCAL' THEN 'India' WHEN 'IMPORTED' THEN 'China' END AS country, p.is_ccl AS critical
    FROM t JOIN public.parts r ON r.id = t.root JOIN public.parts p ON p.id = t.part;

CREATE OR REPLACE VIEW ask.complaints WITH (security_invoker = true) AS
  SELECT k.complaint_number, k.received_date, btrim(c.name) AS customer, p.part_code AS product_code, btrim(p.name) AS product, k.complaint_details AS problem, btrim(f.name) AS faulty_part, initcap(replace(k.cause, '_', ' ')) AS cause, initcap(replace(k.status::text, '_', ' ')) AS status, k.closed_at_day AS closed_on
    FROM (SELECT *, resolved_at::date AS closed_at_day FROM public.customer_complaints) k LEFT JOIN public.customers c ON c.id = k.customer_id LEFT JOIN public.parts p ON p.id = k.part_id LEFT JOIN public.parts f ON f.id = k.faulty_part_id;

CREATE OR REPLACE VIEW ask.containers WITH (security_invoker = true) AS
  SELECT container_number, initcap(replace(current_status::text, '_', ' ')) AS status, supplier_info AS supplier, shipped_date AS shipped_on, eta, arrived_date AS arrived_on, factory_arrival_date AS reached_factory_on FROM public.import_containers;

CREATE OR REPLACE VIEW ask.tasks WITH (security_invoker = true) AS
  SELECT title AS task, assignee_name AS person, due_date, CASE status WHEN 'CLOSED' THEN 'Closed' ELSE 'Open' END AS status, created_at::date AS given_on, closed_at::date AS closed_on FROM public.team_tasks;

CREATE OR REPLACE VIEW ask.files WITH (security_invoker = true) AS
  SELECT f.file_name, f.what AS kind, f.code AS belongs_to, f.title AS about, f.created_at::date AS uploaded_on, coalesce(f.state, 'In use') AS state, f.id AS file_id FROM public.erp_files f;

GRANT SELECT ON ALL TABLES IN SCHEMA ask TO authenticated, service_role;

-- Runs one question. It can only read, only as the signed-in person, and only with the functions listed here:
-- a function like set_config could otherwise be used to pretend to be somebody else.
CREATE OR REPLACE FUNCTION public.ask_erp(p_sql text) RETURNS json
LANGUAGE plpgsql STABLE SET search_path = ask, pg_catalog AS $$
DECLARE
  q text := btrim(regexp_replace(coalesce(p_sql, ''), '[;[:space:]]+$', ''));
  bare text; f text; r json;
  allowed constant text[] := ARRAY['count','sum','avg','min','max','round','ceil','floor','abs','coalesce','nullif','greatest','least','date_trunc','date_part','extract','to_char','make_date','age','upper','lower','initcap','btrim','trim','length','left','right','substring','replace','concat','concat_ws','split_part','string_agg','row_number','rank','dense_rank','lag','lead','generate_series','position','first_value','last_value','percentile_cont','mode','bool_or','bool_and','array_agg','array_to_string','cast',
    -- words that stand before a bracket but are not functions
    'in','and','or','not','as','on','over','filter','where','select','from','join','lateral','exists','any','all','values','by','then','when','else','case','between','with','using','interval','union','except','intersect','having','distinct','like','ilike','is','partition','order','group','limit','offset','within','numeric','decimal','varchar','char','date','materialized'];
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role() THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  IF length(q) > 4000 OR q !~* '^(select|with)\M' THEN RAISE EXCEPTION 'Only a question can be asked here' USING ERRCODE = '42501'; END IF;
  -- nothing that could hide something from the check below
  IF q ~ '[\\$;`]' OR q ~ '--|/\*|\*/' THEN RAISE EXCEPTION 'That sign cannot be used' USING ERRCODE = '42501'; END IF;
  bare := regexp_replace(q, '''([^'']|'''')*''', ' '' ', 'g');
  IF bare ~ '[^\x01-\x7f]' OR bare ~* '\mu&' OR (length(bare) - length(replace(bare, '"', ''))) % 2 = 1 THEN RAISE EXCEPTION 'That sign cannot be used' USING ERRCODE = '42501'; END IF;
  FOR f IN SELECT lower(m[1]) FROM regexp_matches(bare, '("[^"]*"|[A-Za-z_][A-Za-z0-9_]*)\s*\(', 'g') m LOOP
    -- a name given to a WITH part, "t(a, b) AS (", is not a function; those forms are not needed here
    IF NOT f = ANY (allowed) THEN RAISE EXCEPTION 'The function % is not allowed', f USING ERRCODE = '42501'; END IF;
  END LOOP;
  IF bare ~* '\m(pg_[a-z_]+|information_schema|current_setting|public|auth|storage|cron|extensions|vault|operator|into|dblink)\M' THEN RAISE EXCEPTION 'Only the ERP tables listed for questions can be read' USING ERRCODE = '42501'; END IF;
  PERFORM pg_catalog.set_config('transaction_read_only', 'on', true);
  EXECUTE format('SELECT json_build_object(''rows'', coalesce(json_agg(x.v), ''[]''::json)) FROM (SELECT row_to_json(t) AS v FROM (%s) t LIMIT 1001) x', q) INTO r;
  RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.ask_erp(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ask_erp(text) TO authenticated, service_role;
COMMENT ON FUNCTION public.ask_erp(text) IS 'Runs one SELECT on the views of schema ask, as the signed-in person. Only reads, only known functions, 1,000 rows at most.';

-- What the ERP knows by name, so that the page finds codes, vendors, customers and people in a question by itself.
CREATE OR REPLACE FUNCTION public.ask_names() RETURNS json
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT json_build_object(
    'codes', (SELECT coalesce(json_object_agg(p.part_code, btrim(p.name) ORDER BY p.part_code), '{}'::json) FROM public.parts p WHERE p.is_active AND p.source_type::text <> 'MODEL'),
    'vendors', (SELECT coalesce(json_agg(DISTINCT btrim(v.name)), '[]'::json) FROM public.vendors v WHERE v.is_active),
    'customers', (SELECT coalesce(json_agg(DISTINCT btrim(c.name)), '[]'::json) FROM public.customers c WHERE c.is_active),
    'products', (SELECT coalesce(json_agg(p.part_code ORDER BY p.part_code), '[]'::json) FROM public.parts p WHERE p.is_active AND p.source_type::text = 'FINISHED_GOOD'),
    'categories', (SELECT coalesce(json_agg(DISTINCT btrim(c.name)), '[]'::json) FROM public.part_categories c WHERE EXISTS (SELECT 1 FROM public.parts p WHERE p.category = c.prefix AND p.source_type::text = 'PURCHASED')),
    'people', (SELECT coalesce(json_agg(DISTINCT btrim(t.assignee_name)), '[]'::json) FROM public.team_tasks t WHERE t.assignee_name IS NOT NULL))
$$;
REVOKE ALL ON FUNCTION public.ask_names() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ask_names() TO authenticated, service_role;
COMMENT ON FUNCTION public.ask_names() IS 'Codes, vendors, customers and people for reading a question on the page Ask.';

-- Which questions were asked and whether the answer was right: with this the worked examples get better.
CREATE TABLE IF NOT EXISTS public.ask_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  question text NOT NULL CHECK (length(question) BETWEEN 1 AND 1000),
  sql text,
  how text NOT NULL CHECK (how IN ('DIRECT', 'AI', 'NONE')),
  rows_found integer,
  error text,
  took_ms integer,
  verdict text CHECK (verdict IN ('RIGHT', 'WRONG')),
  asked_by uuid NOT NULL DEFAULT auth.uid(),
  asked_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ask_log_when_idx ON public.ask_log (asked_at DESC);
COMMENT ON TABLE public.ask_log IS 'Questions asked on the page Ask: how each was answered (DIRECT = from a worked example, AI, NONE = not answered) and whether the person called it right. No answers are kept.';
ALTER TABLE public.ask_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ask_log FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON public.ask_log TO authenticated;
GRANT ALL ON public.ask_log TO service_role;
DROP POLICY IF EXISTS ask_log_read ON public.ask_log;
CREATE POLICY ask_log_read ON public.ask_log FOR SELECT TO authenticated USING (asked_by = auth.uid() OR public.is_admin());
DROP POLICY IF EXISTS ask_log_add ON public.ask_log;
CREATE POLICY ask_log_add ON public.ask_log FOR INSERT TO authenticated WITH CHECK (asked_by = auth.uid() AND public.has_role());
DROP POLICY IF EXISTS ask_log_verdict ON public.ask_log;
CREATE POLICY ask_log_verdict ON public.ask_log FOR UPDATE TO authenticated USING (asked_by = auth.uid()) WITH CHECK (asked_by = auth.uid());

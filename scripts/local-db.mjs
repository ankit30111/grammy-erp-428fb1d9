/**
 * The ERP's database on this computer, rebuilt from supabase/migrations, and a check of the purchase order
 * rules with real access rights (admin, manager, buyer, quality, store). It needs no server and never
 * touches the live database.
 *
 *   node scripts/local-db.mjs
 */
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { uuid_ossp } from "@electric-sql/pglite/contrib/uuid_ossp";
import { fuzzystrmatch } from "@electric-sql/pglite/contrib/fuzzystrmatch";

const MIGRATIONS = fileURLToPath(new URL("../supabase/migrations/", import.meta.url));
/** Everything before this one was replaced by it. */
const FIRST = "20260917132340";

/** What Supabase brings along (logins, files, night jobs), as far as the migrations use it. */
const SUPABASE = `
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS; CREATE ROLE supabase_auth_admin NOLOGIN; CREATE ROLE dashboard_user NOLOGIN; CREATE ROLE authenticator NOLOGIN; CREATE ROLE supabase_admin NOLOGIN; CREATE ROLE supabase_storage_admin NOLOGIN;
CREATE SCHEMA extensions; CREATE EXTENSION IF NOT EXISTS pgcrypto SCHEMA extensions; CREATE EXTENSION IF NOT EXISTS "uuid-ossp" SCHEMA extensions;
CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role; GRANT USAGE ON SCHEMA extensions, public TO anon, authenticated, service_role;
CREATE TABLE auth.users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text, encrypted_password text, raw_user_meta_data jsonb, raw_app_meta_data jsonb, email_confirmed_at timestamptz, last_sign_in_at timestamptz, banned_until timestamptz, instance_id uuid, aud text, role text, confirmation_token text, recovery_token text, email_change_token_new text, email_change text, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(), deleted_at timestamptz);
CREATE TABLE auth.identities (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, provider text, provider_id text, identity_data jsonb, last_sign_in_at timestamptz, created_at timestamptz, updated_at timestamptz);
CREATE TABLE auth.sessions (id uuid, user_id uuid);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.role', true), '') $$;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT jsonb_build_object('sub', current_setting('request.jwt.claim.sub', true)) $$;
CREATE FUNCTION auth.email() RETURNS text LANGUAGE sql STABLE AS $$ SELECT NULL::text $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth TO anon, authenticated, service_role;
CREATE SCHEMA storage; CREATE TABLE storage.buckets (id text PRIMARY KEY, name text, public boolean DEFAULT false, file_size_limit bigint, allowed_mime_types text[], owner uuid, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
CREATE TABLE storage.objects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text, name text, owner uuid, metadata jsonb, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now()); ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY; GRANT USAGE ON SCHEMA storage TO authenticated; GRANT ALL ON storage.objects TO authenticated;
CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$ SELECT string_to_array(name, '/') $$;
CREATE FUNCTION storage.filename(name text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT name $$; CREATE FUNCTION storage.extension(name text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT name $$;
CREATE SCHEMA cron; CREATE TABLE cron.job (jobid bigserial, schedule text, command text, jobname text); CREATE FUNCTION cron.schedule(a text, b text, c text) RETURNS bigint LANGUAGE sql AS $$ SELECT 1::bigint $$; CREATE FUNCTION cron.unschedule(a text) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE FUNCTION cron.unschedule(a bigint) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE PUBLICATION supabase_realtime;
CREATE FUNCTION public.auth_user_can_access_module(_module text) RETURNS boolean LANGUAGE plpgsql STABLE AS $$ BEGIN RETURN public.has_role(CASE WHEN _module <> 'core' THEN _module END); END $$;
CREATE POLICY storage_bucket_module_select ON storage.objects FOR SELECT TO authenticated USING (
  (bucket_id IN ('vendor-documents', 'customer-documents', 'product-documents', 'raw-material-documents') AND public.auth_user_can_access_module('core'))
  OR (bucket_id IN ('iqc-reports', 'capa-documents') AND public.auth_user_can_access_module('quality')) OR (bucket_id = 'npd-specifications' AND public.auth_user_can_access_module('rnd')));
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role; ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role; ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
`;
/** The HR tables are older than FIRST. */
const HR = `CREATE TYPE public.employee_status AS ENUM ('active','inactive','terminated','on_leave');
CREATE TABLE public.employees (aadhar_number text, address text, bank_account_number text, bank_name text, city text, created_at timestamptz DEFAULT now(), created_by uuid, date_of_birth date, department text, email text, emergency_contact_name text, emergency_contact_phone text, employee_code text, esic_number text, first_name text, hire_date date, id uuid PRIMARY KEY DEFAULT gen_random_uuid(), ifsc_code text, last_name text, pan_number text, phone_number text, pincode text, position text, salary numeric, state text, status public.employee_status NOT NULL DEFAULT 'active', updated_at timestamptz DEFAULT now());
CREATE TABLE public.skills (category text, created_at timestamptz DEFAULT now(), description text, id uuid PRIMARY KEY DEFAULT gen_random_uuid(), skill_name text);
CREATE TABLE public.training_programs (cost numeric, created_at timestamptz DEFAULT now(), description text, duration_hours numeric, end_date date, id uuid PRIMARY KEY DEFAULT gen_random_uuid(), max_participants numeric, program_name text, start_date date, trainer_name text);
CREATE TABLE public.employee_skills (acquired_date date, certification_expiry text, certified boolean, employee_id uuid, id uuid PRIMARY KEY DEFAULT gen_random_uuid(), skill_id uuid, skill_level text);
CREATE TABLE public.employee_training (completion_date date, employee_id uuid, enrollment_date date, feedback text, id uuid PRIMARY KEY DEFAULT gen_random_uuid(), score numeric, status text, training_program_id uuid);
CREATE TABLE public.attendance (break_hours numeric, check_in_time text, check_out_time text, created_at timestamptz DEFAULT now(), date date, employee_id uuid, id uuid PRIMARY KEY DEFAULT gen_random_uuid(), imported_from_machine boolean, overtime_hours numeric, status text);
CREATE TABLE public.payroll (allowances numeric, basic_salary numeric, deductions numeric, employee_id uuid, gross_salary numeric, id uuid PRIMARY KEY DEFAULT gen_random_uuid(), month numeric, net_salary numeric, overtime_amount numeric, overtime_hours numeric, present_days numeric, processed_date date, status text, total_working_days numeric, year numeric);
CREATE TABLE public.performance_reviews (action_plan text, areas_for_improvement text, communication_rating text, created_at timestamptz DEFAULT now(), employee_id uuid, feedback text, goals_achieved text, id uuid PRIMARY KEY DEFAULT gen_random_uuid(), next_review_date date, overall_rating text, punctuality_rating text, review_period_end date, review_period_start date, reviewer_id uuid, teamwork_rating text, technical_skills_rating text);`;

const db = new PGlite({ extensions: { pgcrypto, uuid_ossp, fuzzystrmatch } });
await db.exec(SUPABASE + HR + "SET search_path = public, extensions;");
for (const f of fs.readdirSync(MIGRATIONS).filter((x) => x.endsWith(".sql") && x >= FIRST).sort()) {
  const sql = fs.readFileSync(MIGRATIONS + f, "utf8").replace(/CREATE EXTENSION IF NOT EXISTS pg_cron[^;]*;/gi, "");
  // On the live database this value was added on its own, before the file was run.
  if (f.includes("container_stage_order")) await db.exec("ALTER TYPE public.container_status ADD VALUE IF NOT EXISTS 'PORTED_OUT' BEFORE 'AT_FACTORY'");
  try { await db.exec("BEGIN;\n" + sql + "\n;COMMIT;"); }
  catch (e) {
    await db.exec("ROLLBACK").catch(() => undefined);
    if (!/^No brand /.test(e.message)) { console.log(`${f}: ${e.message}`); process.exit(1); } // renames a brand that only the live database has
  }
  await db.exec("RESET ROLE; SET search_path = public, extensions");
}

let bad = 0; const ok = (c, t) => { console.log((c ? "ok   " : "FAIL ") + t); if (!c) bad++; };
const q = async (s, p) => (await db.query(s, p)).rows, one = async (s, p) => (await q(s, p))[0], val = async (s, p) => Object.values(await one(s, p) ?? {})[0];
const U = { sam: "00000000-0000-0000-0000-000000000001", mgr: "00000000-0000-0000-0000-000000000002", buyer: "00000000-0000-0000-0000-000000000003", qc: "00000000-0000-0000-0000-000000000004", store: "00000000-0000-0000-0000-000000000005" };
const as = async (who, fn) => { await db.exec(`SET ROLE authenticated; SELECT set_config('request.jwt.claim.sub','${U[who]}',false)`); try { return await fn(); } finally { await db.exec("RESET ROLE; SELECT set_config('request.jwt.claim.sub','',false)"); } };
const fails = async (who, fn) => { try { await as(who, fn); return ""; } catch (e) { try { await db.exec("ROLLBACK"); } catch {} return e.message; } };
await db.exec(`
INSERT INTO plants (id, code, name) VALUES ('10000000-0000-0000-0000-000000000001','GRM','Grammy');
INSERT INTO stock_locations (plant_id, code, name, location_type) SELECT p.id, x.c, x.c, x.t::stock_location_type FROM plants p, (VALUES ('MAIN','STORE'),('REJECT','REJECT'),('QUAR','QUARANTINE')) x(c,t) ON CONFLICT DO NOTHING;
`);
const PL = "10000000-0000-0000-0000-000000000001";
const deps = { Management: ["approvals", "management"], Purchase: ["purchase", "commerce"], Quality: ["quality"], Store: ["store"], Planning: ["planning", "commerce"] };
for (const [n, tabs] of Object.entries(deps)) { const id = await val("INSERT INTO departments (name) VALUES ($1) RETURNING id", [n]); for (const t of tabs) await db.query("INSERT INTO department_permissions (department_id, tab_name) VALUES ($1,$2)", [id, t]); }
const users = { sam: ["admin", "Management"], mgr: ["user", "Management"], buyer: ["user", "Purchase"], qc: ["user", "Quality"], store: ["user", "Store"] };
for (const [u, [role, dep]] of Object.entries(users)) {
  await db.query("INSERT INTO auth.users (id, email) VALUES ($1,$2)", [U[u], `${u}@t`]);
  await db.query("INSERT INTO user_accounts (id, username, email, full_name, role, default_plant_id) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO UPDATE SET role = excluded.role, full_name = excluded.full_name", [U[u], u, `${u}@t`, u, role, PL]);
  await db.query("INSERT INTO user_departments (user_id, department_id) SELECT $1, id FROM departments WHERE name = $2 ON CONFLICT DO NOTHING", [U[u], dep]);
  await db.query("INSERT INTO user_plants (user_id, plant_id) VALUES ($1,$2) ON CONFLICT DO NOTHING", [U[u], PL]);
}
await db.exec(`INSERT INTO brands (letter, name) VALUES ('PH','Philips') ON CONFLICT DO NOTHING`);
const V = {}, P = {};
for (const n of ["LEE PLASTICS", "OASIS"]) V[n] = await val("INSERT INTO vendors (vendor_code, name) VALUES ('', $1) RETURNING id", [n]);
for (const [c, n, cat] of [["P-334", "FRONT GRILL", "P"], ["Z-015", "SCREW", "Z"], ["E-121", "BT MODULE", "E"]]) P[c] = await val("INSERT INTO parts (part_code, name, category) VALUES ($1,$2,$3) RETURNING id", [c, n, cat]);
const FG = await val("INSERT INTO parts (part_code, name, category, source_type) VALUES ('B-068','BATTERY PACK','B','ASSEMBLED_STOCKED') RETURNING id");

// ── creating POs, one of them imported ──
const made = await as("buyer", () => val("SELECT plan_create_pos($1, $2::jsonb)", [PL, JSON.stringify([
  { vendor_id: V["LEE PLASTICS"], plan_id: null, delivery_date: "2027-01-05", notes: "", items: [{ part_id: P["P-334"], quantity: 500, unit_price: 3.35 }, { part_id: P["Z-015"], quantity: 2000, unit_price: 0 }] },
  { vendor_id: V.OASIS, plan_id: null, is_import: true, origin_country: "China", loading_date: "2027-01-10", currency: "usd", delivery_date: "2027-02-10", notes: "Urgent", items: [{ part_id: P["E-121"], quantity: 100, unit_price: 2 }, { part_id: P["P-334"], quantity: 0 }] },
  { vendor_id: V.OASIS, plan_id: null, delivery_date: "", items: [{ part_id: P["E-121"], quantity: 5 }] }])]));
ok(made.length === 3, "three POs made " + JSON.stringify(made));
const pos = await q("SELECT * FROM purchase_orders ORDER BY po_number"), [a, b, c] = pos;
ok(b.is_import && b.currency === "USD" && b.origin_country === "China" && !!b.promised_loading_date && b.notes === "Urgent", "the import fields are kept");
ok(!a.is_import && a.currency === "INR" && a.origin_country === null && a.promised_loading_date === null, "a normal PO stays a normal PO");
ok(Number(a.total_amount) === 1675 && c.promised_delivery_date === null, "total added up, empty date stays empty");
ok((await val("SELECT count(*)::int FROM purchase_order_items WHERE purchase_order_id = $1", [b.id])) === 1, "a line with 0 is left out");
ok(/Only Purchase/.test(await fails("qc", () => q("SELECT plan_create_pos($1, '[{}]')", [PL]))), "Quality cannot create a PO");

// ── approving ──
ok(/Only Admin or Management/.test(await fails("buyer", () => q("SELECT approve_purchase_orders($1)", [[a.id]]))), "Purchase cannot approve");
ok((await as("mgr", () => val("SELECT approve_purchase_orders($1)", [[a.id, b.id]]))) === 2, "a manager who is not admin approves two at once");
const st = async (id) => val("SELECT status::text FROM purchase_orders WHERE id = $1", [id]);
ok(await st(a.id) === "APPROVED" && (await val("SELECT approved_by FROM purchase_orders WHERE id=$1", [a.id])) === U.mgr && (await val("SELECT count(*)::int FROM approval_workflows WHERE reference_id = ANY($1)", [[a.id, b.id]])) === 2, "status, person and record are written");
ok(/no longer waiting/.test(await fails("sam", () => q("SELECT approve_purchase_orders($1)", [[a.id, c.id]]))) && await st(c.id) === "PENDING_APPROVAL", "all or none: one already approved stops the group");

// ── changing ──
const lines = await q("SELECT * FROM purchase_order_items WHERE purchase_order_id = $1 ORDER BY quantity", [a.id]);
const chg = (who, id, vendor, date, note, l) => as(who, () => val("SELECT change_purchase_order($1,$2,$3,$4,$5::jsonb)", [id, vendor, date, note, JSON.stringify(l)]));
ok(await chg("buyer", a.id, a.vendor_id, "2027-01-05", "Call before delivery", []) === "APPROVED", "a note alone keeps the approval");
ok(await chg("buyer", a.id, a.vendor_id, "2027-01-05", "Call before delivery", [{ id: lines[0].id, quantity: 600, unit_price: 3.5 }]) === "PENDING_APPROVAL" && Number(await val("SELECT total_amount FROM purchase_orders WHERE id=$1", [a.id])) === 2100, "a new quantity goes back to approvals, the total follows");
ok((await val("SELECT approved_by FROM purchase_orders WHERE id=$1", [a.id])) === null, "the old approval is gone");
ok((await as("sam", () => val("SELECT approve_purchase_orders($1)", [[a.id]]))) === 1 && await st(a.id) === "APPROVED", "a PO that was sent back can be approved again");
ok(await chg("buyer", b.id, V["LEE PLASTICS"], "2027-02-10", "Urgent", []) === "PENDING_APPROVAL", "a new vendor goes back to approvals");
ok(/Only Purchase/.test(await fails("qc", () => q("SELECT change_purchase_order($1,$2,$3,$4)", [a.id, a.vendor_id, null, ""]))), "Quality cannot change a PO");
ok(/needs a quantity/.test(await fails("buyer", () => q("SELECT change_purchase_order($1,$2,$3,$4,$5::jsonb)", [a.id, V.OASIS, null, "x", JSON.stringify([{ id: lines[0].id, quantity: 0, unit_price: 1 }])]))) && (await val("SELECT vendor_id FROM purchase_orders WHERE id=$1", [a.id])) === a.vendor_id, "nothing is saved when one line is wrong");
ok(/not there any more/.test(await fails("buyer", () => q("SELECT change_purchase_order($1,$2,$3,$4,$5::jsonb)", [a.id, a.vendor_id, null, "", JSON.stringify([{ id: b.id, quantity: 1, unit_price: 1 }])]))), "a line of another PO is refused");

// ── rejecting ──
ok(/Write why/.test(await fails("mgr", () => q("SELECT reject_purchase_order($1,'  ')", [c.id]))), "a reason is needed");
ok(/Only Admin or Management/.test(await fails("buyer", () => q("SELECT reject_purchase_order($1,'no')", [c.id]))), "Purchase cannot reject");
await as("mgr", () => q("SELECT reject_purchase_order($1,'Price too high')", [c.id]));
ok(await st(c.id) === "CANCELLED" && (await as("buyer", () => val("SELECT rejection_reason FROM approval_workflows WHERE reference_id=$1 ORDER BY created_at DESC LIMIT 1", [c.id]))) === "Price too high", "rejected, and Purchase can read the reason");
ok(/no longer waiting/.test(await fails("mgr", () => q("SELECT reject_purchase_order($1,'again')", [c.id]))), "a second rejection is refused");
ok(/cancelled or not there/.test(await fails("buyer", () => q("SELECT change_purchase_order($1,$2,$3,$4)", [c.id, c.vendor_id, null, ""]))), "a rejected PO stays as it is");
await db.query("UPDATE purchase_order_items SET received_quantity = 10 WHERE purchase_order_id = $1", [b.id]);
ok(/already come in/.test(await fails("mgr", () => q("SELECT reject_purchase_order($1,'no')", [b.id]))), "a PO with material in the store cannot be rejected");

// ── a container moves its plan ──
const box = await val("INSERT INTO import_containers (container_number, planned_factory) VALUES ('TGHU 1','2027-01-20') RETURNING id");
const plan = await val("INSERT INTO production_plans (plant_id, part_id, quantity, needed_on, with_container, import_container_id, container_number) VALUES ($1,$2,700,'2027-01-20',true,$3,'TGHU 1') RETURNING id", [PL, FG, box]);
ok(/^G[AE]\/PL-\d{4}-01$/.test(await val("SELECT plan_number FROM production_plans WHERE id=$1", [plan])), "the first plan of a month is number 01, like GA/PL-2612-01");
const own = await val("INSERT INTO production_plans (plant_id, part_id, quantity, needed_on, with_container) VALUES ($1,$2,600,'2027-01-25',false) RETURNING id", [PL, FG]);
ok(/-02$/.test(await val("SELECT plan_number FROM production_plans WHERE id=$1", [own])), "the next one is 02");
const pl = (id) => one("SELECT container_number, needed_on::text, received_on::text FROM production_plans WHERE id=$1", [id]);
await db.query("UPDATE import_containers SET eta = '2027-01-28', container_number = 'TGHU 2' WHERE id=$1", [box]);
let x = await pl(plan); ok(x.needed_on === "2027-01-28" && x.container_number === "TGHU 2" && x.received_on === null, "new arrival and number reach the plan");
await db.query("UPDATE import_containers SET factory_arrival_date = '2027-01-30' WHERE id=$1", [box]);
x = await pl(plan); ok(x.needed_on === "2027-01-30" && x.received_on === "2027-01-30", "the day it arrives reaches the plan");
ok((await pl(own)).needed_on === "2027-01-25", "a plan without a container is not touched");
await db.query("UPDATE production_plans SET status='CLOSED' WHERE id=$1", [plan]); await db.query("UPDATE import_containers SET factory_arrival_date = '2027-02-01' WHERE id=$1", [box]);
ok((await pl(plan)).received_on === "2027-01-30", "a closed plan stays as it was");

// ── the waiting list ──
await db.query("INSERT INTO stock_to_confirm (plant_id, part_id, quantity, known) VALUES ($1,$2,300,true)", [PL, P["Z-015"]]);
const mine = async (who) => as(who, () => q("SELECT * FROM my_tasks()"));
const sam = await mine("sam");
ok(sam.some((t) => t.key === "stock-confirm" && t.link.includes("stock-reconciliation&show=old")) && sam.some((t) => t.key === "ap-po" && t.waiting === 1), "links lead to the exact tab");
ok((await mine("qc")).every((t) => !["ap-po", "stock-confirm", "plan-order"].includes(t.key)), "Quality does not see other departments' work");
ok(/Count Z-015 first, under Stock Reconciliation/.test(await fails("store", () => q("SELECT stock_entry($1,$2,'CONSUMED',5)", [PL, P["Z-015"]]))), "a stock entry says where to count");

// ── customer POs from a file ──
const CU = await val("INSERT INTO customers (customer_code, name) VALUES ('C-9','UNIT TWO') RETURNING id"), cpo = (id, n, extra = "") => `SELECT customer_po_save(${id ? `'${id}'` : "NULL"},'${CU}','${n}','2026-12-01','','[{"part_id":"${FG}","quantity":750,"due_on":"2027-01-20","customer_item":"E-156 · PCB Amplifier"}]'${extra})`;
const c1 = await as("sam", () => val(cpo(null, "GE/59", ",'a.pdf','27AABCZ1234F1Z5'")));
ok((await val("SELECT file_path || sender_gstin FROM customer_pos WHERE id=$1", [c1])) === "a.pdf27AABCZ1234F1Z5" && (await val("SELECT customer_item FROM customer_po_lines WHERE customer_po_id=$1", [c1])) === "E-156 · PCB Amplifier", "a PO keeps its file, the sender and the customer's wording");
await as("sam", () => q(cpo(c1, "GE/59"))); ok((await val("SELECT file_path FROM customer_pos WHERE id=$1", [c1])) === "a.pdf", "a change without a file keeps the file");
ok(/already logged/.test(await fails("sam", () => q(cpo(null, "ge/59")))), "the same PO twice is refused");
ok(/Only Planning or Sales/.test(await fails("store", () => q(cpo(null, "GE/60")))), "the store cannot log a customer PO");
// ── a customer PO linked to a plan; the plan closed at what was made ──
const lp = await val("INSERT INTO production_plans (plant_id, part_id, quantity, needed_on, with_container) VALUES ($1,$2,700,'2027-01-28',false) RETURNING id", [PL, FG]), lp2 = await val("INSERT INTO production_plans (plant_id, part_id, quantity, needed_on, with_container) VALUES ($1,$2,300,'2027-02-28',false) RETURNING id", [PL, FG]);
const lk = (n = "NULL", p = lp) => q(`SELECT customer_po_plan_set($1,$2,$3,${n})`, [c1, FG, p]), lkq = () => q("SELECT quantity::int AS n FROM customer_po_plans WHERE customer_po_id=$1 ORDER BY 1", [c1]).then((r) => r.map((x) => x.n).join());
ok(/Only Planning, Sales or Purchase/.test(await fails("store", () => lk())), "the store cannot link a customer PO to a plan");
await as("sam", () => lk(500)); await as("sam", () => lk("NULL", lp2)); ok((await lkq()) === "250,500", "one PO over two plans: the second takes what is left");
ok(/only a PO for that product/.test(await fails("sam", () => q("SELECT customer_po_plan_set($1,$2,$3)", [c1, P["Z-015"], lp]))), "only a product of the PO can be linked");
await db.exec("SET session_replication_role = replica"); const SA9 = await val("INSERT INTO parts (part_code, name, category, source_type, is_ccl) VALUES ('EE-990','TEST BOARD','EE','ASSEMBLED_STOCKED',false) RETURNING id"); await db.exec("SET session_replication_role = origin");
const lp3 = await val("INSERT INTO production_plans (plant_id, part_id, quantity, needed_on, with_container) VALUES ($1,$2,100,'2027-03-01',false) RETURNING id", [PL, SA9]);
ok(lp3 && /only a PO for that product/.test(await fails("sam", () => lk("NULL", lp3))), "a PO links only to a plan of the same product"); ok(/Take it off the plan/.test(await fails("sam", () => q("UPDATE production_plans SET part_id=(SELECT part_id FROM production_plans WHERE id=$2) WHERE id=$1", [lp, lp3]))), "a plan with a PO keeps its product"); 
// a board without a parts list: planned for a customer's PO all the same, and the ERP says why nothing is short
const cb = await as("sam", () => val(`SELECT customer_po_save(NULL,'${CU}','GE/61','2026-12-01','','[{"part_id":"${SA9}","quantity":750,"due_on":"2027-01-20"}]')`));
await as("sam", () => q("SELECT customer_po_plan_set($1,$2,$3)", [cb, SA9, lp3])); ok((await val("SELECT quantity::int FROM customer_po_plans WHERE production_plan_id=$1", [lp3])) === 750, "a sub-assembly on a customer PO goes to its own plan");
const pl9 = (sql) => as("sam", () => val(sql, [lp3])), short9 = "SELECT count(*)::int FROM plan_lines() WHERE plan_id=$1";
ok((await pl9(short9)) === 0, "a plan works without a parts list"); ok(/no BOM yet/.test(await fails("sam", () => q("SELECT schedule_plan($1,10,'2027-03-01')", [lp3]))), "a voucher still waits for the parts list");
await db.exec("SET session_replication_role = replica"); await db.query("INSERT INTO bom (parent_part_id, child_part_id, quantity, is_active) VALUES ($1,$2,2,true)", [SA9, P["Z-015"]]); await db.exec("SET session_replication_role = origin");
ok((await val("SELECT need::int FROM plan_lines() WHERE plan_id=$1", [lp3]).catch(() => null) ?? await pl9("SELECT need::int FROM plan_lines() WHERE plan_id=$1")) === 200, "with the parts list its shortages are worked out at once");
await db.query("DELETE FROM customer_pos WHERE id=$1", [cb]); await db.query("DELETE FROM bom WHERE parent_part_id=$1", [SA9]);
await db.query("DELETE FROM production_plans WHERE id=$1", [lp3]); await db.exec("SET session_replication_role = replica"); await db.query("DELETE FROM parts WHERE id=$1", [SA9]); await db.exec("SET session_replication_role = origin");
await as("sam", () => lk(0, lp2)); await as("sam", () => lk(750)); ok((await lkq()) === "750", "a link can be changed and taken away");
await as("sam", () => q(cpo(c1, "GE/59"))); ok((await lkq()) === "750", "changing the PO keeps its plan");
ok(/linked to this plan/.test(await fails("sam", () => q("SELECT plan_close($1,650,ARRAY[$2]::uuid[])", [lp2, c1]))), "a plan closes only its own POs");
ok(/Only Planning or Purchase/.test(await fails("store", () => q("SELECT plan_close($1,650)", [lp]))), "the store cannot close a plan");
await as("sam", () => q("SELECT plan_close($1,650,ARRAY[$2]::uuid[])", [lp, c1]));
const shut = await one("SELECT p.status AS a, p.quantity::int AS b, p.closed_quantity::int AS c, o.status AS d FROM production_plans p, customer_pos o WHERE p.id=$1 AND o.id=$2", [lp, c1]);
ok(shut.a === "CLOSED" && shut.b === 700 && shut.c === 650 && shut.d === "CLOSED", "a plan of 700 closes at 650, and its PO with it"); ok(/is closed/.test(await fails("sam", () => lk(700))), "a closed plan keeps its POs as they were");
await as("sam", () => q("SELECT plan_reopen($1)", [lp])); ok((await val("SELECT status FROM customer_pos WHERE id=$1", [c1])) === "OPEN" && (await val("SELECT closed_quantity FROM production_plans WHERE id=$1", [lp])) === null, "opening the plan again opens the PO too");
await as("sam", () => q("SELECT plan_close($1,750)", [lp])); ok((await val("SELECT status FROM customer_pos WHERE id=$1", [c1])) === "OPEN", "a PO that is not ticked stays open"); await as("sam", () => q("SELECT plan_close($1,0)", [lp2]));
ok((await val("SELECT customer_pos FROM ask.plans WHERE plan_number=(SELECT plan_number FROM production_plans WHERE id=$1)", [lp])) === "GE/59", "a question about a plan shows its customer PO");
await db.query("INSERT INTO storage.objects (bucket_id, name) VALUES ('customer-pos','a.pdf'), ('customer-pos','left.pdf')");
ok((await as("store", () => val("SELECT count(*)::int FROM storage.objects WHERE bucket_id='customer-pos'"))) === 0 && (await as("sam", () => val("SELECT count(*)::int FROM storage.objects WHERE bucket_id='customer-pos'"))) === 2, "only Planning and Sales see the files, which show prices");
await as("sam", () => q("DELETE FROM storage.objects WHERE bucket_id='customer-pos'")); ok((await val("SELECT string_agg(name,',') FROM storage.objects WHERE bucket_id='customer-pos'")) === "a.pdf", "the file of a logged PO cannot be removed");

// ── software, its IC and the PC tools ──
await db.exec("SET session_replication_role = replica"); // made-up codes, not in the registry
const MODEL = await val("INSERT INTO parts (part_code, name, category, source_type, is_ccl) VALUES ('JA-900','TEST SPEAKER','JA','MODEL',false) RETURNING id");
const code = await val("INSERT INTO parts (part_code, name, category, source_type, model_id, brand, is_ccl) VALUES ('JA-900-PH','TEST SPEAKER PH','JA','FINISHED_GOOD',$1,'PH',false) RETURNING id", [MODEL]);
await db.exec("SET session_replication_role = origin");
const fam = async (n) => val("SELECT id FROM chipsets WHERE name=$1", [n]), MVS = await fam("MV Silicon"), AB = await fam("AB"), tool = async (n) => val("SELECT id FROM chipset_tools WHERE tool_name=$1", [n]);
ok(MVS && AB && (await tool("MV Assistant")) && (await tool("Downloader")), "MV Assistant and Downloader are there with their chipsets");
const ic = (n, c) => as("sam", () => val("INSERT INTO ics (ic_number, category, chipset_id) VALUES ($1,'MCU',$2) RETURNING id", [n, c])), rel = (v, i) => as("sam", () => val("INSERT INTO software_releases (kind, part_id, model_id, version, file_path, file_name, ic_id) VALUES ('BRAND',$1,$2,$3,$4,'a.zip',$5) RETURNING id", [code, MODEL, v, `f${v}-${i ?? ""}`, i]));
const live = async (id) => as("sam", async () => { for (const s of ["RD_CHECKED", "APPROVED"]) await q("UPDATE software_releases SET status=$2 WHERE id=$1", [id, s]); }), inProd = () => as("store", () => q("SELECT version, ic_id, file_path FROM software_in_production WHERE part_id=$1 ORDER BY version", [code]));
const before = await rel("1.0", null); await live(before); ok((await one("SELECT ic_id FROM software_releases WHERE id=$1", [before])).ic_id === null, "without an IC on the product, software goes in as before");
const mv = await ic("BP-1", MVS), ab = await ic("AB-1", AB), plain0 = await ic("X-1", null);
ok(/family/.test(await fails("sam", () => q("SELECT software_set_ic($1,$2)", [MODEL, plain0]))), "an IC without a family takes no software");
ok(/R&D/.test(await fails("store", () => q("SELECT software_set_ic($1,$2)", [MODEL, mv]))), "the store cannot choose the IC");
ok((await as("sam", () => val("SELECT software_set_ic($1,$2)", [MODEL, mv]))) === 1 && (await inProd())[0].ic_id === mv, "one click links the software to its IC and puts the IC on the product");
const second = await rel("1.1", null); ok((await one("SELECT ic_id FROM software_releases WHERE id=$1", [second])).ic_id === mv, "with one such IC, new software is for it");
const line = async (i) => as("sam", () => val("INSERT INTO model_ics (model_id, ic_id) VALUES ($1,$2) ON CONFLICT (model_id, ic_id) DO UPDATE SET quantity=1 RETURNING id", [MODEL, i])), mvLine = await line(mv), abLine = await line(ab);
ok(/Choose the IC/.test(await fails("sam", () => rel("1.2", null))), "with two, the IC must be chosen");
ok(/Add this IC/.test(await fails("sam", () => rel("1.2", plain0))), "software for an IC that is not on the product is refused");
const other = await rel("1.0", ab); await live(other); await live(second);
const now2 = await inProd(); ok(now2.length === 2 && now2.some((r) => r.ic_id === ab && r.version === "1.0") && now2.some((r) => r.ic_id === mv && r.version === "1.1"), "each IC has its own version in production");
await as("sam", () => q("SELECT software_release_reactivate($1,'x')", [before])); const back = await inProd(); ok(back.length === 2 && back.every((r) => r.version === "1.0"), "putting one back leaves the other IC alone");
ok((await val("SELECT software_file_in_production('f1.0-')")) === true && (await val("SELECT software_file_in_production('f1.1-')")) === false, "everyone downloads the version in production, not an older one");
const pick = (l, t) => q("INSERT INTO model_ic_tools VALUES ($1,$2)", [l, t]), T_AB = await tool("Downloader"), T_MV = await tool("MV Assistant");
ok(/another chipset/.test(await fails("sam", () => pick(mvLine, T_AB))), "an AB tool cannot be chosen for an MV Silicon IC");
await as("sam", () => pick(mvLine, T_MV)); await as("sam", () => q("UPDATE ics SET chipset_id=$2 WHERE id=$1", [mv, AB])); ok((await val("SELECT count(*)::int FROM model_ic_tools")) === 0, "an IC moved to another family loses the old tools");
ok(/row-level security/.test(await fails("store", () => q("INSERT INTO chipset_tools (chipset_id, tool_name) VALUES ($1,'x')", [AB]))) && (await as("store", () => val("SELECT count(*)::int FROM chipset_tools"))) === 2, "the store reads the tools, only R&D and Management add them");
await db.query("INSERT INTO storage.objects (bucket_id, name) VALUES ('software-tools','t.exe')"); ok((await as("store", () => val("SELECT count(*)::int FROM storage.objects WHERE bucket_id='software-tools'"))) === 1 && /row-level security/.test(await fails("store", () => q("INSERT INTO storage.objects (bucket_id, name) VALUES ('software-tools','v.exe')"))), "everyone downloads a tool, only R&D and Management upload one");

// ── search ──
const find = (who, t) => as(who, () => q("SELECT * FROM search_everything($1)", [t]));
ok((await find("buyer", "z015")).some((r) => r.code === "Z-015") && (await find("buyer", "lee")).some((r) => r.kind === "vendor") && (await find("buyer", a.po_number)).some((r) => r.kind === "po"), "search finds parts, vendors and POs");
ok((await find("buyer", "%")).length === 0 && (await find("buyer", "a")).length === 0, "search ignores single signs");
// ── critical components and source ──
const mk = (cat, code, name, more = "") => val(`INSERT INTO parts (part_code, name, category${more ? ", is_ccl" : ""}) VALUES ($1,$2,$3${more}) RETURNING id`, [code, name, cat]), ccl = (id) => val("SELECT is_ccl FROM parts WHERE id = $1", [id]);
const pcb = await mk("E", "E-900", "PCB AMPLIFIER 900"), pcbNo = await mk("E", "E-901", "PCB HOLDER", ", false"), scr = await mk("Z", "Z-900", "SCREW 3X8");
ok(await ccl(pcb) && !(await ccl(pcbNo)) && !(await ccl(scr)), "a new PCB starts as CCL unless told otherwise, a screw does not");
ok(await ccl(P["E-121"]), "a new part made by an older form is marked by its category");
ok((await as("mgr", () => val("SELECT parts_set_ccl($1, true)", [[scr, pcb]]))) === 1 && await ccl(scr), "Management marks many at once; what is marked already is not counted");
ok(/Only Management or R&D/.test(await fails("buyer", () => q("SELECT parts_set_ccl($1, false)", [[scr]]))) && await ccl(scr), "Purchase cannot change the mark");
await db.exec("SET session_replication_role = replica"); const copy = await val("INSERT INTO parts (part_code, name, category, brand, branded_from, is_ccl) VALUES ('Z-900-PH','SCREW 3X8 PH','Z','PH',$1,false) RETURNING id", [scr]); await db.exec("SET session_replication_role = origin");
await as("mgr", () => q("SELECT parts_set_supply($1,'IMPORTED')", [[copy]])); await as("mgr", () => q("SELECT parts_set_ccl($1,false)", [[copy]]));
const both = await q("SELECT is_ccl, sourcing_type FROM parts WHERE id = ANY($1)", [[scr, copy]]); ok(both.every((x) => !x.is_ccl && x.sourcing_type === "IMPORTED"), "a brand version and its base part always carry the same marks");
await as("mgr", () => q("SELECT parts_set_supply($1,'LOCAL')", [[pcb]])); const marks = await as("store", () => val("SELECT part_marks()")); ok(marks["E-900"] === "cl" && marks["Z-900"] === "i" && marks["Z-900-PH"] === "i" && marks["E-901"] === undefined, "everybody sees the marks: " + JSON.stringify([marks["E-900"], marks["Z-900"]]));
await as("mgr", () => q("SELECT parts_set_supply($1,'NONE')", [[scr]])); ok((await val("SELECT sourcing_type FROM parts WHERE id = $1", [scr])) === null, "the source can be taken off again");
await q("UPDATE parts SET replaced_by = $1 WHERE id = $2", [pcbNo, pcb]); ok(await ccl(pcbNo), "the part that replaces a critical one is critical");
ok(/Choose India or China/.test(await fails("mgr", () => q("SELECT parts_set_supply($1,'JAPAN')", [[scr]]))), "only India or China");

// ── new parts by the rule, work instructions ──
await db.query("INSERT INTO part_categories (prefix, name, tier, ccl_words) VALUES ('SA','Sub-assembly','SUB_ASSEMBLED','{ADAPTER,ADAPTOR,POWER SUPPLY}') ON CONFLICT (prefix) DO NOTHING");
const [cw, cc, ad, bx] = [await mk("C", "C-900", "WIRE SET 4 PIN"), await mk("C", "C-901", "CONNECTOR 4 PIN"), await mk("SA", "SA-900", "ADAPTER 12V 2A"), await mk("SA", "SA-901", "GIFT BOX")];
ok((await ccl(cw)) && !(await ccl(cc)) && (await ccl(ad)) && !(await ccl(bx)), "a wire under Connector and an adapter start as CCL, a connector and a box do not");
ok((await val("SELECT sourcing_type FROM parts WHERE id = $1", [cc])) === null, "a new part has no country until somebody chooses it");
const wi = (role, part, name, at = "now()") => as(role, () => val(`INSERT INTO part_work_files (part_id, kind, file_name, file_size, sha256, paths, created_at) VALUES ($1,'WORK_INSTRUCTION',$2,120000000,'x',$3,${at}) RETURNING id`, [part, name, [`${part}/1_a.000`, `${part}/1_a.001`]]));
await db.query("INSERT INTO storage.objects (bucket_id, name, metadata) VALUES ('work-files','x/1_a.000','{\"size\": 47185920}')");
await wi("mgr", code, "WI JA-900-PH v1.pdf", "now() - interval '2 days'"); await wi("mgr", MODEL, "WI JA-900 all brands.pptx");
const work = await as("store", () => q("SELECT file_name, what, folder, code, state, paths, size FROM erp_files WHERE bucket = 'work-files' ORDER BY created_at"));
ok(work.length === 2 && work[0].state === "Older copy" && work[1].state === null && work[1].what === "Work instruction" && work[0].paths.length === 2, "work instructions are on the Files page once each, the newer one for all brands is in use: " + JSON.stringify(work.map((f) => [f.code, f.state])));
ok((await as("store", () => q("SELECT * FROM search_files('work instruction JA-900')"))).length === 2, "the search box finds them");
ok(/row-level security/.test(await fails("buyer", () => q("INSERT INTO part_work_files (part_id, kind, file_name, file_size, sha256, paths) VALUES ($1,'WORKFLOW_CHART','a.pdf',1,'x','{a}')", [code]))) && /row-level security/.test(await fails("buyer", () => q("INSERT INTO storage.objects (bucket_id, name) VALUES ('work-files','b.pdf')"))), "Purchase can read them, not upload");
const room = await as("store", () => val("SELECT storage_space()")); ok(Number(room.used) >= 47185920 && Number(room.limit) === 1073741824, "the room left in the storage is known: " + JSON.stringify(room));

// ── forgiving search ──
const JA = {}; await db.exec("SET session_replication_role = replica"); // the category rule wants a brand and a model for J codes
for (const [c, n] of [["JA-006", "SWISS MILITARY J6"], ["JS-006", "SOUNDBAR 80W"], ["JA-016", "TOWER 60W"], ["JA-060", "TOWER 100W"]]) JA[c] = await val("INSERT INTO parts (part_code, name, category, source_type, is_ccl) VALUES ($1,$2,'B','ASSEMBLED_STOCKED',false) RETURNING id", [c, n]);
await db.exec("SET session_replication_role = origin");
await db.query("INSERT INTO vendors (vendor_code, name) VALUES ('', 'RECEIVER WORKS'), ('', 'PHILIPS LIGHTING'), ('', 'KIRAN AMPLIFIERS')");
const codes = async (t) => (await find("buyer", t)).map((r) => r.code ?? r.title), names = async (t) => (await find("buyer", t)).map((r) => r.title);
const j6 = await codes("J6"); ok(j6.includes("JA-006") && j6.includes("JS-006") && !j6.includes("JA-016") && !j6.includes("JA-060"), "J6 finds JA-006 and JS-006, not JA-016 or JA-060");
ok((await codes("ja06")).includes("JA-006") && (await codes("ja 6"))[0] === "JA-006" && (await codes("aj6")).includes("JA-006"), "JA06, JA 6 and AJ6 find JA-006");
for (const [t, w] of [["reciever", "RECEIVER WORKS"], ["reciv", "RECEIVER WORKS"], ["filips", "PHILIPS LIGHTING"], ["phillps", "PHILIPS LIGHTING"], ["amplifer", "KIRAN AMPLIFIERS"], ["battrey", "BATTERY PACK"], ["phlips", "PHILIPS LIGHTING"], ["frnt gril", "FRONT GRILL"]]) ok((await names(t)).includes(w), `"${t}" finds ${w}`);
ok((await find("buyer", "reciever")).every((r) => r.place >= 500) && (await find("buyer", "receiver")).some((r) => r.place < 500), "close matches are marked as close");
ok((await find("buyer", "xqzwvv")).length === 0, "nonsense finds nothing");

// ── all files ──
await db.query("INSERT INTO storage.objects (bucket_id, name) SELECT DISTINCT 'software-releases', file_path FROM software_releases WHERE file_path IS NOT NULL");
await db.query("INSERT INTO storage.objects (bucket_id, name, metadata) VALUES ('raw-material-documents', $1, '{\"size\":\"2048\"}'), ('raw-material-documents', 'iqc_checklists/fe13e330-8475-4be8-b9d5-5da81ff66eaf_1750220566974_E-109.pdf', '{\"size\":\"10\"}'), ('vendor-documents', 'gst_1790235272847_LEE GST.pdf', '{\"size\":\"10\"}'), ('employee-photos', 'GA-001/e0928176-d064-4390-b5cd-c9d31a9ba8be_1792661895247.jpg', '{\"size\":\"10\"}')", [`images/${JA["JA-006"]}_1792926995683_17929269764802102390723105384298.jpg`]);
await db.query("UPDATE parts SET image_url = $1 WHERE id = $2", [`images/${JA["JA-006"]}_1792926995683_17929269764802102390723105384298.jpg`, JA["JA-006"]]);
await db.query("UPDATE vendors SET gst_certificate_url = 'gst_1790235272847_LEE GST.pdf' WHERE id = $1", [V["LEE PLASTICS"]]);
const listFiles = (who) => as(who, () => q("SELECT * FROM erp_files ORDER BY folder, file_name")), all = await listFiles("sam"), named = (n) => all.find((f) => f.file_name === n);
ok(named("JA-006 Photo.jpg")?.code === "JA-006" && !named("JA-006 Photo.jpg").state && Number(named("JA-006 Photo.jpg").size) === 2048, "a photo without a name is called after its part");
ok(named("E-109.pdf")?.state === "Not on any part" && named("E-109.pdf").rec_id === null, "an old checklist is listed, and not tied to today's part of that code");
ok(named("LEE GST.pdf")?.title === "LEE PLASTICS" && named("LEE GST.pdf").what === "GST certificate", "a vendor certificate shows its vendor");
ok(all.length === (await val("SELECT count(*)::int FROM storage.objects WHERE bucket_id NOT IN ('software-tools','work-files')")) + (await val("SELECT count(*)::int FROM chipset_tool_files")) + (await val("SELECT count(*)::int FROM part_work_files")), "every stored file is in the list once");
ok(all.some((f) => f.folder === "Employee photos") && !(await listFiles("store")).some((f) => f.folder === "Employee photos"), "photos of employees only for HR and Admin");
const soft = all.filter((f) => f.folder === "Software"), softStore = (await listFiles("store")).filter((f) => f.folder === "Software");
console.log("     software:", soft.map((f) => `${f.file_name} [${f.state}] ${f.title}`).join(" | ")); ok(soft.length > softStore.length && softStore.length > 0 && softStore.every((f) => f.state === "In production"), "the store sees only software in production");
const findFile = (who, t) => as(who, () => q("SELECT * FROM search_files($1)", [t]));
ok((await findFile("sam", "lee gst")).length === 1 && (await findFile("sam", "certificate")).length === 1 && (await findFile("sam", "certficate")).some((r) => r.place >= 500) && (await findFile("sam", "j6")).some((r) => r.title === "JA-006 Photo.jpg"), "the search box finds files by name, by kind, misspelt, and by the short code of the part");
ok((await findFile("store", "lee gst")).length === 0, "the search box does not show the store a vendor certificate");
ok(!(await listFiles("mgr")).some((f) => f.folder === "Vendor documents") && !(await listFiles("store")).some((f) => f.folder === "Vendor documents"), "vendor certificates only for administrators");
ok(await val("SELECT NOT has_table_privilege('anon','erp_files','SELECT')"), "nobody without a login can list files");

// ── deleting files ──
{
await q("INSERT INTO chipset_tool_files (tool_id, file_name, file_size, sha256, paths) SELECT id, 'Tool.exe', 10, 'x', '{t/1.000}' FROM chipset_tools LIMIT 1");
const del = (who, ids) => as(who, () => val("SELECT files_delete($1)", [ids])), putBack = (who, ids) => as(who, () => val("SELECT files_put_back($1)", [ids])), listed = async (who, id) => (await as(who, () => q("SELECT 1 FROM erp_files WHERE id = $1", [id]))).length === 1;
const photo = named("JA-006 Photo.jpg"), cert = named("LEE GST.pdf"), orphan = named("E-109.pdf"), prod = all.find((f) => f.folder === "Software" && f.state === "In production"), manual = all.find((f) => f.bucket === "work-files" && !f.state), tool = (await listFiles("sam")).find((f) => f.bucket === "software-tools");
ok(/Only an administrator/.test(await fails("mgr", () => q("SELECT files_delete($1)", [[photo.id]]))) && /Only an administrator/.test(await fails("store", () => q("SELECT files_put_back($1)", [[photo.id]]))), "only administrators can delete files");
const d1 = await del("sam", [photo.id, cert.id, orphan.id, prod.id, manual.id, tool.id]); ok(d1.deleted.length === 5 && d1.kept.length === 1 && d1.kept[0].id === prod.id && /kept/.test(d1.kept[0].why), "five are deleted, the software in production is kept");
ok((await val("SELECT image_url FROM parts WHERE id = $1", [JA["JA-006"]])) === null && (await val("SELECT gst_certificate_url FROM vendors WHERE id = $1", [V["LEE PLASTICS"]])) === null, "the photo is off the part and the certificate off the vendor");
ok(!(await listed("sam", photo.id)) && !(await listed("store", photo.id)) && !(await listed("store", manual.id)) && (await val("SELECT count(*)::int FROM part_work_files WHERE id = $1", [manual.id])) === 0 && !(await findFile("sam", "j6")).some((r) => r.title === "JA-006 Photo.jpg"), "deleted files are off the list and out of the search for everybody");
ok((await as("sam", () => q("SELECT * FROM file_bin"))).length === 5 && (await as("mgr", () => q("SELECT * FROM file_bin"))).length === 0 && (await val("SELECT count(*)::int FROM storage.objects WHERE id = $1", [photo.id])) === 1, "administrators see them under Deleted; the file itself is still there");
const removeStored = (who, name) => as(who, () => q("DELETE FROM storage.objects WHERE name = $1 RETURNING 1", [name])).catch(() => []);
ok((await removeStored("mgr", photo.paths[0])).length === 0 && (await removeStored("sam", "iqc_checklists/nothing.pdf")).length === 0, "a manager cannot remove the stored file");
const b1 = await putBack("sam", [photo.id, manual.id, tool.id]); ok(b1.back.length === 3 && !b1.beside.length && (await val("SELECT image_url FROM parts WHERE id = $1", [JA["JA-006"]])) === photo.paths[0] && (await listed("store", photo.id)) && (await listed("store", manual.id)) && (await listed("store", tool.id)), "put back: the photo is on the part again, the work instruction and the tool where they were");
await q("UPDATE vendors SET gst_certificate_url = 'gst_1790235272999_NEW.pdf' WHERE id = $1", [V["LEE PLASTICS"]]); const b2 = await putBack("sam", [cert.id]); ok(b2.beside[0] === "LEE GST.pdf" && (await val("SELECT gst_certificate_url FROM vendors WHERE id = $1", [V["LEE PLASTICS"]])) === "gst_1790235272999_NEW.pdf", "putting back never pushes a newer file away");
ok((await as("sam", () => val("SELECT files_forget($1)", [[orphan.id]]))) === 0, "the line stays as long as the file is in the store"); ok((await removeStored("sam", orphan.paths[0])).length === 1 && (await as("sam", () => val("SELECT files_forget($1)", [[orphan.id]]))) === 1 && (await val("SELECT count(*)::int FROM file_bin")) === 0, "deleted for good, the line goes too");
const spots = await q("SELECT c.table_name t, c.column_name c FROM information_schema.columns c JOIN information_schema.tables x USING (table_schema, table_name) WHERE c.table_schema = 'public' AND x.table_type = 'BASE TABLE' AND c.data_type = 'text' AND c.column_name ~ '(_url|_path)$' AND c.table_name NOT IN ('software_releases','training_module_files','file_bin')"), places = await q("SELECT t, c FROM file_places()"); const missing = spots.filter((x) => !places.some((y) => y.t === x.t && y.c === x.c)); ok(!missing.length, `file_places() knows every column with a file${missing.length ? ": add " + missing.map((x) => `${x.t}.${x.c}`).join(", ") : ""}`);
}

// ── wires ── (made-up wires)
{
  const con = Object.fromEntries((await q("SELECT name, id FROM wire_connectors")).map((c) => [c.name, c.id])), J = JSON.stringify;
  const w = { end1: con["2 Pin 201"], seq1: "1 2", colours1: ["Red", "Black"], length: 300, gauge: "7/38", od: 1.2, type: "Ribbon", branched: "false", end2: con["2 Pin 201"], seq2: "2 1", colours2: ["Black", "Red"] };
  const find = async (sp, id) => (await as("sam", () => q("SELECT * FROM wire_match($1,false)", [J(sp)]))).find((m) => m.part_id === id), a = await as("sam", () => val("SELECT wire_make($1)", [J(w)]));
  const same = await find(w, a.id), other = await find({ ...w, seq2: "1 2", colours2: ["Red", "Black"] }, a.id);
  ok(same.identical && other.blocked && !other.identical, "a wire is recognised, and 1 2 to 2 1 is not 1 2 to 1 2");
  ok(/same wire/.test(await fails("sam", () => q("SELECT wire_make($1)", [J(w)]))), "the same wire again needs a reason"); ok(/Only R&D/.test(await fails("store", () => q("SELECT wire_make($1)", [J({ ...w, length: 900 })]))), "the store cannot make a wire");
  const set = await val("INSERT INTO parts (part_code, name, category) VALUES ('C-977','TEST SET','C') RETURNING id"); await q("UPDATE parts SET approval_status = 'APPROVED' WHERE id = $1", [set]);
  await as("sam", () => q("SELECT wire_set_save($1,$2)", [set, J([{ usage: "Test", wire: a.id, quantity: 2 }])]));
  const long = await as("sam", () => val("SELECT wire_use($1,$2,true)", [a.id, J({ ...w, length: 320 })])); ok(+(await val("SELECT length_mm FROM wires WHERE part_id = $1", [a.id])) === 300, "a longer length waits for approval");
  await as("mgr", () => q("SELECT ecn_approve($1,NULL)", [long.ecn_id])); const now = (await q("SELECT length_mm, revision, drawing_pending FROM wires WHERE part_id = $1", [a.id]))[0];
  ok(+now.length_mm === 320 && now.revision === 2 && now.drawing_pending, "approved: same code, longer, next revision, drawing to update"); ok((await as("store", () => q("SELECT * FROM part_notices_for($1)", [[set]]))).length === 1, "its wire set shows the notice");
}

// ── completing a wire, and nothing entered twice ──
{
  const J = JSON.stringify, con = Object.fromEntries((await q("SELECT name, id FROM wire_connectors")).map((c) => [c.name, c.id])), a = (await q("SELECT part_id, length_mm FROM wires WHERE length_mm = 320 LIMIT 1"))[0];
  const save = (who, sp, why = null) => as(who, () => val("SELECT wire_save_details($1,$2,true,$3)", [a.part_id, J(sp), why]));
  const now = (await as("sam", () => q("SELECT * FROM wire_match($1,false)", [J({ end1: con["2 Pin 201"] })]))); ok(now.length > 0, "wires are recommended from the first detail that is known");
  ok(!!(await fails("rnd", () => q("SELECT wire_save_details($1,$2,true,NULL)", [a.part_id, J({ length: 400 })]))), "R&D cannot change a known length without approval"); ok(!!(await fails("store", () => q("SELECT wire_save_details($1,$2,true,NULL)", [a.part_id, J({ od: 1.3 })]))), "the store cannot change a wire");
  await save("sam", { length: 330 }, "Measured again on the sample"); const w = (await q("SELECT length_mm, revision FROM wires WHERE part_id = $1", [a.part_id]))[0]; ok(+w.length_mm === 330 && w.revision === 3, "a head corrects it with a reason, as the next revision");
  ok((await val("SELECT doc_key('GE/PO-2701-59') = doc_key('ge po 2701 59')")) === true, "one number, however it is written");
}

// ── today, and prices that went up ──
{
  const J = JSON.stringify, o = (await q("SELECT o.id, i.part_id, i.unit_price, o.currency, p.part_code FROM purchase_orders o JOIN purchase_order_items i ON i.purchase_order_id = o.id JOIN parts p ON p.id = i.part_id WHERE o.status IN ('APPROVED','PARTIALLY_RECEIVED','RECEIVED') AND i.unit_price > 0 ORDER BY o.po_date DESC, o.created_at DESC LIMIT 1"))[0];
  if (o) { const at = async (f) => as("sam", () => q("SELECT * FROM price_rises($1)", [J([{ part_id: o.part_id, price: +o.unit_price * f, currency: o.currency }])]));
    const up = await at(1.1), same = await at(1), down = await at(0.9); ok(up.length === 1 && +up[0].percent === 10 && !same.length && !down.length, "a price 10 % above the last order is said, the same or a lower one is not"); } else ok(false, "no priced order to compare with");
  const board = await as("sam", () => q("SELECT * FROM today_board()")); ok(board.every((b) => ["LATE", "SHORT", "COMING"].includes(b.kind) && b.link.startsWith("/")), `the day at a glance: ${board.length} lines`);
  for (const f of ["price_rises(jsonb,uuid)", "po_price_rises(uuid[])", "today_board()"]) ok(await val("SELECT NOT has_function_privilege('anon',$1,'EXECUTE')", ["public." + f]), `nobody without a login can call ${f.split("(")[0]}`);
}

// ── dispatch, ready stock, daily production: what is still to dispatch and to build ──
{
  const J = JSON.stringify, n = Number; await db.exec("SET session_replication_role = replica");
  const FGX = await val("INSERT INTO parts (part_code, name, category, source_type, is_ccl) VALUES ('JA-990-PH','TEST SPEAKER','JA','FINISHED_GOOD',false) RETURNING id"), BD = await val("INSERT INTO parts (part_code, name, category, source_type, is_ccl) VALUES ('E-991','TEST BOARD','E','ASSEMBLED_STOCKED',false) RETURNING id"), PT = await val("INSERT INTO parts (part_code, name, category, source_type, is_ccl) VALUES ('C-991','TEST PART','C','PURCHASED',false) RETURNING id"), cu = await val("INSERT INTO customers (customer_code, name) VALUES ('C-91','UNIT THREE') RETURNING id");
  for (const p of [FGX, BD]) await q("INSERT INTO bom (parent_part_id, child_part_id, quantity, is_active) VALUES ($1,$2,2,true)", [p, PT]); await db.exec("SET session_replication_role = origin");
  const po = (no, p, qty, due) => as("sam", () => val("SELECT customer_po_save(NULL,$1,$2,'2026-12-01','',$3)", [cu, no, J([{ part_id: p, quantity: qty, due_on: due }])]));
  const plan = (p, qty, on = "2027-01-28") => val("INSERT INTO production_plans (plant_id, part_id, quantity, needed_on, with_container) VALUES ($1,$2,$3,$4,false) RETURNING id", [PL, p, qty, on]);
  const send = (lines, more = "") => as("sam", () => val(`SELECT dispatch_save($1,$2,NULL,$3${more})`, [PL, cu, J(lines)])), cover = async (id) => { const r = (await as("sam", () => q("SELECT * FROM plan_cover($1) WHERE plan_id = $2", [PL, id])))[0]; return [r.sent, r.from_ready, r.to_build].map(n).join(); };
  const need = (id) => as("sam", () => val("SELECT coalesce(max(need), 0)::int FROM plan_lines($1) WHERE plan_id = $2 AND part_id = $3", [PL, id, PT])), prog = async (id) => { const r = (await as("sam", () => q("SELECT * FROM customer_po_progress($1) WHERE po_id = $2", [PL, id])))[0]; return [r.sent, r.left_to_send, r.ready, r.to_plan].map(n).join(); };
  const link = (o, p, pl) => as("sam", () => q("SELECT customer_po_plan_set($1,$2,$3)", [o, p, pl]));
  for (const [what, p] of [["a speaker", FGX], ["a board", BD]]) {
    const a = await po(`D-1${what}`, p, 750, "2027-01-20"), pl = await plan(p, 750); await link(a, p, pl); ok((await cover(pl)) === "0,0,750" && (await need(pl)) === 1500, `${what}: a plan of 750 needs parts for 750`);
    const d = await send([{ part_id: p, customer_po_id: a, quantity: 415, packing: "1 x 415" }]); ok(n(d.not_in_stock) === 415 && (await cover(pl)) === "415,0,335" && (await need(pl)) === 670 && (await prog(a)) === "415,335,0,0", `${what}: 415 dispatched before the ERP knew them: 335 left to dispatch, to build and to buy for`);
    ok(/same products and quantities/.test(await fails("sam", () => q("SELECT dispatch_save($1,$2,NULL,$3)", [PL, cu, J([{ part_id: p, customer_po_id: a, quantity: 415 }])]))) || /Only 335/.test(await fails("sam", () => q("SELECT dispatch_save($1,$2,NULL,$3)", [PL, cu, J([{ part_id: p, customer_po_id: a, quantity: 415 }])]))), `${what}: the same dispatch twice is stopped`);
    await as("sam", () => q("SELECT product_enter($1,$2,'COUNTED',100)", [PL, p])); ok((await cover(pl)) === "415,100,235" && (await prog(a)) === "415,335,100,0", `${what}: 100 ready are used first, 235 are left to build`);
    const e = await as("sam", () => val("SELECT product_enter($1,$2,'MADE',50)", [PL, p])); ok((await cover(pl)) === "415,150,185", `${what}: 50 made today`); ok(/entered for this day already/.test(await fails("sam", () => q("SELECT product_enter($1,$2,'MADE',50)", [PL, p]))), `${what}: the same production twice is asked`);
    const d2 = await send([{ part_id: p, customer_po_id: a, quantity: 120 }]); ok(n(d2.not_in_stock) === 0 && (await cover(pl)) === "535,30,185" && (await prog(a)) === "535,215,30,0", `${what}: dispatched from stock: what is left to build stays the same`);
    ok(/left in the store|dispatched or counted/.test(await fails("sam", () => q("SELECT product_entry_cancel($1)", [e.id]))), `${what}: production that is gone cannot be taken back`);
    await as("sam", () => q("SELECT dispatch_cancel($1)", [d2.id])); ok((await cover(pl)) === "415,150,185", `${what}: a cancelled dispatch puts the pieces back`); await as("sam", () => q("SELECT product_entry_cancel($1)", [e.id])); ok((await cover(pl)) === "415,100,235", `${what}: and the entry can be taken back`);
    // a second order, planned after a part of it was sent and with ready stock: only the rest is planned
    await as("sam", () => q("SELECT product_enter($1,$2,'COUNTED',435)", [PL, p])); const b = await po(`D-2${what}`, p, 500, "2027-02-20"); const w = (await prog(b)).split(",").map(n);
    const pb = await plan(p, w[3] || 1, "2027-02-10"); if (w[3]) { await link(b, p, pb); const after = await as("sam", () => q("SELECT sum(to_build)::int AS t FROM plan_cover($1) WHERE part_id = $2", [PL, p])); ok(after[0].t === 335 + 500 - 435, `${what}: 835 to dispatch, 435 ready, so 400 to build in both plans together (${after[0].t})`); }
  }
  await q("INSERT INTO stock_ledger (plant_id, part_id, location_id, qty_delta, balance_after, movement_type) SELECT $1,$2,id,30,30,'OPENING_STOCK' FROM stock_locations WHERE plant_id=$1 AND code='MAIN'", [PL, PT]);
  const u = await as("sam", () => val("SELECT product_enter($1,$2,'MADE',20,NULL,NULL,true)", [PL, BD])); ok(u.parts_used === 1 && u.missed.join() === "C-991" && n(await val("SELECT quantity FROM stock_balance WHERE part_id=$1 LIMIT 1", [PT])) === 0, "the parts are taken out of the store as far as they are there, and it says what was missing");
  ok(/Only Sales, Store or Planning/.test(await fails("qc", () => q("SELECT dispatch_save($1,$2,NULL,$3)", [PL, cu, J([{ part_id: BD, quantity: 1 }])]))), "quality cannot enter a dispatch"); ok((await as("sam", () => q("SELECT * FROM product_position($1)", [PL]))).length >= 2, "the list of products");
}

// ── the invoice of a dispatch as a file ──
{
  const J = JSON.stringify, cu = await val("SELECT id FROM customers WHERE customer_code = 'C-91'"), BD = await val("SELECT id FROM parts WHERE part_code = 'E-991'"), store = async (n) => val("INSERT INTO storage.objects (bucket_id, name) VALUES ('dispatch-invoices',$1) RETURNING id", [n]);
  const row = (id) => one("SELECT invoice_number, invoice_date::text AS day, vehicle_number, invoice_path FROM dispatch_orders WHERE id = $1", [id]), sql = ["20261229090000_dispatch_invoice_file.sql", "20261229100000_dispatch_delivery_note.sql"].map((f) => fs.readFileSync(MIGRATIONS + f, "utf8")).join("\n").replace("VIEW public.erp_files WITH", (await val("SELECT to_regclass('public.erp_files_stored') IS NULL")) ? "VIEW public.erp_files WITH" : "VIEW public.erp_files_stored WITH");
  await db.exec("BEGIN;\n" + sql + "\n;COMMIT;"); await db.exec("RESET ROLE; SET search_path = public, extensions");
  ok((await val("SELECT count(*)::int FROM pg_proc WHERE proname IN ('dispatch_save','dispatch_details') AND pronamespace = 'public'::regnamespace")) === 2, "run twice: still one version of each function, so nothing is ambiguous");
  // exactly what the website sends that is live now
  const old = await as("store", () => val("SELECT dispatch_save(p_plant => $1, p_customer => $2, p_date => '2026-12-02', p_lines => $3, p_invoice => 'GE/26-27/118', p_invoice_date => '2026-12-02', p_vehicle => 'hr 26 ab 1234', p_note => NULL, p_again => false)", [PL, cu, J([{ part_id: BD, quantity: 3 }])]));
  let r = await row(old.id); ok(r.invoice_number === "GE/26-27/118" && r.vehicle_number === "HR 26 AB 1234" && r.invoice_path === null, "a dispatch entered the way it was before");
  await store("one.pdf"); const d = await as("store", () => val("SELECT dispatch_save(p_plant => $1, p_customer => $2, p_date => '2026-12-03', p_lines => $3, p_file => 'one.pdf')", [PL, cu, J([{ part_id: BD, quantity: 4 }])])); ok((await row(d.id)).invoice_path === "one.pdf", "a new dispatch with its invoice");
  await as("store", () => q("SELECT dispatch_details(p_id => $1, p_invoice => 'ge 26 27 118', p_invoice_date => NULL, p_vehicle => '', p_note => '')", [d.id])); ok((await row(d.id)).invoice_path === "one.pdf", "changing the number the old way leaves the file where it is");
  const twin = (who, no, except) => as(who, () => q("SELECT dispatch_number FROM dispatch_invoice_twins($1,$2,$3)", [cu, no, except ?? null])); ok((await twin("store", "GE-26-27-118", d.id)).length === 1 && (await twin("store", "GE-26-27-118")).length === 2 && !(await twin("store", "")).length, "the same invoice number on another dispatch is found, however it is written");
  const files = (who) => as(who, () => q("SELECT * FROM erp_files WHERE bucket = 'dispatch-invoices' ORDER BY paths")); let [f] = await files("sam"); ok(f.file_name === "Invoice ge 26 27 118.pdf" && f.folder === "Invoices to customers" && f.rec_kind === "dispatch" && f.rec_id === d.id && f.state === null && f.title.startsWith("UNIT THREE"), "it is on the Files page with a name that says what it is: " + f.file_name);
  ok((await files("store")).length === 1 && (await files("buyer")).length === (await as("buyer", () => val("SELECT has_role('commerce')")) ? 1 : 0) && (await files("qc")).length === 0, "who works with dispatches sees it, quality does not");
  ok(/row-level security/.test(await fails("qc", () => q("INSERT INTO storage.objects (bucket_id, name) VALUES ('dispatch-invoices','qc.pdf')"))) && (await as("store", () => q("INSERT INTO storage.objects (bucket_id, name) VALUES ('dispatch-invoices','two.pdf') RETURNING 1"))).length === 1, "the store may add an invoice, quality may not");
  ok(/Only Sales, Store or Planning/.test(await fails("qc", () => q("SELECT dispatch_details($1,'','2026-12-03','','','two.pdf')", [d.id]))), "and quality cannot put one on a dispatch");
  await as("store", () => q("SELECT dispatch_details($1,'118',NULL,'','','two.pdf')", [d.id])); const both = await files("sam"); ok(both.length === 2 && both.find((x) => x.paths[0] === "one.pdf").state === "Not on any dispatch" && both.find((x) => x.paths[0] === "two.pdf").code === "118", "replaced: the new one is on the dispatch, the old one is kept");
  await as("store", () => q("DELETE FROM storage.objects WHERE bucket_id = 'dispatch-invoices' AND name = 'two.pdf'")); ok((await files("sam")).length === 2, "the file of a dispatch cannot be removed from the store");
  await as("store", () => q("SELECT dispatch_details($1,'118',NULL,'','','')", [d.id])); ok((await row(d.id)).invoice_path === null && (await row(d.id)).invoice_number === "118", "taken off, the number stays"); await as("store", () => q("SELECT dispatch_details($1,'118',NULL,'','','two.pdf')", [d.id])); ok((await row(d.id)).invoice_path === "two.pdf", "and undone");
  // one file for two dispatches, deleted and put back on the Files page
  await as("store", () => q("SELECT dispatch_details($1,'118',NULL,'','','two.pdf')", [old.id])); f = (await files("sam")).filter((x) => x.paths[0] === "two.pdf"); ok(f.length === 1, "one invoice on two dispatches is listed once");
  await as("sam", () => val("SELECT files_delete($1)", [[f[0].id]])); ok((await row(d.id)).invoice_path === null && (await row(old.id)).invoice_path === null && !(await files("sam")).some((x) => x.id === f[0].id), "deleted on the Files page, it is off both");
  await as("store", () => q("DELETE FROM storage.objects WHERE name = 'two.pdf'")); await as("sam", () => val("SELECT files_put_back($1)", [[f[0].id]])); ok((await row(d.id)).invoice_path === "two.pdf" && (await row(old.id)).invoice_path === "two.pdf", "put back, it is on both again");
  await store("left.pdf"); await as("store", () => q("DELETE FROM storage.objects WHERE name = 'left.pdf'")); ok((await val("SELECT count(*)::int FROM storage.objects WHERE name = 'left.pdf'")) === 0, "a file left over from a save that failed can go");
  // the delivery note it was entered from
  await q("INSERT INTO storage.objects (bucket_id, name) VALUES ('dispatch-notes','dn.pdf')"); const e = await as("store", () => val("SELECT dispatch_save(p_plant => $1, p_customer => $2, p_date => '2026-12-04', p_lines => $3, p_delivery_note => ' DN/12 ', p_note_file => 'dn.pdf')", [PL, cu, J([{ part_id: BD, quantity: 5 }])])), papers = () => one("SELECT delivery_note_number AS n, delivery_note_path AS p, invoice_path AS i FROM dispatch_orders WHERE id = $1", [e.id]);
  ok((await papers()).n === "DN/12" && (await papers()).p === "dn.pdf", "a dispatch keeps its delivery note"); await as("store", () => q("SELECT dispatch_details(p_id => $1, p_invoice => '7', p_invoice_date => NULL, p_vehicle => '', p_note => '')", [e.id])); ok((await papers()).n === "DN/12" && (await papers()).p === "dn.pdf", "and the website of today does not take it off");
  ok((await as("store", () => q("SELECT * FROM dispatch_note_twins($1,'dn 12')", [cu]))).length === 1, "the same delivery note entered again is found"); const slip = (await as("sam", () => q("SELECT * FROM erp_files WHERE bucket = 'dispatch-notes'")))[0]; ok(slip.file_name === "Delivery note DN-12.pdf" && slip.rec_id === e.id, "it is on the Files page: " + slip.file_name);
  await as("sam", () => val("SELECT files_delete($1)", [[slip.id]])); ok((await papers()).p === null, "deleted there, it is off the dispatch"); await as("sam", () => val("SELECT files_put_back($1)", [[slip.id]])); ok((await papers()).p === "dn.pdf", "and put back");
  ok(await val("SELECT NOT has_function_privilege('anon','public.dispatch_save(uuid,uuid,date,jsonb,text,date,text,text,boolean,text,text,text)','EXECUTE') AND NOT has_function_privilege('anon','public.dispatch_details(uuid,text,date,text,text,text,text,text)','EXECUTE') AND NOT has_function_privilege('anon','public.dispatch_invoice_twins(uuid,text,uuid)','EXECUTE')"), "nobody without a login can call them");
}

// ── shortages without a plan, and plans with only a month ──
{
  const PL = await val("SELECT id FROM plants ORDER BY code LIMIT 1"), part = (code, src) => val("INSERT INTO parts (part_code,name,category,source_type,approval_status,is_active,uom,is_ccl) VALUES ($1,$1,'O',$2,'APPROVED',true,'PCS',false) RETURNING id", [code, src]);
  await db.exec("SET session_replication_role = replica");
  const pack = await part("O-901", "ASSEMBLED_STOCKED"), cell = await part("O-902", "PURCHASED"), sold = await part("O-903", "PURCHASED"), bare = await part("O-904", "ASSEMBLED_STOCKED");
  await q("INSERT INTO bom (parent_part_id,child_part_id,quantity,is_active) VALUES ($1,$2,2,true)", [pack, cell]); await db.exec("SET session_replication_role = origin");
  const cu = await val("SELECT id FROM customers LIMIT 1"), po = async (n, rows) => { const id = await val("INSERT INTO customer_pos (customer_id,po_number,po_date) VALUES ($1,$2,'2026-12-01') RETURNING id", [cu, n]); for (const [p, n2, d] of rows) await q("INSERT INTO customer_po_lines (customer_po_id,part_id,quantity,due_on) VALUES ($1,$2,$3,$4)", [id, p, n2, d]); return id; };
  const a = await po("L/1", [[pack, 100, "2027-01-20"], [sold, 40, "2027-01-15"], [bare, 5, "2027-01-30"]]); await po("L/2", [[pack, 50, "2027-02-10"], [sold, 10, "2027-02-10"]]);
  const loose = (p) => as("sam", () => q("SELECT need::int AS need, to_order::int AS o, needed_on::text AS d FROM loose_lines($1) WHERE part_id = $2", [PL, p])), needs = () => as("sam", () => q("SELECT kind, quantity::int AS q, detail, has_list FROM loose_needs($1) WHERE part_id = ANY($2) ORDER BY label", [PL, [pack, sold, bare]]));
  const n = await needs(); ok(n.length === 3 && n[0].kind === "PO" && n[0].q === 150 && n[0].detail === "L/1, L/2" && n[1].kind === "BOUGHT" && n[1].q === 50 && n[2].has_list === false, "what is on customer POs and in no plan is listed, one line per product");
  let c = await loose(cell), b = await loose(sold); ok(c.length === 1 && c[0].need === 300 && c[0].o === 300 && c[0].d === "2027-01-13" && b[0].o === 50 && b[0].d === "2027-01-15", "its parts are short without a plan, and a bought part that is sold as it is");
  const before = await as("sam", () => val("SELECT count(*)::int FROM plan_lines($1) WHERE part_id = $2", [PL, cell])); ok(before === 0, "the shortages of the plans do not show them");
  const main = await val("SELECT id FROM stock_locations WHERE plant_id = $1 AND location_type = 'STORE' LIMIT 1", [PL]); await q("INSERT INTO stock_balance (plant_id,part_id,location_id,quantity) VALUES ($1,$2,$3,120)", [PL, cell, main]);
  const plan = await val("INSERT INTO production_plans (plant_id,part_id,quantity,needed_on,day_known) VALUES ($1,$2,100,'2027-03-01',false) RETURNING id", [PL, pack]); await as("sam", () => q("SELECT customer_po_plan_set($1,$2,$3,100)", [a, pack, plan]));
  c = await loose(cell); const inPlan = (await as("sam", () => q("SELECT need::int AS need, in_store::int AS s, to_order::int AS o FROM plan_lines($1) WHERE plan_id = $2 AND part_id = $3", [PL, plan, cell])))[0];
  ok(inPlan.need === 200 && inPlan.s === 120 && inPlan.o === 80 && c[0].need === 100 && c[0].o === 100, "a plan takes the stock first, the rest stays short without a plan");
  const nr = await val("SELECT plan_number FROM production_plans WHERE id = $1", [plan]); ok(/PL-2703-\d\d$/.test(nr), `the plan is numbered by its month: ${nr}`);
  const so = await val("INSERT INTO spare_orders (plant_id,customer_id,spare_order_number,status) VALUES ($1,$2,'SPX','PENDING') RETURNING id", [PL, cu]); await q("INSERT INTO spare_order_items (spare_order_id,part_id,quantity) VALUES ($1,$2,7)", [so, cell]);
  ok((await loose(cell)).reduce((t, x) => t + x.o, 0) === 107, "a spare order counts too"); await q("UPDATE spare_orders SET status = 'DISPATCHED' WHERE id = $1", [so]); ok((await loose(cell)).length === 1, "not any more once it is dispatched");
  ok((await as("buyer", () => q("SELECT * FROM my_tasks() WHERE key = 'loose-order'"))).length === 1, "Purchase is told about it"); ok(await val("SELECT NOT has_function_privilege('anon','loose_lines(uuid)','EXECUTE') AND NOT has_function_privilege('anon','need_lines(uuid,boolean)','EXECUTE')"), "nobody without a login can read it");
}

// ── receiving: more, less, over several POs ──
{
  const J = JSON.stringify, num = (v) => Number(v), stock = async (p, loc) => num(await val("SELECT coalesce(sum(b.quantity),0) FROM stock_balance b JOIN stock_locations l ON l.id = b.location_id WHERE b.part_id = $1 AND l.code = $2", [p, loc]));
  const vend = await val("INSERT INTO vendors (vendor_code, name) VALUES ('', 'RECEIVE TEST WORKS') RETURNING id"), other = await val("INSERT INTO vendors (vendor_code, name) VALUES ('', 'RECEIVE TEST OTHER') RETURNING id");
  await db.exec("SET session_replication_role = replica");
  const part = (c) => val("INSERT INTO parts (part_code,name,category,source_type,approval_status,is_active,uom,is_ccl) VALUES ($1,$1,'P','PURCHASED','APPROVED',true,'PCS',false) RETURNING id", [c]), A = await part("P-971"), B = await part("P-972");
  await db.exec("SET session_replication_role = origin");
  const po = async (lines, date, v = vend, ok2 = true, imp = false) => { const id = await as("buyer", async () => { const id = await val("INSERT INTO purchase_orders (vendor_id, plant_id, po_date, is_import, promised_delivery_date) VALUES ($1,$2,$3,$4,'2027-01-01') RETURNING id", [v, PL, date, imp]); for (const [p, n, price = 2] of lines) await q("INSERT INTO purchase_order_items (purchase_order_id, part_id, quantity, unit_price) VALUES ($1,$2,$3,$4)", [id, p, n, price]); return id; }); if (ok2) await as("mgr", () => q("SELECT approve_purchase_orders(ARRAY[$1]::uuid[])", [id])); return id; };
  const line = (o, p = A) => val("SELECT id FROM purchase_order_items WHERE purchase_order_id = $1 AND part_id = $2", [o, p]), split = (who, l) => as(who, () => q("SELECT * FROM grn_split($1)", [J(l)])), gets = (r) => r.map((x) => num(x.gets)).join();
  let nr = 0; const recv = async (who, o, l, x = {}) => { const shown = x.shown ?? (await split(who, l)); return as(who, () => val("SELECT grn_receive($1,$2,$3,$4,$5,$6,$7,$8,$9)", [x.id ?? crypto.randomUUID(), o, x.inv ?? `R/${++nr}`, "2026-12-26", J(l), J(shown), x.close ?? [], x.again ?? false, x.sure ?? false])); };
  const state = async (id) => { const i = await one("SELECT * FROM purchase_order_items WHERE id = $1", [id]); return [num(i.received_quantity), num(i.received_percent), num(i.over_quantity), num(i.over_percent)].join(); };
  // a user of Purchase who also has the store, as on the live ERP
  await q("INSERT INTO user_departments (user_id, department_id) SELECT $1, id FROM departments WHERE name = 'Store' ON CONFLICT DO NOTHING", [U.buyer]);

  // two POs: the one on the paper is not the older one
  const o1 = await po([[A, 7000]], "2026-12-10"), o2 = await po([[A, 5000, 2.5]], "2026-12-15"), l1 = await line(o1), l2 = await line(o2);
  await po([[A, 9000]], "2026-12-01", other); await po([[A, 9000]], "2026-12-02", vend, false); await po([[A, 9000]], "2026-12-03", vend, true, true);
  let s = await split("buyer", [{ item: l1, quantity: 10900 }]);
  ok(s.length === 2 && gets(s) === "7000,3900" && s[0].chosen && s[0].percent === 100 && num(s[0].still) === 0 && s[1].percent === 78 && num(s[1].still) === 1100 && s[1].other_price && !s[1].unsure, "10,900 on a PO of 7,000: that one is full, the next open PO of the vendor gets 3,900, 78 %. No other vendor, no import, none that waits for approval");
  ok(gets(await split("buyer", [{ item: l1, quantity: 10900, split: {} }])) === "10900,0" && gets(await split("buyer", [{ item: l1, quantity: 10900, split: { [l2]: 5000 } }])) === "5900,5000", "all on one PO, or a split of one's own");
  s = await split("buyer", [{ item: l2, quantity: 3000 }]); ok(gets(s) === "3000,0" && s[1].older && !s[0].older, "less than pending: nothing is moved, the older PO is told");
  ok(/Only Store/.test(await fails("qc", () => q("SELECT grn_receive(gen_random_uuid(),$1,'X1',NULL,$2,$3)", [o1, J([{ item: l1, quantity: 1 }]), J([{ po_item: l1, gets: 1 }])]))), "quality cannot receive");
  const id = await val("SELECT gen_random_uuid()"); let d = await recv("buyer", o1, [{ item: l1, quantity: 10900 }], { id, inv: "188" });
  ok(d.grn_numbers.length === 2 && (await state(l1)) === "7000,100,0,0" && (await state(l2)) === "3900,78,0,0" && (await stock(A, "QUAR")) === 10900, "saved in one go: a GRN for each PO, 10,900 in quarantine");
  const g = await q("SELECT g.*, (SELECT sum(received_quantity) FROM grn_items WHERE grn_id = g.id)::int AS q FROM grn g WHERE delivery_id = $1 ORDER BY grn_number", [id]);
  ok(g.length === 2 && g[0].purchase_order_id === o1 && g[1].purchase_order_id === o2 && g.every((x) => x.invoice_number === "188" && x.created_by === U.buyer) && g[0].q === 7000, "both carry the invoice, each its own PO");
  d = await recv("buyer", o1, [{ item: l1, quantity: 10900 }], { id, inv: "188", shown: [{ po_item: l1, gets: 7000 }, { po_item: l2, gets: 3900 }] }); ok(d.repeated && (await stock(A, "QUAR")) === 10900, "a second click makes nothing new");
  const twice = await fails("buyer", () => q("SELECT grn_receive($1,$2,'188',NULL,$3,$4)", [id, o1, J([{ item: l1, quantity: 5 }]), J([{ po_item: l1, gets: 5 }])])); ok(/saved already/.test(twice), "other figures for a delivery that is saved are refused, not lost");
  const more = await split("buyer", [{ item: l2, quantity: 100 }]); ok(/received already/.test(await fails("buyer", () => q("SELECT grn_receive(gen_random_uuid(),$1,'1-88',NULL,$2,$3)", [o2, J([{ item: l2, quantity: 100 }]), J(more)]))), "the same invoice again is asked, also on the other PO");
  ok((await as("buyer", () => q("SELECT * FROM invoice_twins($1,'188',$2)", [vend, o2]))).length === 2, "and both GRNs are found by the invoice");
  ok(/in the meantime/.test(await fails("buyer", () => q("SELECT grn_receive(gen_random_uuid(),$1,'189',NULL,$2,$3)", [o1, J([{ item: l1, quantity: 10900 }]), J([{ po_item: l1, gets: 7000 }, { po_item: l2, gets: 3900 }])]))), "two people at once: the second sees the new figures first");
  // change and delete one of the two
  const it = (x) => val("SELECT id FROM grn_items WHERE grn_id = $1", [x]), edit = async (x, n) => as("buyer", async () => q("SELECT grn_edit($1,NULL,$2)", [x.id, J([{ id: await it(x.id), purchase_order_item_id: null, part_id: A, received_quantity: n }])]));
  const ed = await as("buyer", () => q("SELECT * FROM grn_split($1,$2)", [J([{ item: l2, quantity: 6000, split: {} }]), g[1].id])); ok(num(ed[0].total_after) === 6000 && num(ed[0].over) === 1000 && ed[0].over_percent === 20, "changing a GRN: its own quantity does not count twice");
  await edit(g[1], 6000); ok((await state(l2)) === "6000,100,1000,20" && (await stock(A, "QUAR")) === 13000, "a GRN is changed to more than ordered: 1,000 over, 20 %"); await edit(g[1], 3900);
  await as("buyer", () => q("SELECT grn_delete($1)", [g[1].id])); ok((await state(l1)) === "7000,100,0,0" && (await state(l2)) === "0,0,0,0" && (await stock(A, "QUAR")) === 7000, "deleting one of the two gives its PO its rest back");
  // IQC and the count of the store go on as before
  await as("qc", () => q("UPDATE grn_items SET iqc_outcome='PARTIAL', iqc_accepted_quantity=6900, iqc_rejected_quantity=100 WHERE grn_id = $1", [g[0].id])); await as("store", () => q("UPDATE grn_items SET store_counted_quantity=6800, store_confirmed_at=now() WHERE grn_id = $1", [g[0].id])); await as("store", async () => q("SELECT resolve_store_variance($1,'SHORT_SUPPLY','100 less in the box')", [await it(g[0].id)]));
  ok((await state(l1)) === "6900,98,0,0", "100 short in the store: the PO waits for them again");
  // three POs, by date and then by number
  const o3 = await po([[A, 1000]], "2026-12-15"), o4 = await po([[A, 1000]], "2026-12-05"), l3 = await line(o3), l4 = await line(o4); s = await split("buyer", [{ item: l1, quantity: 7000 }]);
  ok(s.map((x) => x.po_item).join() === [l1, l4, l2, l3].join() && gets(s) === "100,1000,5000,900", "over three more POs: the oldest first, on the same day the smaller number"); d = await recv("buyer", o1, [{ item: l1, quantity: 7000 }]); ok(d.grn_numbers.length === 4 && (await state(l3)) === "900,90,0,0", "four GRNs in one go");
  // no other PO, and several lines at once
  const o5 = await po([[B, 7000], [A, 50]], "2026-12-20"), l5 = await line(o5, B), l6 = await line(o5); s = await split("buyer", [{ item: l5, quantity: 10900 }, { item: l6, quantity: 60 }]); ok(gets(s) === "10900,50,10" && num(s[0].over) === 3900 && s[0].over_percent === 56, "several lines at once, and without another PO the extra stays: 3,900 more, 56 %");
  await recv("buyer", o5, [{ item: l5, quantity: 10900 }, { item: l6, quantity: 60 }]); ok((await state(l5)) === "10900,100,3900,56", "received"); const p5 = (await as("store", () => q("SELECT * FROM po_received($1)", [[o5]])))[0]; ok(p5.percent === 100 && p5.over_lines === 1, "the PO is at 100 %, one line over");
  ok(num(await as("sam", () => val("SELECT coalesce(min(on_order),0) FROM plan_lines($1)", [PL]))) >= 0, "nothing on order is below zero");
  await as("buyer", () => q("SELECT change_purchase_order($1,$2,'2027-02-01','x',$3)", [o5, vend, J([{ id: l5, quantity: 7000, unit_price: 3 }])])); ok(/less than the 10900/.test(await fails("buyer", () => q("UPDATE purchase_order_items SET quantity = 6000 WHERE id = $1", [l5]))), "its price can still be changed, the order not below what came in");
  ok(/not approved/.test(await fails("buyer", () => q("SELECT grn_receive(gen_random_uuid(),$1,'190',NULL,$2,$3)", [o5, J([{ item: l5, quantity: 5 }]), J([{ po_item: l5, gets: 5 }])]))), "a PO that waits for approval receives nothing");
  // a typing mistake, and less than ordered
  const o6 = await po([[B, 7000]], "2026-12-21"), l7 = await line(o6, B); s = await split("store", [{ item: l7, quantity: 69000 }]); ok(s[0].unsure && /Far more than ordered/.test(await fails("store", () => q("SELECT grn_receive(gen_random_uuid(),$1,'191',NULL,$2,$3)", [o6, J([{ item: l7, quantity: 69000 }]), J(s)]))), "69,000 for 7,000 asks once more");
  s = await split("store", [{ item: l7, quantity: 6900 }]); ok(s[0].nearly && num(s[0].still) === 100 && !(await split("store", [{ item: l7, quantity: 5000 }]))[0].nearly, "100 of 7,000 missing: closing is suggested, 2,000 missing: not");
  ok(/Only Purchase/.test(await fails("store", () => q("SELECT grn_receive(gen_random_uuid(),$1,'192',NULL,$2,$3,$4)", [o6, J([{ item: l7, quantity: 6900 }]), J(s), [l7]]))) && num(await val("SELECT received_quantity FROM purchase_order_items WHERE id=$1", [l7])) === 0, "only Purchase closes, and then nothing is saved by half");
  await recv("buyer", o6, [{ item: l7, quantity: 6900 }], { close: [l7] }); ok(!!(await val("SELECT closed_at FROM purchase_order_items WHERE id=$1", [l7])), "received and closed in one go"); s = await split("store", [{ item: l7, quantity: 300 }]); ok(num(s[0].still) === 0 && num(s[0].over) === 200, "more on a closed line: possible too"); await recv("store", o6, [{ item: l7, quantity: 300 }]); ok((await state(l7)) === "7200,100,200,3", "and counted");
  // an import container
  const o7 = await po([[B, 500]], "2026-12-22", vend, true, true), l8 = await line(o7, B), c = await val("INSERT INTO import_containers (container_number) VALUES ('RCV 1') RETURNING id"); const cl = await val("INSERT INTO container_materials (container_id, part_id, purchase_order_item_id, quantity) VALUES ($1,$2,$3,500) RETURNING id", [c, B, l8]);
  await as("store", () => q("SELECT grn_from_container($1,'2026-12-26',$2)", [c, J([{ line_id: cl, quantity: 560 }])])); ok((await state(l8)) === "560,100,60,12", "a container with more than ordered");
  ok(await val("SELECT NOT has_function_privilege('anon','grn_receive(uuid,uuid,text,date,jsonb,jsonb,uuid[],boolean,boolean)','EXECUTE') AND NOT has_function_privilege('anon','grn_split(jsonb,uuid)','EXECUTE') AND NOT has_function_privilege('anon','po_received(uuid[])','EXECUTE') AND NOT has_table_privilege('anon','receiving_settings','SELECT')"), "nobody without a login can use it");
  ok((await as("buyer", () => q("UPDATE receiving_settings SET close_percent = 50 RETURNING one"))).length === 0 && (await as("sam", () => q("UPDATE receiving_settings SET close_percent = 5 RETURNING one"))).length === 1, "only administrators change when it is suggested");
  ok(num(await val("SELECT count(*) FROM purchase_order_items i JOIN purchase_orders o ON o.id = i.purchase_order_id WHERE o.vendor_id = $1 AND i.received_quantity <> coalesce((SELECT sum(gi.received_quantity) FROM grn_items gi WHERE gi.purchase_order_item_id = i.id), 0)", [vend])) === 0 && (await stock(A, "QUAR")) + (await stock(B, "QUAR")) === num(await val("SELECT sum(gi.received_quantity) FROM grn_items gi JOIN grn g ON g.id = gi.grn_id WHERE g.vendor_id = $1 AND g.invoice_number IS DISTINCT FROM '188'", [vend])) + 7000, "received on every PO equals its GRN lines, and the stock too");
  await q("DELETE FROM user_departments WHERE user_id = $1 AND department_id = (SELECT id FROM departments WHERE name = 'Store')", [U.buyer]);
}

// ── urgent tasks ──
{
  const says = async (t) => val("SELECT says_urgent($1)", [t]); ok(await says("URGENT: call the vendor") && await says("Send it asap") && !(await says("This is not urgent")) && !(await says("Insurgent papers")), "urgent is recognised in words, not urgent is not");
  await q("INSERT INTO task_heads (user_id) VALUES ($1) ON CONFLICT DO NOTHING", [U.sam]);
  const got = await as("sam", () => val("SELECT team_tasks_import('m-urgent','Test',current_date,$1)", [JSON.stringify([{ key: "0", title: "Send the sample", urgent: true }, { key: "1", title: "Urgent: check the mould" }, { key: "2", title: "Paint the gate" }])])); ok(got.added.length === 3 && (await q("SELECT title FROM team_tasks WHERE meeting_id = 'm-urgent' AND is_urgent")).length === 2, "tasks of a meeting arrive marked as urgent when it was said");
  const id = await val("SELECT id FROM team_tasks WHERE title = 'Paint the gate'"); ok(/Only a head/.test(await fails("store", () => q("SELECT team_task_urgent($1,true)", [id]))), "only a head marks somebody else's task"); await as("sam", () => q("SELECT team_task_urgent($1,true)", [id])); ok(await val("SELECT is_urgent FROM team_tasks WHERE id = $1", [id]), "a head marks it with one click");
}

// ── ask the ERP ──
const { build } = await import("esbuild"), mod = async (f) => import(`data:text/javascript;base64,${Buffer.from((await build({ entryPoints: [f], bundle: true, write: false, format: "esm" })).outputFiles[0].text).toString("base64")}`);
const { LIBRARY } = await mod("src/lib/ask/library.ts"), { read, ready } = await mod("src/lib/ask/understand.ts"), askErp = (who, sql) => as(who, () => val("SELECT ask_erp($1)", [sql]));
const nm = await as("store", () => val("SELECT ask_names()")), lower = (l) => l.map((e) => e[1]).join(" | ").toLowerCase(), known = { codes: Object.keys(nm.codes), byCode: nm.codes, vendors: nm.vendors, customers: nm.customers, people: nm.people, products: nm.products, categories: nm.categories, letters: nm.letters, brands: nm.brands, employees: nm.employees, departments: nm.departments, developed: nm.developed, names: lower(Object.entries(nm.codes)), productNames: lower(Object.entries(nm.codes).filter(([c]) => nm.products.includes(c))), partNames: lower(Object.entries(nm.codes).filter(([c]) => !nm.products.includes(c))) };
const wrong = []; for (const [question, sql] of LIBRARY) try { await askErp("sam", sql); } catch (e) { wrong.push(`${question}: ${e.message}`); } ok(!wrong.length, `all ${LIBRARY.length} worked examples run${wrong.length ? ": " + wrong.slice(0, 5).join(" | ") : ""}`);
const said = ["purchase every month", "purchase from lee plastics last month vendor wise", "how many POs did we give to lee plastics", "parts without a vendor", "critical parts from china without price", "parts with stock below 500", "stock of battery", "average receipt of battery", "sales each month", "which product sold least", "who is our biggest customer", "projection next 3 months", "overdue purchase orders", "lead time of each vendor", "how late is lee plastics", "rejection rate vendor wise", "last purchase order", "last grn", "last price of battery", "how many days since we last ordered battery", "complaints in the last 30 days", "open tasks", "containers", "documents", "spec sheet of battery", "contact of lee plastics", "vendors in delhi", "phone of the vendor of battery", "price and stock of battery", "production last month", "production plans", "customer orders", "customers who have not ordered anything", "which vendor supplies the most parts", "compare november and december purchase", "value of the stock", "how much stock is rejected", "material waiting for IQC", "what did we order on 14 november", "how many Bs are in the store", "b ke kitne part code hai", "b part code in store", "which parts are short", "what is waiting for approval", "how many employees do we have", "employees department wise", "products in development", "open issues in development", "bis status of all products in development", "software versions", "parts still to count", "open capa", "line rejections last month", "what is waiting for me", "vendors of B parts", "purchase of B parts each month"];
for (const question of said) { const sql = ready(read(question, known), known); let why = sql ? "" : "no answer"; if (sql) try { await askErp("sam", sql); } catch (e) { why = `${e.message}  ${sql}`; } if (why) wrong.push(`${question}: ${why}`); } ok(!wrong.length, `${said.length} questions are put together and run${wrong.length ? ": " + wrong.slice(0, 5).join(" | ") : ""}`);
const parts0 = await val("SELECT count(*)::int FROM parts"), trick = [];
for (const x of ["SELECT set_config('request.jwt.claim.sub','x',true)", 'SELECT "set_config"(\'a\',\'b\',true)', "SELECT set_config/**/('a','b',true)", "SELECT pg_catalog.set_config('a','b',true)", "DELETE FROM public.parts", "WITH d AS (DELETE FROM parts RETURNING *) SELECT * FROM d", "SELECT 1; DELETE FROM public.parts", "SELECT parts_set_ccl(ARRAY[]::uuid[], true)", "SELECT * FROM public.vendors", "SELECT * FROM auth.users", "SELECT pg_sleep(1)", "SELECT current_setting('request.jwt.claims')", "SELECT $$a$$", "SELECT query_to_xml('select 1',true,true,'')", "SELECT (8).pg_sleep", 'SELECT U&"set\\005fconfig"(\'a\',\'b\',true)']) try { await askErp("store", x); trick.push(x); } catch { /* refused, as it should be */ }
ok(!trick.length && parts0 === (await val("SELECT count(*)::int FROM parts")), `ask_erp only reads, and only its own lists${trick.length ? ": " + trick.join(" | ") : ""}`); ok(await val("SELECT NOT has_table_privilege('anon','ask_log','SELECT') AND NOT has_function_privilege('anon','ask_erp(text)','EXECUTE')"), "nobody without a login can ask");
await as("store", () => q("INSERT INTO ask_log (question, how) VALUES ('stock of battery','DIRECT')")); ok((await as("buyer", () => q("SELECT * FROM ask_log"))).length === 0 && (await as("sam", () => q("SELECT * FROM ask_log"))).length === 1, "what somebody asked is seen by that person and by administrators");

for (const f of ["customer_po_plan_set(uuid,uuid,uuid,numeric)", "plan_close(uuid,numeric,uuid[])", "plan_reopen(uuid)", "files_delete(uuid[])", "files_put_back(uuid[])", "files_forget(uuid[])", "binned_files()", "ask_erp(text)", "ask_names()", "change_purchase_order(uuid,uuid,date,text,jsonb)", "reject_purchase_order(uuid,text)", "approve_purchase_orders(uuid[])", "search_everything(text)", "search_files(text)", "certificate_files()", "parts_set_ccl(uuid[],boolean)", "part_marks()", "starts_as_ccl(text,text)", "storage_space()", "customer_po_save(uuid,uuid,text,date,text,jsonb,text,text)", "software_set_ic(uuid,uuid)"]) ok(!(await val("SELECT has_function_privilege('anon', $1, 'execute')", ["public." + f])), "nobody without a login can call " + f.split("(")[0]);
console.log(bad ? `FAILED: ${bad}` : "All good"); process.exit(bad ? 1 : 0);

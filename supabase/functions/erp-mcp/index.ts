// Grammy ERP connector for Claude (MCP over Streamable HTTP).
//
// Team members add this as a connector in Claude and sign in with their own ERP login (Supabase
// Auth OAuth 2.1 server, consent page /oauth/consent in the ERP). Every call runs as that person:
// the database's own rules decide what they may read or change - row level security, approvals
// (a non-Management part waits for approval, an R&D BOM change becomes a change request),
// part-code issuing and the BOM checks all stay exactly as in the ERP screens.
//
// Writes are two-step: the same tool is first called with confirm=false (a preview, nothing
// saved), the person checks it in the chat, then it is called again with confirm=true.
//
// Endpoint: https://<ref>.supabase.co/functions/v1/erp-mcp  (deploy with verify_jwt = false;
// this function checks the token itself and answers 401 with the OAuth discovery header).

import { McpServer, StreamableHttpTransport } from "npm:mcp-lite@0.8.2";
import { z } from "npm:zod@4.1.12";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import { withOAuthProtectedResource } from "npm:@supabase/server@1.10.0";
import crsJson from "./crsFields.json" with { type: "json" };
import { BY_ERP, type CrsData, fieldsOf, readFields, sheetFor, type Stored } from "./crs.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

type Db = SupabaseClient<any, "public", any>;
const text = (v: unknown) => ({ content: [{ type: "text" as const, text: typeof v === "string" ? v : JSON.stringify(v, null, 2) }] });
const fail = (msg: string) => ({ content: [{ type: "text" as const, text: msg }], isError: true });
const norm = (s: string) => s.trim().toUpperCase();

const CRS = crsJson as unknown as CrsData;
const SHEETS = Object.keys(CRS.sheets) as [string, ...string[]];

/** The R&D product for what a person writes: its product code, a model or brand code of it, or its name. */
async function findProduct(db: Db, asked: string): Promise<{ product?: any; problem?: string }> {
  const cols = "id, product_code, name, category, stage, status";
  const code = norm(asked);
  const { data: all, error } = await db.from("plm_products").select(cols).order("product_code").limit(1000);
  if (error) return { problem: error.message };
  const exact = (all ?? []).find((p: any) => norm(p.product_code) === code);
  if (exact) return { product: exact };
  const { data: part } = await db.from("parts").select("plm_product_id, model_id").eq("part_code", code).maybeSingle();
  let id = (part as any)?.plm_product_id;
  if (!id && (part as any)?.model_id) id = ((await db.from("parts").select("plm_product_id").eq("id", (part as any).model_id).maybeSingle()).data as any)?.plm_product_id;
  const viaPart = (all ?? []).find((p: any) => p.id === id);
  if (viaPart) return { product: viaPart };
  const bare = (s: string) => norm(s).replace(/[^A-Z0-9]/g, "");
  const near = (all ?? []).filter((p: any) => bare(p.product_code) === bare(code) || bare(p.name ?? "") === bare(code));
  if (near.length === 1) return { product: near[0] };
  const like = near.length ? near : (all ?? []).filter((p: any) => bare(code) && `${bare(p.product_code)} ${bare(p.name ?? "")}`.includes(bare(code)));
  const show = (like.length ? like : all ?? []).slice(0, 60).map((p: any) => `${p.product_code} (${p.name})`).join(", ");
  return { problem: `No single R&D product matches "${asked}". ${like.length ? "Which of these" : "The products are"}: ${show}. A product that is not here is first added in the ERP under R&D, Products.` };
}

async function readCrs(db: Db, productId: string): Promise<{ sheet: string | null; stored: Stored; error?: string }> {
  const [head, vals] = await Promise.all([
    db.from("plm_crs").select("crs_type").eq("product_id", productId).maybeSingle(),
    db.from("plm_crs_values").select("field_id, value, remarks").eq("product_id", productId),
  ]);
  const stored: Stored = {};
  for (const v of (vals.data ?? []) as any[]) stored[v.field_id] = { value: v.value, remarks: v.remarks };
  return { sheet: (head.data as any)?.crs_type ?? null, stored, error: head.error?.message ?? vals.error?.message };
}

function buildServer(db: Db, user: { id: string; email?: string }) {
  const mcp = new McpServer({
    name: "grammy-erp",
    version: "1.2.0",
    schemaAdapter: (schema) => z.toJSONSchema(schema as z.ZodType),
  });

  mcp.tool("whoami", {
    description: "Who is signed in to the Grammy ERP through this chat, their departments and what they may change. Call this first in a new conversation.",
    inputSchema: z.object({}),
    handler: async () => {
      const [prof, perm, rnd] = await Promise.all([db.rpc("get_my_profile"), db.rpc("my_permissions"), db.rpc("can_edit_plm")]);
      if (prof.error) return fail(prof.error.message);
      return text({ user: prof.data, permissions: perm.data ?? null, may_fill_crs: rnd.data === true, email: user.email,
        this_connector_can: "find parts; create parts; set a BOM; read and fill the CRS of a product; list, add and update team tasks. Anything else is done on the ERP's own page: say so plainly and name what is missing, so it can be added.",
        note: "Parts created by someone without approval rights wait for Management approval; BOM changes by R&D become a change request in Approvals." });
    },
  });

  mcp.tool("list_part_categories", {
    description: "The part-code categories (prefix letter, name, tier: PURCHASE, SUB_ASSEMBLED or FINISHED). Use it to pick the category of a new part.",
    inputSchema: z.object({}),
    handler: async () => {
      const { data, error } = await db.from("part_categories").select("prefix, name, tier").eq("is_active", true).order("prefix");
      if (error) return fail(error.message);
      return text(data);
    },
  });

  mcp.tool("search_parts", {
    description: "Find parts by code or name (partial match, case-insensitive). Always search before creating a part, so the same part is not created twice.",
    inputSchema: z.object({
      query: z.string().min(1).describe("Part code or words from the name, e.g. 'D-036', 'tape 72'"),
      category: z.string().optional().describe("Category prefix to limit to, e.g. 'B'"),
      include_inactive: z.boolean().optional(),
      limit: z.number().int().min(1).max(100).optional(),
    }),
    handler: async ({ query, category, include_inactive, limit }) => {
      const words = query.trim().split(/\s+/).filter(Boolean).slice(0, 5);
      let q = db.from("parts").select("part_code, name, category, uom, approval_status, is_active").order("part_code").limit(limit ?? 30);
      if (words.length === 1) q = q.or(`part_code.ilike.%${words[0]}%,name.ilike.%${words[0]}%`);
      else for (const w of words) q = q.ilike("name", `%${w}%`);
      if (category) q = q.eq("category", norm(category));
      if (!include_inactive) q = q.eq("is_active", true);
      const { data, error } = await q;
      if (error) return fail(error.message);
      return text({ found: data?.length ?? 0, parts: data });
    },
  });

  mcp.tool("get_part", {
    description: "One part by its exact code: details, vendors and its bill of materials (if it has one).",
    inputSchema: z.object({ part_code: z.string().min(1) }),
    handler: async ({ part_code }) => {
      const { data: p, error } = await db.from("parts")
        .select("id, part_code, name, category, uom, source_type, specification, sourcing_type, supplier_country, approval_status, is_active, remarks, part_vendors ( is_primary, vendors ( vendor_code, name ) )")
        .eq("part_code", norm(part_code)).maybeSingle();
      if (error) return fail(error.message);
      if (!p) return fail(`No part with code ${norm(part_code)}. Use search_parts to find it.`);
      const { data: bom } = await db.from("bom")
        .select("quantity, uom, issue_mode, child:parts!bom_child_part_id_fkey ( part_code, name )")
        .eq("parent_part_id", p.id).eq("is_active", true);
      const { id: _id, ...rest } = p as any;
      return text({ ...rest, bom: (bom ?? []).map((l: any) => ({ part_code: l.child?.part_code, name: l.child?.name, quantity: l.issue_mode === "BULK" ? "bulk" : Number(l.quantity), uom: l.uom })) });
    },
  });

  mcp.tool("create_parts", {
    description:
      "Create new purchase parts or sub-assemblies (not finished goods - those are made from a model in R&D). " +
      "First call with confirm=false: nothing is saved; it checks every row and lists look-alike parts that already exist. " +
      "Show that preview to the person, ask them to confirm, then call again with confirm=true. Codes are issued by the ERP (e.g. B-075).",
    inputSchema: z.object({
      parts: z.array(z.object({
        category: z.string().min(1).describe("Category prefix, e.g. 'B' (see list_part_categories)"),
        name: z.string().min(2),
        uom: z.string().optional().describe("Stock unit, e.g. PCS, METER, KG. Default PCS"),
        specification: z.string().optional(),
        sourcing_type: z.enum(["LOCAL", "IMPORTED"]).optional(),
        supplier_country: z.string().optional(),
        remarks: z.string().optional(),
      })).min(1).max(100),
      confirm: z.boolean().describe("false = preview only; true = create them"),
    }),
    handler: async ({ parts, confirm }) => {
      const { data: cats, error: ce } = await db.from("part_categories").select("prefix, name, tier, kind").eq("is_active", true);
      if (ce) return fail(ce.message);
      const catOf = new Map((cats ?? []).map((c: any) => [c.prefix, c]));
      const rows = [];
      for (const [i, r] of parts.entries()) {
        const c: any = catOf.get(norm(r.category));
        const problems: string[] = [];
        if (!c) problems.push(`unknown category ${r.category}`);
        else if (c.tier === "FINISHED" || c.kind === "MODEL") problems.push(`${c.name} is a finished-good category: create it from its model in R&D`);
        const first = r.name.trim().split(/\s+/).slice(0, 3).join(" ");
        const { data: alike } = await db.from("parts").select("part_code, name").ilike("name", `%${first}%`).eq("is_active", true).limit(5);
        const exact = (alike ?? []).find((a: any) => a.name.trim().toLowerCase() === r.name.trim().toLowerCase());
        if (exact) problems.push(`a part with this exact name already exists: ${exact.part_code}`);
        rows.push({ row: i + 1, ...r, category: norm(r.category), category_name: c?.name, kind: c?.kind, problems, look_alikes: (alike ?? []).filter((a: any) => a !== exact) });
      }
      const bad = rows.filter((r) => r.problems.length);
      if (!confirm || bad.length) {
        return text({ saved: false, ready: rows.length - bad.length, with_problems: bad.length, rows,
          next: bad.length ? "Fix or drop the rows with problems, then preview again." : "Show this to the person. If they confirm, call create_parts again with confirm=true." });
      }
      const created = [];
      for (const r of rows) {
        const { data: code, error: e1 } = await db.rpc("next_part_code", { p_prefix: r.category, p_brand: null });
        if (e1) return text({ saved: true, created, stopped_at: r.row, error: e1.message });
        const { data: p, error: e2 } = await db.from("parts").insert({
          part_code: code, name: r.name.trim(), category: r.category, uom: (r.uom || "PCS").toUpperCase(),
          source_type: r.kind || "PURCHASED", specification: r.specification || null, sourcing_type: r.sourcing_type || null,
          supplier_country: r.supplier_country || null, remarks: r.remarks || null,
        }).select("part_code, name, approval_status").single();
        if (e2) return text({ saved: true, created, stopped_at: r.row, error: e2.message });
        created.push(p);
      }
      return text({ saved: true, created, note: created.some((p: any) => p.approval_status === "PENDING") ? "Waiting for Management approval in Approvals before they can be used on a PO or BOM." : undefined });
    },
  });

  mcp.tool("import_bom", {
    description:
      "Set the bill of materials of a part (a sub-assembly or a brand code) from a list of child part codes and quantities per set. " +
      "The list is the whole bill: lines not in it are removed. First call with confirm=false to get a preview with what is added, changed and removed, " +
      "and any unknown or unapproved codes. Show it, ask the person to confirm, then call again with confirm=true. " +
      "Management saves straight to the live BOM; for R&D it becomes a change request for Management to approve.",
    inputSchema: z.object({
      parent_code: z.string().min(1).describe("The part whose BOM this is, e.g. 'EE-012' or 'JA-006-CR'"),
      lines: z.array(z.object({
        part_code: z.string().min(1),
        quantity: z.number().positive().optional().describe("Quantity per one parent, in the part's stock unit unless uom is given"),
        uom: z.string().optional(),
        bulk: z.boolean().optional().describe("Issued to the line from stock with no per-set quantity (glue, tape…)"),
      })).min(1).max(400),
      confirm: z.boolean().describe("false = preview only; true = save"),
    }),
    handler: async ({ parent_code, lines, confirm }) => {
      const { data: parent, error: pe } = await db.from("parts").select("id, part_code, name, approval_status, is_active").eq("part_code", norm(parent_code)).maybeSingle();
      if (pe) return fail(pe.message);
      if (!parent) return fail(`No part with code ${norm(parent_code)}.`);
      const codes = [...new Set(lines.map((l) => norm(l.part_code)))];
      const { data: kids, error: ke } = await db.from("parts").select("id, part_code, name, uom, approval_status, is_active").in("part_code", codes);
      if (ke) return fail(ke.message);
      const byCode = new Map((kids ?? []).map((k: any) => [k.part_code, k]));
      const problems: string[] = [];
      for (const c of codes) {
        const k: any = byCode.get(c);
        if (!k) problems.push(`${c}: no such part`);
        else if (!k.is_active) problems.push(`${c}: inactive`);
        else if (k.approval_status !== "APPROVED") problems.push(`${c}: ${String(k.approval_status).toLowerCase()} approval`);
        if (c === parent.part_code) problems.push(`${c}: a part cannot be in its own BOM`);
      }
      // Same part listed twice: quantities add up.
      const merged = new Map<string, { child_part_id: string; quantity: number | null; uom: string; bulk: boolean; part_code: string; name: string }>();
      for (const l of lines) {
        const k: any = byCode.get(norm(l.part_code));
        if (!k) continue;
        const prev = merged.get(k.part_code);
        if (!l.bulk && l.quantity == null) problems.push(`${k.part_code}: give a quantity or mark it bulk`);
        merged.set(k.part_code, {
          child_part_id: k.id, part_code: k.part_code, name: k.name, uom: (l.uom || k.uom || "PCS").toUpperCase(),
          bulk: !!l.bulk, quantity: l.bulk ? null : (prev?.quantity ?? 0) + (l.quantity ?? 0),
        });
      }
      const { data: cur } = await db.from("bom").select("quantity, uom, issue_mode, child:parts!bom_child_part_id_fkey ( part_code )").eq("parent_part_id", parent.id).eq("is_active", true);
      const now = new Map((cur ?? []).map((l: any) => [l.child?.part_code, l]));
      const added = [...merged.values()].filter((m) => !now.has(m.part_code)).map((m) => `${m.part_code} ${m.bulk ? "bulk" : m.quantity}`);
      const changed = [...merged.values()].filter((m) => now.has(m.part_code)).filter((m) => {
        const o: any = now.get(m.part_code);
        return (o.issue_mode === "BULK") !== m.bulk || (!m.bulk && Number(o.quantity) !== m.quantity) || o.uom !== m.uom;
      }).map((m) => { const o: any = now.get(m.part_code); return `${m.part_code}: ${o.issue_mode === "BULK" ? "bulk" : Number(o.quantity)} → ${m.bulk ? "bulk" : m.quantity}`; });
      const removed = [...now.keys()].filter((c) => !merged.has(c));
      const preview = { parent: `${parent.part_code} ${parent.name}`, lines: merged.size, added, changed, removed, problems };
      if (!confirm || problems.length) {
        return text({ saved: false, ...preview, next: problems.length ? "Fix the problems (create missing parts, or wait for approval), then preview again." : "Show this to the person. If they confirm, call import_bom again with confirm=true." });
      }
      const { data, error } = await db.rpc("save_bom", {
        p_parent: parent.id,
        p_lines: [...merged.values()].map((m) => ({ child_part_id: m.child_part_id, quantity: m.quantity, uom: m.uom, bulk: m.bulk })),
      });
      if (error) return fail(`Not saved: ${error.message}`);
      return text({ saved: true, result: data, ...preview,
        note: (data as any)?.applied === false ? "Sent to Management as a change request (Approvals). The current BOM stays in use until approved." : "Live BOM updated." });
    },
  });

  mcp.tool("get_crs", {
    description:
      "The CRS (Customer Requirement & Specification sheet) of one R&D product: every field with its id, what is filled, what is still empty and the allowed options. " +
      "Call it before fill_crs, so values from a customer's document go to the right field ids.",
    inputSchema: z.object({
      product: z.string().min(1).describe("Product code, a model or brand code, or the name, e.g. 'J6C' or 'JA-006-CR'"),
      show: z.enum(["all", "empty", "mandatory_empty", "filled"]).optional().describe("Default all"),
      crs_type: z.enum(SHEETS).optional().describe("Only to look at another sheet than the product's own"),
    }),
    handler: async ({ product, show, crs_type }) => {
      const { product: p, problem } = await findProduct(db, product);
      if (!p) return fail(problem!);
      const crs = await readCrs(db, p.id);
      if (crs.error) return fail(crs.error);
      const sheet = crs_type ?? crs.sheet ?? sheetFor(p.category, SHEETS);
      if (!sheet) return text({ product: `${p.product_code} ${p.name}`, needs: `The category "${p.category ?? "none"}" has no CRS sheet of its own. Ask the person which one it follows, then pass it as crs_type.`, crs_types: SHEETS });
      const has = (id: string) => !!crs.stored[id]?.value?.trim();
      const all = fieldsOf(CRS, sheet);
      const need = all.filter((f) => f.mandatory && !has(f.id) && !BY_ERP.includes(f.id));
      const rows = all.filter((f) => show === "filled" ? has(f.id) || crs.stored[f.id]?.remarks : show === "empty" ? !has(f.id) : show === "mandatory_empty" ? need.includes(f) : true);
      return text({
        product: `${p.product_code} ${p.name}`, crs_type: sheet, fields: all.length, filled: all.filter((f) => has(f.id)).length, mandatory_empty: need.length,
        note: "by_erp: the ERP fills this field by itself where it knows the value; give one only to overrule it.",
        rows: rows.map((f) => ({
          id: f.id, section: f.section, name: f.parameter, mandatory: f.mandatory || undefined, unit: f.unit || undefined,
          type: f.options.length ? undefined : f.type, options: f.options.length ? f.options : undefined, hint: f.condition || f.help || undefined,
          value: crs.stored[f.id]?.value || undefined, remarks: crs.stored[f.id]?.remarks || undefined, by_erp: (BY_ERP.includes(f.id) && !has(f.id)) || undefined,
        })),
      });
    },
  });

  mcp.tool("fill_crs", {
    description:
      "Fill or change fields of a product's CRS. Only the fields given are touched, all others stay. First call with confirm=false: nothing is saved, it shows old and new values and any field it could not take. " +
      "Show that to the person, ask them to confirm, then call again with the same fields and confirm=true. Fields with a problem are left out and reported, the rest are saved. " +
      "Use only values the person or their document gives; never guess one, leave it empty and say so.",
    inputSchema: z.object({
      product: z.string().min(1).describe("Product code, a model or brand code, or the name"),
      crs_type: z.enum(SHEETS).optional().describe("Only when the product has no sheet yet, or to change it"),
      fields: z.array(z.object({
        field: z.string().min(1).describe("Field id, e.g. CRS-AUD-002 (from get_crs)"),
        value: z.union([z.string(), z.number(), z.boolean(), z.null()]).optional().describe("The value; an option exactly as listed; a date as YYYY-MM-DD. Empty text clears it; leave out to change only the remarks"),
        remarks: z.string().nullable().optional().describe("Leave out to keep the remarks as they are"),
      })).min(1).max(400),
      confirm: z.boolean().describe("false = preview only; true = save"),
    }),
    handler: async ({ product, crs_type, fields, confirm }) => {
      const { product: p, problem } = await findProduct(db, product);
      if (!p) return fail(problem!);
      const [crs, may] = await Promise.all([readCrs(db, p.id), db.rpc("can_edit_plm")]);
      if (crs.error) return fail(crs.error);
      if (may.data !== true) return fail(`Not saved: ${user.email ?? "this login"} may read a CRS but not change it. The CRS is changed by R&D and by Management. An administrator can add the R&D department to this person in the ERP under Human Resources.`);
      const sheet = crs_type ?? crs.sheet ?? sheetFor(p.category, SHEETS);
      if (!sheet) return fail(`Which CRS sheet does ${p.product_code} follow? Its category "${p.category ?? "none"}" has none. Pass crs_type: ${SHEETS.join(", ")}.`);
      const { ready, problems, same } = readFields(CRS, sheet, fields, crs.stored);
      const seen = {
        product: `${p.product_code} ${p.name}`, crs_type: crs.sheet && crs.sheet !== sheet ? `${crs.sheet} → ${sheet}` : sheet,
        changes: ready.map((r) => ({ id: r.id, name: r.parameter, before: r.before || undefined, after: r.after || "(cleared)", remarks: r.remarks ?? undefined, note: r.note })),
        already_the_same: same, left_out: problems,
      };
      if (!confirm) return text({ saved: false, ...seen, next: ready.length ? "Show this to the person. If they confirm, call fill_crs again with confirm=true." : "Nothing to save." });
      if (crs.sheet !== sheet) {
        const { error } = await db.from("plm_crs").upsert({ product_id: p.id, crs_type: sheet });
        if (error) return fail(`Not saved: ${error.message}`);
      }
      const put = ready.filter((r) => r.after || r.remarks).map((r) => ({ product_id: p.id, field_id: r.id, value: r.after || null, remarks: r.remarks }));
      const clear = ready.filter((r) => !r.after && !r.remarks).map((r) => r.id);
      if (put.length) {
        const { error } = await db.from("plm_crs_values").upsert(put);
        if (error) return fail(`Not saved: ${error.message}`);
      }
      if (clear.length) {
        const { error } = await db.from("plm_crs_values").delete().eq("product_id", p.id).in("field_id", clear);
        if (error) return fail(`The new values are saved, but the cleared fields are not: ${error.message}`);
      }
      // Read it back: only what is really in the ERP is reported as saved.
      const now = await readCrs(db, p.id);
      if (now.error) return fail(`Saved, but it could not be read back: ${now.error}`);
      const missing = ready.filter((r) => (now.stored[r.id]?.value ?? "") !== r.after || (now.stored[r.id]?.remarks ?? null) !== r.remarks).map((r) => r.id);
      return text({ saved: missing.length === 0, saved_fields: ready.length - missing.length, not_saved: missing.length ? missing : undefined, ...seen,
        see_it: `https://erp.grammyelectronics.com/rnd/products/${encodeURIComponent(p.product_code)}?tab=crs` });
    },
  });

  // Team tasks (My Tasks). The database lets only the task heads add or change tasks; anyone else
  // gets their own tasks and may change status and remarks.
  mcp.tool("list_team_tasks", {
    description: "Tasks given to people in the ERP (My Tasks). A task head sees everybody's tasks, anyone else only their own.",
    inputSchema: z.object({
      owner: z.string().optional().describe("Part of the owner's name"),
      include_closed: z.boolean().optional(),
      meeting_id: z.string().optional().describe("Only tasks added from this meeting"),
    }),
    handler: async ({ owner, include_closed, meeting_id }) => {
      let q = db.from("team_tasks").select("id, title, is_urgent, assignee_name, due_date, status, remarks, source, meeting_id, meeting_title, meeting_date").order("is_urgent", { ascending: false }).order("due_date", { ascending: true, nullsFirst: false }).limit(1000);
      if (owner) q = q.ilike("assignee_name", `%${owner.trim()}%`);
      if (!include_closed) q = q.neq("status", "CLOSED");
      if (meeting_id) q = q.eq("meeting_id", meeting_id);
      const { data, error } = await q;
      if (error) return fail(error.message);
      return text({ found: data?.length ?? 0, tasks: data });
    },
  });

  mcp.tool("add_meeting_tasks", {
    description:
      "Add the action items of one meeting to My Tasks and assign them to their owners at once (task heads only). " +
      "Safe to repeat: a task already added from the same meeting (same key), or already open for the same owner with the same title, is skipped. " +
      "It only adds; it never changes or closes a task. Before calling, use list_team_tasks and leave out items that say the same as an open task in other words. " +
      "Write titles in short plain English.",
    inputSchema: z.object({
      meeting_id: z.string().min(1).describe("Id of the meeting session, the same every time for that session"),
      meeting_title: z.string().min(1),
      meeting_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("YYYY-MM-DD, India time"),
      tasks: z.array(z.object({
        key: z.string().min(1).describe("The item's position in the meeting's action items, e.g. '0'"),
        title: z.string().min(2).max(300),
        owner: z.string().optional().describe("Full name as in the meeting, e.g. 'Akshay Malhotra'. Leave out if unclear"),
        due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("Only if a date was said"),
        remarks: z.string().max(1000).optional(),
        urgent: z.boolean().optional().describe("true only if it was explicitly said to be urgent"),
      })).min(1).max(200),
    }),
    handler: async ({ meeting_id, meeting_title, meeting_date, tasks }) => {
      const { data, error } = await db.rpc("team_tasks_import", { p_meeting_id: meeting_id, p_meeting_title: meeting_title, p_meeting_date: meeting_date, p_tasks: tasks });
      if (error) return fail(`Not saved: ${error.message}`);
      return text({ saved: true, ...(data as any) });
    },
  });

  mcp.tool("update_team_task", {
    description: "Change the status or remarks of one task. Close a task only when the person says it is done.",
    inputSchema: z.object({
      id: z.string().min(1).describe("Task id from list_team_tasks"),
      status: z.enum(["OPEN", "IN_PROGRESS", "CLOSED"]),
      remarks: z.string().max(1000).optional().describe("Replaces the remarks; leave out to keep them"),
      urgent: z.boolean().optional().describe("Marks the task as urgent or takes the mark off (task heads); leave out to keep it"),
    }),
    handler: async ({ id, status, remarks, urgent }) => {
      const { error } = await db.rpc("team_task_progress", { p_id: id, p_status: status, p_remarks: remarks ?? null });
      if (error) return fail(`Not saved: ${error.message}`);
      if (urgent !== undefined) { const { error: e } = await db.rpc("team_task_urgent", { p_id: id, p_urgent: urgent }); if (e) return fail(`Status saved, urgent not: ${e.message}`); }
      return text({ saved: true });
    },
  });

  return mcp;
}

async function handle(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, mcp-session-id, mcp-protocol-version", "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS" } });
  }
  // The connector answers at the function's own address, so the address Claude calls is the
  // resource the OAuth metadata names.
  const auth = req.headers.get("Authorization") ?? "";
  const token = auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "";
  if (!token) return Response.json({ error: "Sign in with your Grammy ERP login" }, { status: 401 });
  const db = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) return Response.json({ error: "Session expired or not valid. Reconnect the connector." }, { status: 401 });
  const mcp = buildServer(db, { id: data.user.id, email: data.user.email ?? undefined });
  return new StreamableHttpTransport().bind(mcp)(req);
}

// The permissions Claude should ask for. Without this it asks for everything Supabase lists, "openid"
// included; an ID token cannot be signed with this project's HS256 secret, and the sign-in then
// fails after Allow ("HS256 is not supported for ID token signing").
const SCOPES = ["email", "offline_access"];
const withDiscovery = withOAuthProtectedResource(handle);

async function serve(req: Request): Promise<Response> {
  const res = await withDiscovery(req);
  const headers = new Headers(res.headers);
  if (res.status === 401) {
    const challenge = headers.get("WWW-Authenticate");
    if (challenge && !/\bscope=/.test(challenge)) headers.set("WWW-Authenticate", `${challenge}, scope="${SCOPES.join(" ")}"`);
    return new Response(res.body, { status: 401, headers });
  }
  if (req.method === "GET" && res.ok && new URL(req.url).pathname.endsWith("/oauth-protected-resource")) {
    headers.delete("Content-Length");
    return new Response(JSON.stringify({ ...(await res.json()), scopes_supported: SCOPES }), { status: res.status, headers });
  }
  return res;
}

Deno.serve(serve);

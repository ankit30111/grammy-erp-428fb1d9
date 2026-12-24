import { supabase } from "@/integrations/supabase/client";
import { think } from "./engine";
import { LIBRARY } from "./library";
import { type Place } from "@/components/Search/places";
import { pagesFor } from "./pages";
import { again, board, inWords, type Names, read, ready, similar } from "./understand";

const db = supabase as any;
export type Value = string | number | boolean | null;
export interface Table { cols: string[]; rows: Value[][]; more: boolean }
export interface Answer {
  question: string; how: "DIRECT" | "AI" | "NONE"; sql?: string; table?: Table; where?: string; from?: string[];
  /** The question as the AI said it again, for the person to check. */
  readAs?: string;
  /** Said below the answer: nothing entered yet, no prices, since when there is data. */
  notes: string[];
  /** A question about the app itself: where that is done. */
  pages?: Place[];
  /** Why there is no answer. */
  problem?: "needs-ai" | "failed"; error?: string; others: string[]; ms: number; log?: string;
}
export interface BoardAnswer { question: string; title: string; cards: { title: string; answer: Answer }[] }

let names: Promise<Names> | null = null;
export function loadNames(): Promise<Names> {
  names ??= (async () => {
    const { data, error } = await db.rpc("ask_names");
    if (error) { names = null; throw error; }
    const byCode = data.codes as Record<string, string>, good = new Set<string>(data.products), all = Object.entries(byCode), text = (l: [string, string][]) => l.map((e) => e[1]).join(" | ").toLowerCase();
    return { codes: Object.keys(byCode), byCode, vendors: data.vendors, customers: data.customers, people: data.people, products: data.products, categories: data.categories, letters: data.letters ?? {}, brands: data.brands ?? {}, employees: data.employees ?? [], departments: data.departments ?? [], developed: data.developed ?? {}, names: text(all), productNames: text(all.filter((e) => good.has(e[0]))), partNames: text(all.filter((e) => !good.has(e[0]))) };
  })();
  return names;
}

async function run(sql: string): Promise<Table> {
  const { data, error } = await db.rpc("ask_erp", { p_sql: sql });
  if (error) throw new Error(error.message);
  const rows = (data?.rows ?? []) as Record<string, Value>[], cols = rows.length ? Object.keys(rows[0]) : [];
  return { cols, rows: rows.slice(0, 1000).map((r) => cols.map((c) => r[c])), more: rows.length > 1000 };
}

/** What a list holds, and how it is said when it is still empty. Its date column tells since when there is data. */
const LISTS: Record<string, [empty: string, many: string, date?: string]> = {
  purchases: ["There are no purchase orders in the ERP yet.", "purchase orders", "po_date"], receipts: ["No material has been received on a GRN in the ERP yet.", "GRNs", "received_date"],
  projections: ["There are no projections in the ERP yet.", "projections"], customer_orders: ["No customer PO has been entered in the ERP yet.", "customer POs", "po_date"], sales: ["No dispatch to a customer has been entered in the ERP yet, so there are no sales figures.", "dispatches", "dispatch_date"],
  production: ["No production voucher has been entered in the ERP yet.", "production vouchers", "planned_date"], plans: ["There is no production plan in the ERP yet.", "production plans"], stock: ["No stock has been entered in the ERP yet.", "stock"], stock_moves: ["No stock movement has been entered yet.", "stock movements", "moved_on"],
  complaints: ["No complaint has been entered yet.", "complaints", "received_date"], containers: ["No container has been entered yet.", "containers"], tasks: ["There are no tasks yet.", "tasks"], bom: ["There is no BOM yet.", "BOMs"], files: ["There are no files yet.", "files"],
  shortages: ["Nothing is short: the stock and the open orders cover the projections and vouchers.", "shortages"], approvals: ["Nothing is waiting for approval.", "approvals"], line_rejections: ["No rejection on the line has been entered yet.", "line rejections", "rejected_on"], capa: ["No CAPA has been entered yet.", "CAPAs"], waiting: ["Nothing is waiting for you.", "work"], stock_to_count: ["No old stock is left to count.", "old stock"],
};
const dmy = (s: Value) => String(s ?? "").slice(0, 10).split("-").reverse().join("-");

async function explain(sql: string, t: Table): Promise<string[]> {
  const { from } = inWords(sql), notes: string[] = [], nothing = !t.rows.length || t.rows.every((r) => r.every((v) => v === null || v === 0 || v === "0"));
  for (const f of from) {
    const l = LISTS[f]; if (!l || (!nothing && !l[2])) continue;
    const s = await run(`SELECT count(*) AS n${l[2] ? `, min(${l[2]}) AS a, max(${l[2]}) AS b` : ""} FROM ${f}`).catch(() => null), [n, a, b] = s?.rows[0] ?? [];
    if (Number(n) === 0) notes.push(l[0]); else if (l[2] && a) notes.push(`The ERP has ${l[1]} from ${dmy(a)} to ${dmy(b)}.`);
  }
  if (from.includes("purchases") && t.cols.some((c) => /amount|price|value/i.test(c))) {
    const s = await run("SELECT count(*) AS n, count(amount) AS priced FROM purchases").catch(() => null), [n, priced] = (s?.rows[0] ?? []).map(Number);
    if (n && !priced) notes.push("The purchase orders have no prices yet, so there is no amount."); else if (priced < n) notes.push(`${n - priced} of ${n} lines on purchase orders have no price and are not in the amount.`);
    if (priced) notes.push("Amounts are as on the POs, currencies are not converted.");
  }
  return [...new Set(notes)];
}

async function log(a: Answer): Promise<string | undefined> {
  const { data } = await db.from("ask_log").insert({ question: a.question.slice(0, 1000), sql: a.sql ?? null, how: a.how, rows_found: a.table?.rows.length ?? null, error: a.error ?? null, took_ms: Math.round(a.ms) }).select("id").maybeSingle();
  return data?.id;
}
export const judge = (id: string, verdict: "RIGHT" | "WRONG") => db.from("ask_log").update({ verdict }).eq("id", id);

/** Answers one question. The ERP reads it itself; only when it cannot, the AI says it again in standard words. */
export async function answer(question: string, aiReady: boolean, may: (p: Place) => boolean = () => true): Promise<Answer | BoardAnswer> {
  const pages = pagesFor(question, may); if (pages?.length) { const a: Answer = { question, how: "DIRECT", pages, notes: [], others: [], ms: 0 }; a.log = await log(a); return a; }
  const t0 = performance.now(), d = await loadNames(), r = read(question, d), b = board(r);
  if (b) return { question, title: b.title, cards: await Promise.all(b.cards.map(async ([title, q]) => { const sql = LIBRARY.find((x) => x[0] === q)![1]; return { title, answer: await finish({ question: q, how: "DIRECT", sql, notes: [], others: [], ms: 0 }, t0, false) }; })) };
  const sql = ready(r, d), others = similar(r);
  if (sql) return finish({ question, how: "DIRECT", sql, notes: [], others: [], ms: 0 }, t0);
  const none = async (problem: Answer["problem"], error?: string) => { const a: Answer = { question, how: aiReady ? "AI" : "NONE", problem, error, notes: [], others, ms: performance.now() - t0 }; a.log = await log(a); return a; };
  if (!aiReady) return none("needs-ai");
  try {
    const said = await think(question), x = again(r, said, d);
    return x ? await finish({ question, how: "AI", sql: x.sql, readAs: x.readAs, notes: [], others, ms: 0 }, t0) : await none("failed", `The AI said: ${said.trim().slice(0, 200)}`);
  } catch (e) { return none("failed", (e as Error).message); }
}
async function finish(a: Answer, t0: number, keep = true): Promise<Answer> {
  try { a.table ??= await run(a.sql!); a.notes = await explain(a.sql!, a.table); Object.assign(a, inWords(a.sql!)); }
  catch (e) { a.problem = "failed"; a.error = (e as Error).message; }
  a.ms = performance.now() - t0; if (keep) a.log = await log(a); return a;
}

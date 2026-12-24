import { type Found, type Names, type Read, SAME, STOP, esc, inWordsKnown, MORE, toks } from "./words";

/**
 * Puts the answer together without the AI. Most questions are a subject (purchase, sales, stock), filters (a part, a
 * vendor, a month) and a way to look at it (total, each month, top 5, last, average). It answers only when it has used
 * every word that means something; otherwise it returns null and the question goes to the worked examples or the AI.
 */
const M = "date_trunc('month', current_date)", MONTHS = "january february march april may june july august september october november december".split(" ");
export interface Period { from: string | null; to: string | null; /** next months count from the first of a month */ months?: number; /** two of them side by side: this month and last month */ by?: "month" | "week" | "year"; /** as it was asked */ said?: string }

/* ---- time ---- */
const unit = (u: string) => (/^(d|din)/.test(u) ? "day" : /^(w|haft)/.test(u) ? "week" : /^y|^saal/.test(u) ? "year" : "month");
const start = (m: string, y: string | undefined, today: Date) => { const i = MONTHS.findIndex((x) => x.startsWith(m.slice(0, 3))), now = today.getMonth(); return [y ? Number(y) : today.getFullYear() + (i - now > 5 ? -1 : i - now < -6 ? 1 : 0), i] as const; };
const first = (y: number, i: number) => `'${y + Math.floor(i / 12)}-${String((((i % 12) + 12) % 12) + 1).padStart(2, "0")}-01'`;
const MON = `(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)`, YR = `(?:[ ,]+(20\\d\\d))?`;
export function period(text: string, today: Date): { text: string; p: Period | null } {
  let p: Period | null = null, t = text.replace(/\b(one|ek)(?= (day|week|month|year|din|hafte|mahine))/g, "1").replace(/\b(two|do)(?= (days|weeks|months|years|din|hafte|mahine))/g, "2").replace(/\b(three|teen)(?= (days|weeks|months|years|din|hafte|mahine))/g, "3").replace(/\bsix(?= (days|weeks|months))/g, "6");
  const on = (re: string, f: (m: RegExpExecArray) => Period | null) => { if (p) return; const m = new RegExp(re, "i").exec(t); if (!m) return; const x = f(m); if (x) { p = { ...x, said: m[0].trim() }; t = t.slice(0, m.index) + " <period> " + t.slice(m.index + m[0].length); } };
  const both = /\b(?:this|current|is) (month|week|year|mahine|hafte|saal)\b/i.exec(t), prev = both && new RegExp(`\\b(?:last|previous|pichle|pichhle) (?:${both[1]}|one)\\b`, "i").exec(t);
  if (both && prev) { const u = unit(both[1]) as "month", f = `date_trunc('${u}', current_date)`; p = { from: `${f} - interval '1 ${u}'`, to: `${f} + interval '1 ${u}'`, by: u, said: `${both[0]} and ${prev[0]}` }; t = t.replace(both[0], " ").replace(prev[0], " <period> "); }
  const U = "(days?|weeks?|months?|years?|din|hafte|mahine|saal)";
  on(`\\b(?:older than|more than|over|before)\\s+(\\d+) ${U}(?: (?:old|ago|back|purane|purana))?\\b`, (m) => (/older|ago|old|back|before|purana/.test(m[0]) ? { from: null, to: `current_date - interval '${m[1]} ${unit(m[2])}s'` } : null));
  on(`\\b(?:in |for |of |from |within )?(?:the )?(?:last|past|previous|pichle) (\\d+) ${U}\\b`, (m) => ({ from: `current_date - interval '${m[1]} ${unit(m[2])}s'`, to: null }));
  on(`\\b(?:in |for |of |within )?(?:the )?(?:next|coming|agle) (\\d+) ${U}\\b`, (m) => ({ from: "current_date", to: `current_date + 1 + interval '${m[1]} ${unit(m[2])}s'`, months: unit(m[2]) === "month" ? Number(m[1]) : undefined }));
  on("\\b(?:in |for |of )?(?:the )?(?:next|coming|upcoming|following|aane wale)(?: few)? (?:months|mahine)\\b", () => ({ from: M, to: null }));
  on(`\\b(?:between |from |in |of |for )?${MON}${YR} (?:and|to|till|until|vs|versus|with|se|aur) (?:in )?${MON}${YR}(?: tak)?\\b`, (m) => { const [y2, b] = start(m[3], m[4], today), [y0, a] = start(m[1], m[2] ?? m[4], today), y1 = y0 * 12 + a > y2 * 12 + b ? y2 - 1 : y0; const lo = y1 * 12 + a, hi = y2 * 12 + b; return hi - lo > 11 ? null : { from: first(y1, a), to: first(y2, b + 1), by: / (and|vs|versus|with|aur) /i.test(m[0]) && hi - lo === 1 ? "month" : undefined }; });
  on(`\\b(?:in |on |of |during )?(?:the )?(first|1st|second|2nd|third|3rd|fourth|4th|last) week of ${MON}${YR}\\b`, (m) => { const [y, i] = start(m[2], m[3], today), f = first(y, i), k = ["first", "1st", "second", "2nd", "third", "3rd", "fourth", "4th"].indexOf(m[1].toLowerCase()); return k < 0 ? { from: `${first(y, i + 1)}::date - 7`, to: first(y, i + 1) } : { from: `${f}::date + ${Math.floor(k / 2) * 7}`, to: `${f}::date + ${Math.floor(k / 2) * 7 + 7}` }; });
  const day = (d: string, m: string, y?: string): Period | null => { const [yy, i] = start(m, y, today), x = `${yy}-${String(i + 1).padStart(2, "0")}-${d.padStart(2, "0")}`; return Number(d) < 1 || Number(d) > 31 ? null : { from: `'${x}'`, to: `'${x}'::date + 1` }; };
  on(`\\b(?:on |of |from )?(?:the )?(\\d{1,2})(?:st|nd|rd|th)? (?:of )?${MON}${YR}\\b`, (m) => day(m[1], m[2], m[3])); on(`\\b(?:on |of |from )?${MON} (\\d{1,2})(?:st|nd|rd|th)?(?:[ ,]+(20\\d\\d))?\\b`, (m) => day(m[2], m[1], m[3]));
  on("\\b(?:on |of |from )?(\\d{1,2})[-/.](\\d{1,2})[-/.](20\\d\\d)\\b", (m) => (Number(m[2]) < 13 ? day(m[1], MONTHS[Number(m[2]) - 1], m[3]) : null));
  on(`\\b(?:since|after|from) ${MON}${YR}\\b`, (m) => { const [y, i] = start(m[1], m[2], today); return { from: first(y, /^after/i.test(m[0]) ? i + 1 : i), to: null }; });
  on(`\\b(?:before|until|till|upto) ${MON}${YR}\\b`, (m) => { const [y, i] = start(m[1], m[2], today); return { from: null, to: first(y, /^before/i.test(m[0]) ? i : i + 1) }; });
  on(`\\b(?:in |for |of |during |month of )?(?:the month of )?${MON}${YR}(?: month| me| mein)?\\b`, (m) => { if (/^may$/i.test(m[0].trim())) return null; const [y, i] = start(m[1], m[2], today); return { from: first(y, i), to: first(y, i + 1) }; });
  on(`\\b(?:in |for |of )?(?:this|current|is) (month|week|year|mahine|hafte|saal|quarter)(?:'?s)?\\b`, (m) => { const u = m[1] === "quarter" ? "quarter" : unit(m[1]), n = u === "quarter" ? "3 months" : `1 ${u}`, f = `date_trunc('${u}', current_date)`; return { from: f, to: `${f} + interval '${n}'` }; });
  on(`\\b(?:in |for |of )?(?:the )?(?:last|previous|past|pichle|pichhle|gaye) (month|week|year|quarter|mahine|hafte|saal)(?:'?s)?\\b`, (m) => { if (m[1] === "quarter") return { from: "date_trunc('quarter', current_date) - interval '3 months'", to: "date_trunc('quarter', current_date)" }; const u = unit(m[1]), f = `date_trunc('${u}', current_date)`; return { from: `${f} - interval '1 ${u}'`, to: f }; });
  on(`\\b(?:in |for |of )?(?:the )?(?:next|coming|agle|agla) (month|week|year|mahine|hafte|saal)(?:'?s)?\\b`, (m) => { const u = unit(m[1]), f = `date_trunc('${u}', current_date)`; return { from: `${f} + interval '1 ${u}'`, to: `${f} + interval '2 ${u}s'` }; });
  on("\\b(today|aaj)(?:'?s)?\\b", () => ({ from: "current_date", to: "current_date + 1" })); on("\\byesterday(?:'?s)?\\b", () => ({ from: "current_date - 1", to: "current_date" })); on("\\btomorrow\\b", () => ({ from: "current_date + 1", to: "current_date + 2" }));
  on("\\b(?:in |of |for )?(20[23]\\d)\\b", (m) => ({ from: `'${m[1]}-01-01'`, to: `'${Number(m[1]) + 1}-01-01'` }));
  return { text: t, p };
}
const within = (col: string, p: Period) => { const f = p.months && /month$/.test(col) ? `${M} + interval '1 month'` : p.from, to = p.months && /month$/.test(col) ? `${M} + interval '${p.months + 1} months'` : p.to; return [f && `${col} >= ${f}`, to && `${col} < ${to}`].filter(Boolean).join(" AND "); };

/* ---- what each list can be filtered by ---- */
type Tb = "parts" | "purchases" | "receipts" | "part_vendors" | "stock" | "stock_moves" | "bom" | "projections" | "customer_orders" | "sales" | "plans" | "production" | "complaints" | "tasks" | "files" | "containers" | "vendors" | "customers" | "shortages" | "employees" | "development" | "development_checklist" | "development_issues" | "crs" | "software" | "stock_to_count" | "approvals" | "line_rejections" | "capa" | "waiting";
const PART: Tb[] = ["parts", "purchases", "receipts", "part_vendors", "stock", "stock_moves", "shortages", "stock_to_count", "line_rejections", "capa"], RND: Tb[] = ["development", "development_checklist", "development_issues", "crs"], GOOD: Tb[] = ["projections", "customer_orders", "sales", "plans", "production", "complaints"];
const DATE: Partial<Record<Tb, string>> = { purchases: "po_date", receipts: "received_date", projections: "month", customer_orders: "delivery_date", sales: "dispatch_date", plans: "needed_on", production: "planned_date", complaints: "received_date", tasks: "due_date", files: "uploaded_on", containers: "eta", stock_moves: "moved_on", shortages: "needed_on", employees: "joined_on", development: "target_launch", development_checklist: "due_date", development_issues: "raised_on", software: "added_on", approvals: "since", line_rejections: "rejected_on", capa: "raised_on" };
/** One word in every form it is written in: boxes and box, batteries and battery. */
export const stem = (w: string) => (w.length > 4 && /ies$/.test(w) ? w.slice(0, -3) : w.length > 4 && /(x|ch|sh|ss)es$/.test(w) ? w.slice(0, -2) : w.length > 3 && /[^s]s$/.test(w) ? w.slice(0, -1) : w);
/** A short word has to begin a word of the name: LED is not in SEALED. */
const one = (col: string, w: string) => (/^[a-z]{1,3}$/.test(w) && /name|product/.test(col) ? `${col} ~* '(^|[^a-z])${w}'` : `${col} ILIKE '%${esc(w)}%'`);
const like = (col: string, v: string) => { const ws = v.split(/\s+/).filter(Boolean); return ws.length === 1 ? one(col, stem(ws[0])) : `(${ws.map((w) => one(col, stem(w))).join(" AND ")})`; };
const eq = (col: string, v: string[]) => (v.length === 1 ? `${col} = '${esc(v[0])}'` : `${col} IN (${v.map((x) => `'${esc(x)}'`).join(", ")})`);

/** Is there a part or product with all of these words? Each has to begin a word of its name. */
const cuts = new Map<string, string[][]>();
export function inNames(names: string, ws: string[]) { let all = cuts.get(names); if (!all) { all = names.split(" | ").map((x) => x.split(/[^a-z0-9.]+/)); cuts.set(names, all); } return ws.every((w) => w.length > 2 || /\d/.test(w)) && all.some((y) => ws.every((w) => y.some((z) => z.startsWith(w) || (w.length > 4 && z.includes(w))))); }

/** The condition that a found name or code becomes in a list, or null when the list cannot be asked for it. */
export function place(t: Tb, x: Found, d: Names, inside = false, asPart = false): string | null {
  const v = Array.isArray(x.value) ? x.value : [x.value], good = (c: string) => d.products?.includes(c);
  if (x.t === "rnd") return RND.includes(t) ? eq("product_code", v) : null;
  if (x.letter) { const c = `LIKE '${x.letter}-%'`; if (t === "vendors") return `vendor IN (SELECT vendor FROM part_vendors WHERE part_code ${c})`; if (t === "files") return `belongs_to ${c}`; if (t === "bom") return `part_code ${c}`; if (GOOD.includes(t)) return d.products?.some((p) => p.startsWith(`${x.letter}-`)) ? `product_code ${c}` : null; return PART.includes(t) ? `part_code ${c}` : null; }
  if (t === "development" && (x.t === "code" || x.t === "name")) return x.t === "name" ? like("product", String(x.value)) : `(${v.map((c) => `codes ILIKE '%${esc(c)}%'`).join(" OR ")})`;
  if (RND.includes(t)) { if (x.t === "code") return `product_code IN (SELECT product_code FROM development WHERE ${v.map((c) => `codes ILIKE '%${esc(c)}%'`).join(" OR ")})`; return x.t === "name" ? like("product", String(x.value)) : null; }
  if (t === "software") return x.t === "code" ? `(${eq("product_code", [...new Set(v.flatMap((c) => [c, c.replace(/^([A-Za-z]+-\d+).*$/, "$1")]))])})` : x.t === "name" ? like("product", String(x.value)) : null;
  if (t === "approvals") return x.t === "vendor" ? `about ILIKE '%${esc(String(x.value).toLowerCase())}%'` : x.t === "code" ? eq("number", v) : null;
  if ((t === "vendors") && (x.t === "code" || x.t === "name" || x.t === "category")) { const c = place("part_vendors", x, d); return c && `(${x.t === "code" ? "" : `${like("supplies", String(x.value))} OR `}vendor IN (SELECT vendor FROM part_vendors WHERE ${c}))`; }
  if (x.t === "code") {
    if (t === "files") return eq("belongs_to", [...new Set(v.flatMap((c) => [c, c.replace(/^([A-Za-z]+-\d+).*$/, "$1")]))]);
    if (t === "bom") return eq(v.every(good) ? "product_code" : "part_code", v);
    if (GOOD.includes(t)) return v.every(good) ? eq("product_code", v) : null;
    if (PART.includes(t)) return inside && v.every(good) ? `part_code IN (SELECT part_code FROM bom WHERE ${eq("product_code", v)})` : eq("part_code", v);
    return null;
  }
  if (x.t === "name") { const n = String(x.value), ws = n.split(/\s+/).map(stem), inOne = (names: string) => inNames(names, ws), prod = inOne(d.productNames ?? ""), part = inOne(d.partNames ?? d.names);
    if (t === "files") return `(${like("about", n)} OR ${like("file_name", n)})`;
    if (t === "bom") return like(prod && !asPart ? "product" : "part_name", n);
    if (t === "complaints") return prod ? like("product", n) : `(${like("problem", n)} OR ${like("faulty_part", n)})`;
    if (GOOD.includes(t)) return prod ? like("product", n) : null;
    if (PART.includes(t)) return inside && prod ? `part_code IN (SELECT part_code FROM bom WHERE ${like("product", n)})` : part || (t === "parts" && prod) ? like("part_name", n) : null;
    return null; }
  if (x.t === "category") { const n = String(x.value), c = like("category", n);
    if (t === "parts") return `(${c} OR ${like("part_name", n)})`; if (t === "vendors") return like("supplies", n);
    if (t === "bom" || PART.includes(t)) return `(${like("part_name", n)} OR part_code IN (SELECT part_code FROM parts WHERE ${c}))`; return null; }
  if (x.t === "vendor") { const c = `'%${esc(String(x.value).toLowerCase())}%'`; if (["purchases", "receipts", "part_vendors", "vendors", "shortages", "line_rejections", "capa"].includes(t)) return `vendor ILIKE ${c}`; if (t === "containers") return `supplier ILIKE ${c}`; if (["parts", "stock", "bom", "stock_moves"].includes(t)) return `part_code IN (SELECT part_code FROM part_vendors WHERE vendor ILIKE ${c})`; return null; }
  if (x.t === "customer") return ["projections", "sales", "customer_orders", "complaints", "customers"].includes(t) ? `customer ILIKE '%${esc(String(x.value).toLowerCase())}%'` : null;
  if (x.t === "person") return t === "tasks" ? `person ILIKE '%${esc(String(x.value).toLowerCase())}%'` : null;
  if (x.t === "number") { const n = String(x.value), po = /\/PO-/i.test(n); if (po) return t === "purchases" || t === "receipts" ? eq("po_number", [n]) : null; return t === "purchases" || t === "plans" ? eq("plan_number", [n]) : null; }
  return null;
}

/* ---- words ---- */
const DIM = ["department", "stage", "month", "vendor", "customer", "product", "parts", "person", "category", "week", "year", "date", "status", "order"];
const KINDS: [RegExp, string][] = [[/\bspec(ification)?s?( sheets?)?\b/, "Specification sheet"], [/\biqc (check ?list|sheet)s?\b/, "IQC checklist"], [/\bpqc( (check ?list|sheet)s?)?\b/, "PQC checklist"], [/\boqc( (check ?list|sheet)s?)?\b/, "OQC checklist"], [/\bcir( sheets?)?\b/, "CIR sheet"], [/\b(work instructions?|wi)\b/, "Work instruction"], [/\b(work ?flow charts?|flow ?charts?|work ?flow)\b/, "Workflow chart"], [/\b(softwares?|firmwares?)\b/, "Software"], [/\b(photos?|images?|pictures?|pics?)\b/, "Photo"], [/\bcustomer po (files?|pdfs?|documents?)\b/, "Customer PO"]];
/** "without a vendor" and the like: conditions on the list of parts. */
const NO = "\\b(?:without|no|not? having|(?:do(?:es)?|did|have|has|is|are)(?: not|nt)(?: have| has)?|(?:which|that|who) (?:do not|dont|have no|has no)(?: have)?|missing|bina|zero|with no|having no)(?: (?:a|an|any|the|listed|set))? ";
const FLAGS: [RegExp, string][] = [
  [new RegExp(NO + "vendors?(?: (?:listed|set|assigned|linked|name|entered|mentioned|yet|in it|at all))*\\b"), "vendor_count = 0"], [/\bvendor(?:s| name)? (?:is |are )?(?:not (?:listed|set|there|entered|assigned)|missing|nahi(?: hai| hain)?)\b/, "vendor_count = 0"], [/\b(?:jinka|jinke|jiska) (?:koi )?vendor nahi(?: hai| hain)?\b/, "vendor_count = 0"],
  [new RegExp(NO + "(?:price|prices|cost|rate)(?: (?:set|entered|yet))*\\b"), "price IS NULL"], [/\b(?:price|cost|rate) (?:is |are )?(?:not (?:set|there|entered)|missing|nahi(?: hai| hain)?)\b/, "price IS NULL"], [/\b(?:jinki|jinka|jiska|jiski) (?:koi )?(?:price|rate) nahi(?: hai| hain)?\b/, "price IS NULL"],
  [new RegExp(NO + "(?:spec|specs|specification|specifications)(?: sheets?)?\\b"), "NOT has_spec_sheet"], [new RegExp(NO + "iqc(?: check ?lists?| sheets?)?\\b"), "NOT has_iqc_checklist"],
  [new RegExp(NO + "(?:country|source|origin)\\b"), "country IS NULL"], [/\b(?:country|source) (?:is |are )?(?:not (?:set|known|entered)|missing|nahi(?: hai)?)\b/, "country IS NULL"],
  [new RegExp(NO + "stock\\b"), "stock <= 0"], [/\bout of stock\b|\bstock (?:is )?(?:khatam|zero|nil|0|finished|over|empty)\b|\b(?:zero|nil|0) stock\b/, "stock <= 0"],
  [/\b(?:more than one|more than 1|multiple|several|two or more|2 or more|many) vendors?\b/, "vendor_count > 1"], [/\b(?:only |just )?(?:have |has |with |from )?(?:only |just |a )?(?:one|1|single) vendor\b/, "vendor_count = 1"], [/\b(?:with|have|has|having) (?:a )?price\b/, "price IS NOT NULL"],
  [/\b(?:which|that) (?:are|is) in stock\b|\bwith stock\b/, "stock > 0"]];
const LIMITS: [RegExp, string][] = [[/\b(?:less than|below|under|lower than|kam se kam|fewer than)(?: rs)? (\d[\d,]*)\b/, "<"], [/\b(?:more than|above|over|greater than|higher than)(?: rs)? (\d[\d,]*)\b/, ">"], [/\b(?:at least|minimum) (\d[\d,]*)\b/, ">="]];

/* ---- the answer ---- */
interface Spec { t: Tb; where?: string[]; /** what is added up: [SQL, name], the main one first */ sum: [string, string][]; avg?: [string, string][]; count?: [string, string]; list: string; by?: string; desc?: boolean; /** when nothing says how to look at it */ plain?: string[]; top?: string; cols?: Partial<Record<string, string[]>> }
const PARTS2 = ["part_code", "part_name"], GOOD2 = ["product_code", "product"];
const SPEC: Record<string, Spec> = {
  purchase: { t: "purchases", sum: [["sum(ordered)", "quantity"], ["count(DISTINCT po_number)", "pos"], ["sum(amount)", "amount"]], avg: [["round(avg(ordered), 1)", "average_ordered"], ["count(*)", "orders"]], count: ["count(DISTINCT po_number)", "pos"], list: "po_number, po_date, vendor, part_code, part_name, ordered, received, pending, amount, status", by: "po_date", desc: true, plain: ["vendor"], top: "parts" },
  pending: { t: "purchases", where: ["pending > 0"], sum: [["sum(pending)", "pending"], ["count(DISTINCT po_number)", "pos"]], count: ["count(DISTINCT po_number)", "pos"], list: "po_number, po_date, vendor, part_code, part_name, ordered, received, pending, delivery_due", by: "delivery_due", top: "vendor" },
  overdue: { t: "purchases", where: ["pending > 0", "delivery_due < current_date"], sum: [["sum(pending)", "pending"], ["count(DISTINCT po_number)", "pos"]], count: ["count(DISTINCT po_number)", "pos"], list: "po_number, vendor, part_code, part_name, pending, delivery_due, current_date - delivery_due AS days_late", by: "delivery_due", top: "vendor" },
  days: { t: "purchases", where: ["days_to_first_receipt IS NOT NULL"], sum: [["round(avg(days_to_first_receipt), 1)", "average_days"], ["count(*)", "deliveries"]], list: "po_number, po_date, vendor, part_code, part_name, first_received_on, days_to_first_receipt", by: "po_date", desc: true, plain: ["vendor"], top: "vendor" },
  timeline: { t: "purchases", sum: [], list: "po_number, po_date, vendor, part_code, part_name, ordered, first_received_on, days_to_first_receipt", by: "po_date", desc: true },
  paid: { t: "purchases", where: ["unit_price IS NOT NULL"], sum: [], list: "po_number, po_date, vendor, part_code, part_name, unit_price", by: "po_date", desc: true },
  receipt: { t: "receipts", sum: [["sum(quantity)", "quantity"], ["count(DISTINCT grn_number)", "grns"]], avg: [["round(avg(quantity), 1)", "average_received"], ["count(*)", "receipts"]], count: ["count(DISTINCT grn_number)", "grns"], list: "grn_number, received_date, vendor, part_code, part_name, quantity, iqc_result", by: "received_date", desc: true, top: "parts" },
  waiting: { t: "receipts", where: ["iqc_result = 'Waiting'"], sum: [["sum(quantity)", "quantity"], ["count(DISTINCT grn_number)", "grns"]], count: ["count(DISTINCT grn_number)", "grns"], list: "grn_number, received_date, vendor, part_code, part_name, quantity", by: "received_date" },
  rejected: { t: "receipts", sum: [["sum(rejected)", "rejected"], ["sum(quantity)", "received"], ["round(100.0 * sum(rejected) / nullif(sum(quantity), 0), 1)", "rejected_percent"]], list: "grn_number, received_date, vendor, part_code, part_name, quantity, rejected", by: "received_date", desc: true, plain: ["parts", "vendor"], top: "parts" },
  projection: { t: "projections", sum: [["sum(quantity)", "quantity"]], avg: [["round(avg(quantity), 1)", "average_quantity"]], list: "month, customer, product_code, product, quantity", by: "month", plain: ["month", "product"], top: "product" },
  sales: { t: "sales", sum: [["sum(quantity)", "quantity"], ["count(DISTINCT dispatch_number)", "dispatches"]], avg: [["round(avg(quantity), 1)", "average_quantity"], ["count(*)", "dispatches"]], count: ["count(DISTINCT dispatch_number)", "dispatches"], list: "dispatch_number, dispatch_date, customer, product_code, product, quantity, invoice_number", by: "dispatch_date", desc: true, plain: ["product"], top: "product" },
  customer_order: { t: "customer_orders", sum: [["sum(quantity)", "quantity"], ["count(DISTINCT po_number)", "pos"]], count: ["count(DISTINCT po_number)", "pos"], list: "po_number, po_date, customer, product_code, product, quantity, delivery_date", by: "delivery_date", top: "customer" },
  plan: { t: "plans", sum: [["sum(quantity)", "quantity"], ["count(*)", "plans"]], count: ["count(*)", "plans"], list: "plan_number, product_code, product, quantity, needed_on, container_number, status", by: "needed_on", top: "product" },
  production: { t: "production", sum: [["sum(produced)", "produced"], ["count(*)", "vouchers"]], avg: [["round(avg(produced), 1)", "average_produced"]], count: ["count(*)", "vouchers"], list: "voucher_number, planned_date, product_code, product, planned, produced, status", by: "planned_date", desc: true, plain: ["product"], top: "product" },
  complaints: { t: "complaints", sum: [["count(*)", "complaints"]], count: ["count(*)", "complaints"], list: "complaint_number, received_date, customer, product_code, product, problem, status", by: "received_date", desc: true, top: "product" },
  tasks: { t: "tasks", sum: [["count(*)", "tasks"]], count: ["count(*)", "tasks"], list: "task, person, due_date, status", by: "due_date", top: "person" },
  containers: { t: "containers", sum: [["count(*)", "containers"]], count: ["count(*)", "containers"], list: "container_number, status, supplier, shipped_on, eta, reached_factory_on", by: "eta" },
  files: { t: "files", sum: [["count(*)", "files"]], count: ["count(*)", "files"], list: "file_name, kind, belongs_to, uploaded_on, state, file_id", by: "kind" },
  vendors: { t: "vendors", sum: [["count(*)", "vendors"]], count: ["count(*)", "vendors"], list: "code, vendor, supplies, location, parts_count", by: "vendor" },
  contact: { t: "vendors", sum: [], list: "vendor, contact_person, phone, email, location", by: "vendor" },
  customers: { t: "customers", sum: [["count(*)", "customers"]], count: ["count(*)", "customers"], list: "code, customer, brand, contact_person, phone", by: "customer" },
  part_vendors: { t: "part_vendors", sum: [["count(DISTINCT part_code)", "parts"]], count: ["count(DISTINCT vendor)", "vendors"], list: "part_code, part_name, vendor, is_main", by: "part_code" },
  short: { t: "shortages", sum: [["count(*)", "parts_short"]], count: ["count(*)", "parts_short"], list: "part_code, part_name, shortage, to_order, in_store, on_order, unit, needed_on, vendor", by: "needed_on, part_code", top: "vendor" },
  employees: { t: "employees", sum: [["count(*)", "employees"]], count: ["count(*)", "employees"], list: "employee_code, employee, department, position, joined_on, status", by: "employee", top: "department" },
  development: { t: "development", sum: [["count(*)", "products"]], count: ["count(*)", "products"], list: "product_code, product, category, stage, stage_name, status, bis, target_launch, open_issues", by: "stage, product_code", top: "stage" },
  rnd_check: { t: "development_checklist", sum: [["count(*)", "items"]], count: ["count(*)", "items"], list: "product_code, product, stage, item, status, owner, due_date", by: "product_code, stage", top: "product" },
  rnd_issues: { t: "development_issues", sum: [["count(*)", "issues"]], count: ["count(*)", "issues"], list: "product_code, issue_no, issue, severity, owner, status, raised_on, target_date", by: "raised_on", desc: true, top: "product" },
  crs: { t: "crs", sum: [["count(*)", "fields_filled"]], count: ["count(*)", "fields_filled"], list: "product_code, section, parameter, value, unit, remarks", by: "product_code, section, parameter", top: "product" },
  software: { t: "software", sum: [["count(*)", "versions"]], count: ["count(*)", "versions"], list: "product_code, product, version, ic, status, file_name, added_on", by: "added_on", desc: true, top: "product" },
  to_count: { t: "stock_to_count", sum: [["count(*)", "parts_to_count"]], count: ["count(*)", "parts_to_count"], list: "part_code, part_name, old_figure, unit, note", by: "part_code" },
  approvals: { t: "approvals", sum: [["count(*)", "waiting"]], count: ["count(*)", "waiting"], list: "what, number, about, since", by: "since" },
  line_rejected: { t: "line_rejections", sum: [["sum(quantity)", "rejected"]], list: "rejected_on, voucher_number, part_code, part_name, quantity, defect, verdict, vendor, status", by: "rejected_on", desc: true, top: "parts" },
  capa: { t: "capa", sum: [["count(*)", "capas"]], count: ["count(*)", "capas"], list: "capa_number, raised_on, vendor, part_code, part_name, problem, due_date, status", by: "raised_on", desc: true, top: "vendor" },
  waiting_work: { t: "waiting", sum: [["sum(waiting)", "waiting"]], list: "area, work, waiting, oldest", by: "oldest" },
  parts: { t: "parts", sum: [["count(*)", "parts"]], count: ["count(*)", "parts"], list: "part_code, part_name, category, country, main_vendor, stock", by: "part_code" },
  stock: { t: "parts", sum: [["sum(stock)", "stock"]], list: "part_code, part_name, stock, unit", by: "part_code" },
  price: { t: "parts", sum: [], avg: [["round(avg(price), 1)", "average_price"], ["count(price)", "parts"]], list: "part_code, part_name, price, currency, main_vendor", by: "part_code" },
  bom: { t: "bom", sum: [["sum(quantity)", "quantity"]], count: ["count(DISTINCT part_code)", "parts"], list: "product_code, part_code, part_name, quantity, unit, country, critical", by: "part_code" },
};
const COLS: Record<string, Partial<Record<Tb, string[]>> & { all?: string[] }> = {
  vendor: { purchases: ["vendor"], receipts: ["vendor"], part_vendors: ["vendor"], parts: ["main_vendor"], shortages: ["vendor"], line_rejections: ["vendor"], capa: ["vendor"] }, department: { employees: ["department"] }, stage: { development: ["stage", "stage_name"], development_checklist: ["stage"] }, customer: { projections: ["customer"], sales: ["customer"], customer_orders: ["customer"], complaints: ["customer"] },
  product: { projections: GOOD2, sales: GOOD2, customer_orders: GOOD2, plans: GOOD2, production: GOOD2, complaints: GOOD2, bom: GOOD2, development_checklist: GOOD2, development_issues: GOOD2, crs: GOOD2, software: GOOD2 }, parts: { line_rejections: PARTS2, purchases: PARTS2, receipts: PARTS2, bom: PARTS2, projections: GOOD2, sales: GOOD2, production: GOOD2 }, person: { tasks: ["person"] }, category: { parts: ["category"], stock: ["category"], shortages: ["category"], stock_to_count: ["category"], development: ["category"] },
  order: { purchases: ["po_number", "po_date"], receipts: ["po_number"], customer_orders: ["po_number"] },
  status: { purchases: ["status"], tasks: ["status"], plans: ["status"], complaints: ["status"], production: ["status"], containers: ["status"], sales: ["status"], development: ["status"], development_checklist: ["status"], capa: ["status"], employees: ["status"] },
};

export interface Composed { sql: string; used: string[] }
/** What a question says: its words, and the values in it. */
export interface Parsed { text: string; ws: string[]; names: Found[]; lost: string[]; found: Found[]; flags: string[]; p: Period | null; limit: { op: string; n: number } | null; kind: string | null; country: string | null; critical: boolean; n: number | null; many: number | null; docs: boolean; plural: boolean; box: string | null; /** a condition on employees: the department or the name */ staff?: string | null }
export function parse(r: Read, d: Names, today = new Date()): Parsed {
  let text = " " + r.text.toLowerCase().replace(/[’']s\b/g, "").replace(/[’']/g, "").replace(/[?!.,;:]+(?=\s|$)/g, " ").replace(/\s+/g, " ") + " ";
  text = text.replace(/^\s*open (?=(?:the|my|all) )/, " ").replace(/\bsells? (?:us|to us)\b|\bselling (?:us|to us)\b/g, "vendor").replace(/\bsuppliers?\b/g, "vendor").replace(/\bsales? (projections?|forecasts?)\b/g, "projection").replace(/\b(?:left|remaining|lying|available|bacha|bache) (?:in|with|at)(?: the| our)? (?:store|stock|godown|us)\b/g, "stock").replace(/\b(?:to|must) (?:do|finish|complete)\b/g, "tasks pending");
  if (/\bwhen (?:will|should|shall|would|is|are|does)\b|\bkab (?:tak )?(?:aayega|ayega|aayegi|aayenge|milega|pahuchega|pahunchega)\b/.test(text)) text = text.replace(/\b(?:come|coming|arrive|arriving|reach|reaching|delivered|deliver|delivery|expected|due|aayega|ayega|aayegi|aayenge|milega|pahuchega|pahunchega|get|receive)\b/g, "pending delivery");
  text = text.replace(/\b(?:will|should) (?:arrive|come|reach|be (?:delivered|here|received))\b/g, "pending delivery").replace(/\b(?:in |on )?which (months?|vendors?|customers?)\b(?=\s*$)/g, "each $1").replace(/\b(?:how|kitna|kitne din|kitne) late\b/g, "lateness");
  text = text.replace(/\bpurchased? parts?\b/g, "parts").replace(/\bbest\b(.*\bquality\b)/, "lowest rejection percent $1").replace(/\bworst\b(.*\bquality\b)/, "highest rejection percent $1").replace(/\bquality\b(?=.*$)/, (x) => (/rejection percent/.test(text) ? "" : x)).replace(/\brates?\b/g, /reject/.test(text) ? "percent" : "price").replace(/\b(?:banane|banana) ke liye\b/g, "make").replace(/\b(imported|import)\b(?= (?:parts?|items?|material|components?))/g, "from china").replace(/\b(local|indigenous)\b(?= (?:parts?|items?|material|components?))/g, "from india");
  if (/rejection percent/.test(text)) text = text.replace(/\b(?:for |in |on |by )?quality\b/g, " "); text = text.replace(/\b(?:still |yet )?to come\b|\bnot (?:yet )?(?:come|arrived|received|delivered)\b(?: yet)?|\bnahi (?:aaya|aya|aayi|aaye|mila)\b/g, " pending "); let box: string | null = null; text = text.replace(/\b([a-z]{4})[ -]?(\d{6,7})\b/, (_, a, b) => { box = `container_number ILIKE '%${a}%${b}%'`; return " container "; });
  text = text.replace(/\br ?& ?d\b|\br and d\b/g, "rnd").replace(/\bparts? (?:which |that |jo )?(?:are |is |we are )?(?:missing|short|not enough)\b|\bshortages?\b|\b(?:which|what) parts? (?:do|should|must) (?:we|i) (?:need to )?order\b|\bparts? to order\b|\bkaun ?se parts? kam\b/g, " short ")
    .replace(/\bline rejections?\b|\brejected (?:on|in|at) (?:the )?(?:line|production)\b/g, " linerejected ").replace(/\b(?:old stock|stock) (?:which is |still |left )*(?:to|not yet|not) (?:be )?(?:count|counted|confirm|confirmed)\b|\bparts? (?:still |left )*to count\b/g, " tocount ")
    .replace(/\bwhat(?: all)? (?:is|are) (?:waiting|pending) (?:for|on|with) me\b|\bmy (?:pending )?work\b|\bwhat do i have to do(?: today)?\b/g, " waitingwork ").replace(/\b(?:software|firmware) versions?\b|\bversions? of (?:the )?(?:software|firmware)\b/g, " softversion ").replace(/\bworks? (?:in|at)\b(?= )/g, " staff ").replace(/\b(?:under|in) development\b/g, "development");
  const dep = [...(d.departments ?? [])].sort((a, b) => b.length - a.length).find((x) => /\b(?:staff|employees?|workers?|people)\b/.test(text) && new RegExp(`\\b(?:in|of|from|the)? ?${x.toLowerCase().replace(/[^a-z0-9 ]/g, ".")}\\b`).test(text)); if (dep) { text = text.replace(dep.toLowerCase(), " ").replace(/\bpeople\b/, "employees"); }
  const who = (d.employees ?? []).find((x) => x.length > 4 && text.includes(` ${x.toLowerCase()} `)); if (who && !r.found.some((x) => x.t === "person")) text = text.replace(who.toLowerCase(), " staff ");
  const flags: string[] = []; let kind: string | null = null, limit: { op: string; n: number } | null = null;
  for (const [re, c] of FLAGS) { const m = re.exec(text); if (m && !flags.includes(c)) { flags.push(c); text = text.replace(re, " "); } }
  const when = period(text, today); text = when.text; const p = when.p;
  for (const [re, op] of LIMITS) { const m = re.exec(text); if (m && !limit) { limit = { op, n: Number(m[1].replace(/,/g, "")) }; text = text.replace(re, " "); } }
  for (const [re, k] of KINDS) if (!kind && re.test(text)) { kind = k; text = text.replace(re, " <kind> "); }
  const docs = /\b(how many|number of|count of|kitne|kitni) (?:\w+ )?(pos?|purchase orders?|orders?|grns?|receipts|dispatch(?:es)?|deliveries|times|vouchers|parts?|vendors?|customers?|products?|plans?|complaints?|tasks?|files?|documents?|containers?)\b/.exec(text), plural = /\b(orders|pos|dispatches|deliveries|receipts|grns|complaints|vouchers|plans)\b/.test(text);
  let country: string | null = null; text = text.replace(/\b(?:from |of |in |made in )?(china|chinese|india|indian)\b/g, (_, c) => { country = /^ch/.test(c) ? "China" : "India"; return " <country> "; });
  text = text.replace(/\b(critical|ccl)( components?| parts?| items?)?( list)?\b/g, " <critical> parts "); const critical = text.includes("<critical>");
  let n: number | null = null; const make = /\b(?:for |of )?(\d[\d,]*) (?:pieces?|pcs|units?|nos|sets?|<code>|<name>|speakers?)\b/.exec(text) ?? /\bfor (\d[\d,]*)\b/.exec(text);
  // words → what they mean; a run of other words is a name
  const raw = toks(text), ws: string[] = [], names: Found[] = []; let run: string[] = [];
  const known = (w: string) => w[0] === "<" || /^(linerejected|tocount|waitingwork|softversion)$/.test(w) || w in MORE || inWordsKnown(w) || inWordsKnown(w.replace(/s$/, "")) || /^\d+$/.test(w);
  const lost: string[] = []; let glue = false; const flush = () => { if (!run.length) return; if (run.length === 1 && run[0] === "speaker") { run = []; ws.push("product"); return; } const or = glue; glue = false; const v = run.join(" "), cat = d.categories?.find((c) => c.toLowerCase().split(/\s+/).map(stem).join(" ") === run.map(stem).join(" ")); run = []; if (cat) { names.push({ t: "category", value: cat.toLowerCase(), or }); ws.push("<category>"); return; }
    const st = v.split(" ").map(stem); if (!inNames(d.names, st)) { const some = v.split(" ").filter((x) => !/^(speakers?|models?|wali|types?)$/.test(x)); if (some.length && some.length < v.split(" ").length && inNames(d.names, some.map(stem))) { names.push({ t: "name", value: some.join(" "), ok: true, or }); ws.push("<name>"); } else if (some.length) lost.push(v); else ws.push("product"); return; } names.push({ t: "name", value: v, ok: true, or }); ws.push("<name>"); };
  for (const w of raw) { const cont = run.length > 0 && /^[a-z0-9]+$/.test(w) && d.names.includes(`${run.join(" ")} ${stem(w)}`); if (!known(w) || cont) { run.push(w); continue; } flush(); if (/^(and|or|aur|ya)$/.test(w)) { glue = names.length > 0; continue; } if (/^\d+$/.test(w)) { if (n === null) n = Number(w); else lost.push(w); ws.push("<n>"); continue; } for (const x of (MORE[w] ?? SAME[w] ?? w).split(" ")) if (x === "much" && ws[ws.length - 1] === "how") ws[ws.length - 1] = "how much"; else if (x && (!STOP.has(x) || w in MORE)) ws.push(x); } flush(); for (let i = ws.length - 1; i >= 0; i--) if (ws[i] === "how") ws.splice(i, 1);
  // a word that is only the name of the code beside it says nothing new: "J6 philips"
  const coded = r.found.filter((x) => x.t === "code").flatMap((x) => x.value as string[]); if (coded.length) for (const x of [...names]) if (x.t === "name" && coded.every((c) => String(x.value).split(" ").every((w) => (d.byCode[c] ?? "").toLowerCase().includes(stem(w))))) { names.splice(names.indexOf(x), 1); ws.splice(ws.indexOf("<name>"), 1); }
  return { text, ws, names, lost, found: r.found.filter((x) => ["code", "number", "vendor", "customer", "person", "rnd"].includes(x.t) || !!x.letter), flags, p, limit, kind, country, critical, n, many: make ? Number(make[1].replace(/,/g, "")) || null : null, docs: !!docs, plural, box, staff: dep ? `department = '${esc(dep)}'` : who ? `employee = '${esc(who)}'` : null };
}

/** The same question in other words, said by the AI: the words are the AI's, every value stays the person's own. */
export function restated(own: Parsed, ai: Parsed): Parsed {
  const has = (x: Found) => String(x.value).split(/\s+/).every((w) => own.text.includes(stem(w))), names = own.names.length ? own.names : ai.names.filter(has);
  const kinds = new Set([...own.found, ...names].map((x) => `<${x.t}>`)), ws = ai.ws.filter((w) => w[0] !== "<" || w === "<kind>" || w === "<n>"); if (own.n === null && own.many === null) for (let i = ws.length - 1; i >= 0; i--) if (ws[i] === "<n>") ws.splice(i, 1);
  return { ...ai, kind: own.kind ?? ai.kind, ws: [...ws, ...kinds, ...(own.p ? ["<period>"] : []), ...(own.country ? ["<country>"] : []), ...(own.critical ? ["<critical>"] : []), ...(own.n !== null && !ws.includes("<n>") && own.many === null && !own.limit ? ["<n>"] : [])], names, found: own.found, lost: [], p: own.p, limit: own.limit, country: own.country, critical: own.critical, box: own.box, staff: own.staff, n: own.n, many: own.many, flags: ai.flags.length ? ai.flags : own.flags };
}

/** Words that decide what a question is about. What the AI says again must have each of them, and may not bring in a value of its own. */
const WEIGHT = ["stock", "price", "vendor", "customer", "rejected", "complaints", "tasks", "container", "projection", "sales", "produced", "plan", "documents", "iqc", "bom", "contact", "overdue", "days", "value", "average", "top", "least", "closed", "approval", "last", "without"];
const LIKE: Record<string, string[]> = { vendor: ["<vendor>", "staff", "part_vendors", "contact", "days", "purchase", "receipt", "order"], customer: ["<customer>", "sales", "projection"], produced: ["production", "plan"], plan: ["produced", "production", "needed"], documents: ["<kind>"], iqc: ["rejected", "<kind>"], bom: ["used", "needed"], value: ["price", "purchase"], last: ["when"], price: ["value"], sales: ["delivery"], days: ["overdue"], without: ["pending", "rejected", "overdue"] };
export function agrees(own: Parsed, ai: Parsed): boolean {
  if (own.kind && ai.kind !== own.kind) return false;
  if (ai.lost.length || ai.found.some((x) => !own.found.some((y) => y.t === x.t && String(y.value) === String(x.value)))) return false;
  if (ai.names.some((x) => !String(x.value).split(/\s+/).every((w) => own.text.includes(stem(w))))) return false;
  if (ai.flags.some((f) => /vendor|price|stock|country/.test(f) && !own.flags.includes(f) && !own.ws.includes("without") && !own.lost.length)) return false;
  const said = new Set([...ai.ws, ...(ai.kind ? ["<kind>"] : []), ...(ai.flags.length ? ["without", "vendor", "price", "stock"] : [])]);
  return WEIGHT.every((w) => !own.ws.includes(w) || said.has(w) || (LIKE[w] ?? []).some((x) => said.has(x)));
}

export function compose(q: Parsed, d: Names): Composed | null {
  const { text, ws, names, lost, flags, p, limit, kind, country, critical, docs, plural, box, many: pieces } = q, n = q.n, make = pieces !== null, extra: string[] = [];
  if (lost.length > 1) return null;
  const P = new Set(ws), has = (...x: string[]) => x.some((y) => P.has(y)), found = [...q.found, ...names], K = (t: string) => found.some((x) => x.t === t), thing = K("code") || K("name") || K("category") || K("rnd");
  const productsOnly = found.filter((x) => x.t === "code").length > 0 && found.filter((x) => x.t === "code").every((x) => (x.value as string[]).every((c) => d.products?.includes(c)));
  const isGood = productsOnly || names.some((x) => x.t === "name" && (d.productNames ?? "").includes(stem(String(x.value))) && !(d.partNames ?? "").includes(stem(String(x.value))));

  /* the subject */
  const eaten = new Set<string>(["<rnd>", "<code>", "<name>", "<category>", "<vendor>", "<customer>", "<person>", "<number>", "<period>", "<country>", "<critical>", "<kind>", "want"]), eat = (...x: string[]) => x.forEach((y) => eaten.add(y));
  let s: string | null = null; const inside = has("parts", "material", "used", "bom");
  const ASKED = ["stock", "price", "vendor", "country", "category"].filter((x) => P.has(x));
  if (lost.length === 1 && (K("rnd") || productsOnly) && ws.every((w) => w[0] === "<" || ["much", "how much", "product", "crs", "when"].includes(w))) { s = "crs"; return `${lost[0]}`.length > 2 ? { sql: `SELECT product_code, section, parameter, value, unit, remarks FROM crs WHERE ${[...found.filter((x) => x.t === "rnd" || x.t === "code").map((x) => place("crs", x, d)), `(${lost[0].split(" ").map((w) => `parameter ILIKE '%${esc(stem(w))}%'`).join(" AND ")})`].join(" AND ")} ORDER BY section, parameter`, used: ws } : null; }
  if (has("waitingwork")) { s = "waiting_work"; eat("waitingwork", "pending", "tasks"); }
  else if (has("tocount")) { s = "to_count"; eat("tocount", "stock", "parts", "pending", "how much"); }
  else if (has("linerejected")) { s = "line_rejected"; eat("linerejected", "parts", "material", "rejected"); }
  else if (has("capa")) { s = "capa"; eat("capa", "vendor"); if (has("pending", "overdue")) { extra.push("closed_on IS NULL"); if (has("overdue")) extra.push("due_date < current_date"); eat("pending", "overdue"); } }
  else if (has("softversion") || (kind === "Software" && has("version", "last"))) { s = "software"; eat("softversion", "version", "documents", "last", "product", "pending", "now"); if (has("last") && thing) return done(`SELECT ${SPEC.software.list} FROM software`, [], "software", "ORDER BY added_on DESC LIMIT 1"); }
  else if (has("crs")) { s = "crs"; eat("crs", "product", "documents", "sheet"); }
  else if ((has("staff") && !has("tasks", "task")) || (has("department") && has("how much", "person"))) { s = "employees"; eat("staff", "person", "when", "joined", "date", "who"); if (q.staff) { extra.push(q.staff); if (!has("each")) eat("department"); } if (!/^employee/.test(q.staff ?? "") && !has("left")) extra.push("status = 'Active'"); }
  else if (has("development", "launch", "bis", "stage") || (K("rnd") && ws.every((w) => w[0] === "<" || ["status", "complaints", "checklist", "pending", "documents"].includes(w)))) { eat("development", "launch", "bis", "stage", "product", "status", "when", "date", "where");
    if (has("complaints")) { s = "rnd_issues"; eat("complaints"); if (has("pending")) { extra.push("closed_on IS NULL"); eat("pending"); } } else if (has("checklist") || (has("tasks", "task") && !K("person"))) { s = "rnd_check"; eat("checklist", "tasks", "task", "documents"); if (has("pending")) { extra.push("status NOT IN ('Closed', 'N/A')"); eat("pending"); } } else { s = "development"; if (!thing && has("development") && !has("each")) extra.push("stage < 6"); if (n !== null && has("stage")) { eat("<n>"); extra.push(`stage = ${n}`); } } }
  else if (has("short") && !make && n === null && !isGood) { s = "short"; eat("short", "parts", "material", "vendor", "stock", "who", "needed"); }
  else if (has("approval") && !has("order", "purchase") && !thing) { s = "approvals"; eat("approval", "pending", "who", "bom", "parts", "without"); if (has("bom")) extra.push("what = 'BOM change'"); else if (has("parts")) extra.push("what = 'Part'"); }
  else if (thing && names.concat(q.found).some((x) => x.letter) && has("stock") && has("how much") && !p && !limit && !flags.length && !has("value", "price", "rejected", "purchase", "order", "receipt", "each", "average", "top", "least")) { s = "parts"; eat("stock", "how much", "parts", "material", "vendor"); return done("SELECT count(*) AS part_codes, count(*) FILTER (WHERE stock > 0) AS in_stock, sum(stock) AS total_stock FROM parts", [], "parts", ""); }
  else if (/\blateness\b/.test(text)) { eat("late", "receipt", "delivery", "material", "vendor", "order", "how much"); s = "late"; const x = done("SELECT vendor, count(*) AS deliveries, count(*) FILTER (WHERE first_received_on > delivery_due) AS late, round(avg(first_received_on - delivery_due), 1) AS average_days_after_due FROM purchases", ["first_received_on IS NOT NULL", "delivery_due IS NOT NULL"], "purchases", "GROUP BY 1 ORDER BY 4 DESC"); return x; }
  else if (thing && has("country") && !p && !has("purchase", "order", "how much", "bom", "used")) { eat("country", "receipt", "where", "parts", "material", "vendor"); s = "parts"; return done("SELECT part_code, part_name, category, country, main_vendor FROM parts", [], "parts", "ORDER BY part_code"); }
  else if (thing && ASKED.length > 1 && !p && !has("purchase", "order", "last", "how much", "average", "top", "least", "used", "bom", "days", "receipt", "pending", "projection", "sales", "rejected") && !productsOnly) { eat("stock", "price", "vendor", "country", "category", "parts", "material", "who", "where"); s = "parts"; return done("SELECT part_code, part_name, stock, unit, price, currency, main_vendor, country FROM parts", [], "parts", "ORDER BY part_code"); }
  else if ((kind || has("documents")) && !flags.length) { s = "files"; eat("documents", "sheet", "checklist", "parts", "product", "last"); if (kind) extra.push(`kind = '${kind}'`); }
  else if (has("complaints")) { s = "complaints"; eat("complaints", "customer", "product", "receipt", "parts", "count"); if (has("last")) eat("days"); if (has("pending", "without")) { extra.push("status <> 'Closed'"); eat("pending", "without", "closed"); } else if (has("closed")) { extra.push("status = 'Closed'"); eat("closed"); } }
  else if (has("tasks", "task") || (K("person") && !has("order"))) { s = "tasks"; eat("staff", "tasks", "task", "do", "work", "date", "due", "person", "delivery"); if (has("closed", "complete")) { extra.push("status = 'Closed'"); eat("closed", "complete"); } else if (has("pending")) { extra.push("status = 'Open'"); eat("pending"); } if (has("overdue")) { extra.push("status = 'Open'", "due_date < current_date"); eat("overdue", "pending"); } }
  else if (has("needed") && n === null && has("product") && !productsOnly && names.some((x) => !isGoodName(x) || x.t === "category")) { s = "bom"; eat("needed", "product", "used"); }
  else if (make && (productsOnly || names.some(isGoodName)) && (has("order", "purchase", "material", "parts", "needed") || (names.some((x) => !isGoodName(x)) && !has("stock"))) && !has("produced", "sales", "projection", "plan") && !p) return needed();
  else if (has("needed") || (has("make") && n !== null && (isGood || names.some(isGoodName)))) { return productsOnly || names.some(isGoodName) ? needed() : null; }
  else if (has("container")) { s = "containers"; eat("container", "delivery", "receipt", "where", "status", "when", "pending", "vendor"); if (has("pending")) extra.push("reached_factory_on IS NULL"); }
  else if (has("plan")) { s = "plan"; eat("plan", "production", "produced", "product", "make"); if (has("closed")) { extra.push("status = 'Closed'"); eat("closed"); } else if (has("cancelled")) { extra.push("status = 'Cancelled'"); eat("cancelled"); } else { extra.push(has("pending") || !thing ? "status = 'Open'" : "status <> 'Cancelled'"); eat("pending"); } }
  else if (has("projection") || (has("want") && (K("customer") || isGood) && !has("order", "purchase", "sales", "stock", "bom", "produced", "complaints"))) { if (has("sales", "purchase", "receipt")) return null; s = "projection"; eat("projection", "want", "order", "customer", "product"); if (has("produced", "production", "against", "compare", "stock", "pending")) return null; }
  else if ((has("order") && (has("customer") || K("customer"))) || (has("customer") && has("delivery")) || (isGood && !productsOnly && has("order") && has("delivery", "pending") && !has("parts", "material", "vendor"))) { if (has("without")) return null; s = "customer_order"; eat("order", "customer", "receipt", "delivery", "due", "pending", "when", "material"); if (has("overdue")) { extra.push("delivery_date < current_date"); eat("overdue"); } else if (has("next") && !p) { extra.push("delivery_date >= current_date"); eat("next"); } }
  else if (has("customer") && has("purchase") && !K("customer") && !has("order")) { s = "sales"; eat("customer", "purchase", "product"); }
  else if (has("sales") && K("vendor") && !K("customer") && !has("customer")) { s = "receipt"; eat("sales", "material", "when", "date"); }
  else if (has("sales") || (K("customer") && has("delivery", "receipt", "issued"))) { s = "sales"; eat("sales", "customer", "delivery", "product", "issued", "receipt", "invoice"); if (has("value", "projection", "produced", "purchase", "against")) return null; }
  else if (has("make") && has("product") && !has("how much", "top", "least", "sum", "when") && !p && n === null) { s = "parts"; eat("make", "product"); extra.push("type = 'Finished good'"); }
  else if (has("produced", "production", ...(n === null && !p ? ["make"] : [])) && !(docs && has("receipt", "order", "complaints"))) { s = "production"; eat("produced", "production", "product", "make"); if (has("pending")) { extra.push("status <> 'Completed'"); eat("pending"); } }
  else if (has("rejected")) { if (has("stock")) { s = "stockrej"; eat("rejected", "stock", "material", "parts"); } else { s = "rejected"; eat("rejected", "iqc", "material", "receipt", "rate", "parts"); if (!has("each", "how much", "sum", "rate", "top", "least")) extra.push("rejected > 0"); } }
  else if (has("iqc")) { s = "waiting"; eat("iqc", "pending", "material", "parts"); eat("without", "receipt"); if (!has("pending", "without")) return null; }
  else if (has("approval")) { s = "purchase"; extra.push("status = 'To approve'"); eat("approval", "pending", "order", "purchase"); }
  else if (has("overdue")) { s = "overdue"; if (limit && has("days")) eat("days"); eat("overdue", "delivery", "order", "purchase", "material", "pending", "receipt", "vendor"); if (has("without")) return null; }
  else if (has("days") && has("last") && has("order", "purchase") && /\b(?:take|took|taken|reach|come|came|deliver\w*)\b/.test(text)) { eat("days", "last", "order", "purchase", "how much", "receipt", "delivery"); s = "timeline"; return done(`SELECT ${SPEC.timeline.list} FROM purchases`, [], "purchases", "ORDER BY po_date DESC LIMIT 1"); }
  else if (has("days") && has("last") && has("order", "purchase")) { s = "since"; eat("days", "last", "order", "purchase", "how much"); return done("SELECT po_number, po_date, current_date - po_date AS days_ago, vendor, part_code, part_name, ordered FROM purchases", [], "purchases", "ORDER BY po_date DESC LIMIT 1"); }
  else if (has("days") && !has("stock")) { s = "days"; if (has("who")) eat("who"); eat("days", "delivery", "receipt", "order", "vendor", "purchase", "average", "material", "issued"); }
  else if (has("when") && (has("order", "issued", "purchase")) && has("receipt", "delivery")) { s = "timeline"; eat("when", "order", "issued", "purchase", "receipt", "delivery", "vendor", "material", "date"); }
  else if ((has("receipt") && !has("pending")) || (has("delivery") && !has("pending", "without") && (!has("when") || has("last")))) { if (has("without")) { s = "pending"; eat("without", "receipt", "order", "purchase", "material", "parts", "pending"); } else { s = "receipt"; eat("receipt", "material", "delivery", "vendor", "purchase", "count"); if (docs) eat("produced", "make"); if (K("number")) eat("order", "against"); if (has("issued")) return null; if (has("purchase", "order") && !K("number")) return null; } }
  else if (has("pending") || (has("without") && has("complete")) || (has("delivery") && has("when"))) { s = "pending"; eat("pending", "without", "complete", "order", "purchase", "material", "delivery", "vendor", "parts", "when", "come", "receipt"); }
  else if (has("contact", "address")) { s = "contact"; eat("contact", "vendor", "address", "who", "material", "parts"); }
  else if (has("price") && has("last") && thing) { s = "paid"; eat("price", "purchase", "value", "order", "vendor"); }
  else if (has("price") && has("stock") && !has("value", "purchase", "order")) { eat("price", "stock", "parts", "material", "how much"); s = "parts"; return done("SELECT part_code, part_name, stock, unit, price, currency FROM parts", [], "parts", "ORDER BY part_code"); }
  else if (has("price") && !has("purchase", "order")) { s = "price"; eat("price", "parts", "material", "stock"); if (has("stock")) return null; extra.push("price IS NOT NULL"); }
  else if (has("used", "bom") || (isGood && has("parts", "material") && !has("vendor", "stock", "purchase", "order"))) { s = "bom"; eat("used", "bom", "parts", "material", "product", "where", "make", "vendor"); }
  else if (has("who") && thing && has("purchase", "order", "vendor") && !p && !has("last", "top", "least")) { s = "part_vendors"; eat("who", "purchase", "order", "vendor"); }
  else if (flags.length && has("purchase") && has("parts") && !p && !has("how much", "sum")) { s = "parts"; eat("purchase", "parts", "material"); }
  else if (has("purchase") && inside && isGood && K("vendor") && !p && !has("how much", "sum", "when")) { s = "part_vendors"; eat("purchase", "parts", "material"); }
  else if (has("top", "least") && has("vendor") && has("parts") && !has("purchase", "order") && !thing && !p) { s = "vendors"; eat("top", "least", "vendor", "parts", "how much"); return done("SELECT vendor, parts_count, supplies FROM vendors", [], "vendors", `ORDER BY parts_count ${has("top") ? "DESC" : "ASC"} ${firsts()}`); }
  else if (docs && has("parts") && K("vendor") && has("purchase", "vendor") && !p && !thing) { eat("purchase", "parts", "vendor"); s = "part_vendors"; return done("SELECT count(DISTINCT part_code) AS parts FROM part_vendors", [], "part_vendors", "", ["how much", "sum"]); }
  else if (has("top", "least") && has("customer")) { s = "sales"; }
  else if (has("top", "least") && has("vendor") && !has("purchase", "order", "stock")) { s = "purchase"; }
  else if (has("purchase", "order", "issued") || (has("value") && !has("stock")) || K("number")) { s = "purchase"; eat("purchase", "order", "issued", "material", "value", "when", "date", "vendor", "against", "status"); if (has("parts")) eat("parts"); }
  else if (has("stock")) { s = "stock"; eat("stock", "parts", "material", "left"); if (has("value")) { s = "stockvalue"; eat("value"); } }
  else if (K("vendor") && ws.every((x) => x === "<vendor>" || x === "vendor") && !/\b(?:suppl\w+|gives?|gave|provides?|deti|deta|dete|makes?|aata|milta)\b/.test(text)) { s = "contact"; eat("vendor"); }
  else if (has("vendor") && (thing || K("vendor")) && !flags.length && !country) { if (has("last")) { s = "receipt"; eat("vendor", "last", "count"); } else { s = "part_vendors"; eat("vendor", "parts", "who", "material", "make"); } }
  else if (has("who") && thing) { s = "part_vendors"; eat("who", "make"); }
  else if (country && has("parts") && !thing && !K("vendor")) { s = "parts"; eat("vendor", "parts", "receipt"); }
  else if (has("vendor") && !flags.length) { s = "vendors"; eat("vendor"); }
  else if (K("vendor") && ws.every((x) => x === "<vendor>")) s = "contact";
  else if (has("customer")) { s = "customers"; eat("customer"); }
  else if (K("vendor") && (has("purchase", "parts", "material"))) { s = "part_vendors"; eat("parts", "material", "purchase"); }
  else if (has("parts", "product", "material") || flags.length || country || critical || K("category") || (K("code") && !P.size) || (thing && ws.every((w) => w[0] === "<"))) { s = "parts"; eat("parts", "product", "material"); }
  else if (has("country") && thing) { s = "parts"; eat("country", "receipt", "where", "parts", "material"); }
  if (!s) return null;
  if (K("category")) eat("category");
  if (lost.length) { if ((s !== "vendors" && s !== "contact") || !new RegExp(`\\b(?:in|from|near|of|at) ${lost[0]}\\b`).test(text)) return null; extra.push(`location ILIKE '%${esc(lost[0])}%'`); }
  if (P.has("without") && !eaten.has("without")) return null;
  if (box) { if (s !== "containers" && s !== "plan") return null; eat("container"); extra.push(box); }

  if (s === "stockrej") return done("SELECT part_code, part_name, quantity, unit FROM stock", ["store = 'Rejected'"], "stock", "ORDER BY quantity DESC", ["how much", "sum"]);
  if (s === "stockvalue") return has("how much", "sum") || thing || !has("each") ? done("SELECT category, sum(stock * price) AS value FROM parts", ["price IS NOT NULL"], "parts", "GROUP BY 1 ORDER BY 2 DESC", ["how much", "sum", "each", "category"]) : done("SELECT category, sum(stock * price) AS value FROM parts", ["price IS NOT NULL"], "parts", "GROUP BY 1 ORDER BY 2 DESC", ["each", "category"]);
  const S = SPEC[s], t = S.t;
  if (s === "bom") {
    const asPart = has("product", "where") && !(isGood && productsOnly);
    if (!thing) return null;
    if (asPart && !productsOnly) return done("SELECT DISTINCT product_code, product FROM bom", [], "bom", "ORDER BY 1", [], true);
    const parts = found.filter((x) => (x.t === "code" && !(x.value as string[]).every((c) => d.products?.includes(c))) || x.t === "category" || (x.t === "name" && !isGoodName(x)));
    if (!found.some((x) => (x.t === "code" && (x.value as string[]).every((c) => d.products?.includes(c))) || (x.t === "name" && isGoodName(x)))) return null;
    if (has("how much", "sum")) return parts.length ? done("SELECT part_code, part_name, sum(quantity) AS quantity FROM bom", [], "bom", "GROUP BY 1, 2", ["how much", "sum"]) : done("SELECT count(DISTINCT part_code) AS parts FROM bom", [], "bom", "", ["how much", "sum"]);
    return done("SELECT part_code, part_name, sum(quantity) AS quantity, unit, country, critical FROM bom", [], "bom", "GROUP BY 1, 2, 4, 5, 6 ORDER BY 1");
  }

  /* how to look at it */
  const dims: string[] = []; const at = ws.map((w, i) => (w === "each" ? i : -1)).filter((i) => i >= 0);
  for (const i of at) { const a = ws[i + 1], b = ws[i - 1]; if (DIM.includes(a) && !dims.includes(a)) dims.push(a); else if (DIM.includes(b) && !dims.includes(b)) dims.push(b); else if (i === ws.length - 1 || ws[i + 1][0] === "<") { /* "each of them" */ } }
  if (at.length) { eat("each"); if (at.length > 1) for (const w of ws) if (DIM.includes(w) && !dims.includes(w) && !eaten.has(w)) dims.push(w); if (!dims.length) return null; }
  if (has("compare") || p?.by) { eat("compare"); if (!dims.length) { const two = (["vendor", "customer", "person", "code", "name"] as const).find((x) => found.filter((y) => y.t === x).length > 1); if (two) dims.push(two === "code" || two === "name" ? (COLS.product[t] ? "product" : "parts") : two); else if (p) dims.push(p.by ?? "month"); else { const all = ws.find((x) => DIM.includes(x) && COLS[x]?.[t]); if (!all) return null; dims.push(all); } } }
  if (s === "days" && thing && !dims.length && (has("vendor") || has("who"))) dims.push("vendor");
  const best = has("top") ? "DESC" : has("least") ? "ASC" : null;
  if (best) { eat("top", "least", "who"); if (has("top") && has("least")) return null; if (!dims.length) { const w = ws.find((x) => DIM.includes(x) && (COLS[x]?.[t] || x === "month")) ?? S.top; if (w) { dims.push(w); eat(w); } } }
  const measure = has("value") ? S.sum.find((x) => x[1] === "amount") : null; if (has("value") && !measure && s !== "purchase" && s !== "paid") return null;
  const lines: string[] = [], group: string[] = [];
  for (const w of dims) { eat(w); if (w === "month" || w === "week" || w === "year" || w === "date") { const c = DATE[t]; if (!c) return null; const x = w === "date" ? c : t === "projections" && w === "month" ? "month" : `date_trunc('${w}', ${c})::date`; lines.push(x === w ? x : `${x} AS ${w === "date" ? "day" : w}`); group.push(x); } else { const c = COLS[w]?.[t]; if (!c) return null; lines.push(...c); group.push(...c); } }
  // month first, then the thing
  const main = best ? (measure ?? S.sum[0]) : null, sums = S.sum.filter((x) => x !== measure); if (measure) sums.unshift(measure);
  const shown = s === "purchase" ? [sums.find((x) => x[1] === "pos")!, ...sums.filter((x) => x[1] !== "pos")] : sums;
  const num = (l: [string, string][]) => l.map(([e, a]) => `${e} AS ${a}`).join(", ");
  if (limit) { const c = s === "stock" || s === "parts" ? "stock" : s === "price" ? "price" : s === "days" ? "days_to_first_receipt" : s === "overdue" ? "current_date - delivery_due" : s === "purchase" ? "ordered" : s === "pending" ? "pending" : s === "receipt" || s === "sales" || s === "projection" ? "quantity" : null; if (!c) return null; extra.push(`${c} ${limit.op} ${limit.n}`); }
  const total = has("how much", "sum", "count") || (has("value") && !dims.length && s === "purchase" && !has("when", "date", "last", "order")); if (total) eat("how much", "sum", "count");
  const whole = !thing && !K("number") && !dims.length && !total && !has("average") && !limit && (s === "purchase" ? has("order") && !/\b(?:what|everything|kya|which parts?)\b/.test(text) : false);
  if (whole) { const l = has("last"); eat("last", "when", "date", "status"); return done(`SELECT po_number, po_date, vendor, status, count(*) AS parts, sum(ordered) AS quantity, sum(amount) AS amount FROM purchases`, [], t, `GROUP BY 1, 2, 3, 4 ORDER BY 2 DESC, 1 DESC${l ? ` LIMIT ${took(n) ?? (plural ? 10 : 1)}` : ""}`); }
  if (has("last") && !thing && !dims.length && !total && n === null && !plural && (s === "receipt" || s === "sales")) { const k = s === "receipt" ? "grn_number" : "dispatch_number"; eat("last", "when", "date"); const x = done(`SELECT ${S.list} FROM ${t}`, [], t, ""); if (!x) return null; const w = x.sql.split(" WHERE ")[1]; return { ...x, sql: `SELECT ${S.list} FROM ${t} WHERE ${k} = (SELECT ${k} FROM ${t}${w ? ` WHERE ${w}` : ""} ORDER BY ${S.by} DESC LIMIT 1)` }; }
  if (has("last")) { eat("last"); const c = DATE[t]; if (!c && s !== "paid") return null; if (!dims.length && !total && !has("average")) { eat("when", "date"); return done(`SELECT ${S.list} FROM ${t}`, [], t, `ORDER BY ${s === "files" ? "uploaded_on" : S.by} DESC LIMIT ${took(n) ?? (plural && s !== "paid" ? 10 : 1)}`); } }
  if (has("next") && !p) { const c = DATE[t]; if (!c) return null; eat("next", "when", "date"); extra.push(`${c} >= current_date`); return done(`SELECT ${S.list} FROM ${t}`, [], t, `ORDER BY ${c} LIMIT ${took(n) ?? 1}`); }
  if (has("average") && s !== "days") { if (!S.avg || dims.includes("month")) return null; eat("average"); if (!dims.length && (K("code") || K("name")) && COLS.parts[t] && s !== "price") { const c = COLS.parts[t]!; lines.push(...c); group.push(...c); } return done(`SELECT ${[...lines, num(S.avg)].join(", ")} FROM ${t}`, [], t, `${group.length ? `GROUP BY ${group.map((_, i) => i + 1).join(", ")} ORDER BY ${best ? `${group.length + 1} ${best} NULLS LAST ${firsts()}` : "1"}` : ""}`); }
  if (s === "price" || s === "stock" || s === "parts") {
    if (best) { const c = s === "price" ? "price" : "stock"; if (dims[0] === "category" || dims[0] === "vendor") return null; return done(`SELECT ${S.list} FROM parts`, [], t, `ORDER BY ${c} ${best} NULLS LAST LIMIT ${took(n) ?? (plural || s === "stock" ? 20 : 1)}`, ["product", "parts"]); }
    if (dims.length) return s === "price" ? null : done(`SELECT ${lines.join(", ")}, ${num(S.sum)} FROM parts`, [], t, `GROUP BY ${group.map((_, i) => i + 1).join(", ")} ORDER BY ${group.length + 1} DESC`);
    if (s === "parts" && total) return done("SELECT count(*) AS parts FROM parts", [], t, "");
    if (has("when", "who", "where")) return null;
    if (s === "stock" && total && !thing && !K("vendor")) return null; // pieces and metres are not added up
    return done(`SELECT ${flags.includes("vendor_count = 0") ? "part_code, part_name, category, country, stock" : flags.includes("price IS NULL") ? "part_code, part_name, category, main_vendor" : S.list} FROM parts`, [], t, `ORDER BY ${S.by}`);
  }
  if (!dims.length && docs && S.count) return done(`SELECT ${num([S.count, ...(s === "purchase" ? S.sum.filter((x) => x[1] === "quantity") : [])])} FROM ${t}`, [], t, "");
  if (!dims.length && (total || (s === "days" && (thing || K("vendor"))))) {
    if (!S.sum.length) return null;
    // the name stays beside the number when the question is about one part, product or vendor
    const c = K("vendor") ? COLS.vendor[t] : K("code") || K("name") ? (s === "purchase" || s === "receipt" || s === "pending" || s === "rejected" || s === "days" ? COLS.parts[t] : COLS.product[t]) : null; if (c && !(s === "days" && !K("vendor") && !thing)) { lines.push(...c); group.push(...c); }
    return done(`SELECT ${[...lines, num(shown)].join(", ")} FROM ${t}`, [], t, group.length ? `GROUP BY ${group.map((_, i) => i + 1).join(", ")}` : "");
  }
  const detail = has("when", "date") || thing || K("number") || K("vendor") || K("customer") || has("order", "invoice", "status") || (s === "production" && has("pending"));
  if (!dims.length && S.plain && !(detail && (!["sales", "projection", "days", "rejected", "production"].includes(s) || (s === "production" && has("pending")))) && !has("when", "date", "invoice") && !(s === "purchase" && (extra.length || limit))) { for (const w of S.plain) { if (s === "projection" && w === "month" && p?.to && /1 month|'\d{4}/.test(String(p.from)) && !p.months && !/date_trunc\('year/.test(String(p.from))) continue; if (s === "projection" && w === "product" && K("code") && productsOnly && (found.find((x) => x.t === "code")!.value as string[]).length === 1) continue; if (w === "month") { lines.push("month"); group.push("month"); } else { const c = COLS[w][t]!; lines.push(...c); group.push(...c); } } }
  if (group.length) {
    const g = group.length, timeAt = group.findIndex((x) => /month|date|week|year/.test(x)); const nk = shown.findIndex((x) => x === (main ?? sums[0])) + 1;
    return done(`SELECT ${[...lines, num(shown)].join(", ")} FROM ${t}`, [], t, `GROUP BY ${group.map((_, i) => i + 1).join(", ")} ORDER BY ${best ? `${g + nk} ${best} NULLS LAST ${firsts()}` : timeAt >= 0 ? `${timeAt + 1}${g > 1 ? `, ${g + nk} DESC NULLS LAST` : ""}` : `${g + nk} DESC NULLS LAST${n !== null ? ` LIMIT ${took(n)}` : ""}`}`);
  }
  eat("when", "date", "status", "invoice"); if (has("who") && !["part_vendors", "tasks"].includes(s) && !eaten.has("who")) return null;
  return done(`SELECT ${S.list} FROM ${t}`, [], t, `ORDER BY ${S.by}${S.desc ? " DESC" : ""}`);

  function isGoodName(x: Found) { const ws = String(x.value).split(" ").map(stem); return (d.productNames ?? "").split(" | ").some((y) => ws.every((w) => y.includes(w))); }
  /** The first one, or all that share the first place. */
  function firsts() { return n === null ? "FETCH FIRST 1 ROW WITH TIES" : `LIMIT ${took(n)}`; }
  function took(x: number | null) { if (x !== null) eat("<n>"); return x; }
  function needed(): Composed | null {
    const many = pieces ?? n ?? 1; eat("<n>", "needed", "make", "order", "purchase", "material", "parts", "how much", "product", "sum", "stock", "short");
    const f = found.map((x) => place("bom", x, d)); if (f.some((x) => !x) || p) return null; if (country) f.push(`country = '${country}'`); if (critical) f.push("critical");
    return left() ? null : { sql: `SELECT b.part_code, b.part_name, sum(b.quantity) * ${many} AS needed, max(p.stock) AS stock, greatest(sum(b.quantity) * ${many} - max(p.stock), 0) AS short FROM bom b JOIN parts p ON p.part_code = b.part_code WHERE ${f.map((x) => x!.replace(/\b(product_code|product|part_code|part_name|country|critical)\b(?= (?:=|IN|ILIKE)|$)/g, "b.$1")).join(" AND ")} AND b.type = 'Purchase part' GROUP BY 1, 2 ORDER BY 5 DESC, 1`, used: ws };
  }
  function left() { return ws.some((w) => !eaten.has(w) && w !== "<n>") || (ws.includes("<n>") && !eaten.has("<n>")); }
  function done(select: string, where: string[], tb: Tb, tail: string, more: string[] = [], asPart = false): Composed | null {
    eat(...more); if (left()) return null;
    const all = [...(S0()?.where ?? []), ...where, ...extra];
    const sets: string[][] = []; let was = "";
    for (const x of found) { const c = place(tb, x, d, inside, asPart); if (!c) return null; const same = x.t === was && ["code", "vendor", "customer", "person", "number"].includes(x.t); if ((x.or || same) && sets.length) sets[sets.length - 1].push(c); else sets.push([c]); was = x.t; }
    for (const x of sets) all.push(x.length > 1 ? `(${x.join(" OR ")})` : x[0]);
    if (p) { let c = DATE[tb]; if (!c) return null; if (tb === "purchases" && has("due", "delivery") && s !== "timeline" && s !== "days") c = "delivery_due"; if (tb === "customer_orders" && has("receipt")) c = "po_date"; if (tb === "tasks" && has("closed")) c = "closed_on"; if (tb === "tasks" && has("issued")) c = "given_on"; if (tb === "production" && !has("plan") && s === "production" && !has("pending")) c = "planned_date"; all.push(within(c, p)); }
    if (flags.length || country || critical) {
      const f = [...flags, ...(country ? [`country = '${country}'`] : []), ...(critical ? ["critical"] : [])];
      if (tb === "parts") { all.push(...f); if (flags.length) all.push("type = 'Purchase part'"); } else if (tb === "bom" && !flags.length) all.push(...f); else if (tb === "bom" || PART.includes(tb)) all.push(`part_code IN (SELECT part_code FROM parts WHERE ${f.join(" AND ")})`); else if (tb === "vendors" && !flags.length) all.push(`vendor IN (SELECT v.vendor FROM part_vendors v JOIN parts p ON p.part_code = v.part_code WHERE ${f.map((x) => `p.${x}`).join(" AND ")})`); else return null;
    } else if (tb === "parts" && s === "parts" && !thing && !K("vendor")) all.push(has("product") ? "type = 'Finished good'" : "type = 'Purchase part'");
    return { sql: `${select}${all.length ? ` WHERE ${[...new Set(all)].join(" AND ")}` : ""}${tail ? ` ${tail}` : ""}`.trim(), used: ws };
  }
  function S0() { return s && s in SPEC ? SPEC[s] : null; }
}

import { agrees, compose, inNames, parse, restated, stem } from "./compose";
import { BOARDS, LIBRARY } from "./library";
import { CODE, esc, type Found, type Kind, monthOf, MONTHS, type Names, NUMBERED, plain, type Read, SAME, spell, STOP, toks } from "./words";

export type { Names, Read } from "./words";

/* ---- worked examples: which words are values ---- */
const PEOPLE = ["rohit"], VENDORS = ["alpha cables", "nova circuits", "metro packaging", "delta fasteners", "omega power"], CUSTOMERS = ["star retail", "vista", "orbit"];
interface Slot { t: Kind; v: string; lit: string }
interface Entry { q: string; sql: string; slots: Slot[]; w: string[] }
const entries: Entry[] = LIBRARY.map(([q, sql]) => {
  let f = " " + q.toLowerCase().replace(/[’']/g, "") + " "; const slots: Slot[] = [];
  for (const m of sql.matchAll(/'(%?)([^'%]+)(%?)'/g)) { const v = m[2], l = v.toLowerCase(); if (slots.some((s) => s.v === l)) continue;
    const mo = /^\d{4}-\d\d-01$/.test(v) ? MONTHS[Number(v.slice(5, 7)) - 1] : null;
    if (mo && f.includes(mo)) { slots.push({ t: "month", v: l, lit: v }); f = f.replace(mo, " <month> "); }
    else if (/^[a-z]{1,3}-\d+/i.test(v) && f.includes(l)) { slots.push({ t: "code", v: l, lit: v }); f = f.replace(l, " <code> "); }
    else if (/^g[ae]\/p[ol]-/i.test(v) && f.includes(l)) { slots.push({ t: "number", v: l, lit: v }); f = f.replace(l, " <number> "); }
    else if (m[1] && f.includes(l)) { const t: Kind = VENDORS.includes(l) || /omega/.test(l) ? "vendor" : CUSTOMERS.includes(l) ? "customer" : PEOPLE.includes(l) ? "person" : "name"; slots.push({ t, v: l, lit: v }); f = f.replace(new RegExp(l + "s?"), ` <${t}> `); } }
  const n = [...f.matchAll(/ (\d+) /g)].map((m) => m[1]); if (n.length === 1 && [...sql.matchAll(new RegExp(`(?<![\\d'-])${n[0]}(?![\\d'-])`, "g"))].length) slots.push({ t: "n", v: n[0], lit: n[0] });
  return { q, sql, slots, w: plain(toks(f.replace(/ \d+ /g, " <n> "))) };
});
const vocab = new Set([...entries.flatMap((e) => e.w), ...Object.keys(SAME), ...STOP, ...Object.values(SAME).flatMap((s) => s.split(" ")), "thismonth", "lastmonth", "nextmonth", "thisyear", "thisweek", "nostock", "today", "yesterday", "now", "week", "year", "next", "last", "first", "than", "more", "less", "india", "china", "between", "since", "until", "after", "before", "percent", "percentage", "compare", "zero", "days", "day", "time", "date", "category", "phone", "contact", "email", "address", "location"]);
const df = new Map<string, number>(); for (const e of entries) for (const w of new Set(e.w)) df.set(w, (df.get(w) ?? 0) + 1);
const idf = (w: string) => Math.log(1 + entries.length / (1 + (df.get(w) ?? 0))), len = (ws: string[]) => Math.sqrt([...new Set(ws)].reduce((a, w) => a + idf(w) ** 2, 0)) || 1;
/* ---- the question ---- */
/** Finds the codes, vendors, customers, people, months and part names in a question. Done here, not by the AI. */
export function read(asked: string, d: Names, today = new Date()): Read {
  const q = spell(asked, d);
  let f = " " + q.replace(/[’]/g, "'") + " "; const found: Found[] = []; const take = (t: Kind, text: string | RegExp, value: string | string[], say?: string | null) => { found.push({ t, value, say }); f = f.replace(text, ` <${t}> `); };
  for (const m of f.match(NUMBERED) ?? []) take("number", m, m.toUpperCase());
  for (const m of [...f.matchAll(CODE)]) { const [, l, n] = m; let text = m[0], b: string | undefined = m[3]; if (b && !d.codes.some((c) => c.toUpperCase().endsWith("-" + b!.toUpperCase()))) { text = text.slice(0, -b.length).trimEnd().replace(/-$/, ""); b = undefined; } if (/^(in|of|to|by|top|day|for|and|the|last|next|v)$/i.test(l)) continue; const re = new RegExp(`^${l}[A-Z]?-0*${Number(n)}(-|$)`, "i"), hit = d.codes.filter((c) => re.test(c) && (!b || c.toUpperCase().endsWith("-" + b.toUpperCase()))); if (hit.length) take("code", text, hit.slice(0, 12), hit.length > 1 || hit[0].toUpperCase() !== text.toUpperCase() ? `${text} is ${hit.slice(0, 4).join(", ")}` : null); }
  // a brand written beside a short code: "J6 philips" is JA-006-PH
  const many = found.find((x) => x.t === "code" && x.value.length > 1), brand = many && Object.entries(d.brands ?? {}).find(([l, n]) => { const w = toks(n)[0]; return w && new RegExp(`<code>(?: ke| ka| ki| of| for)? (?:${w}|${l})\\b|\\b${w} <code>`, "i").test(f.replace(/\s+/g, " ")); });
  if (many && brand) { const less = (many.value as string[]).filter((c) => c.toUpperCase().endsWith(`-${brand[0]}`)); if (less.length) { many.value = less; many.say = less.join(", "); const w = toks(brand[1])[0]; f = f.replace(/\s+/g, " ").replace(new RegExp(`<code>(?: ke| ka| ki| of| for)? (?:${w}|${brand[0]})\\b|\\b${w} <code>`, "i"), "<code>"); } }
  for (const c of Object.keys(d.developed ?? {}).sort((a, b) => b.length - a.length)) if (c.length > 2 && !found.length) { const m = new RegExp(`(?<![\\w-])${c.replace(/[^\w ]/g, "\\$&")}(?![\\w-])`, "i").exec(f); if (m) take("rnd", m[0], c); }
  const letter = letterOf(f, asked, d); if (letter) { found.push({ t: "category", value: (d.letters![letter.letter] ?? "").toLowerCase(), say: `${letter.letter} is ${d.letters![letter.letter]}`, letter: letter.letter, ok: true }); f = f.replace(letter.text, letter.to); }
  for (const [t, list] of [["vendor", d.vendors], ["customer", d.customers], ["person", d.people]] as [Kind, string[]][]) for (const n of [...list].sort((a, b) => b.length - a.length)) { const w = toks(n); if (!w.length || w[0].length < 3) continue; for (let k = w.length; k >= 1; k--) { const re = new RegExp("\\b" + w.slice(0, k).join("[^a-z0-9]+") + "\\b", "i"); if (re.test(f) && !(k === 1 && vocab.has(w[0]))) { take(t, f.match(re)![0], n, `${t} ${n}`); break; } } }
  const text = f;
  for (const w of toks(f)) { const i = w === "may" || w === "mar" || w === "dec" || w === "march" ? (new RegExp(`\\b(in|for|of|since|till|until)\\s+${w}\\b`, "i").test(f) ? monthOf(w) : -1) : monthOf(w); if (i >= 0) { const now = today.getMonth(), y = today.getFullYear() + (i - now > 5 ? -1 : i - now < -6 ? 1 : 0); take("month", new RegExp(`\\b${w}\\b(\\s+20\\d\\d)?`, "i"), `${(f.match(new RegExp(`\\b${w}\\b\\s+(20\\d\\d)`, "i")) ?? [])[1] ?? y}-${String(i + 1).padStart(2, "0")}-01`); } }
  for (const m of f.match(/(?<![\w<-])\d+(?![\w>-])/g) ?? []) take("n", new RegExp(`(?<![\\w<-])${m}(?![\\w>-])`), m);
  // words the ERP's own words do not explain are part of a part's or product's name
  const ws = toks(f), names: string[] = []; let run: string[] = []; const names_ = d.names; const flush = () => { if (run.length) { names.push(run.join(" ")); run = []; } };
  const w2: string[] = []; for (const w of ws) { const known = w[0] === "<" || vocab.has(w) || vocab.has(w.replace(/s$/, "")); if (!known || (run.length && names_.includes((run.join(" ") + " " + w).replace(/s$/, "")))) { if (!run.length) w2.push("<name>"); run.push(w); } else { flush(); w2.push(w); } } flush();
  for (const n of names) { const s = n.replace(/s$/, ""); found.push({ t: "name", value: names_.includes(n) ? n : names_.includes(s) ? s : n, ok: (names_.includes(n) || names_.includes(s)) && inNames(names_, n.split(" ").map(stem)) }); }
  // "J6 philips": the word belongs to the name of the product, so it only narrows the codes down
  const code = found.find((x) => x.t === "code" && x.value.length > 1); if (code) for (const x of found.filter((x) => x.t === "name" || x.t === "customer" || x.t === "vendor")) { const w = toks(String(x.value))[0], less = (code.value as string[]).filter((c) => (d.byCode[c] ?? "").toLowerCase().includes(w)); if (less.length && less.length < code.value.length) { code.value = less; code.say = `${(code.say ?? "").split(" is ")[0]} is ${less.join(", ")}`; found.splice(found.indexOf(x), 1); const i = w2.indexOf(`<${x.t}>`); if (i >= 0) w2.splice(i, 1); } }
  return { q, found, w: plain(w2), text };
}
/** "B part codes", "how many Bs", "codes starting with SA", "stock of B": all parts whose code begins with it. */
function letterOf(f: string, asked: string, d: Names): { letter: string; text: string | RegExp; to: string } | null {
  const all = Object.keys(d.letters ?? {}).sort((a, b) => b.length - a.length); if (!all.length) return null; const L = `(${all.join("|")})`, s = "(?:['’]?s|\\s*kes)?";
  const sure = (l: string, raw: string) => raw === raw.toUpperCase() || !/^[aio]$/i.test(l);
  const only = new RegExp(`^\\s*${L}s?\\s*$`, "i").exec(f); if (only) return { letter: only[1].toUpperCase(), text: f, to: " <category> parts " };
  const tries: [RegExp, string][] = [
    [new RegExp(`\\b(?:(?:part )?codes? |parts? |ones? |items? )?(?:which |that |jo )?(?:start(?:s|ing)?|begin(?:s|ning)?) (?:with|from) (?:the letter )?["'“]?${L}["'”]?(?![\\w-])`, "i"), " <category> parts "], [new RegExp(`(?<=^|\\s)${L} se (?:start|shuru)(?: hone wale| hote hain| hai)?`, "i"), " <category> parts "],
    [new RegExp(`(?<=^|\\s)${L}${s}((?: (?:ke|ka|ki|wale|wali))?(?: (?:kitne|kitni|all|total|how many))?) (?=(?:part ?codes?|codes?|series|category|parts?|items?)\\b)`, "i"), " <category>$2 "],
    [new RegExp(`(?<=\\b(?:how many|how much|kitne|kitna|kitni|all|all the|stock of|price of|list of|number of|total|of|for|the) )${L}${s}(?=(?:\\s+(?:are|is|in|do|did|hai|hain|we|have|has|stock|left|there|available|ordered|pending|without|jinka|ke|ka|ki|mein|me)\\b|\\s*[?.!]*\\s*$))`, "i"), " <category> parts "]];
  for (const [re, to] of tries) { const m = re.exec(f); if (m && sure(m[1], m[1])) return { letter: m[1].toUpperCase(), text: re, to }; }
  // a capital on its own in a sentence that is not all capitals: "B stock"
  if (/[a-z]{2}/.test(asked)) { const re = new RegExp(`(?<=^|\\s)(${all.filter((l) => l !== "A" && l !== "BT").join("|")})(?=\\s|[?.!]|$)`), m = re.exec(f); if (m) return { letter: m[1], text: re, to: " <category> parts " }; }
  return null;
}
const fill = (e: Entry, r: Read) => { let sql = e.sql, q = e.q; const left = [...r.found]; for (const s of e.slots) { const i = left.findIndex((x) => x.t === s.t); if (i < 0) continue; const [x] = left.splice(i, 1), vals = Array.isArray(x.value) ? x.value : [x.value];
    if (s.t === "code") sql = vals.length > 1 ? sql.split(`= '${s.lit}'`).join(`IN (${vals.map((v) => `'${esc(v)}'`).join(", ")})`) : sql.split(`'${s.lit}'`).join(`'${esc(vals[0])}'`);
    else if (s.t === "n") sql = sql.replace(new RegExp(`(?<![\\d'-])${s.lit}(?![\\d'-])`, "g"), vals[0]); else sql = sql.replace(new RegExp(`'(%?)${s.lit.replace(/[/.]/g, "\\$&")}(%?)'`, "gi"), (_, a, b) => `'${a}${esc(vals[0].toLowerCase() === vals[0] || s.t === "month" || s.t === "number" ? vals[0] : vals[0].toLowerCase())}${b}'`);
    if (s.t !== "month") q = q.replace(new RegExp(s.v.replace(/[/.]/g, "\\$&"), "i"), vals.length > 1 ? vals.join(" / ") : vals[0]); else q = q.replace(new RegExp(MONTHS[Number(s.lit.slice(5, 7)) - 1], "i"), MONTHS[Number(vals[0].slice(5, 7)) - 1]); }
  return { q, sql, rest: left.length }; };
const typeKey = (l: { t: Kind }[]) => l.map((x) => x.t).sort().join();
/** The worked examples most like the question. */
export function near(r: Read, n = 6) { const w = new Set(r.w), l = len(r.w); return entries.map((e) => { const ew = new Set(e.w); return { e, s: [...w].reduce((a, x) => a + (ew.has(x) ? idf(x) ** 2 : 0), 0) / (l * len(e.w)) }; }).sort((a, b) => b.s - a.s).slice(0, n); }
/** The same question as a worked one, with other values. */
export function direct(r: Read): { sql: string; from: string } | null { if (r.found.some((x) => (x.t === "name" && (!x.ok || String(x.value).length < 4)) || x.letter || x.t === "rnd")) return null; const key = (ws: string[]) => [...new Set(ws)].sort().join(" "), k = key(r.w), t = typeKey(r.found); const e = entries.find((e) => key(e.w) === k && typeKey(e.slots) === t); if (!e) return null; const f = fill(e, r); return f.rest ? null : { sql: f.sql, from: e.q }; }
/** The answer without the AI: a worked example, or put together from the words. */
export function ready(r: Read, d: Names, today = new Date()): string | null { return direct(r)?.sql ?? compose(parse(r, d, today), d)?.sql ?? null; }
/** The answer to the question as the AI said it again. The kind of question comes from the AI, every value from the person. */
export function again(r: Read, said: string, d: Names, today = new Date()): { sql: string; readAs: string } | null {
  // a made-up name out of its own examples ("of alpha cables") says nothing
  const line = said.trim().split("\n")[0].replace(/^standard:\s*/i, "").replace(/[()|]/g, " ").replace(new RegExp(`\\s*\\b(?:of|from|to|for|by)\\s+(?:${[...PEOPLE, ...VENDORS, ...CUSTOMERS].join("|")})\\b`, "gi"), (m) => (r.q.toLowerCase().includes(m.trim().split(/\s+/).slice(1).join(" ").toLowerCase()) ? m : "")).trim(); if (!line || /^none\b/i.test(line)) return null;
  const own = parse(r, d, today), other = read(line, d, today), heard = parse(other, d, today); if (!agrees(own, heard)) return null;
  const both = restated(own, heard), a = compose(both, d); if (!a) return null;
  const words = other.text.replace(/\b(?:of|from|to|for|by|in|at)?\s*<\w+>/g, " "), foreign = words;
  const values = [...both.found.map((x) => (Array.isArray(x.value) ? x.value.slice(0, 3).join(", ") : String(x.value))), ...both.names.map((x) => String(x.value)).filter((v) => !foreign.toLowerCase().includes(v)), ...(both.p?.said && !foreign.includes(both.p.said) ? [both.p.said] : [])];
  return { sql: a.sql, readAs: [foreign.replace(/\s+/g, " ").trim(), ...values].filter(Boolean).join(", ") };
}

/** Several answers side by side, for "purchase dashboard". */
export function board(r: Read) { if (!r.w.includes("dashboard")) return null; return BOARDS.find((b) => b.words.some((w) => r.w.includes(w) || r.w.includes(plain([w])[0]))) ?? BOARDS[0]; }

/** Close questions the ERP can answer without the AI, to choose from. */
export const similar = (all: Read, n = 3, r: Read = { ...all, found: all.found.filter((x) => x.t !== "name" || x.ok) }) => near(r, 12).filter((x) => x.s > 0.3 && !/ all$/.test(x.e.q)).map((x) => fill(x.e, r)).filter((x, i, l) => l.findIndex((y) => y.q === x.q) === i && !/alpha cables|nova circuits|metro packaging|delta fasteners|omega power|star retail|vista|orbit|rohit/i.test(x.q)).slice(0, n).map((x) => x.q);

/** What was asked of the database, in words a person can check. */
export function inWords(whole: string): { where: string; from: string[] } {
  // conditions on the part, asked through another list
  const sql = whole.replace(/ FILTER \(WHERE [^)]*\)/gi, "").replace(/part_code IN \(SELECT part_code FROM bom WHERE ([^()]*(?:\([^()]*\)[^()]*)*)\)/gi, "the product: $1").replace(/(?:part_code|vendor) IN \(SELECT (?:part_code|vendor|main_vendor) FROM \w+ WHERE ([^()]*(?:\([^()]*\)[^()]*)*)\)/gi, "$1");
  const from = [...new Set([...sql.matchAll(/\b(?:FROM|JOIN)\s+([a-z_]+)/gi)].map((m) => m[1].toLowerCase()))];
  const parts = [...sql.matchAll(/\bWHERE\b([\s\S]*?)(?=\bGROUP BY\b|\bORDER BY\b|\bLIMIT\b|\bHAVING\b|$)/gi)].map((m) => m[1]);
  const where = parts.join(" and ").replace(/\(\s*((?:\w+\.)?\w+) ILIKE '%([^']*)%' AND \1 ILIKE '%([^']*)%'\s*\)/gi, "$1 has “$2” and “$3”").replace(/(\w+\.)?(\w+) ILIKE '%([^']*)%'/gi, "$2 has “$3”").replace(/(\w+\.)?(\w+) = '([^']*)'/g, "$2 is $3").replace(/(\w+\.)?(\w+) IN \(([^)]*)\)/gi, (_, _a, c, l) => `${c} is ${String(l).replace(/'/g, "").replace(/, ([^,]*)$/, " or $1")}`)
    .replace(/date_trunc\('month', current_date\)( \+ interval '1 month')/gi, "the start of next month").replace(/date_trunc\('month', current_date\)( - interval '1 month')/gi, "the start of last month").replace(/date_trunc\('(\w+)', current_date\)/gi, "the start of this $1").replace(/current_date/gi, "today").replace(/interval '(\d+) (\w+)'/gi, "$1 $2")
    .replace(/(\w+) LIKE '(\w+)-%'/g, "$1 starts with $2").replace(/(\w+) ~\* '[^']*\)([^')]*)'/g, "$1 has “$2”").replace(/IS NOT NULL/gi, "is filled in").replace(/IS NULL/gi, "is empty").replace(/'(\d{4})-(\d\d)-(\d\d)'(?:::date)?/g, "$3-$2-$1").replace(/ AND \w+ < (\d\d-\d\d-\d{4})/gi, " and before $1").replace(/ < (\d\d-\d\d-\d{4}|the start|today)/g, " before $1").replace(/<>/g, "is not").replace(/>=/g, "from").replace(/\bAND\b/gi, "and").replace(/\bOR\b/gi, "or").replace(/\bNOT\b/gi, "no").replace(/::\w+/g, "").replace(/_/g, " ").replace(/\s+/g, " ").trim();
  return { from, where };
}

/**
 * Turns the words of a customer's PO, with their places on the page, into the fields of the PO form.
 * It knows no fixed layout: labels ("PO No", "Voucher No", "Dated") lead to values beside or below them, and the
 * table is found by its headings. Sums on the page (quantity × rate, total) prove what was read. What cannot be
 * read stays empty; nothing is guessed. Runs on the computer of the user, nothing is sent anywhere.
 */
export interface Word { t: string; x: number; y: number; w: number; h: number; /** Only from a picture: how certain the reader is, 0 to 1. */ c?: number }
export interface PoLine { code: string; text: string; quantity: number | null; rate: number | null; amount: number | null; due_on: string; warn: string[] }
export interface ReadPo { number: string; date: string; delivery: string; buyers: string[]; /** Only the names under "Bill to" or "Buyer", without the signature. */ billed: string[]; gstins: string[]; lines: PoLine[]; total: number | null; notes: string[]; words: string }

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const iso = (y: number, m: number, d: number) => {
  if (y < 100) y += 2000;
  if (y < 2015 || y > 2050 || m < 1 || m > 12 || d < 1 || d > new Date(y, m, 0).getDate()) return "";
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
};
/** The first date in a text, day before month as written in India. "" when there is none. */
export function findDate(s: string): string {
  let m = s.match(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/); if (m) return iso(+m[1], +m[2], +m[3]);
  m = s.match(/\b(\d{1,2})(?:st|nd|rd|th)?[\s\-/.,]*([a-z]{3})[a-z]*[\s\-/.,']*(\d{4}|\d{2})\b/i);
  if (m && MONTHS.includes(m[2].toLowerCase())) return iso(+m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, +m[1]);
  m = s.match(/\b([a-z]{3})[a-z]*[\s.-]*(\d{1,2})(?:st|nd|rd|th)?[\s,-]+(\d{4})\b/i);
  if (m && MONTHS.includes(m[1].toLowerCase())) return iso(+m[3], MONTHS.indexOf(m[1].toLowerCase()) + 1, +m[2]);
  m = s.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b/);
  if (m) return +m[2] > 12 ? iso(+m[3], +m[1], +m[2]) : iso(+m[3], +m[2], +m[1]);
  return "";
}
/** "1,20,500.00", "300 Nos.", "₹ 1,450" → a number; null when the text is not one. */
export function findNumber(s: string): number | null {
  const m = s.replace(/\s+(?=[.,]\d)/g, "").match(/^\W*(?:rs\.?|inr|usd)?\W*(\d[\d,]*(?:\.\d+)?)\s*(?:\/-)?\s*[a-z.()/]*\s*$/i);
  return m ? Number(m[1].replace(/,/g, "")) : null;
}
export const plain = (s?: string | null) => (s ?? "").toUpperCase().replace(/×/g, "X").replace(/[^A-Z0-9]/g, "");
/** A company's name, to compare: without the words that are written differently each time, and signs a scan mixes up made equal. */
export const company = (s?: string | null) => plain((s ?? "").toUpperCase().replace(/\bM\/S\.?/g, " ").replace(/\b(PRIVATE|PVT|LIMITED|LTD|LLP|INC|INDIA|CO|COMPANY|CORPORATION|CORP|THE)\b\.?/g, " ")).replace(/[1L]/g, "I").replace(/0/g, "O");
const GSTIN = /\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]/g;

type Row = Word[];
const right = (c: Word) => c.x + c.w, mid = (c: Word) => c.y + c.h / 2;
const overlap = (a: Word, b: Word) => Math.min(right(a), right(b)) - Math.max(a.x, b.x);
const textOf = (r: Row) => r.map((c) => c.t).join(" ");

/** The words of a scan with the tilt of the paper taken out: the angle at which most words stand on common lines. */
function straighten(words: Word[]): Word[] {
  if (words.length < 6) return words;
  const step = words.map((w) => w.h).sort((a, b) => a - b)[words.length >> 1] / 5, tidy = (k: number) => { const n = new Map<number, number>(); for (const w of words) { const y = Math.round((mid(w) - k * (w.x + w.w / 2)) / step); n.set(y, (n.get(y) ?? 0) + 2); n.set(y + 1, (n.get(y + 1) ?? 0) + 1); n.set(y - 1, (n.get(y - 1) ?? 0) + 1); } return [...n.values()].reduce((a, v) => a + v * v, 0); };
  let best = 0, score = tidy(0); for (let i = -35; i <= 35; i++) { const s = tidy(i / 500); if (s > score * 1.02) { best = i / 500; score = s; } }
  // a tilted line has a taller box than its letters, and every box has a small margin
  return words.map((w) => { const h = Math.max(w.h * 0.6, w.h - Math.abs(best) * w.w); const pad = Math.min(0.25 * w.h, 0.12 * w.w); return { t: w.t, x: w.x + pad, w: w.w - 2 * pad, y: mid(w) - best * (w.x + w.w / 2) - h / 2, h }; });
}
/** "3,150.00 18" is two columns that the PDF wrote in one go. */
const split = (w: Word): Word[] => {
  const t = w.t.trim().replace(/(^|\s)(\d[\d,]*\.\d{2})(?!0+(?:\s|$))(\d{1,2})(?=\s|$)/g, "$1$2 $3").split(/\s+/);
  const date = t.length === 2 && /\d/.test(t[0]) && /^\d{1,2}[-/.](?:[a-z]{3}|\d{1,2})[-/.]\d{2,4}$/i.test(t[1]);
  if (t.length < 2 || !(date || t.some((x) => /^\d[\d,]*\.\d{2}$/.test(x)))) return [w];
  const one = w.w / w.t.trim().length; let at = 0;
  return t.map((x) => { const i = Math.max(at, w.t.trim().indexOf(x, at)); at = i + x.length; return { ...w, t: x, x: w.x + i * one, w: x.length * one }; });
};
/** Words on one height become a row; words that touch become one cell. A scan already comes in whole cells. */
function toRows(words: Word[], scan: boolean): Row[] {
  const rows: Row[] = [];
  for (const w of words.filter((x) => x.t.trim()).flatMap(split).sort((a, b) => mid(a) - mid(b))) {
    const row = rows.slice(-4).find((r) => Math.abs(mid(r[0]) - mid(w)) < 0.45 * Math.min(r[0].h, w.h));
    if (row) row.push({ ...w, t: w.t.trim() }); else rows.push([{ ...w, t: w.t.trim() }]);
  }
  return rows.map((r) => r.sort((a, b) => a.x - b.x).reduce<Row>((out, c) => {
    const last = out[out.length - 1];
    const gap = last ? c.x - right(last) : 0, touch = last && gap < 0.12 * c.h;
    // two figures next to each other are two columns, however narrow the gap
    if (!scan && last && (touch || (gap < 0.42 * Math.min(c.h, last.h) && findNumber(c.t) === null && findNumber(last.t) === null))) { last.t += (touch ? "" : " ") + c.t; last.w = right(c) - last.x; last.h = Math.max(last.h, c.h); } else out.push({ ...c });
    return out;
  }, []));
}

const LABEL = /^(p\.?\s?[o0]\.?\b|purchase order|voucher|order|ref|date|dated|dispatch|destination|terms|mode|other|due|deliver|buyer|vendor|supplier|consignee|invoice|bill|ship|gst|state|contact|phone|email|currency|payment)/i;
/** The value that belongs to a label: after it in the same cell, beside it, or right below it. */
function valueFor(rows: Row[], label: RegExp, take: (s: string) => string, skip: Set<Row>): string {
  for (let i = 0; i < rows.length; i++) {
    if (skip.has(rows[i])) continue;
    for (let j = 0; j < rows[i].length; j++) {
      const c = rows[i][j], m = c.t.match(label); if (!m) continue;
      const here = take(c.t.slice(m.index! + m[0].length).replace(/^[\s.:#&\-–]+/, "")); if (here) return here;
      for (const n of rows[i].slice(j + 1, j + 4)) { if (/^[:\-–]$/.test(n.t)) continue; const v = take(n.t.replace(/^[\s:#]+/, "")); if (v) return v; if (LABEL.test(n.t)) break; }
      const below = rows.slice(i + 1, i + 6).filter((r) => !skip.has(r)).flat().filter((n) => n.y > c.y && mid(n) - mid(c) < 3 * c.h && overlap(n, c) > 0).sort((a, b) => a.y - b.y)[0];
      const v = below && take(below.t); if (v) return v;
    }
  }
  return "";
}
const takeNumber = (s: string) => {
  const t = s.split(/\s+(?:dt\.?|dated?|rev|amend)\b/i)[0].trim(), w = (t.match(/^[A-Z0-9][A-Z0-9/\-_.()]*(?:\s*[/-]\s*[A-Z0-9]+)*/i)?.[0] ?? "").replace(/[.\-/(]+$/, "").replace(/\s+/g, "");
  // "INV 77": a short prefix, a space, then the number
  const apart = /\d/.test(w) ? null : t.match(/^(?!date|dt|page|qty|sl|rs|inr|state|pin)([A-Z]{1,6})\s+(\d[A-Z0-9/-]*)$/i); if (apart && !findDate(apart[2])) return `${apart[1]} ${apart[2]}`;
  return w.length >= 3 && w.length <= 40 && /\d/.test(w) && !findDate(w) && !new RegExp(`^${GSTIN.source}$`).test(w) ? w : "";
};
const NUMBER_LABELS = [/\b(?:p\.?\s?[o0]\.?|purchase order)\s*(?:no|num(?:ber)?|#)\b\.?/i, /\bvoucher\s*no\b\.?/i, /\border\s*(?:no|num(?:ber)?|#|id)\b\.?/i, /^(?:p\.?\s?[o0]\.?|purchase order)\s*[:#]/i, /\bref(?:erence)?\s*no\b\.?(?:\s*&\s*date\.?)?/i];
const DATE_LABELS = [/\b(?:p\.?\s?[o0]\.?|purchase order|order|voucher|document|doc)\s*date(?![a-z])/i, /^dated?(?![a-z])/i, /\bdt(?![a-z])\.?/i, /\bdated(?![a-z])/i];
const DELIVERY = /\b(?:deliver(?:y|ed)?\s*(?:is\s*)?(?:required\s*)?(?:by|on|before|date|dt)|required\s*(?:by|on|date|delivery)|ship(?:ment|ping)?\s*(?:date|by|on)|due\s*date|need(?:ed)?\s*by|etd|material\s*required)(?![a-z])/i;
/** Said in other words: "Delivery schedule 15/01/2027", "to be delivered latest 15 Jan 2027". */
const DELIVERY_ANY = /\bdeliver(?:y|ed|ies)?(?![a-z])(?!\s*(?:note|challan|address|to\b))[^\d\n]{0,40}/i;

type Kind = "sl" | "text" | "code" | "qty" | "due" | "rate" | "amount" | "other";
function kindOf(t: string): Kind | null {
  const s = t.replace(/[\n]+/g, " ").trim().toLowerCase();
  if (/^(s\.?\s*(l|r|no)\b|#$|sl|sr|line|no\.?$|pos\b)/.test(s)) return "sl";
  if (/hsn|sac\b|gst|tax|disc|mrp|%|ean|barcode|cess/.test(s)) return "other";
  if (/\b(qty|qnty|quan\w*)\b/.test(s)) return "qty";
  if (/description|particular|goods|(item|product|material|part|model)\s*name|^(items?|products?|material|details)$/.test(s)) return "text";
  if (/(part|item|material|article|product|sku|model|style|code)\s*(no|code|num|number|id|#)|^(sku|code|article|model)$/.test(s)) return "code";
  if (/\b(due|deliver|delivery|required|ship|etd|date)\b/.test(s)) return "due";
  if (/rate|price|cost/.test(s)) return "rate";
  if (/amount|value|total/.test(s)) return "amount";
  if (/^(per|uom|unit|units|currency)$/.test(s)) return "other";
  return null;
}
interface Col extends Word { kind: Kind }
/** The heading of the product table: a quantity next to a name or a code. Headings may run over two rows. */
function findHeader(rows: Row[]): { at: number; to: number; cols: Col[] } | null {
  for (let i = 0; i < rows.length; i++) {
    if (!rows[i].some((c) => /qty|qnty|quan/i.test(c.t)) || rows[i].filter((c) => (findNumber(c.t) ?? 0) > 0).length * 3 > rows[i].length) continue;
    // the rows of the heading: close to each other, without figures
    const isPart = (r?: Row) => !!r && !r.some((c) => /\d/.test(c.t)) && r.some((c) => kindOf(c.t) || rows[i].some((o) => overlap(o, c) > 0));
    let at = i, to = i;
    // an address above the table is no heading
    const isHead = (r: Row) => r.some((c) => kindOf(c.t)) || r.every((c) => c.t.length <= 14 && !/[,:]/.test(c.t));
    while (at > 0 && i - at < 2 && isPart(rows[at - 1]) && isHead(rows[at - 1]) && mid(rows[at][0]) - mid(rows[at - 1][0]) < 2.2 * rows[i][0].h) at--;
    while (to < rows.length - 1 && to - i < 2 && isPart(rows[to + 1]) && mid(rows[to + 1][0]) - mid(rows[to][0]) < 2.2 * rows[i][0].h) to++;
    const band = rows.slice(at, to + 1), groups: Word[] = [];
    for (const c of band.flat().filter((c) => band.every((r) => r.includes(c) || r.filter((o) => overlap(o, c) > 0).length < 2)).sort((x, y) => x.y - y.y)) {
      const g = groups.find((o) => overlap(o, c) > 0);
      if (g) { const end = Math.max(right(g), right(c)); g.t += ` ${c.t}`; g.x = Math.min(g.x, c.x); g.w = end - g.x; } else groups.push({ ...c });
    }
    const cols: Col[] = groups.map((g) => ({ ...g, kind: kindOf(g.t) ?? "other" })), has = (k: Kind) => cols.some((c) => c.kind === k);
    if (has("qty") && (has("text") || has("code"))) return { at, to, cols: cols.sort((x, y) => x.x - y.x) };
  }
  return null;
}
const columnOf = (c: Word, cols: Col[]) => {
  const fits = (k: Col) => (k.kind === "sl" ? /^\d{1,3}\W?$/.test(c.t) : k.kind === "qty" || k.kind === "rate" || k.kind === "amount" ? findNumber(c.t) !== null : k.kind === "due" ? !!findDate(c.t) : true);
  const gap = (k: Col) => Math.max(0, k.x - right(c), c.x - right(k));
  return cols.filter(fits).sort((a, b) => gap(a) - gap(b) || overlap(c, b) - overlap(c, a))[0];
};
const END = /^(?:sub\s*-?\s*|grand\s*|net\s*|gross\s*)?total\b|^amount\s*(?:chargeable|in words)|^(?:in\s*)?words\b|^terms\s*(?:&|and)|^remarks?\b|^note\b|^[cis]\s?gst\b|^round/i;
const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(1, b * 0.002);
const withTax = (a: number, b: number) => [1, 1.05, 1.12, 1.18, 1.28, 1.4].some((t) => near(a * t, b));

/** A vendor's invoice or delivery challan: the same table, other labels for its number and date. */
const INVOICE_LABELS = [/\b(?:tax\s*)?inv(?:oice)?\s*(?:no|num(?:ber)?|#)\b\.?/i, /\b(?:delivery\s*)?(?:challan|dc|d\.c\.)\s*(?:no|num(?:ber)?|#)\b\.?/i, /\bbill\s*(?:no|num(?:ber)?|#)\b\.?/i, /\b(?:document|doc)\s*(?:no|num(?:ber)?)\b\.?/i, /\bvoucher\s*no\b\.?/i];
/** Our delivery note, packing list or challan. On some of them the number is called "Invoice No". */
const NOTE_LABELS = [/\b(?:delivery\s*note|packing\s*(?:list|slip)|gate\s*pass)\s*(?:no|num(?:ber)?|#)\b\.?/i, INVOICE_LABELS[1], /\bd\.?\s?n\.?\s*(?:no|#)\b\.?/i, INVOICE_LABELS[3], INVOICE_LABELS[0], INVOICE_LABELS[4]];
const INVOICE_DATES = [/\b(?:inv(?:oice)?|challan|bill|document|doc)\s*(?:date|dt)(?![a-z])\.?/i, /^dated?(?![a-z])/i, /\bdt(?![a-z])\.?/i, /\bdated(?![a-z])/i];

export function readPo(pages: Word[][], scan = false, kind: "po" | "invoice" | "note" = "po"): ReadPo {
  const out: ReadPo = { number: "", date: "", delivery: "", buyers: [], billed: [], gstins: [], lines: [], total: null, notes: [], words: "" };
  const all = pages.map((p) => toRows(scan ? straighten(p) : p, scan)), skip = new Set<Row>(); out.words = all.flat().map(textOf).join("\n");

  // the products
  let cols: Col[] | null = null, open = false, last: Word | null = null;
  const raw: (PoLine & { due: string })[] = [];
  for (const rows of all) {
    const head = findHeader(rows); let from = 0;
    if (head) { cols = head.cols; open = true; from = head.to + 1; for (let i = head.at; i <= head.to; i++) skip.add(rows[i]); }
    if (!cols || !open) continue;
    last = null;
    for (const row of rows.slice(from)) {
      const stop = row.find((c) => END.test(c.t));
      if (stop && !(row[0].t.match(/^\d{1,3}$/) && row.length > 3)) {
        const n = row.filter((c) => c !== stop).map((c) => findNumber(c.t)).filter((x): x is number => x !== null);
        if (/total/i.test(stop.t) && n.length) out.total = n[n.length - 1];
        open = false; break;
      }
      const v: Partial<Record<Kind, string>> = {};
      for (const c of row) { const k = columnOf(c, cols)?.kind; if (k) v[k] = v[k] ? `${v[k]} ${c.t}` : c.t; }
      // a quantity with a name in no column: the name counts, so that no product is left out
      if (v.qty && findNumber(v.qty) !== null && !v.text && !v.code) { const name = row.filter((c) => /[a-z]{3}/i.test(c.t) && !END.test(c.t)).sort((a, b) => b.t.length - a.t.length)[0]; if (name) v.text = name.t; }
      const qty = v.qty ? findNumber(v.qty) : null, prev = raw[raw.length - 1], starts = (qty !== null && qty > 0 && (v.text || v.code || v.sl)) || (v.sl && (v.text || v.code));
      if (starts) raw.push({ code: v.code ?? "", text: v.text ?? "", quantity: qty, rate: v.rate ? findNumber(v.rate) : null, amount: v.amount ? findNumber(v.amount) : null, due_on: "", due: v.due ? findDate(v.due) : "", warn: [] });
      else if (prev && last && mid(row[0]) - mid(last) < 2.4 * row[0].h) {
        if (qty !== null && prev.quantity === null) { prev.quantity = qty; prev.rate ??= v.rate ? findNumber(v.rate) : null; prev.amount ??= v.amount ? findNumber(v.amount) : null; prev.due ||= v.due ? findDate(v.due) : ""; }
        if (v.text && qty === null) prev.text = `${prev.text} ${v.text}`.trim().slice(0, 200);
        if (v.code && !prev.code) prev.code = v.code;
      } else continue;
      last = row[0]; skip.add(row);
    }
  }

  // the head of the PO
  const pick = (labels: RegExp[], take: (s: string) => string) => { for (const l of labels) for (const p of all) { const v = valueFor(p, l, take, skip); if (v) return v; } return ""; };
  out.number = pick(kind === "note" ? NOTE_LABELS : kind === "invoice" ? INVOICE_LABELS : NUMBER_LABELS, takeNumber);
  out.date = pick(kind !== "po" ? INVOICE_DATES : DATE_LABELS, findDate);
  out.delivery = pick([DELIVERY, DELIVERY_ANY], findDate);

  // who sent it: everything that is not under "Supplier" or "Vendor"
  const flat = all.flatMap((p) => p.flat()), under = (label: RegExp) => all.flatMap((p) => { const cells = p.flat(); return cells.filter((c) => label.test(c.t)).map((l) => { const name = l.t.replace(label, "").replace(/^[-\s:.()]+/, ""); const box = cells.filter((c) => c.y > l.y && c.y - l.y < 12 * l.h && c.x > l.x - 4 * l.h && c.x < l.x + 16 * l.h).sort((a, b) => a.y - b.y); const stop = box.findIndex((c) => /^(supplier|vendor|seller|consignee|invoice to|bill to|ship to|buyer|deliver)/i.test(c.t)); return { name: /[a-z]{3}/i.test(name) && !/^(ship|bill|to|from)\b/i.test(name) ? name : box[0]?.t ?? "", cells: stop < 0 ? box : box.slice(0, stop) }; }); });
  const gst = (s: string) => s.toUpperCase().replace(/\s/g, "").match(GSTIN) ?? [];
  const seller = under(/^(?:supplier|vendor|seller|bill from|to\s*[,:]?\s*$)(?:\s*\(.*?\)|\s*(?:name|details|address))*/i), sellerGst = new Set(seller.flatMap((s) => s.cells.flatMap((c) => gst(c.t))));
  out.gstins = [...new Set(flat.flatMap((c) => gst(c.t)))].filter((g) => !sellerGst.has(g));
  const sellers = new Set(seller.map((s) => company(s.name)));
  const billed = under(/^(?:invoice to|bill(?:ed)? to|buyer|purchaser|ordered by|issued by)(?:\s*\(.*?\)|\s*(?:name|details|address))*/i).map((b) => b.name);
  out.billed = [...new Set(billed)].filter((s) => /[a-z]{3}/i.test(s));
  out.buyers = [...new Set([...billed, ...flat.map((c) => c.t.match(/^for\s+(?:m\/s\.?\s*)?([A-Z].{3,60})$/)?.[1] ?? "")].map((s) => s.trim()).filter((s) => s && /[a-z]{3}/i.test(s) && !sellers.has(company(s))))];

  // proof: the sums on the page, and dates that make sense
  let copied = false;
  out.lines = raw.map(({ due, ...l }, i) => {
    if (l.quantity !== null && l.rate !== null && l.amount !== null && !withTax(l.quantity * l.rate, l.amount)) l.warn.push("Quantity × rate is not the amount on the PO. Check the quantity.");
    if (l.quantity !== null && !Number.isInteger(l.quantity)) l.warn.push("The quantity is not a whole number.");
    if (scan) l.code = l.code.replace(/(?<=\w)\s+\d$/, "");
    if (scan) l.text = l.text.replace(new RegExp(`^${i + 1}[.)]?\\s+(?=\\D)`), "");
    const real = due && (!out.date || due > out.date);
    if (due && !real && out.delivery) copied = true;
    l.due_on = real ? due : out.delivery;
    return l;
  });
  // a scan takes the stroke after the financial year for a 1: 26-2710412 is 26-27/0412
  if (scan) out.number = out.number.toUpperCase().replace(/(\d\d)-(\d\d)[1I|](?=\d{2,}$)/, (m, a, b) => (+b === +a + 1 ? `${a}-${b}/` : m));
  if (copied) out.notes.push("The product lines show the day of the PO as due date, so the delivery date of the PO was taken.");
  const sum = out.lines.every((l) => l.amount !== null) ? out.lines.reduce((n, l) => n + l.amount!, 0) : null;
  if (out.total !== null && sum !== null && out.lines.length && !withTax(sum, out.total)) out.notes.push("The lines do not add up to the total on the PO. A line may be missing.");
  return out;
}

export interface KnownPart { id: string; part_code: string; name: string }
export interface PoMatch { part_id: string; sure: boolean }
/** How a customer writes a product, as one word: its code there, or its name. */
export const itemKey = (l: { code: string; text: string }) => [l.code, l.text].map((s) => s.trim()).filter(Boolean).join(" · ");
/** Our product for a line of the PO: as it was chosen last time, by our own code, or by a type number in the name. */
export function matchPart(line: { code: string; text: string }, learned: Map<string, string>, byCode: KnownPart[], products: KnownPart[]): PoMatch | null {
  const key = itemKey(line), before = learned.get(plain(key)); if (before) return { part_id: before, sure: true };
  const words = (s: string) => s.toUpperCase().split(/[^A-Z0-9]+/).filter((w) => w.length > 2), own = byCode.find((p) => plain(p.part_code) === plain(line.code)) ?? products.find((p) => plain(p.part_code) === plain(line.code));
  if (own && line.code) return { part_id: own.id, sure: words(own.name).some((w) => words(line.text).includes(w)) };
  const types = (s: string) => words(s).filter((w) => w.length >= 4 && /\d{3}/.test(w)), wanted = types(`${line.code} ${line.text}`), hits = products.filter((p) => types(`${p.part_code} ${p.name}`).some((w) => wanted.includes(w)));
  return hits.length === 1 ? { part_id: hits[0].id, sure: false } : null;
}
export interface KnownCustomer { id: string; name: string; brand_name?: string | null; gst_number?: string | null }
/** The customer: by GST number (here or on an earlier PO), then by name. */
export function matchCustomer(po: ReadPo, customers: KnownCustomer[], earlier: Map<string, string>): string {
  for (const g of po.gstins) { const c = customers.find((x) => plain(x.gst_number) === g)?.id ?? earlier.get(g); if (c) return c; }
  const names = po.buyers.map(company), exact = customers.filter((c) => company(c.name).length > 3 && names.includes(company(c.name))); if (exact.length === 1) return exact[0].id;
  if (names.length) return "";
  const doc = company(po.words.replace(/\n/g, " ")), inside = customers.filter((c) => company(c.name).length > 5 && !/^GRAMMY/.test(company(c.name)) && doc.includes(company(c.name)));
  return inside.length === 1 ? inside[0].id : "";
}

/* ---- a vendor's invoice against our purchase orders ---- */
export interface OpenLine { id: string; part_id: string; part_code: string; name: string; pending: number }
export interface OpenPo { id: string; po_number: string; vendor_id: string | null; vendor: string; gst?: string | null; /** Everything on it came in: only its number on the paper leads to it. */ done?: boolean; lines: OpenLine[] }
export interface InvoiceLine { text: string; quantity: number | null; warn: string[] }
/** What an invoice says about one PO: the figure for each line of the PO, and the lines of the invoice that are not on it. */
export interface InvoiceMatch { po: OpenPo | null; how: "number" | "vendor" | null; vendor_id: string | null; found: Map<string, InvoiceLine & { sure: boolean }>; rest: InvoiceLine[] }
const parts = (s: string) => s.toUpperCase().replace(/(\d)\s*[X×*]\s*(?=\d)/g, "$1X").split(/[^A-Z0-9.]+/).filter((w) => w.length > 1 && !/^(OF|FOR|THE|AND|WITH|PCS|NOS|PC|NO|SET|HSN)$/.test(w));
/** How much of our name of a part stands in the line of the invoice, 0 to 1. */
const alike = (ours: string, theirs: string) => { const a = [...new Set(parts(ours))], b = new Set(parts(theirs)); if (!a.length || !b.size) return 0; const hit = a.filter((w) => b.has(w) || (w.length > 4 && [...b].some((x) => x.startsWith(w.slice(0, -1))))).length; return (2 * hit) / (a.length + b.size); };
export function lay(read: ReadPo, lines: OpenLine[]) {
  const found: InvoiceMatch["found"] = new Map(), rest: InvoiceLine[] = [], left = new Set(lines);
  const put = (l: PoLine, o: OpenLine, sure: boolean) => { left.delete(o); found.set(o.id, { text: itemKey(l), quantity: l.quantity, warn: l.warn, sure }); };
  const open: PoLine[] = [];
  // our own code on the invoice settles it
  for (const l of read.lines) { const all = plain(itemKey(l)), o = [...left].filter((x) => all.includes(plain(x.part_code))).sort((a, b) => b.part_code.length - a.part_code.length)[0]; if (o) put(l, o, true); else open.push(l); }
  // then the best names, never two parts that fit equally well
  const pairs = open.flatMap((l) => [...left].map((o) => ({ l, o, s: alike(o.name, itemKey(l)) }))).filter((p) => p.s >= 0.4).sort((a, b) => b.s - a.s), done = new Set<PoLine>();
  for (const p of pairs) { if (done.has(p.l) || !left.has(p.o)) continue; if (pairs.some((q) => q !== p && !done.has(q.l) && left.has(q.o) && (q.l === p.l || q.o === p.o) && p.s - q.s < 0.08)) continue; put(p.l, p.o, p.s >= 0.8); done.add(p.l); }
  // one line there and one here: only a proposal
  const over = open.filter((l) => !done.has(l)); if (over.length === 1 && left.size === 1 && read.lines.length === 1 && lines.length === 1) put(over[0], [...left][0], false); else rest.push(...over.map((l) => ({ text: itemKey(l), quantity: l.quantity, warn: l.warn })));
  return { found, rest };
}
/** Our products for the lines of a customer's paper: by code or type number first, then by name. */
export function matchProducts(read: ReadPo, products: KnownPart[]): (InvoiceLine & { part_id: string; sure: boolean })[] {
  return read.lines.map((l) => { const m = matchPart(l, new Map(), [], products), o = m ? null : [...lay({ ...read, lines: [l] }, products.map((p) => ({ id: p.id, part_id: p.id, part_code: p.part_code, name: p.name, pending: 0 }))).found][0]; return { text: itemKey(l), quantity: l.quantity, warn: l.warn, part_id: m?.part_id ?? o?.[0] ?? "", sure: m?.sure ?? o?.[1].sure ?? false }; });
}
/** The PO an invoice belongs to: by its number on the invoice, else the vendor's PO that fits its lines best. */
export function matchInvoice(read: ReadPo, pos: OpenPo[], vendors: { id: string; name: string; gst_number?: string | null }[]): InvoiceMatch {
  const doc = plain(read.words), names = company(read.words.replace(/\n/g, " ")), gst = new Set(read.words.toUpperCase().replace(/[^A-Z0-9\n]/g, "").match(GSTIN) ?? []);
  const byNumber = pos.filter((p) => p.po_number.length > 5 && doc.includes(plain(p.po_number)));
  const own = vendors.filter((v) => !/^GRAMMY/.test(company(v.name))), byGst = own.filter((v) => v.gst_number && gst.has(plain(v.gst_number))), byName = own.filter((v) => company(v.name).length > 4 && names.includes(company(v.name)));
  const vendor = byGst.length === 1 ? byGst[0].id : byName.length === 1 ? byName[0].id : null;
  const pool = byNumber.length ? byNumber : vendor ? pos.filter((p) => p.vendor_id === vendor && !p.done) : [];
  const best = pool.map((po) => ({ po, ...lay(read, po.lines) })).sort((a, b) => b.found.size - a.found.size || a.rest.length - b.rest.length);
  const top = best[0], codes = (b: (typeof best)[number]) => b.po.lines.filter((l) => b.found.has(l.id)).map((l) => l.part_code).sort().join();
  // Several POs of the same part: the one made first (they come in that order). What is more than it waits for goes on to the next one.
  const tie = best.length > 1 && !(top.found.size && codes(top) === codes(best[1])) && best[1].found.size === top.found.size && best[1].rest.length === top.rest.length;
  if (!top || (!byNumber.length && (tie || (!top.found.size && best.length > 1)))) return { po: null, how: null, vendor_id: vendor, found: new Map(), rest: read.lines.map((l) => ({ text: itemKey(l), quantity: l.quantity, warn: l.warn })) };
  return { po: top.po, how: byNumber.length ? "number" : "vendor", vendor_id: top.po.vendor_id, found: top.found, rest: top.rest };
}

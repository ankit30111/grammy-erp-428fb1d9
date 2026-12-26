import { findDate } from "@/lib/po/readPo";

/** One row that was copied from Excel, by what its cells are. A price is only taken from a column that says so. */
export interface PastedRow { code: string; name: string; quantity: number | null; price: number | null; due: string; usage: string; /** "16 x 18 + 1 x 33": boxes and pieces. */ packing: string }
const CODE = /^[A-Z]{1,4}-?\d{2,5}[A-Z]?(?:-[A-Z]{2})?$/i, number = (s: string) => { const t = s.trim().replace(/^(?:rs\.?|inr|₹|\$|usd)\s*/i, "").replace(/\s*(?:pcs|nos|no|kg|mtr|m|set|sets)\.?$/i, "").replace(/,/g, ""); return /^\d+(\.\d+)?$/.test(t) ? Number(t) : null; };
const HEAD: [keyof PastedRow, RegExp][] = [["usage", /^(usage|used (?:as|for|in)|use|position)$/i], ["price", /price|rate|cost/i], ["due", /date|deliver|due/i], ["quantity", /^(?:total |order(?:ed)? |physical |required )*(?:qty|quantity|qps|count|pcs|nos|pieces|units?)\b/i], ["code", /^(?:part|item|material|model|product|wire|y|y wire)?\s*(?:code|part no\.?|part number)$|^part$/i], ["name", /name|description|item|material|part/i]];

/** What was copied: rows by line, cells by tab. */
export const cellsOf = (text: string) => text.replace(/\r/g, "")
  // a cell with a line break is in quotes: it stays one cell
  .replace(/(^|\t|\n)"((?:[^"]|"")*)"(?=\t|\n|$)/g, (_, before, cell) => before + cell.replace(/""/g, '"').replace(/\s*\n\s*/g, " "))
  .replace(/\n+$/, "").split("\n").map((l) => l.split("\t").map((c) => c.trim()));
/** Copied from a table, not a sentence. */
export const isTable = (text: string) => { const rows = cellsOf(text); return rows.some((r) => r.length > 1) && rows.filter((r) => r.length > 1).length >= rows.length / 2; };

const PACKING = /^\d+\s*[x×*]\s*\d+(\s*\+\s*\d+(\s*[x×*]\s*\d+)?)*\s*\+?$/i, IN_BRACKETS = /[([]\s*([A-Z]{1,4}\s?-\s?\d{2,5}[A-Z]?(?:-[A-Z]{2})?)\s*[)\]]/i;
/** "Battery Pack (O-076)" becomes a code and a name, and a packing that is printed over two lines becomes one. */
function tidy(rows: string[][]): string[][] {
  if (!rows.some((r) => r.some((c) => IN_BRACKETS.test(c)))) return rows;
  const out: string[][] = []; let ahead = "";
  for (const r of rows) {
    const cells = r.map((c) => c.replace(/\s+/g, " ").trim()), only = cells.filter(Boolean);
    if (only.length === 1 && PACKING.test(only[0])) { const last = out[out.length - 1]; if (only[0].endsWith("+") || !last) ahead = `${ahead} ${only[0]}`.trim(); else last[0] = `${last[0]} ${last[0] && !last[0].endsWith("+") ? "+ " : ""}${only[0]}`.trim(); continue; }
    const at = cells.findIndex((c) => IN_BRACKETS.test(c)); if (at < 0) { ahead = ""; continue; }
    const rest = cells.filter((_, i) => i !== at), pack = rest.find((c) => PACKING.test(c)) ?? "", figures = cells.filter((c, i) => i !== at && c !== pack && number(c) !== null && !(i < at && number(c) === out.length + 1)); // never the serial number
    out.push([[ahead, pack].filter(Boolean).join(" "), cells[at].match(IN_BRACKETS)![1].replace(/\s/g, ""), cells[at].replace(IN_BRACKETS, "").trim(), figures[figures.length - 1] ?? ""]); ahead = "";
  }
  return out.map(([pack, code, name, q]) => [code, name, q, pack.replace(/\+\s*$/, "").trim()]);
}
export function readPasted(given: string[][]): PastedRow[] {
  const rows = tidy(given), printed = rows !== given;
  const width = Math.max(0, ...rows.map((r) => r.length)), col: Partial<Record<keyof PastedRow, number>> = {};
  const top = rows.slice(0, 12).findIndex((r) => r.filter((c) => HEAD.some(([, h]) => h.test(c.trim()))).length >= 2 && !r.some((c) => CODE.test(c.trim()))), body = rows.slice(top + 1).filter((r) => r.some((c) => c.trim()));
  if (top >= 0) rows[top].forEach((c, i) => { const f = HEAD.find(([k, h]) => col[k] === undefined && h.test(c.trim()))?.[0]; if (f) col[f] = i; });
  const at = (i: number) => body.map((r) => (r[i] ?? "").trim()), share = (i: number, ok: (s: string) => boolean) => { const v = at(i).filter(Boolean); return v.length ? v.filter(ok).length / v.length : 0; }, taken = () => new Set(Object.values(col)), columns = Array.from({ length: width }, (_, i) => i);
  if (col.code === undefined || share(col.code, (s) => CODE.test(s)) < 0.3) { const best = columns.map((i) => [share(i, (s) => CODE.test(s)), i]).sort((a, b) => b[0] - a[0])[0]; if (best && best[0] >= 0.4) col.code = best[1]; }
  const serial = (i: number) => { const v = at(i).map(number); return v.length > 1 && v.every((x, n) => x === n + (v[0] ?? 0)) && (v[0] ?? 9) <= 1; };
  if (col.due === undefined) col.due = columns.find((i) => !taken().has(i) && share(i, (s) => !!findDate(s) && number(s) === null) > 0.6);
  if (col.quantity === undefined) col.quantity = columns.filter((i) => !taken().has(i) && share(i, (s) => number(s) !== null) > 0.6 && !serial(i)).sort((a, b) => Number(a < (col.code ?? 0)) - Number(b < (col.code ?? 0)) || a - b)[0];
  if (col.name === undefined) col.name = columns.filter((i) => !taken().has(i) && share(i, (s) => number(s) === null) > 0.6).sort((a, b) => at(b).join("").length - at(a).join("").length)[0];
  const get = (r: string[], k: keyof PastedRow) => (col[k] === undefined ? "" : (r[col[k]!] ?? "").trim());
  return body.map((r) => ({ code: get(r, "code").toUpperCase(), name: get(r, "name"), quantity: number(get(r, "quantity")), price: number(get(r, "price")), due: findDate(get(r, "due")) || "", usage: get(r, "usage"), packing: printed ? r[3] ?? "" : r.find((c) => PACKING.test(c.trim()))?.trim() ?? "" })).filter((r) => CODE.test(r.code) || (r.name && r.quantity !== null));
}

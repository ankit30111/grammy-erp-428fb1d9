import type { Word } from "@/lib/po/readPo";
import { pageGrid } from "./grid";
import { itemsOf } from "./items";
import { type PastedRow, readPasted } from "./pasted";

/** A line of the paper for which no product is known yet, or no quantity. */
export interface PaperLine { text: string; quantity: number | null; packing: string }
export interface PackingList { rows: PastedRow[]; loose: PaperLine[]; /** The total printed on the paper, or else what was read, added up. Null: nothing was read. */ total: number | null; /** What was read adds up to something else than the printed total. */ read: number; agrees: boolean }

const TOTAL = /^\W*(?:grand\s*|sub\s*)?total\b/i;
function sort(rows: PastedRow[], more: PaperLine[], printed: number | null): PackingList {
  const good = rows.filter((r) => r.code && r.quantity), loose = [...more, ...rows.filter((r) => !(r.code && r.quantity)).map((r): PaperLine => ({ text: [r.code, r.name].filter(Boolean).join(" "), quantity: r.quantity || null, packing: r.packing }))];
  const read = good.reduce((n, r) => n + r.quantity!, 0) + loose.reduce((n, l) => n + (l.quantity ?? 0), 0);
  return { rows: good, loose, total: printed ?? (read || null), read, agrees: printed === null || Math.abs(printed - read) < 0.01 };
}
/** A delivery note or packing list as it is printed. Lines without a part code or a quantity come back too, so that none is lost without a word. */
export function listOfPages(pages: Word[][]): PackingList {
  const tables = pages.map(itemsOf), some = tables.some(Boolean);
  if (!some) return sort(readPasted(pages.flatMap(pageGrid)).filter((r) => r.code), [], null);
  const lines = tables.flatMap((t) => t?.rows.slice(1) ?? []), rows = readPasted([["Part Code", "Name", "Qty", "Rate", "Packing"], ...lines.filter((r) => r[0])]).map((r, i) => ({ ...r, packing: r.packing || lines.filter((x) => x[0])[i]?.[4] || "" }));
  const totals = tables.map((t) => t?.total ?? null).filter((t): t is number => t !== null);
  return sort(rows, lines.filter((r) => !r[0] && r[1]).map((r) => ({ text: r[1], quantity: +r[2] || null, packing: r[4] })), totals.length === tables.filter(Boolean).length ? totals.reduce((a, b) => a + b, 0) : null);
}
/** The same from Excel. */
export function listOfRows(cells: string[][]): PackingList {
  const read = readPasted(cells), total = read.find((r) => !r.code && TOTAL.test(r.name));
  return sort(read.filter((r) => r.code || (r.name && r.quantity && !TOTAL.test(r.name))), [], total?.quantity ?? null);
}
/** An invoice, and not a delivery note on which our number is called "Invoice No". */
export const isInvoice = (words: string) => /tax\s*invoice|bill\s*of\s*supply/i.test(words) || (/\binvoice\b/i.test(words) && !/delivery\s*note|challan|packing\s*(?:list|slip)/i.test(words));

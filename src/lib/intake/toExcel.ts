import type { Word } from "@/lib/po/readPo";
import { pageGrid } from "./grid";

export { pageGrid };
import { type Cell, downloadBytes, writeWorkbook } from "@/lib/xlsxLite";

/** "1,200.50" becomes a number. A code with a leading zero, a date or a phone number stays as it is printed. */
const cell = (t: string): Cell => (/^-?(0|[1-9]\d{0,2}(,\d{2,3})+|[1-9]\d{0,8})(\.\d+)?$/.test(t) ? Number(t.replace(/,/g, "")) : t);
export function saveAsExcel(name: string, pages: Word[][]) {
  const sheets = pages.map((p, i) => ({ name: `Page ${i + 1}`, rows: pageGrid(p) })).filter((s) => s.rows.length);
  if (!sheets.length) throw new Error("There is no text in it");
  downloadBytes(writeWorkbook(sheets.map(({ name, rows }) => { const n = Math.max(...rows.map((r) => r.length)); return { name, header: Array.from({ length: n }, (_, i) => rows[0][i] ?? ""), widths: Array.from({ length: n }, (_, i) => Math.min(44, Math.max(8, ...rows.map((r) => (r[i] ?? "").length + 2)))), rows: rows.slice(1).map((r) => r.map(cell)) }; })), `${name.replace(/\.[a-z0-9]+$/i, "").replace(/[^\p{L}\p{N} _-]+/gu, " ").trim() || "Sheet"}.xlsx`);
}

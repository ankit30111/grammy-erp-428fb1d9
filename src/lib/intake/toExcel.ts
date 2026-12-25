import type { Word } from "@/lib/po/readPo";
import { type Cell, downloadBytes, writeWorkbook } from "@/lib/xlsxLite";

/** A printed page as rows and columns. The columns come from the lines that look like a table (three cells or more). */
export function pageGrid(words: Word[]): string[][] {
  if (!words.length) return [];
  const cy = (w: Word) => w.y + w.h / 2, size = words.map((w) => w.h).sort((a, b) => a - b)[words.length >> 1], rows: Word[][] = [];
  for (const w of [...words].sort((a, b) => cy(a) - cy(b))) { const last = rows[rows.length - 1]; if (last && Math.abs(cy(w) - last.reduce((s, x) => s + cy(x), 0) / last.length) < size * 0.6) last.push(w); else rows.push([w]); }
  const cells = rows.map((r) => [...r].sort((a, b) => a.x - b.x).reduce<{ t: string; a: number; b: number }[]>((out, w) => { const p = out[out.length - 1]; if (p && w.x - p.b < size * 0.9) { p.t += ` ${w.t}`; p.b = w.x + w.w; } else out.push({ t: w.t, a: w.x, b: w.x + w.w }); return out; }, []));
  const cols: [number, number][] = []; for (const c of cells.filter((r) => r.length > 2).flat().sort((x, y) => x.a - y.a)) { const p = cols[cols.length - 1]; if (p && c.a < p[1]) p[1] = Math.max(p[1], c.b); else cols.push([c.a, c.b]); }
  if (cols.length < 2) return cells.map((r) => r.map((c) => c.t));
  const far = (c: { a: number; b: number }, [a, b]: [number, number]) => Math.max(a - c.b, c.a - b, -Math.min(c.b, b) + Math.max(c.a, a));
  return cells.map((r) => { const out = cols.map(() => ""); for (const c of r) { const i = cols.reduce((best, col, n) => (far(c, col) < far(c, cols[best]) ? n : best), 0); out[i] = `${out[i]} ${c.t}`.trim(); } return out; });
}
/** "1,200.50" becomes a number. A code with a leading zero, a date or a phone number stays as it is printed. */
const cell = (t: string): Cell => (/^-?(0|[1-9]\d{0,2}(,\d{2,3})+|[1-9]\d{0,8})(\.\d+)?$/.test(t) ? Number(t.replace(/,/g, "")) : t);
export function saveAsExcel(name: string, pages: Word[][]) {
  const sheets = pages.map((p, i) => ({ name: `Page ${i + 1}`, rows: pageGrid(p) })).filter((s) => s.rows.length);
  if (!sheets.length) throw new Error("There is no text in it");
  downloadBytes(writeWorkbook(sheets.map(({ name, rows }) => { const n = Math.max(...rows.map((r) => r.length)); return { name, header: Array.from({ length: n }, (_, i) => rows[0][i] ?? ""), widths: Array.from({ length: n }, (_, i) => Math.min(44, Math.max(8, ...rows.map((r) => (r[i] ?? "").length + 2)))), rows: rows.slice(1).map((r) => r.map(cell)) }; })), `${name.replace(/\.[a-z0-9]+$/i, "").replace(/[^\p{L}\p{N} _-]+/gu, " ").trim() || "Sheet"}.xlsx`);
}

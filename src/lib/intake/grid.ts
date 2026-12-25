import type { Word } from "@/lib/po/readPo";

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

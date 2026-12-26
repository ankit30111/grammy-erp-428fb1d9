import type { Word } from "@/lib/po/readPo";

/** The lines of a printed table of goods: delivery note, packing list, challan, invoice.
 *  The columns come from the item lines alone, never from the addresses above them, and each is named by the heading over it.
 *  A quantity is taken only from a column that is certain (its heading, the printed total, or the unit beside it). Otherwise it stays empty:
 *  no figure is better than the serial number. */
export interface Items { rows: string[][]; /** The total printed under the quantities. */ total: number | null; /** The quantities add up to it. */ agrees: boolean | null }

const CODE = /(?<![A-Z0-9/-])[([]?\s*([A-Z]{1,4}\s?-\s?\d{2,5}[A-Z]?(?:-[A-Z]{2})?)\s*[)\]]?(?![A-Z0-9]|[-/]\d)/i, PACK = /\d+\s*[x×*]\s*\d+/i, UNIT = /^(?:pcs|pc|nos?|sets?|kgs?|mtrs?|mtr|meters?|m|ltr|pkt|pairs?|rolls?)\.?$/i;
const figure = (s: string) => { const t = s.replace(/\s*(?:pcs|pc|nos|sets?|kgs?|mtrs?)\.?$/i, "").replace(/(?<=\d),(?=\d)/g, "").trim(); return /^\d+(\.\d+)?$/.test(t) ? Number(t) : null; };
type Cell = { t: string; a: number; b: number; y: number };

export function itemsOf(words: Word[]): Items | null {
  if (words.length < 6) return null;
  const cy = (w: Word) => w.y + w.h / 2, size = words.map((w) => w.h).sort((a, b) => a - b)[words.length >> 1], lines: Word[][] = [];
  for (const w of words.filter((x) => x.t.trim()).sort((a, b) => cy(a) - cy(b))) { const l = lines[lines.length - 1]; if (l && Math.abs(cy(w) - l.reduce((s, x) => s + cy(x), 0) / l.length) < size * 0.5) l.push(w); else lines.push([w]); }
  const cells: Cell[][] = lines.map((l) => l.sort((a, b) => a.x - b.x).reduce<Cell[]>((out, w) => { const p = out[out.length - 1]; if (p && w.x - p.b < size * 0.75) { p.t += ` ${w.t}`; p.b = w.x + w.w; } else out.push({ t: w.t, a: w.x, b: w.x + w.w, y: cy(w) }); return out; }, []));
  const yOf = (l: Cell[]) => l.reduce((s, c) => s + c.y, 0) / l.length, text = (l: Cell[]) => l.map((c) => c.t).join(" ");
  const coded = cells.map((l, i) => i).filter((i) => CODE.test(text(cells[i])) && cells[i].length > 1 && cells[i].some((c) => figure(c.t) !== null));
  if (!coded.length) return null;
  const from = coded[0], end = cells.findIndex((l, i) => i > from && l.some((c) => /^(?:grand |sub ?|net )?total\b/i.test(c.t))), upto = end < 0 ? cells.length : end;
  // an item starts with a code, or stands between them like one: a name and at least one figure
  const inside = cells.map((_, i) => i).filter((i) => i >= from && i < upto), last = Math.max(...coded.filter((i) => i < upto), from);
  const like = (l: Cell[]) => l.length >= 3 && l.some((c) => figure(c.t) !== null) && l.some((c) => /[a-z]{3}/i.test(c.t) && !UNIT.test(c.t) && !PACK.test(c.t));
  const pitch = Math.max(size * 5, ...coded.slice(1).map((c, n) => yOf(cells[c]) - yOf(cells[coded[n]])));
  const items: number[] = []; for (const i of inside) { if (coded.includes(i) || (like(cells[i]) && (i < last || yOf(cells[i]) - yOf(cells[items[items.length - 1] ?? from]) < pitch * 1.6))) items.push(i); }
  const cols: [number, number][] = []; for (const c of items.flatMap((i) => cells[i]).sort((x, y) => x.a - y.a)) { const p = cols[cols.length - 1]; if (p && c.a < p[1]) p[1] = Math.max(p[1], c.b); else cols.push([c.a, c.b]); }
  if (cols.length < 2) return null;
  const mid = (c: { a: number; b: number }) => (c.a + c.b) / 2, near = (c: Cell) => cols.reduce((best, [a, b], n) => { const d = (k: number) => Math.max(0, cols[k][0] - mid(c), mid(c) - cols[k][1]); return Math.max(0, a - mid(c), mid(c) - b) < d(best) ? n : best; }, 0);
  // what stands between two item lines belongs to the nearer one
  const grid = items.map(() => cols.map(() => [] as Cell[])), stop = yOf(cells[items[items.length - 1]]) + pitch * 0.6;
  cells.forEach((l, i) => { if (i >= upto || yOf(l) > stop) return; if (i < from && yOf(cells[from]) - yOf(l) > size * 1.6) return; if (i < from && !l.every((c) => PACK.test(c.t))) return;
    for (const c of l) { const at = items.reduce((best, k, n) => (Math.abs(yOf(cells[k]) - c.y) < Math.abs(yOf(cells[items[best]]) - c.y) ? n : best), 0), n = near(c); if (items.includes(i) || PACK.test(c.t) || (/[a-z]{2}/i.test(c.t) && !UNIT.test(c.t))) grid[at][n].push(c); } });
  const said = (r: number, c: number) => grid[r][c].sort((x, y) => x.y - y.y || x.a - y.a).map((x) => x.t).join(" ").trim();
  const heading = cols.map(() => ""), first = yOf(cells[from]); cells.forEach((l, i) => { if (i < from && first - yOf(l) < size * 9) l.forEach((c) => { if (!PACK.test(c.t)) { const n = near(c), [a, b] = cols[n]; if (mid(c) > a - size * 4 && mid(c) < b + size * 4) heading[n] = `${heading[n]} ${c.t}`.trim(); } }); });
  const n = items.length, all = cols.map((_, c) => items.map((_, r) => said(r, c))), figures = all.map((v) => v.map(figure)), full = figures.map((v) => v.filter((x) => x !== null).length / n), sum = figures.map((v) => v.reduce((s: number, x) => s + (x ?? 0), 0));
  const serial = figures.map((v) => v.every((x, i) => x === null || x === i + (v[0] ?? 1)) && full[cols.indexOf(cols[0])] >= 0 && (v[0] ?? 9) <= 1 && n > 1), codeAt = cols.map((_, c) => all[c].filter((t) => CODE.test(t)).length).reduce((best, x, i, a) => (x > a[best] ? i : best), 0);
  const free = (c: number) => c !== codeAt && full[c] >= 0.5, near2 = (a: number, b: number) => Math.abs(a - b) < 0.01;
  // the total under the table, in the column it stands under
  const totals = end < 0 ? [] : cells[end].filter((c) => figure(c.t) !== null).concat(cells[end].flatMap((c) => { const m = c.t.match(/total\s*:?\s*([\d,]+(?:\.\d+)?)$/i); return m ? [{ ...c, t: m[1], a: c.b - size, b: c.b }] : []; }));
  const summed = cols.map((_, c) => c).filter((c) => free(c) && n > 1 && totals.some((t) => near2(figure(t.t)!, sum[c]))), pieces = cols.map((_, c) => c).filter((c) => free(c) && !serial[c]);
  const isQty = (h: string) => /\b(?:qty|quantity|pcs|nos|pieces)\b/i.test(h) && !/\b(?:unit of|uom|rate|price|packages?|box(?:es)?|cartons?)\b/i.test(h.replace(/total\s+quantity/i, "quantity"));
  const priced = pieces.filter((q) => pieces.some((p) => p > q && pieces.some((v) => v > p && figures[q].every((x, i) => x === null || (figures[p][i] !== null && figures[v][i] !== null && Math.abs(x * figures[p][i]! - figures[v][i]!) < 1)))));
  const beside = pieces.filter((c) => (c + 1 < cols.length && all[c + 1].filter((t) => UNIT.test(t)).length / n > 0.5) || all[c].filter((t) => /\d\s*(?:pcs|nos|sets?|kgs?|mtrs?)\.?$/i.test(t)).length / n > 0.5);
  const headed = pieces.filter((c) => isQty(heading[c])), pick = headed.find((c) => summed.includes(c)) ?? (headed.length === 1 ? headed[0] : undefined) ?? (beside.length === 1 ? beside[0] : undefined) ?? summed.find((c) => !serial[c]) ?? headed[0] ?? priced[0];
  const qty = pick ?? -1, rate = cols.map((_, c) => c).find((c) => c !== qty && /rate|price/i.test(heading[c]) && full[c] >= 0.5) ?? -1, total = totals.find((t) => qty >= 0 && near(t) === qty) ?? (qty >= 0 ? totals.find((t) => near2(figure(t.t)!, sum[qty])) : undefined) ?? null;
  const rows = items.map((_, r) => {
    const whole = cols.map((_, c) => said(r, c)), code = whole.map((t) => t.match(CODE)?.[1]).find(Boolean)?.replace(/\s/g, "").toUpperCase() ?? "";
    const pack = cols.map((_, c) => c).filter((c) => PACK.test(whole[c]) && !/[a-z]{3}/i.test(whole[c])).map((c) => whole[c]).join(" ").replace(/\s*\+\s*$/, "");
    const name = whole.filter((t, c) => c !== qty && /[a-z]{2}/i.test(t.replace(CODE, "")) && !UNIT.test(t) && !(PACK.test(t) && !/[a-z]{3}/i.test(t))).map((t) => t.replace(CODE, "").replace(/\s+/g, " ").trim()).sort((x, y) => y.length - x.length)[0] ?? "";
    return [code, name, qty < 0 ? "" : String(figures[qty][r] ?? ""), rate < 0 ? "" : String(figures[rate][r] ?? ""), pack];
  });
  return { rows: [["Part Code", "Name", "Qty", "Rate", "Packing"], ...rows], total: total ? figure(total.t) : null, agrees: total && qty >= 0 ? near2(figure(total.t)!, sum[qty]) : null };
}

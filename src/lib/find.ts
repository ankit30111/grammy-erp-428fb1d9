/**
 * How every search box of the ERP compares, the same rules as public.search_rank for the box in the top bar.
 *
 *   1. As it is written, every typed word somewhere in the text: "box phil" finds "BOX Philips TAB4230".
 *   2. A short code: "J6" finds JA-006 and JS-006, "sb12" finds SB-012. Zeros and dashes do not count.
 *   3. Only when nothing is written like that: what is spelt almost like it, "recieve" finds "receive".
 */
const words = (q: string) => q.toLowerCase().trim().split(/\s+/).filter(Boolean);
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const START = "(?:^|[^a-z0-9_])";

function codePattern(word: string) {
  const m = word.match(/^([a-z]{1,5})[^a-z0-9]{0,2}0*([1-9]\d{0,6})[^a-z0-9]{0,2}([a-z]{0,3})$/);
  return m && new RegExp(`${START}${m[1]}[a-z]{0,2}[^a-z0-9]{0,2}0*${m[2]}(?!\\d)${m[3] ? `[^a-z0-9]{0,2}${m[3]}` : ""}`);
}

/** Letters that sound alike become one: philips = filips, croma = kroma, woofer = voofer. */
const LIKE: Record<string, string> = { c: "k", q: "k", z: "s", w: "v", y: "i" };
const sound = (s: string) => s.replace(/ph/g, "f").replace(/ck/g, "k").replace(/[cqzwy]/g, (x) => LIKE[x]).replace(/(.)\1+/g, "$1");

/** Letters to change, add or leave out; more than 2 does not matter. */
function steps(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** How far a word of the list is from the typed one, 9 = not meant. The end may be missing: it is still being typed. */
function distance(word: string, withNumber: boolean) {
  const v = sound(word), n = v.length, far = n >= 6 ? 2 : (word.length >= 4 && word.length - n <= 2) || withNumber ? 1 : 0, seen = new Map<string, number>();
  if (n < 2 || word.length < (withNumber ? 2 : 4)) return () => 9;
  const swapped = far ? Array.from({ length: n - 1 }, (_, i) => v.slice(0, i) + v[i + 1] + v[i] + v.slice(i + 2)) : [];
  const tries: [string, number][] = [[v, 0], ...swapped.map((s): [string, number] => [s, 1])];
  return (known: string) => {
    let d = seen.get(known);
    if (d === undefined) {
      const k = sound(known); d = 9;
      if (known.length >= (withNumber ? 2 : 3) && k.length >= n - 2 && (n >= 6 || k[0] === v[0] || withNumber)) {
        const forms = k.length > n && !withNumber ? [k, k.slice(0, n), k.slice(0, n + 1)] : [k];
        for (const [t, cost] of tries) for (const f of forms) d = Math.min(d, cost + steps(t, f));
        if (d > far) d = 9;
      }
      seen.set(known, d);
    }
    return d;
  };
}

function reader(q: string) {
  const list = words(q).map((w) => {
    const code = codePattern(w), mixed = w.match(/^([a-z]+)[^a-z0-9]{0,2}0*([1-9]\d*)$/), letters = mixed ? mixed[1] : /^[a-z]+$/.test(w) ? w : "";
    return { w, code, letters, number: mixed?.[2] ?? "", far: letters ? distance(letters, !!mixed) : () => 9 };
  });
  type Word = (typeof list)[number];
  const written = (x: Word, t: string) => t.includes(x.w) || (!!x.code && x.code.test(t));
  /** The words of a text that a misspelt word may mean, with their distance. */
  const close = (x: Word, t: string): [string, number][] => {
    if (!x.letters) return [];
    const found: [string, number][] = [];
    for (const k of new Set(t.match(/[a-z]+/g) ?? [])) { const d = x.far(k); if (d < 9) found.push([k, d]); }
    return found;
  };
  const means = (x: Word, t: string, known: string[]) => known.length > 0
    && new RegExp(`${START}(?:${known.map(esc).join("|")})${x.number ? `[^a-z0-9]{0,2}0*${x.number}(?!\\d)` : "(?![a-z0-9_])"}`).test(t);
  return { list, written, close, means };
}

/**
 * The rows that fit. close = nothing is written like that, these are only spelt almost like it.
 * text gives everything a row can be found by, in one string.
 */
export function find<T>(rows: readonly T[], q: string, text: (row: T) => string): { rows: T[]; close: boolean } {
  if (!q.trim()) return { rows: rows as T[], close: false };
  const r = reader(q), all = rows.map((row) => [row, text(row).toLowerCase()] as const);
  const exact = all.filter(([, t]) => r.list.every((x) => r.written(x, t)));
  if (exact.length || !r.list.some((x) => x.letters)) return { rows: exact.map(([row]) => row), close: false };
  // the closest spelling wins: "recieve" means "receive", not "relieve"
  const known = r.list.map((x) => {
    const best = new Map<string, number>(); for (const [, t] of all) for (const [k, d] of r.close(x, t)) best.set(k, d);
    const least = Math.min(...best.values()); return [...best].filter(([, d]) => d === least).map(([k]) => k);
  });
  const near = all.filter(([, t]) => r.list.every((x, i) => r.written(x, t) || r.means(x, t, known[i])));
  return { rows: near.map(([row]) => row), close: near.length > 0 };
}

let last: { q: string; r: ReturnType<typeof reader> } | null = null;
/** For pick lists that ask row by row: 1 = written like that, 0.9 = short code, less = spelt almost like it, 0 = no. */
export function fits(text: string, q: string) {
  if (!q.trim()) return 1;
  if (last?.q !== q) last = { q, r: reader(q) };
  const { list, written, close, means } = last.r, t = text.toLowerCase();
  if (list.every((x) => t.includes(x.w))) return 1;
  if (list.every((x) => written(x, t))) return 0.9;
  let far = 0;
  for (const x of list) {
    if (written(x, t)) continue;
    const near = close(x, t); if (!near.length || !means(x, t, near.map(([k]) => k))) return 0;
    far += Math.min(...near.map(([, d]) => d));
  }
  return Math.max(0.1, 0.5 - far / 10);
}

/** Everything a row can be found by: codes with and without their dashes. */
export const textOf = (...parts: (string | number | null | undefined)[]) => parts.filter((p) => p !== null && p !== undefined && p !== "").join(" ");

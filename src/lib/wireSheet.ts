import type { Word } from "@/lib/po/readPo";

/**
 * Reads a wire specification sheet: the Excel file, or a PDF, scan or photo of it. Everything becomes the same table of
 * cells first (sheetGrid does it for printed sheets), so there is one reader for all of them. Nothing is guessed: what
 * was not understood is said in `warn`, and a person compares and saves.
 */
export interface SheetWire {
  code: string; usage: string; end1: string; seq1: string; colours1: string[]; length: string; gauge: string; od: string; type: string; branched: string;
  end2: string; seq2: string; colours2: string[]; length2: string; warn: string[];
}
export interface WireSheet { partCodes: string[]; model: string; wires: SheetWire[]; problem?: string }

const COLOURS = ["Red", "Black", "Blue", "Yellow", "Violet", "Green", "Orange", "Brown", "White", "Grey", "Pink", "Purple", "Transparent"];
const flat = (s?: string) => (s ?? "").replace(/\s+/g, " ").trim();
/** Letters that differ between two words, counted (Blackk and Black: 1). */
const apart = (a: string, b: string) => { let row = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next; } return row[b.length]; };

/** "7  Pin 201", "4PIN 201" → "7 Pin 201". "TT" stays. */
export const connectorName = (s: string) => { const t = flat(s); if (/^T\.?\s?T?\.?$/i.test(t)) return "TT"; const m = t.match(/^(\d{1,2})\s*[- ]?\s*P[il1]n\s*[- ]?\s*([A-Z0-9.-]+)$/i); return m ? `${+m[1]} Pin ${m[2].toUpperCase()}` : t; };
const sequence = (s: string) => (s.toLowerCase().match(/x+|\d+/g) ?? []).map((v) => (v[0] === "x" ? "x" : String(+v))).join(" ");
/** A picture loses the spaces: "1234" of a 4 pin connector is 1 2 3 4. wires: how many positions there have to be. */
const spaced = (seq: string, wires: number) => { const at = seq.split(" ").filter(Boolean), all = at.join(""); return at.length !== wires && all.length === wires && wires < 10 ? [...all].join(" ") : seq; };
const pinsOf = (connector: string) => +(connector.match(/^(\d+) Pin/)?.[1] ?? 0);
const figure = (s: string) => flat(s).replace(",", ".").match(/\d+(?:\.\d+)?/)?.[0] ?? "";
const noColour = (s: string) => /^[x×*\-–—.\s]*$/i.test(s);
const partCode = (s: string) => flat(s).toUpperCase().match(/\b([A-Z]{1,2})\s?-?\s?(\d{2,4})\b/)?.slice(1).join("-") ?? "";

const HEAD: [keyof typeof FIELD, RegExp][] = [["code", /part\s*code|^code$/i], ["end", /connector|base\s*type/i], ["seq", /sequence|pin\s*seq|pins\s*used/i], ["colour", /colou?r/i], ["gauge", /gauge|strand/i], ["od", /\bo\.?d\b/i], ["type", /wire\s*type|branching/i], ["length", /length/i]];
const FIELD = { code: 0, end: 0, seq: 0, colour: 0, gauge: 0, od: 0, type: 0, length: 0 };
type Columns = Record<"code" | "end1" | "seq1" | "colour1" | "length1" | "gauge" | "od" | "type" | "end2" | "seq2" | "colour2" | "length2", number>;

/** Which column is which, from the heading: the first connector, sequence, colour and length belong to End-1, the second to End-2. */
function columns(rows: string[][]): { at: Columns; from: number } | null {
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    const seen: Record<string, number[]> = {};
    for (const [c, text] of (rows[i] ?? []).entries()) { const f = HEAD.find(([, r]) => r.test(flat(text)))?.[0]; if (f) (seen[f] ??= []).push(c); }
    if ((seen.end?.length ?? 0) < 2 || (seen.colour?.length ?? 0) < 2 || !seen.gauge) continue;
    // "Wire Part Code" stands one row higher when the heading has two rows.
    const code = seen.code?.[0] ?? [rows[i - 1], rows[i - 2]].map((r) => (r ?? []).findIndex((t) => /part\s*code/i.test(flat(t)))).find((c) => c >= 0) ?? 0;
    return { from: i + 1, at: { code, end1: seen.end[0], end2: seen.end[1], seq1: seen.seq?.[0] ?? -1, seq2: seen.seq?.[1] ?? -1, colour1: seen.colour[0], colour2: seen.colour[1], length1: seen.length?.[0] ?? -1, length2: seen.length?.[1] ?? -1, gauge: seen.gauge[0], od: seen.od?.[0] ?? -1, type: seen.type?.[0] ?? -1 } };
  }
  return null;
}

export function readWireSheet(rows: string[][]): WireSheet {
  const head = columns(rows), beside = (label: RegExp) => { for (const r of rows.slice(0, 12)) { const i = (r ?? []).findIndex((c) => label.test(flat(c))); if (i >= 0) { const own = flat(r[i]).replace(label, "").trim(); return own || flat(r.slice(i + 1).find((c) => flat(c))); } } return ""; };
  const out: WireSheet = { partCodes: [...beside(/^part\s*code\s*:?/i).toUpperCase().matchAll(/\b([A-Z]{1,2})\s?-\s?(\d{2,4})\b/g)].map((m) => `${m[1]}-${m[2]}`), model: beside(/^model\s*:?/i), wires: [] };
  if (!head) return { ...out, problem: "This does not look like a wire specification sheet: the headings Connector, Sequence, Wire colour and Gauge were not found." };
  const { at, from } = head, get = (r: string[], c: number) => (c < 0 ? "" : flat(r[c]));
  let usage = "", now: SheetWire | null = null;
  const colour = (w: SheetWire, key: "colours1" | "colours2", raw: string) => {
    if (noColour(raw)) return;
    const word = raw.toLowerCase(), known = COLOURS.find((c) => c.toLowerCase() === word) ?? (word === "gray" ? "Grey" : undefined), near = known ?? COLOURS.find((c) => c.length > 3 && apart(c.toLowerCase(), word) === 1);
    if (!known && near) w.warn.push(`"${raw}" read as ${near}`);
    if (!near) w.warn.push(`Colour "${raw}" is not on the list`);
    w[key].push(near ?? raw[0].toUpperCase() + raw.slice(1).toLowerCase());
  };
  for (const r of rows.slice(from)) {
    if (!r?.some((c) => flat(c))) continue;
    if (/document\s*control|prepared\s*by/i.test(r.join(" "))) break;
    const end1 = get(r, at.end1), end2 = get(r, at.end2), named = /^end\s*-?\s*[12]$/i;
    const isWire = !named.test(end1) && !named.test(end2) && !!end1 && (!!get(r, at.seq1) || !!get(r, at.colour1) || !!end2);
    if (!isWire && !get(r, at.colour1) && !get(r, at.colour2)) {
      // The line above a wire: its use, in the middle columns.
      const title = [at.gauge, at.od, at.type].map((c) => get(r, c)).filter((t) => t && !named.test(t)).join(" ");
      if (title) { usage = title; now = null; }
      continue;
    }
    if (isWire) {
      const type = get(r, at.type), l1 = figure(get(r, at.length1)), l2 = figure(get(r, at.length2)), kind = /twist/i.test(type) ? "Twisted Pair" : /single/i.test(type) ? "Single Core" : /ribbon/i.test(type) || type.split(/[\s/]/).some((t) => apart(t.toLowerCase(), "ribbon") <= 2) ? "Ribbon" : "";
      now = { code: partCode(get(r, at.code)), usage, end1: connectorName(end1), seq1: sequence(get(r, at.seq1)), colours1: [], length: l1 || l2, gauge: get(r, at.gauge).replace(/\s/g, "").replace(/strands?$/i, ""), od: figure(get(r, at.od)), type: kind, branched: /branch/i.test(type) ? (/no|not/i.test(type) ? "false" : "true") : "",
        end2: connectorName(end2), seq2: sequence(get(r, at.seq2)), colours2: [], length2: l2 && l1 && l2 !== l1 ? l2 : "", warn: [] };
      if (type && !kind) now.warn.push(`Wire type "${type}" is not on the list`);
      out.wires.push(now);
    } else if (now) { // one number in each row is also a way to write the sequence
      now.seq1 = [now.seq1, sequence(get(r, at.seq1))].filter(Boolean).join(" "); now.seq2 = [now.seq2, sequence(get(r, at.seq2))].filter(Boolean).join(" ");
    }
    if (now) { colour(now, "colours1", get(r, at.colour1)); colour(now, "colours2", get(r, at.colour2)); }
  }
  for (const w of out.wires) {
    w.seq1 = spaced(w.seq1, pinsOf(w.end1) || w.colours1.length); w.seq2 = spaced(w.seq2, pinsOf(w.end2) || w.colours2.length);
    const a = w.seq1.match(/\d+/g) ?? [], b = w.seq2.match(/\d+/g) ?? [];
    if (a.length !== w.colours1.length) w.warn.push(`End-1 has ${a.length} wires in the sequence and ${w.colours1.length} colours`);
    if (b.length !== w.colours2.length) w.warn.push(`End-2 has ${b.length} wires in the sequence and ${w.colours2.length} colours`);
    // The same wires at both ends: nothing branches off.
    if (!w.branched && a.length && new Set(a).size === a.length && [...a].sort().join() === [...b].sort().join()) w.branched = "false";
  }
  if (!out.wires.length) out.problem = "The headings were found, but no wire under them.";
  return out;
}

/** A printed sheet as rows and columns: words on one line are a row, and each word goes to the heading it stands under. */
export function sheetGrid(words: Word[]): string[][] {
  if (!words.length) return [];
  const mid = (w: Word) => w.x + w.w / 2, cy = (w: Word) => w.y + w.h / 2, size = [...words].map((w) => w.h).sort((a, b) => a - b)[words.length >> 1];
  const rows: Word[][] = [];
  for (const w of [...words].sort((a, b) => cy(a) - cy(b))) { const last = rows[rows.length - 1]; if (last && Math.abs(cy(w) - last.reduce((s, x) => s + cy(x), 0) / last.length) < size * 0.6) last.push(w); else rows.push([w]); }
  const line = (r: Word[]) => [...r].sort((a, b) => a.x - b.x).map((w) => w.t).join(" ");
  // The columns are taken from the wires themselves: a full line has two connectors with six cells between them. That works
  // for a picture whose heading is hard to read, and for the next page of a print, which has no heading.
  const pin = /\d\s*p[il1]n\b|^T\.?\s?T\.?$/i, ordered = rows.map((r) => [...r].sort((a, b) => a.x - b.x));
  const full = ordered.flatMap((r) => { const i = r.findIndex((w) => pin.test(w.t)); return i >= 0 && r[i + 7] && pin.test(r[i + 7].t) && r[i + 10] ? [r.slice(i, i + 11).map(mid).concat(i > 0 ? mid(r[i - 1]) : [])] : []; });
  const top = rows.findIndex((r) => /end\s*-?\s*1\s*\(/i.test(line(r)) && /end\s*-?\s*2/i.test(line(r))); let end = top + 1;
  while (top >= 0 && end < rows.length && end < top + 9 && !/^\W*end\s*-?\s*1\b/i.test(line(rows[end])) && !/\d\s*pin\b/i.test(line(rows[end]))) end++;
  if (!full.length) return rows.map((r) => [line(r)]);
  const middle = (v: number[]) => v.sort((a, b) => a - b)[v.length >> 1], x = Array.from({ length: 11 }, (_, i) => middle(full.map((f) => f[i]))), codes = full.filter((f) => f.length > 11).map((f) => f[11]);
  const cols: [string, number][] = [["Wire Part Code", codes.length ? middle(codes) : x[0] - (x[1] - x[0])], ...["Connector", "Sequence", "Wire Colour", "Length", "Gauge", "Wire OD", "Wire Type", "Connector", "Pin Seq.", "Wire Colour", "Length"].map((n, i): [string, number] => [n, x[i]])];
  const right = x[10] + (x[10] - x[9]) / 2;
  const cells = (r: Word[]) => { const out = cols.map(() => ""); for (const w of [...r].sort((a, b) => a.x - b.x)) { const x = mid(w); if (x > right) continue; const c = cols.reduce((best, [, cx], i) => (Math.abs(cx - x) < Math.abs(cols[best][1] - x) ? i : best), 0); out[c] = `${out[c]} ${w.t}`.trim(); } return out; };
  const above = rows.slice(0, Math.max(top, 0)).map((r) => [...r].sort((a, b) => a.x - b.x).map((w) => w.t));
  return [...above, cols.map(([n]) => n), ...rows.slice(end).map(cells)];
}

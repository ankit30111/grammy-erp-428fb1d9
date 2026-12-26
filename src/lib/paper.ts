import type jsPDF from "jspdf";

/**
 * Text on printed papers. The letters built into a PDF have no ₹, Ω, µ or ≤ and print something else instead, so every
 * paper brings its own: Arimo (looks like Arial, open licence, src/assets/fonts/OFL.txt), cut down to Latin, Greek and signs, as text
 * in arimo.json so it is published like every other script.
 * What Arimo has not either (Hindi, Chinese) is drawn by the browser and put in as a picture.
 */
export const PAPER = "Arimo";

let letters: Promise<string[]> | undefined;
/** Call this before the paper is made. */
export function loadLetters() {
  letters ??= import("@/assets/fonts/arimo.json").then((f) => [f.default.normal, f.default.bold]);
  letters.catch(() => { letters = undefined; }); // no connection: the next click tries again
  return letters;
}
export function setLetters(doc: jsPDF, [normal, bold]: string[]) {
  doc.addFileToVFS("Arimo-Regular.ttf", normal); doc.addFont("Arimo-Regular.ttf", PAPER, "normal");
  doc.addFileToVFS("Arimo-Bold.ttf", bold); doc.addFont("Arimo-Bold.ttf", PAPER, "bold");
  doc.setFont(PAPER, "normal");
}

// eslint-disable-next-line no-control-regex
const clean = (text: string) => text.normalize("NFC").replace(/[\u0000-\u001f\u200b-\u200f\u2028-\u202e\ufeff]/g, " ");
const known = (doc: jsPDF, text: string) => { const map = (doc.getFont() as any).metadata?.cmap?.unicode?.codeMap; return !map || [...text].every((c) => map[c.codePointAt(0)!] !== undefined); };
const PX = 8; // points of the picture for one point on the paper, about 600 dpi
function pen(doc: jsPDF, scale = 1) {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas"), c = canvas.getContext("2d"); if (!c) return null;
  const font = `${doc.getFont().fontStyle === "bold" ? 700 : 400} ${doc.getFontSize() * scale}px Arial, "Noto Sans", "Noto Sans Devanagari", "Noto Sans CJK SC", sans-serif`;
  c.font = font; return { canvas, c, font };
}
const perPoint = (doc: jsPDF) => 1 / doc.internal.scaleFactor;

/** How wide a text is, in the unit of the paper. */
export function widthOf(doc: jsPDF, text: string) {
  const t = clean(text), p = known(doc, t) ? null : pen(doc);
  return p ? p.c.measureText(t).width * perPoint(doc) : doc.getTextWidth(t);
}

/** Writes one line. */
export function write(doc: jsPDF, text: string, x: number, y: number, align: "left" | "center" | "right" = "left") {
  const t = clean(text), p = known(doc, t) ? null : pen(doc, PX);
  if (!p) { doc.text(t, x, y, { align }); return; }
  const w = p.c.measureText(t).width, size = doc.getFontSize() * PX, { canvas, c } = p, unit = perPoint(doc) / PX;
  canvas.width = Math.ceil(w) + 2; canvas.height = Math.ceil(size * 1.6); c.font = p.font; c.fillStyle = doc.getTextColor(); c.textBaseline = "alphabetic"; c.fillText(t, 0, size * 1.15);
  doc.addImage(canvas.toDataURL("image/png"), "PNG", x - (align === "left" ? 0 : (w * unit) / (align === "center" ? 2 : 1)), y - size * 1.15 * unit, canvas.width * unit, canvas.height * unit);
}

/** The text in lines that fit. Nothing is left out: a word that is too long goes on in the next line. */
export function wrap(doc: jsPDF, text: string, room: number): string[] {
  const out: string[] = [];
  for (const line of String(text).split(/\r?\n/)) {
    let now = "";
    for (const word of clean(line).split(/\s+/).filter(Boolean)) {
      const next = now ? `${now} ${word}` : word;
      if (widthOf(doc, next) <= room) { now = next; continue; }
      if (now) out.push(now);
      now = "";
      for (const c of word) { if (now && widthOf(doc, now + c) > room) { out.push(now); now = c; } else now += c; }
    }
    out.push(now);
  }
  return out;
}

/** Makes the letters smaller until the text fits into so many lines. Only when even the smallest do not fit is it cut, with "…". */
export function fitLines(doc: jsPDF, text: string, room: number, lines: number, size: number, min: number) {
  let s = size, l: string[];
  for (;; s = Math.max(min, s - 0.25)) { doc.setFontSize(s); l = wrap(doc, text, room); if (l.length <= lines || s <= min) break; }
  if (l.length > lines) { l = l.slice(0, lines); let last = l[lines - 1]; while (last && widthOf(doc, `${last}…`) > room) last = last.slice(0, -1); l[lines - 1] = `${last}…`; }
  return { lines: l, size: s };
}

/** For a PDF that is only added to (the band on a checklist), with the letters built into it: signs they do not have are written out. */
export const plainSigns = (t: string) => t.normalize("NFC").replace(/\s*[Ω\u2126]/g, " ohm").replace(/μ/g, "µ").replace(/₹\s*/g, "Rs. ").replace(/≤/g, "<=").replace(/≥/g, ">=").replace(/−/g, "-").replace(/[Φφ⌀]/g, "Ø").replace(/→/g, "to")
  .replace(/[^\x20-\x7e\xa0-\xff–—‘’“”…•€™]/g, " ").replace(/\s+/g, " ").trim();

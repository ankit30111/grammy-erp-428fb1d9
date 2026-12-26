import { PAPER, fitLines, loadLetters, setLetters, write } from "@/lib/paper";

export interface LabelPart { part_code: string; name: string; is_ccl?: boolean | null }
export const LABEL_SIZES = { a4: "A4 sheet, 24 labels", roll: "Label roll, 50 × 25 mm" } as const;
export type LabelSize = keyof typeof LABEL_SIZES;
/** The address behind the code: the ERP's own scanner and any phone camera open the part with it. */
export const partLink = (code: string) => `${location.origin}/p/${encodeURIComponent(code)}`;
/** What was scanned: a part of ours, or the text itself. */
export const partOfScan = (text: string): string | null => { const t = text.trim(), m = t.match(/\/p\/([^/?#\s]+)$/); return m ? decodeURIComponent(m[1]) : /^[A-Z]{1,4}-\d{2,5}[A-Z]?(-[A-Z]{2})?$/i.test(t) ? t.toUpperCase() : null; };

/** Labels with QR code, part code and name, ready to print. */
export async function labelsPdf(parts: LabelPart[], size: LabelSize, copies: number): Promise<Blob> {
  const [{ default: jsPDF }, { default: qrcode }, letters] = await Promise.all([import("jspdf"), import("qrcode-generator"), loadLetters()]), pt = 25.4 / 72;
  const sheet = size === "a4", W = sheet ? 70 : 50, H = sheet ? 37.125 : 25, per = sheet ? 24 : 1, page: [number, number] = sheet ? [210, 297] : [W, H], pad = sheet ? 4 : 2, turn = sheet ? "portrait" : "landscape";
  const doc = new jsPDF({ unit: "mm", format: page, orientation: turn, compress: true }); setLetters(doc, letters); doc.setFillColor(0, 0, 0);
  parts.flatMap((p) => Array.from({ length: copies }, () => p)).forEach((p, i) => {
    if (i && i % per === 0) doc.addPage(page, turn);
    const n = i % per, x = sheet ? (n % 3) * W : 0, y = sheet ? Math.floor(n / 3) * H : 0;
    const qr = qrcode(0, "M"); qr.addData(partLink(p.part_code)); qr.make();
    const dots = qr.getModuleCount(), side = H - 2 * pad, dot = side / dots; for (let r = 0; r < dots; r++) for (let c = 0; c < dots; c++) if (qr.isDark(r, c)) doc.rect(x + pad + c * dot, y + pad + r * dot, dot * 1.02, dot * 1.02, "F");
    const tx = x + pad * 1.7 + side, room = x + W - pad - tx, small = sheet ? 8.5 : 6.5, foot = y + H - pad;
    doc.setFont(PAPER, "bold"); const code = fitLines(doc, p.part_code, room, 1, sheet ? 17 : 13, 5); let ty = y + pad + code.size * 0.8 * pt; write(doc, code.lines[0], tx, ty); ty += small * 1.7 * pt;
    // a long name gets smaller letters before anything of it is cut
    doc.setFont(PAPER, "normal"); const space = foot - (p.is_ccl ? (small + 3) * pt : 0) - ty; let name = fitLines(doc, p.name, room, 1, small, small);
    for (let s = small; s >= 5; s -= 0.5) { name = fitLines(doc, p.name, room, Math.floor(space / (s * 1.25 * pt)) + 1, s, s); if (!name.lines[name.lines.length - 1].endsWith("…")) break; }
    name.lines.forEach((l, k) => write(doc, l, tx, ty + k * name.size * 1.25 * pt));
    if (p.is_ccl) { doc.setFont(PAPER, "bold"); doc.setFontSize(small + 1); write(doc, "CCL", tx, foot); }
  });
  return doc.output("blob");
}

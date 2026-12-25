import type { PDFFont } from "pdf-lib";

export interface LabelPart { part_code: string; name: string; is_ccl?: boolean | null }
export const LABEL_SIZES = { a4: "A4 sheet, 24 labels", roll: "Label roll, 50 × 25 mm" } as const;
export type LabelSize = keyof typeof LABEL_SIZES;
/** The address behind the code: the ERP's own scanner and any phone camera open the part with it. */
export const partLink = (code: string) => `${location.origin}/p/${encodeURIComponent(code)}`;
/** What was scanned: a part of ours, or the text itself. */
export const partOfScan = (text: string): string | null => { const t = text.trim(), m = t.match(/\/p\/([^/?#\s]+)$/); return m ? decodeURIComponent(m[1]) : /^[A-Z]{1,4}-\d{2,5}[A-Z]?(-[A-Z]{2})?$/i.test(t) ? t.toUpperCase() : null; };

/** Labels with QR code, part code and name, ready to print. */
export async function labelsPdf(parts: LabelPart[], size: LabelSize, copies: number): Promise<Blob> {
  const [{ PDFDocument, StandardFonts, rgb }, { default: qrcode }] = await Promise.all([import("pdf-lib"), import("qrcode-generator")]), mm = 72 / 25.4;
  const doc = await PDFDocument.create(), bold = await doc.embedFont(StandardFonts.HelveticaBold), plain = await doc.embedFont(StandardFonts.Helvetica);
  const sheet = size === "a4", W = (sheet ? 70 : 50) * mm, H = (sheet ? 37.125 : 25) * mm, per = sheet ? 24 : 1, page0: [number, number] = sheet ? [210 * mm, 297 * mm] : [W, H], pad = (sheet ? 4 : 2) * mm;
  const safe = (s: string) => s.replace(/[^\x20-\x7e\xa0-\xff]/g, " ").replace(/\s+/g, " ").trim();
  const wrap = (text: string, font: PDFFont, pt: number, max: number, lines: number) => { const out: string[] = []; let now = ""; for (const word of text.split(" ")) { const next = now ? `${now} ${word}` : word; if (font.widthOfTextAtSize(next, pt) <= max) now = next; else { if (now) out.push(now); now = word; while (font.widthOfTextAtSize(now, pt) > max) now = now.slice(0, -1); } } if (now) out.push(now); return out.slice(0, lines); };
  const all = parts.flatMap((p) => Array.from({ length: copies }, () => p)); let page = doc.addPage(page0);
  all.forEach((p, i) => {
    if (i && i % per === 0) page = doc.addPage(page0);
    const n = i % per, x = sheet ? (n % 3) * W : 0, y = page0[1] - (sheet ? Math.floor(n / 3) + 1 : 1) * H;
    const qr = qrcode(0, "M"); qr.addData(partLink(p.part_code)); qr.make();
    const dots = qr.getModuleCount(), side = H - 2 * pad, dot = side / dots; for (let r = 0; r < dots; r++) for (let c = 0; c < dots; c++) if (qr.isDark(r, c)) page.drawRectangle({ x: x + pad + c * dot, y: y + H - pad - (r + 1) * dot, width: dot * 1.02, height: dot * 1.02, color: rgb(0, 0, 0) });
    const tx = x + pad * 1.7 + side, room = x + W - pad - tx; let pt = sheet ? 17 : 13; while (bold.widthOfTextAtSize(safe(p.part_code), pt) > room) pt -= 0.5;
    let ty = y + H - pad - pt * 0.8; page.drawText(safe(p.part_code), { x: tx, y: ty, size: pt, font: bold }); const small = sheet ? 8.5 : 6.5; ty -= small * 1.7;
    for (const l of wrap(safe(p.name), plain, small, room, p.is_ccl ? 3 : 4)) { page.drawText(l, { x: tx, y: ty, size: small, font: plain }); ty -= small * 1.25; }
    if (p.is_ccl) page.drawText("CCL", { x: tx, y: y + pad, size: small + 1, font: bold });
  });
  return new Blob([(await doc.save()) as BlobPart], { type: "application/pdf" });
}

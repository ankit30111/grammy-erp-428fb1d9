import type { Marks } from "@/hooks/usePartMarks";
import { plainSigns as safe } from "@/lib/paper";

/**
 * Prints a band on top of a part's sheet (the IQC checklist) when it is opened or downloaded: violet when the part
 * is a critical component (CCL), with the flag of the country it comes from. The page is made taller for it, so
 * nothing of the sheet is covered. The stored file stays as it was uploaded, and the band is always today's mark.
 */
export interface SheetOf { code: string; name?: string | null; marks: Marks }

const VIOLET = [0x5b, 0x2d, 0xa8], INDIA = [[255, 153, 51], [255, 255, 255], [19, 136, 8]], CHINA = [222, 41, 16];
export const wantsBand = (m: Marks) => m.ccl || !!m.source;

/** The marked sheet, or the sheet as it is when it cannot be marked (a locked PDF, an unknown kind): then `marked` is false. */
export async function markSheet(blob: Blob, path: string, of: SheetOf): Promise<{ blob: Blob; marked: boolean }> {
  if (!wantsBand(of.marks)) return { blob, marked: true };
  try { return { blob: /\.(jpe?g|png)$/i.test(path) ? await onPicture(blob, path, of) : await onPdf(blob, of), marked: true }; }
  catch (e) { console.warn("The sheet could not be marked", e); return { blob, marked: false }; }
}

async function onPdf(blob: Blob, { code, name, marks }: SheetOf) {
  const { PDFDocument, StandardFonts, degrees, rgb } = await import("pdf-lib");
  const doc = await PDFDocument.load(await blob.arrayBuffer(), { updateMetadata: false });
  const bold = await doc.embedFont(StandardFonts.HelveticaBold), plain = await doc.embedFont(StandardFonts.Helvetica);
  const ink = (c: number[]) => rgb(c[0] / 255, c[1] / 255, c[2] / 255), white = rgb(1, 1, 1), grey = rgb(0.93, 0.93, 0.95), dark = rgb(0.13, 0.13, 0.16);
  for (const page of doc.getPages()) {
    const box = page.getCropBox(), turn = ((page.getRotation().angle % 360) + 360) % 360, side = turn === 90 || turn === 270;
    const wide = side ? box.height : box.width, h = Math.max(20, Math.min(44, wide * 0.052)), x1 = box.x + box.width, y1 = box.y + box.height;
    // u to the right and v upwards from the top left corner as the reader sees it, whichever way the page is turned
    const at = (u: number, v: number) => (turn === 90 ? { x: box.x - v, y: box.y + u } : turn === 180 ? { x: x1 - u, y: box.y - v } : turn === 270 ? { x: x1 + v, y: y1 - u } : { x: box.x + u, y: y1 + v });
    const grown = { x: box.x - (turn === 90 ? h : 0), y: box.y - (turn === 180 ? h : 0), w: box.width + (side ? h : 0), h: box.height + (side ? 0 : h) };
    page.setMediaBox(grown.x, grown.y, grown.w, grown.h); page.setCropBox(grown.x, grown.y, grown.w, grown.h);
    const rect = (u: number, v: number, w: number, t: number, color: ReturnType<typeof rgb>) => { const a = at(u, v), b = at(u + w, v + t); page.drawRectangle({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y), color }); };
    const write = (t: string, u: number, v: number, size: number, font = bold, color = white) => page.drawText(t, { ...at(u, v), size, font, color, rotate: degrees(turn) });
    rect(0, 0, wide, h, marks.ccl ? ink(VIOLET) : grey);
    const size = h * 0.46, base = h * 0.34, text = marks.ccl ? white : dark; let u = h * 0.4;
    if (marks.ccl) { const w = bold.widthOfTextAtSize("CCL", size) + h * 0.5; rect(u, h * 0.17, w, h * 0.66, white); write("CCL", u + h * 0.25, base, size, bold, ink(VIOLET)); u += w + h * 0.4; }
    write(safe(code), u, base, size, bold, text); u += bold.widthOfTextAtSize(safe(code), size) + h * 0.35;
    let right = wide - h * 0.4;
    if (marks.source) {
      const country = marks.source === "LOCAL" ? "India" : "China", tw = bold.widthOfTextAtSize(country, size), fh = h * 0.5, fw = fh * 1.5;
      write(country, right - tw, base, size, bold, text); right -= tw + h * 0.25 + fw;
      const fv = (h - fh) / 2; rect(right - 0.7, fv - 0.7, fw + 1.4, fh + 1.4, marks.ccl ? white : rgb(0.6, 0.6, 0.64));
      if (marks.source === "LOCAL") { INDIA.forEach((c, i) => rect(right, fv + ((2 - i) * fh) / 3, fw, fh / 3, ink(c))); page.drawCircle({ ...at(right + fw / 2, fv + fh / 2), size: fh * 0.12, borderColor: rgb(0, 0, 0.5), borderWidth: fh * 0.05 }); }
      else { rect(right, fv, fw, fh, ink(CHINA)); page.drawCircle({ ...at(right + fw * 0.25, fv + fh * 0.66), size: fh * 0.17, color: rgb(1, 0.87, 0) }); }
      right -= h * 0.4;
    }
    let rest = safe([marks.ccl ? "Critical component" : "", name ?? ""].filter(Boolean).join("  |  ")); const s2 = size * 0.8;
    if (plain.widthOfTextAtSize(rest, s2) > right - u) { while (rest && plain.widthOfTextAtSize(`${rest}…`, s2) > right - u) rest = rest.slice(0, -1); rest = rest && `${rest.trimEnd()}…`; }
    if (rest) write(rest, u, base, s2, plain, text);
  }
  return new Blob([(await doc.save({ updateFieldAppearances: false })) as BlobPart], { type: "application/pdf" });
}

async function onPicture(blob: Blob, path: string, { code, name, marks }: SheetOf) {
  const img = await createImageBitmap(blob), wide = img.width, h = Math.round(Math.max(28, wide * 0.055));
  const canvas = Object.assign(document.createElement("canvas"), { width: wide, height: img.height + h }), c = canvas.getContext("2d")!;
  const ink = (x: number[]) => `rgb(${x.join(",")})`, font = (weight: number, size: number) => { c.font = `${weight} ${size}px Arial, Helvetica, sans-serif`; };
  c.fillStyle = "#fff"; c.fillRect(0, 0, wide, canvas.height); c.drawImage(img, 0, h); img.close();
  c.fillStyle = marks.ccl ? ink(VIOLET) : "#ededf2"; c.fillRect(0, 0, wide, h); c.textBaseline = "middle";
  const size = h * 0.46, mid = h * 0.52, text = marks.ccl ? "#fff" : "#212129"; let u = h * 0.4; font(700, size);
  if (marks.ccl) { const w = c.measureText("CCL").width + h * 0.5; c.fillStyle = "#fff"; c.fillRect(u, h * 0.17, w, h * 0.66); c.fillStyle = ink(VIOLET); c.fillText("CCL", u + h * 0.25, mid); u += w + h * 0.4; }
  c.fillStyle = text; c.fillText(code, u, mid); u += c.measureText(code).width + h * 0.35;
  let right = wide - h * 0.4;
  if (marks.source) {
    const country = marks.source === "LOCAL" ? "India" : "China", tw = c.measureText(country).width, fh = h * 0.5, fw = fh * 1.5, top = (h - fh) / 2;
    c.fillText(country, right - tw, mid); right -= tw + h * 0.25 + fw;
    c.fillStyle = marks.ccl ? "#fff" : "#999"; c.fillRect(right - 1, top - 1, fw + 2, fh + 2);
    const dot = (x: number, y: number, r: number) => { c.beginPath(); c.arc(x, y, r, 0, 7); };
    if (marks.source === "LOCAL") { INDIA.forEach((x, i) => { c.fillStyle = ink(x); c.fillRect(right, top + (i * fh) / 3, fw, fh / 3); }); c.strokeStyle = "#000080"; c.lineWidth = fh * 0.05; dot(right + fw / 2, top + fh / 2, fh * 0.12); c.stroke(); }
    else { c.fillStyle = ink(CHINA); c.fillRect(right, top, fw, fh); c.fillStyle = "#ffde00"; dot(right + fw * 0.25, top + fh * 0.34, fh * 0.17); c.fill(); }
    right -= h * 0.4;
  }
  font(400, size * 0.8); c.fillStyle = text;
  let rest = [marks.ccl ? "Critical component" : "", name ?? ""].filter(Boolean).join("  |  ");
  if (c.measureText(rest).width > right - u) { while (rest && c.measureText(`${rest}…`).width > right - u) rest = rest.slice(0, -1); rest = rest && `${rest.trimEnd()}…`; }
  if (rest) c.fillText(rest, u, mid);
  const type = /\.png$/i.test(path) ? "image/png" : "image/jpeg";
  return await new Promise<Blob>((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error("picture"))), type, 0.92));
}

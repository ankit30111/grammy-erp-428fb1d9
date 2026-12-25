/** A phone photo has 12 million points. For reading, 2,400 along the long side are enough and the file is ten times smaller. */
async function shrink(file: File): Promise<{ bytes: Uint8Array; w: number; h: number }> {
  const img = await createImageBitmap(file).catch(() => { throw new Error("This photo cannot be opened"); }), f = Math.min(1, 2400 / Math.max(img.width, img.height)), c = document.createElement("canvas");
  c.width = Math.round(img.width * f); c.height = Math.round(img.height * f); c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height); img.close();
  const blob = await new Promise<Blob>((done, fail) => c.toBlob((b) => (b ? done(b) : fail(new Error("The photo could not be used"))), "image/jpeg", 0.88)); return { bytes: new Uint8Array(await blob.arrayBuffer()), w: c.width, h: c.height };
}
/** One photo stays a picture. The pages of one paper become one PDF. */
export async function onePaper(photos: File[]): Promise<File> {
  const d = new Date(), name = `Photo ${d.toLocaleDateString("en-GB").replace(/\//g, "-")} ${d.toTimeString().slice(0, 5).replace(":", ".")}`, pages = []; for (const p of photos) pages.push(await shrink(p));
  if (pages.length === 1) return new File([pages[0].bytes as BlobPart], `${name}.jpg`, { type: "image/jpeg" });
  const { PDFDocument } = await import("pdf-lib"), doc = await PDFDocument.create(); for (const p of pages) { const img = await doc.embedJpg(p.bytes), k = 842 / Math.max(p.w, p.h), page = doc.addPage([p.w * k, p.h * k]); page.drawImage(img, { x: 0, y: 0, width: p.w * k, height: p.h * k }); }
  return new File([(await doc.save()) as BlobPart], `${name}.pdf`, { type: "application/pdf" });
}

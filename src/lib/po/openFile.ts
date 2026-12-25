import type { Word } from "./readPo";

/** A page of the file: its words, and a picture to look at next to the form. */
export interface PoPage { picture: string; words: Word[] }
export interface PoFile { pages: PoPage[]; scan: boolean }

let worker: Worker | null = null, asked = 0;
function readScan(image: ImageBitmap): Promise<Word[]> {
  worker ??= new Worker(new URL("./scan.worker.ts", import.meta.url), { type: "module" });
  const w = worker, id = ++asked;
  return new Promise((done, fail) => {
    const end = () => { w.removeEventListener("message", on); w.removeEventListener("error", broke); };
    const on = ({ data }: MessageEvent) => { if (data.id !== id) return; end(); if (data.error) fail(new Error(data.error)); else done(data.words); };
    const broke = () => { end(); worker = null; fail(new Error("This browser cannot read scans. Type the PO in beside the picture.")); };
    w.addEventListener("message", on); w.addEventListener("error", broke); w.postMessage({ id, image }, [image]);
  });
}
const toPicture = (c: HTMLCanvasElement) => new Promise<string>((done, fail) => c.toBlob((b) => (b ? done(URL.createObjectURL(b)) : fail(new Error("The page could not be shown"))), "image/jpeg", 0.85));
const MAX_PAGES = 10;
/** Words of a scan by file and page, so that a file that was dropped is not read a second time by the page that opens it. */
const seenBefore = new WeakMap<File, Map<number, Word[]>>();

/** Opens a PDF or a photo. say() tells what is going on; pages come back even when their words could not be read. */
export async function openPoFile(file: File, say: (s: string) => void): Promise<PoFile & { problem?: string }> {
  let problem: string | undefined;
  const scanned = async (c: HTMLCanvasElement, page = 0) => { const kept = seenBefore.get(file)?.get(page); if (kept) return kept; say("Reading the scan. The first time takes a little longer."); try { const words = await readScan(await createImageBitmap(c)); if (!seenBefore.has(file)) seenBefore.set(file, new Map()); seenBefore.get(file)!.set(page, words); return words; } catch (e: any) { problem = e.message; return []; } };
  if (!/pdf/i.test(file.type) && !/\.pdf$/i.test(file.name)) {
    const img = await createImageBitmap(file).catch(() => { throw new Error("This picture cannot be opened"); }), f = Math.min(1, 2400 / Math.max(img.width, img.height)), c = document.createElement("canvas");
    c.width = Math.round(img.width * f); c.height = Math.round(img.height * f); c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    const picture = await toPicture(c); return { pages: [{ picture, words: await scanned(c) }], scan: true, problem };
  }
  say("Reading the PDF");
  const [pdfjs, { default: PdfWorker }] = await Promise.all([import("pdfjs-dist/legacy/build/pdf.mjs"), import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker")]);
  const port = new PdfWorker(), task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), worker: pdfjs.PDFWorker.create({ port } as any), verbosity: 0 });
  try {
    const doc = await task.promise.catch((e: any) => { throw new Error(/password/i.test(e?.name + e?.message) ? "This PDF is locked with a password" : "This PDF cannot be opened"); });
    const pages: PoPage[] = []; let scan = false;
    if (doc.numPages > MAX_PAGES) problem = `Only the first ${MAX_PAGES} of ${doc.numPages} pages were read.`;
    for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGES); n++) {
      const page = await doc.getPage(n), size = page.getViewport({ scale: 1 }), view = page.getViewport({ scale: Math.min(3, 1700 / Math.min(size.width, size.height)) }), c = document.createElement("canvas");
      c.width = Math.round(view.width); c.height = Math.round(view.height); await page.render({ canvas: c, viewport: view }).promise;
      const text = await page.getTextContent();
      let words: Word[] = (text.items as any[]).filter((i) => i.str?.trim()).map((i) => { const h = Math.hypot(i.transform[2], i.transform[3]) || i.height, [x, y] = size.convertToViewportPoint(i.transform[4], i.transform[5]); return { t: i.str, x, y: y - h, w: i.width, h }; });
      const picture = await toPicture(c);
      if (words.reduce((k, w) => k + w.t.length, 0) < 40) { const seen = await scanned(c, n); if (seen.length) { words = seen; scan = true; } }
      pages.push({ picture, words });
    }
    return { pages, scan, problem };
  } finally { void task.destroy(); port.terminate(); }
}

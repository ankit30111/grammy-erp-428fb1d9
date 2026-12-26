import type { Word } from "./readPo";
import { better, flatWords, type How, type Seen, thin, type Turn } from "./seeText";

/** A page of the file: its words, and a picture to look at next to the form. */
export interface PoPage { picture: string; words: Word[] }
/** more: a closer reading would help and was not done yet. */
export interface PoFile { pages: PoPage[]; scan: boolean; more?: boolean }
/** Read it again, and differently: closer by itself, or the way the person says. The frame is in the picture as it is shown, 0 to 1. */
export interface Again { turn?: -90 | 90; frame?: { x: number; y: number; w: number; h: number } }

let worker: Worker | null = null, asked = 0;
function readScan(image: ImageBitmap, how: Omit<How, "step">, step: How["step"]): Promise<Seen> {
  worker ??= new Worker(new URL("./scan.worker.ts", import.meta.url), { type: "module" });
  const w = worker, id = ++asked;
  return new Promise((done, fail) => {
    const end = () => { w.removeEventListener("message", on); w.removeEventListener("error", broke); };
    const on = ({ data }: MessageEvent) => { if (data.id !== id) return; if (data.of) return step?.(data.done, data.of); end(); if (data.error) fail(new Error(data.error)); else done(data.seen); };
    const broke = () => { end(); worker = null; fail(new Error("This browser cannot read scans. Type the PO in beside the picture.")); };
    w.addEventListener("message", on); w.addEventListener("error", broke); w.postMessage({ id, image, how }, [image]);
  });
}
const toPicture = (c: HTMLCanvasElement) => new Promise<string>((done, fail) => c.toBlob((b) => (b ? done(URL.createObjectURL(b)) : fail(new Error("The page could not be shown"))), "image/jpeg", 0.85));
const MAX_PAGES = 10;

/** What was read on the scanned pages of a file. It is kept by name, size and time, so that nothing is read twice: not by the page that opens the file, not after a reload. */
export interface Reading { seen: Seen; /** How often it was read, each time closer. */ times: number }
export type Readings = Record<number, Reading>;
const known = new Map<string, Readings>(), keyOf = (f: File) => `${f.name}|${f.size}|${f.lastModified}`;
export const readingsOf = (f: File) => known.get(keyOf(f));
export const keepReadings = (f: File, r: Readings) => { if (!known.has(keyOf(f))) known.set(keyOf(f), r); };
/** First a quick look, then larger and without shadows, then the paper alone, then from further away for large writing. */
const WAYS: Omit<How, "step">[] = [{ side: 1280 }, { side: 1760, even: true }, { side: 2240 }, { side: 960, even: true }];
/** The part of the photo with the paper: around the lines that were read, with a margin. */
function paperFrame(s: Seen, W: number, H: number) { if (s.lines.length < 6) return undefined; const r = s.lines.map((l) => Math.hypot(l.w, l.h) / 2), x0 = Math.max(0, Math.min(...s.lines.map((l, i) => l.cx - r[i]))), x1 = Math.min(W, Math.max(...s.lines.map((l, i) => l.cx + r[i]))), y0 = Math.max(0, Math.min(...s.lines.map((l, i) => l.cy - r[i]))), y1 = Math.min(H, Math.max(...s.lines.map((l, i) => l.cy + r[i]))); return { x: x0 / W, y: y0 / H, w: (x1 - x0) / W, h: (y1 - y0) / H }; }
/** A place in the upright picture, in the photo as it was taken. */
const inPhoto = (f: NonNullable<Again["frame"]>, t: Turn) => (t === 90 ? { x: f.y, y: 1 - f.x - f.w, w: f.h, h: f.w } : t === 180 ? { x: 1 - f.x - f.w, y: 1 - f.y - f.h, w: f.w, h: f.h } : t === 270 ? { x: 1 - f.y - f.h, y: f.x, w: f.h, h: f.w } : f);
function upright(c: HTMLCanvasElement, turn: Turn) { if (!turn) return c; const o = document.createElement("canvas"), side = turn !== 180; o.width = side ? c.height : c.width; o.height = side ? c.width : c.height; const g = o.getContext("2d")!; g.translate(o.width / 2, o.height / 2); g.rotate((turn * Math.PI) / 180); g.drawImage(c, -c.width / 2, -c.height / 2); return o; }

/** Opens a PDF or a photo. say() tells what is going on; pages come back even when their words could not be read. With again, scanned pages are read once more, closer. */
export async function openPoFile(file: File, say: (s: string) => void, again?: Again): Promise<PoFile & { problem?: string }> {
  let problem: string | undefined, more = false; const kept: Readings = known.get(keyOf(file)) ?? {};
  const scanned = async (c: HTMLCanvasElement, page = 0): Promise<PoPage> => {
    let r = kept[page];
    if (!r || again) {
      const way = !r ? 0 : again?.turn || again?.frame ? 1 : 1 + ((r.times - 1) % (WAYS.length - 1)), how = { ...WAYS[way] }, text = way ? "Reading more closely" : "Reading the picture"; say(way ? text : `${text}. The first time takes a little longer.`);
      if (r) how.turn = (((r.seen.turn + (again?.turn ?? 0)) % 360) + 360) % 360 as Turn; if (again?.frame && r) how.frame = inPhoto(again.frame, r.seen.turn); else if (way === 2) how.frame = paperFrame(r.seen, c.width, c.height);
      // upside down is found anew: only a person's turn is a fact
      if (!again?.turn && !again?.frame) delete how.turn;
      try { const seen = await readScan(await createImageBitmap(c), how, (n, of) => say(`${text}, ${Math.round((100 * n) / of)} %`)); r = kept[page] = { seen: r && !again?.turn && !again?.frame ? better(r.seen, seen) : seen, times: (r?.times ?? 0) + 1 }; known.set(keyOf(file), kept); } catch (e: any) { problem = e.message; }
    }
    if (r && r.times < 2 && thin(r.seen)) more = true;
    return { picture: await toPicture(upright(c, r?.seen.turn ?? 0)), words: r ? flatWords(r.seen) : [] };
  };
  if (!/pdf/i.test(file.type) && !/\.pdf$/i.test(file.name)) {
    const img = await createImageBitmap(file).catch(() => { throw new Error("This picture cannot be opened"); }), f = Math.min(1, 2600 / Math.max(img.width, img.height)), c = document.createElement("canvas");
    c.width = Math.round(img.width * f); c.height = Math.round(img.height * f); c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height); img.close();
    const page = await scanned(c); return { pages: [page], scan: true, more, problem };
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
      const words: Word[] = (text.items as any[]).filter((i) => i.str?.trim()).map((i) => { const h = Math.hypot(i.transform[2], i.transform[3]) || i.height, [x, y] = size.convertToViewportPoint(i.transform[4], i.transform[5]); return { t: i.str, x, y: y - h, w: i.width, h }; });
      if (words.reduce((k, w) => k + w.t.length, 0) < 40) { const p = await scanned(c, n); if (p.words.length) scan = true; else p.words = words; pages.push(p); } else pages.push({ picture: await toPicture(c), words });
    }
    return { pages, scan, more, problem };
  } finally { void task.destroy(); port.terminate(); }
}

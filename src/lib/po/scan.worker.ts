/** Reads the words of a scanned page with PP-OCR, a small open model. It runs here, in the browser: the page is not sent anywhere. */
import * as ort from "onnxruntime-web";
import { PaddleOcrService } from "ppu-paddle-ocr/web";
import type { Word } from "./readPo";

/** The files lie in public/reader, packed and cut into parts (the web host takes only small files at a time). */
const PARTS: Record<string, number> = { engine: 2, find: 1, read: 2, signs: 1 };
async function load(name: string): Promise<ArrayBuffer> {
  const parts = await Promise.all(Array.from({ length: PARTS[name] }, async (_, i) => {
    const url = `/reader/${name}-${i}.bin`, cache = await caches?.open("po-reader-1").catch(() => null), hit = await cache?.match(url); if (hit) return hit.blob();
    const r = await fetch(url); if (!r.ok || /html/.test(r.headers.get("content-type") ?? "")) throw new Error("The reader for scans could not be loaded. Check the internet connection.");
    await cache?.put(url, r.clone()).catch(() => undefined); return r.blob();
  }));
  return new Response(new Blob(parts).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
}
let reader: Promise<PaddleOcrService> | null = null;
const start = async () => {
  const [engine, detection, recognition, charactersDictionary] = await Promise.all(["engine", "find", "read", "signs"].map(load));
  ort.env.wasm.wasmPaths = undefined; // nothing from other sites
  ort.env.wasm.wasmBinary = engine; ort.env.wasm.numThreads = 1;
  const s = new PaddleOcrService({ model: { detection, recognition, charactersDictionary }, session: { executionProviders: ["wasm"] } } as any);
  await s.initialize(); return s;
};
self.onmessage = async ({ data }: MessageEvent<{ id: number; image: ImageBitmap }>) => {
  try {
    reader ??= start(); const s = await reader.catch((e) => { reader = null; throw e; });
    const canvas = new OffscreenCanvas(data.image.width, data.image.height); canvas.getContext("2d")!.drawImage(data.image, 0, 0);
    const r: any = await s.recognize(canvas as any, { flatten: true } as any);
    const words: Word[] = r.results.map((w: any) => ({ t: w.text, x: w.box.x, y: w.box.y, w: w.box.width, h: w.box.height }));
    self.postMessage({ id: data.id, words });
  } catch (e: any) { self.postMessage({ id: data.id, error: e?.message ?? "The scan could not be read" }); }
};

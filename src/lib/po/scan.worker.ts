/** Reads a photo or a scanned page with PP-OCR, a small open model. It runs here, in the browser: the page is not sent anywhere. */
import * as ort from "onnxruntime-web";
import { type Eyes, type How, type Run, see } from "./seeText";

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
let engine: Promise<void> | null = null;
const begin = () => (engine ??= load("engine").then((e) => { ort.env.wasm.wasmPaths = undefined; ort.env.wasm.wasmBinary = e; ort.env.wasm.numThreads = 1; ort.env.logLevel = "error"; }).catch((e) => { engine = null; throw e; })); // nothing from other sites
const model = async (name: string): Promise<Run> => { const [file] = await Promise.all([load(name), begin()]), s = await ort.InferenceSession.create(new Uint8Array(file), { executionProviders: ["wasm"] }); return async (data, dims) => { const o = await s.run({ [s.inputNames[0]]: new ort.Tensor("float32", data, dims) }), t = o[s.outputNames[0]]; return { data: t.data as Float32Array, dims: t.dims }; }; };
let eyes: Promise<Eyes> | null = null;
/** One sign on each line; the first line is empty and means "nothing here". */
const open = async (): Promise<Eyes> => { const [find, read, signs] = await Promise.all([model("find"), model("read"), load("signs")]); return { find, read, signs: [...new TextDecoder().decode(signs).replace(/\n$/, "").split("\n"), " "] }; };

export interface Ask { id: number; image: ImageBitmap; how: Omit<How, "step"> }
let turn: Promise<unknown> = Promise.resolve();
self.onmessage = ({ data }: MessageEvent<Ask>) => { turn = turn.then(async () => {
  try {
    const e = await (eyes ??= open().catch((x) => { eyes = null; throw x; })), c = new OffscreenCanvas(data.image.width, data.image.height), g = c.getContext("2d", { willReadFrequently: true })!; g.drawImage(data.image, 0, 0); data.image.close();
    self.postMessage({ id: data.id, seen: await see(g.getImageData(0, 0, c.width, c.height), e, { ...data.how, step: (done, of) => self.postMessage({ id: data.id, done, of }) }) });
  } catch (e: any) { self.postMessage({ id: data.id, error: e?.message ?? "The scan could not be read" }); }
}); };

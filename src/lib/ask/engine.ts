import type { Conversation, Engine } from "@litert-lm/core";
import { useSyncExternalStore } from "react";
import { basePrompt } from "./schema";

/**
 * The AI: Google's open model Gemma 4 E2B (Apache 2.0), run by Google's LiteRT-LM (Apache 2.0) in this browser, on the
 * computer's own graphics chip. Both files are on our own website, folder /ai. The model is loaded once and kept on the
 * computer. Nothing typed here and no ERP data goes to any other place.
 */
export const MODEL = { name: "Gemma 4", url: "/ai/gemma-4-e2b-web.litertlm", bytes: 2008432640 };
const RUNTIME = "/ai/wasm-0.21.0/", ON = "grammy-ask-ai";

export interface EngineState { at: "off" | "loading" | "starting" | "ready" | "failed"; share?: number; /** still to go */ minutes?: number; why?: string }
let state: EngineState = { at: "off" }, engine: Engine | null = null, base: Conversation | null = null, start: Promise<void> | null = null, queue: Promise<unknown> = Promise.resolve();
const listeners = new Set<() => void>();
const set = (s: EngineState) => { state = s; listeners.forEach((l) => l()); };
export const engineState = () => state;
export const useEngine = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => state);

/** It needs a graphics chip the browser may use, and room for the model in the memory. */
export async function canRun(): Promise<boolean> {
  const n = navigator as { gpu?: { requestAdapter(): Promise<{ limits?: { maxBufferSize?: number }; info?: { isFallbackAdapter?: boolean } } | null> }; deviceMemory?: number };
  if (!n.gpu || (n.deviceMemory ?? 8) < 8) return false;
  try { const a = await n.gpu.requestAdapter(); return !!a && !a.info?.isFallbackAdapter; } catch { return false; }
}
export const wasOn = () => { try { return localStorage.getItem(ON) === "1"; } catch { return false; } };
const remember = (on: boolean) => { try { if (on) localStorage.setItem(ON, "1"); else localStorage.removeItem(ON); } catch { /* private window */ } };

/* ---- the download: in pieces that are kept, so that a break costs one piece and the next try goes on from there ---- */
const STORE = "grammy-ask-ai", PIECE = 16 * 1024 * 1024;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function loadModel(progress: (share: number) => void): Promise<Blob> {
  const store = await caches.open(STORE), n = Math.ceil(MODEL.bytes / PIECE), size = (i: number) => Math.min(PIECE, MODEL.bytes - i * PIECE), key = (i: number) => `${MODEL.url}?piece=${i}`;
  const there = new Set((await store.keys()).map((k) => new URL(k.url)).filter((u) => u.pathname === MODEL.url).map((u) => Number(u.searchParams.get("piece"))));
  const todo = Array.from({ length: n }, (_, i) => i).filter((i) => !there.has(i)); let got = [...there].reduce((a, i) => a + size(i), 0); progress(got / MODEL.bytes);
  const need = MODEL.bytes - got, room = await navigator.storage?.estimate?.().catch(() => null);
  if (todo.length && room?.quota && room.quota - (room.usage ?? 0) < need + 1e8) throw new Error(`There is not enough free space on this computer. Chrome can use ${((room.quota - (room.usage ?? 0)) / 1e9).toFixed(1)} GB, the AI needs ${((need + 1e8) / 1e9).toFixed(1)} GB. Free some space, or use the file: download it yourself and choose it here.`);
  // Only a line that stands still is given up, never a slow one; what a piece already has is kept when it breaks.
  const one = async (i: number) => {
    const parts: BlobPart[] = []; let have = 0, idle = 0;
    while (have < size(i)) {
      const stop = new AbortController(); let still = setTimeout(() => stop.abort(), 60_000); const before = have;
      try {
        const res = await fetch(MODEL.url, { headers: { Range: `bytes=${i * PIECE + have}-${i * PIECE + size(i) - 1}` }, cache: "no-store", signal: stop.signal });
        if (res.status !== 206 || !res.body) throw new Error(`The website answered ${res.status}`);
        const r = res.body.getReader();
        for (;;) { const { done, value } = await r.read(); if (done) break; parts.push(value as BlobPart); have += value.length; got += value.length; progress(got / MODEL.bytes); clearTimeout(still); still = setTimeout(() => stop.abort(), 60_000); }
      } catch { /* goes on below from where it stopped */ } finally { clearTimeout(still); }
      if (have > size(i)) throw new Error("A piece of the AI came wrong. Switch it on again.");
      if (have < size(i)) { idle = have > before ? 0 : idle + 1; if (idle > 7) { got -= have; throw new Error("The internet connection broke. What is loaded is kept: switch the AI on again and it goes on from there."); } await pause(Math.min(30_000, 1000 * 2 ** idle)); }
    }
    try { await store.put(key(i), new Response(new Blob(parts))); } catch { throw new Error("There is not enough free space for the AI in this browser. Free some space on the disk, or use the file: download it yourself and choose it here."); }
  };
  await Promise.all(Array.from({ length: 3 }, async () => { for (let i = todo.shift(); i !== undefined; i = todo.shift()) await one(i); }));
  const parts: Blob[] = []; for (let i = 0; i < n; i++) { const b = await (await store.match(key(i)))?.blob(); if (b?.size !== size(i)) { await store.delete(key(i)); throw new Error("A piece of the AI is missing. Switch it on again."); } parts.push(b); }
  return new Blob(parts);
}

/** Tells how long the loading still takes, from the speed of the last minute. */
function clock() { const seen: [number, number][] = []; return (share: number) => { const now = Date.now(); if (!seen.length || now - seen[seen.length - 1][0] > 2000) seen.push([now, share]); while (seen.length > 2 && now - seen[0][0] > 60_000) seen.shift(); const [t, s] = seen[0], speed = (share - s) / (now - t); return now - t > 8000 && speed > 0 ? Math.max(1, Math.round((1 - share) / speed / 60_000)) : undefined; }; }

/** With a file: the person loaded it with the browser and chose it. It is read from where it lies and not copied. */
export function startEngine(file?: File): Promise<void> {
  if (start) return start;
  start = (async () => {
    set({ at: "loading", share: 0 });
    try {
      const { Engine, loadLiteRtLm } = await import("@litert-lm/core");
      await navigator.storage?.persist?.().catch(() => false);
      await loadLiteRtLm(new URL(RUNTIME, location.origin).href).catch((e) => { if (!/already loaded/.test(String(e))) throw e; });
      if (file && file.size !== MODEL.bytes) throw new Error(`This is not the file of the AI, or it did not load to the end. It has to be ${(MODEL.bytes / 1e9).toFixed(2)} GB, this one is ${(file.size / 1e9).toFixed(2)} GB.`);
      const left = clock(), model = file ?? (await loadModel((share) => set({ at: "loading", share, minutes: left(share) }))); set({ at: "starting" });
      engine = await Engine.create({ model, maxNumTokens: 1536 });
      // The long part that never changes is read once; every question starts from a copy of it.
      base = await prepare();
      remember(!file); set({ at: "ready" });
    } catch (e) {
      await engine?.close().catch(() => undefined); start = null; engine = null; base = null; copies = []; set({ at: "failed", why: (e as Error).message });
    }
  })();
  return start;
}

/** Switches the AI off on this computer and removes the file. */
export async function removeEngine() {
  remember(false); const w = engine; engine = null; base = null; copies = []; start = null; set({ at: "off" });
  try { await w?.close(); await caches.delete(STORE); } catch { /* nothing kept */ }
}

/* Every question gets a copy of the prepared conversation. Closing a copy breaks the one it came from ("Dependency task 1
   is invalid", LiteRT-LM 0.21), so the copies stay open and all of them are renewed together after a while. */
let copies: Conversation[] = [];
const prepare = () => engine!.createConversation({ systemMessage: basePrompt(), sessionConfig: { maxOutputTokens: 48, samplerParams: { k: 1, p: 1, temperature: 0 } }, prefillPrefaceOnInit: true });
async function renew() { const old = [...copies, ...(base ? [base] : [])]; copies = []; base = null; for (const c of old) await c.close().catch(() => undefined); base = await prepare(); }

/** The question said again in standard words. Questions wait for each other. */
export function think(question: string): Promise<string> {
  const once = async () => {
    if (!base) await renew();
    const c = await base!.clone(); copies.push(c); const m = await c.sendMessage(`Question: ${question}`);
    return (typeof m.content === "string" ? m.content : (m.content ?? []).map((p) => (p.type === "text" ? String(p.text) : "")).join("")).trim();
  };
  const run = async () => {
    if (!engine) throw new Error("The AI is not switched on");
    let said: string; try { said = await once(); } catch { await renew(); said = await once(); }
    // renewed while nobody waits: it takes five seconds
    if (copies.length >= 30) queue = queue.then(renew).catch(() => undefined);
    return said;
  };
  const next = queue.then(run, run); queue = next.catch(() => undefined); return next;
}

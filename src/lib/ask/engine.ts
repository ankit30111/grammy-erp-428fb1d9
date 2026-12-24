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

export interface EngineState { at: "off" | "loading" | "starting" | "ready" | "failed"; share?: number; why?: string }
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
  if (todo.length && room?.quota && room.quota - (room.usage ?? 0) < need + 1e8) throw new Error(`There is not enough free space on this computer. Chrome can use ${((room.quota - (room.usage ?? 0)) / 1e9).toFixed(1)} GB, the AI needs ${((need + 1e8) / 1e9).toFixed(1)} GB. Free some space on the disk and try again.`);
  const one = async (i: number) => {
    for (let k = 0; ; k++) try {
      const res = await fetch(MODEL.url, { headers: { Range: `bytes=${i * PIECE}-${i * PIECE + size(i) - 1}` }, cache: "no-store", signal: AbortSignal.timeout(180_000) });
      if (res.status !== 206) throw new Error(`The website answered ${res.status}`);
      const b = await res.blob(); if (b.size !== size(i)) throw new Error("A piece came incomplete");
      await store.put(key(i), new Response(b)); got += b.size; progress(got / MODEL.bytes); return;
    } catch (e) {
      if ((e as Error).name === "QuotaExceededError") throw new Error("There is not enough free space on this computer. Free some space on the disk and try again.");
      if (k >= 7) throw new Error("The internet connection broke. What is loaded is kept: switch the AI on again and it goes on from there."); await pause(Math.min(30_000, 1000 * 2 ** k));
    }
  };
  await Promise.all(Array.from({ length: 4 }, async () => { for (let i = todo.shift(); i !== undefined; i = todo.shift()) await one(i); }));
  const parts: Blob[] = []; for (let i = 0; i < n; i++) { const b = await (await store.match(key(i)))?.blob(); if (b?.size !== size(i)) { await store.delete(key(i)); throw new Error("A piece of the AI is missing. Switch it on again."); } parts.push(b); }
  return new Blob(parts);
}

export function startEngine(): Promise<void> {
  if (start) return start;
  start = (async () => {
    set({ at: "loading", share: 0 });
    try {
      const { Engine, loadLiteRtLm } = await import("@litert-lm/core");
      await navigator.storage?.persist?.().catch(() => false);
      await loadLiteRtLm(new URL(RUNTIME, location.origin).href).catch((e) => { if (!/already loaded/.test(String(e))) throw e; });
      const model = await loadModel((share) => set({ at: "loading", share })); set({ at: "starting" });
      engine = await Engine.create({ model, maxNumTokens: 1536 });
      // The long part that never changes is read once; every question starts from a copy of it.
      base = await engine.createConversation({ systemMessage: basePrompt(), sessionConfig: { maxOutputTokens: 48, samplerParams: { k: 1, p: 1, temperature: 0 } }, prefillPrefaceOnInit: true });
      remember(true); set({ at: "ready" });
    } catch (e) {
      await engine?.close().catch(() => undefined); start = null; engine = null; base = null; set({ at: "failed", why: (e as Error).message });
    }
  })();
  return start;
}

/** Switches the AI off on this computer and removes the file. */
export async function removeEngine() {
  remember(false); const w = engine; engine = null; base = null; start = null; set({ at: "off" });
  try { await w?.close(); await caches.delete(STORE); } catch { /* nothing kept */ }
}

/** The question said again in standard words. Questions wait for each other. */
export function think(question: string): Promise<string> {
  const run = async () => {
    if (!base) throw new Error("The AI is not switched on");
    const c = await base.clone();
    try { const m = await c.sendMessage(`Question: ${question}`); return (typeof m.content === "string" ? m.content : (m.content ?? []).map((p) => (p.type === "text" ? String(p.text) : "")).join("")).trim(); }
    finally { await c.close().catch(() => undefined); }
  };
  const next = queue.then(run, run); queue = next.catch(() => undefined); return next;
}

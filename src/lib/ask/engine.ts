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

export function startEngine(): Promise<void> {
  if (start) return start;
  start = (async () => {
    set({ at: "loading", share: 0 });
    try {
      const { Engine, loadLiteRtLm } = await import("@litert-lm/core");
      await navigator.storage?.persist?.().catch(() => false);
      await loadLiteRtLm(new URL(RUNTIME, location.origin).href).catch((e) => { if (!/already loaded/.test(String(e))) throw e; });
      engine = await Engine.create({ model: new URL(MODEL.url, location.origin).href, maxNumTokens: 1536, onModelLoadProgress: ({ loadedBytes, totalBytes }) => { const share = loadedBytes / (totalBytes || MODEL.bytes); set(share >= 1 ? { at: "starting" } : { at: "loading", share }); } });
      set({ at: "starting" });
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
  try { await w?.close(); const { getDefaultModelCache } = await import("@litert-lm/core/model-cache"); const c = getDefaultModelCache(); for (const m of (await c?.list?.()) ?? []) await c?.delete?.(m.key); } catch { /* nothing kept */ }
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

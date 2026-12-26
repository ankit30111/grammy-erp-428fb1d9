import { useSyncExternalStore } from "react";
import { supabase } from "@/integrations/supabase/client";
import { keepReadings, type Readings, readingsOf } from "@/lib/po/openFile";
import type { Content, Guess, Kind } from "./what";

/**
 * The files that wait in the intake window. They stay when the window is folded away, when the page changes and over a reload:
 * a copy lies in this browser only (IndexedDB), for the person who dropped them. It goes when a file is used or left out, on signing out, and after a day.
 */
export interface Item { id: string; file: File; step?: string; guess?: Guess; kind?: Kind; /** The person said what it is. */ said?: boolean; picture?: string; pages?: Content["pages"]; /** A closer reading would help and comes by itself. */ more?: boolean; /** It is being read once more. */ again?: boolean }
interface Kept { id: string; user: string; at: number; file: File; guess?: Guess; kind?: Kind; said?: boolean; picture?: string; pages?: Content["pages"]; more?: boolean; readings?: Readings }
const DAY = 86_400_000; let items: Item[] = [], user = "", born = new Map<string, number>(); const listeners = new Set<() => void>(), tell = () => listeners.forEach((l) => l());
export const trayItem = (id: string) => items.find((x) => x.id === id);
export const useTray = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => items);

/** Without a place to keep them (private window, full disk) the files still stay in this tab. */
let base: Promise<IDBDatabase | null> | null = null;
const db = () => (base ??= new Promise((done) => { try { const r = indexedDB.open("erp-tray", 1); r.onupgradeneeded = () => r.result.createObjectStore("files", { keyPath: "id" }); r.onsuccess = () => done(r.result); r.onerror = r.onblocked = () => done(null); } catch { done(null); } }));
const work = async <T,>(mode: IDBTransactionMode, act: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> => { const d = await db(); if (!d) return undefined; return new Promise((done) => { try { const t = d.transaction("files", mode), r = act(t.objectStore("files")); t.oncomplete = () => done(r ? r.result : undefined); t.onerror = t.onabort = () => done(undefined); } catch { done(undefined); } }); };
const keep = (x: Item) => { if (!user) return; const { step: _s, again: _a, ...rest } = x; void work("readwrite", (s) => { s.put({ ...rest, user, at: born.get(x.id) ?? Date.now(), readings: readingsOf(x.file) } satisfies Kept); }); };
const others = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("erp-tray");
if (others) others.onmessage = ({ data }) => { items = items.filter((x) => !data.includes(x.id)); tell(); };

export function addToTray(files: File[]) {
  const same = (f: File) => items.some((x) => x.file.name === f.name && x.file.size === f.size && x.file.lastModified === f.lastModified), fresh = files.filter((f) => !same(f)).map((file): Item => ({ id: crypto.randomUUID(), file }));
  if (!fresh.length) return; for (const x of fresh) { born.set(x.id, Date.now()); keep(x); } items = [...items, ...fresh]; tell();
}
export function changeInTray(id: string, v: Partial<Item>) {
  const before = items.find((x) => x.id === id); if (!before) return; const now = { ...before, ...v }; items = items.map((x) => (x.id === id ? now : x)); tell(); if (Object.keys(v).some((k) => k !== "step" && k !== "again")) keep(now);
}
export function takeFromTray(ids: string[]) { if (!ids.length) return; items = items.filter((x) => !ids.includes(x.id)); tell(); void work("readwrite", (s) => { ids.forEach((id) => s.delete(id)); }); others?.postMessage(ids); }

/** What still waited when the page was loaded. Files of somebody else on this computer, and old ones, are removed. */
export async function openTray(who: string) {
  if (!who || who === user) return; if (user) { items = []; tell(); } user = who;
  const all = (await work("readonly", (s) => s.getAll() as IDBRequest<Kept[]>)) ?? [], mine = all.filter((k) => k.user === who && Date.now() - k.at < DAY), gone = all.filter((k) => !mine.includes(k)).map((k) => k.id);
  if (gone.length) void work("readwrite", (s) => { gone.forEach((id) => s.delete(id)); }); if (user !== who) return;
  const back = mine.filter((k) => !items.some((x) => x.id === k.id)).sort((a, b) => a.at - b.at).map(({ user: _u, at, readings, ...x }): Item => { born.set(x.id, at); if (readings) keepReadings(x.file, readings); return x; });
  if (back.length) { items = [...back, ...items]; tell(); }
}
supabase.auth.onAuthStateChange((event) => { if (event !== "SIGNED_OUT") return; user = ""; items = []; tell(); void work("readwrite", (s) => { s.clear(); }); });

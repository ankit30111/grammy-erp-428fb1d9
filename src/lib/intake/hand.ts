import { useEffect, useRef, useSyncExternalStore } from "react";

/** Files on their way from "drop it anywhere" to the page that works with them. They stay in this browser tab. */
export type Handed = "customer-po" | "invoice" | "invoice-no-po" | "challan" | "wire-sheet" | "part-files" | "import-list" | "stock-count" | "part-rows" | "dispatch" | "dispatch-invoice" | "ready-stock";
interface Parcel { to: Handed; files: File[]; detail?: string }
let parcel: Parcel | null = null; const listeners = new Set<() => void>(), tell = () => listeners.forEach((l) => l());
export const handOver = (p: Parcel) => { parcel = p; tell(); };
/** The page takes what was dropped for it, once, as soon as it is ready. */
export function useHanded(to: Handed, take: (files: File[], detail?: string) => void, ready = true) {
  const waiting = useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => parcel), act = useRef(take); act.current = take;
  useEffect(() => { if (!ready || waiting?.to !== to) return; const p = waiting; parcel = null; act.current(p.files, p.detail); tell(); }, [waiting, ready, to]);
}
/** What is on its way, for a page that has to open the right tab first. */
export const useOnItsWay = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => parcel?.to);

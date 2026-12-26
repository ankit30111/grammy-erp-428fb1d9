import { useCallback, useState } from "react";
import { PlanLine } from "@/hooks/usePlans";
import { ShortageRow } from "@/hooks/useShortages";

/** A PO line being prepared. plan_id is empty for parts ordered for projections, or by hand. */
export interface Draft { id: string; plan_id: string; part_id: string; code: string; name: string; uom: string; vendor_id: string; qty: number; price: number; imported?: boolean }
/** What is said about a whole PO, by its group (see groupDrafts). */
export interface PoOptions { date?: string; imported?: boolean; origin?: string; loading?: string; currency?: string; note?: string; again?: boolean }

/** Kept in this browser tab until the POs are created, also when another page is opened in between. */
function useKept<T>(key: string, empty: T) {
  const [value, set] = useState<T>(() => { try { return JSON.parse(sessionStorage.getItem(key) ?? "null") ?? empty; } catch { return empty; } });
  const save = useCallback((next: T) => { set(next); try { sessionStorage.setItem(key, JSON.stringify(next)); } catch { /* a private window: kept as long as the page is open */ } }, [key]);
  return [value, save] as const;
}
export const useDrafts = () => useKept<Draft[]>("grammy.po-drafts", []);
export const usePoOptions = () => useKept<Record<string, PoOptions>>("grammy.po-options", {});

export const draftId = () => Math.random().toString(36).slice(2);
export const fromPlan = (l: PlanLine): Draft => ({ id: draftId(), plan_id: l.plan_id, part_id: l.part_id, code: l.part_code, name: l.name, uom: l.uom, vendor_id: l.vendor_id ?? "", qty: l.to_order, price: Number(l.unit_price ?? 0), imported: l.source === "IMPORTED" });
/** Needed without a plan: the PO is not tied to one. */
export const fromLoose = (l: PlanLine): Draft => ({ ...fromPlan(l), plan_id: "" });
export const fromShortage = (l: ShortageRow): Draft => ({ id: draftId(), plan_id: "", part_id: l.part_id, code: l.part_code, name: l.name, uom: l.uom, vendor_id: l.vendor_id ?? "", qty: l.to_order, price: Number(l.unit_price ?? 0) });
/** Newly prepared lines join the ones already waiting; the same part for the same plan is not there twice. */
export const addDrafts = (now: Draft[], given: Draft[]) => { const more = given.reduce<Draft[]>((n, d) => { const same = !d.plan_id && n.find((x) => !x.plan_id && x.part_id === d.part_id); return same ? n.map((x) => (x === same ? { ...x, qty: x.qty + d.qty } : x)) : [...n, d]; }, []); return [...now.filter((d) => !more.some((m) => m.plan_id === d.plan_id && m.part_id === d.part_id)), ...more]; };
/** One PO per vendor and plan. Lines without a vendor wait in their own group. */
export const groupDrafts = (d: Draft[]) => { const m = new Map<string, Draft[]>(); for (const x of d) { const k = x.vendor_id ? `${x.plan_id}|${x.vendor_id}` : "none"; m.set(k, [...(m.get(k) ?? []), x]); } return [...m].sort(([a], [b]) => Number(b === "none") - Number(a === "none")); };

import { useCallback, useState } from "react";
import { PlanLine } from "@/hooks/usePlans";

/** A PO line being prepared. Kept in this browser tab until the POs are created. */
export interface Draft { id: string; plan_id: string; part_id: string; code: string; name: string; uom: string; vendor_id: string; qty: number; price: number }

const KEY = "grammy.po-drafts";
const read = (): Draft[] => { try { return JSON.parse(sessionStorage.getItem(KEY) ?? "[]"); } catch { return []; } };

export function useDrafts() {
  const [drafts, set] = useState<Draft[]>(read);
  const save = useCallback((next: Draft[]) => { set(next); try { sessionStorage.setItem(KEY, JSON.stringify(next)); } catch { /* a private window: the drafts live as long as the page */ } }, []);
  return [drafts, save] as const;
}
export const draftId = () => Math.random().toString(36).slice(2);
export const toDraft = (l: PlanLine): Draft => ({ id: draftId(), plan_id: l.plan_id, part_id: l.part_id, code: l.part_code, name: l.name, uom: l.uom, vendor_id: l.vendor_id ?? "", qty: l.to_order, price: Number(l.unit_price ?? 0) });
/** One PO per vendor and plan. Lines without a vendor wait in their own group. */
export const groupDrafts = (d: Draft[]) => { const m = new Map<string, Draft[]>(); for (const x of d) { const k = x.vendor_id ? `${x.plan_id}|${x.vendor_id}` : "none"; m.set(k, [...(m.get(k) ?? []), x]); } return [...m].sort(([a], [b]) => Number(b === "none") - Number(a === "none")); };

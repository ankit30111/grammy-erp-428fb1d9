import { dmy, num, today } from "@/hooks/usePlans";

/** A customer PO a plan is made for. qty: its pieces that are not dispatched, not ready and in no plan yet. */
export interface PoOfPlan { id: string; number: string; due: string; qty?: number }
export interface PlanFor { part: string; code: string; name: string; /** In the order they were received. */ pos: (PoOfPlan & { qty: number })[] }

export const firstDue = (pos: PoOfPlan[]) => pos.map((p) => p.due).sort()[0];
export const orderFor = (pos: PoOfPlan[]) => pos.reduce((n, p) => n + (p.qty ?? 0), 0);
/** Fewer planned than ordered: the PO received first is filled first, the rest stays without a plan. */
export function shareOut<T extends PoOfPlan>(quantity: number, pos: T[]): T[] {
  let rest = quantity;
  return pos.map((p) => { if (p.qty === undefined) return p; const qty = Math.min(rest, p.qty); rest -= qty; return { ...p, qty }; }).filter((p) => p.qty === undefined || p.qty > 0);
}
/** The POs of a plan with their pieces, and what stays without a plan. */
export function PosOfPlan({ pos, quantity }: { pos: PoOfPlan[]; quantity: number }) {
  const got = new Map(shareOut(quantity || 0, pos).map((p) => [p.id, p.qty])), short = orderFor(pos) - (quantity || 0);
  return (
    <ul data-pos-of-plan className="mt-1 space-y-0.5 text-xs text-muted-foreground">
      {pos.map((p) => <li key={p.id}><span className="font-mono">{p.number}</span>{p.qty !== undefined && <>, <b className="font-medium text-foreground">{num(got.get(p.id) ?? 0)}</b>{(got.get(p.id) ?? 0) < p.qty && ` of ${num(p.qty)}`}</>} by {dmy(p.due)}</li>)}
      {quantity > 0 && short > 0 && <li className="text-warning">{num(short)} stay without a plan</li>}
    </ul>
  );
}
/** The month to start with: the one of the first delivery, never one that is over. */
export const firstMonth = (due?: string) => (!due ? "" : due.slice(0, 7) < today().slice(0, 7) ? today().slice(0, 7) : due.slice(0, 7));

import { useSyncExternalStore } from "react";

/** What was just done and the one thing that comes after it. who = the module (or "approve") that does it. */
export interface Next { done: string; label: string; to: string; who: string; /** Said to a person who may not do it. */ otherwise: string }
let now: Next | null = null; const listeners = new Set<() => void>();
export const offerNext = (n: Next | null) => { now = n; listeners.forEach((l) => l()); };
export const useNext = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => now);

/** The chain from the customer's order to the line, in one place. */
export const NEXT = {
  customerPo: (id: string, number: string): Next => ({ done: `${number} is logged`, label: "Make the plan", to: `/customer-pos?open=${id}`, who: "planning", otherwise: "Planning makes the production plan next" }),
  customerPos: (n: number): Next => ({ done: `${n} POs are logged`, label: "Plan them", to: "/customer-pos?view=product", who: "planning", otherwise: "Planning makes the production plans next" }),
  posMade: (n: number): Next => ({ done: n === 1 ? "1 PO is made" : `${n} POs are made`, label: n === 1 ? "Approve it" : "Approve them", to: "/approvals?tab=purchase-orders", who: "approve", otherwise: "Management approves next. Then they can go to the vendor" }),
  poApproved: (id: string, number: string): Next => ({ done: `${number} is approved`, label: "Send it to the vendor", to: `/purchase?tab=purchase-orders&open=${id}`, who: "purchase", otherwise: "Purchase sends it to the vendor next" }),
  posApproved: (n: number): Next => ({ done: `${n} POs are approved`, label: "Send them to the vendors", to: "/purchase?tab=purchase-orders&sort=-date", who: "purchase", otherwise: "Purchase sends them to the vendors next" }),
  received: (grn: string): Next => ({ done: `${grn} ${grn.includes(",") ? "are" : "is"} made`, label: "Inspect it (IQC)", to: "/quality/iqc", who: "quality", otherwise: "Quality inspects it next" }),
  inspected: (): Next => ({ done: "The inspection is saved", label: "Count it into the store", to: "/store?tab=grn-receiving", who: "store", otherwise: "The store counts it in next" }),
  counted: (): Next => ({ done: "The material is in the store", label: "See what can be built", to: "/plans", who: "planning", otherwise: "Planning sees it as ready now" }),
  plansAdded: (n: number): Next => ({ done: n === 1 ? "The plan is added" : `${n} plans are added`, label: "What is short for them", to: "/purchase?tab=material-shortages&for=plans", who: "purchase", otherwise: "Purchase orders what is short next" }),
  invoiceLater: (n: string): Next => ({ done: `${n} is saved`, label: "Dispatches without an invoice", to: "/sales?tab=dispatch&show=bare", who: "commerce", otherwise: "The invoice can be added later" }),
  dispatched: (n: string): Next => ({ done: `${n} is saved`, label: "What is still to dispatch", to: "/customer-pos", who: "commerce", otherwise: "The PO shows what is left" }),
  dispatchedAll: (n: string, po: string): Next => ({ done: `${n} is saved. That PO is dispatched completely`, label: "Open the PO to close it", to: `/customer-pos?open=${po}`, who: "commerce", otherwise: "Planning or Sales can close the PO" }),
};

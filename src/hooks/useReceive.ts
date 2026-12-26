import { useEffect, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { PLAN_KEYS } from "@/hooks/usePlans";
import { supabase } from "@/integrations/supabase/client";
import { NEXT, offerNext } from "@/lib/next";

/** What came in, laid over the POs. The database works it out (20261231090000_receive_any_quantity.sql). */
const db = supabase as any, call = async (fn: string, args: Record<string, unknown>) => { const { data, error } = await db.rpc(fn, args); if (error) throw error; return data; };

/** item: the PO line on the paper. split: what other PO lines get, chosen by the person; {} is all on this PO; nothing: the database proposes. */
export interface CameIn { item: string; quantity: number; split?: Record<string, number> }
export interface SplitRow {
  item: string; po_item: string; po_id: string; po_number: string; po_date: string; chosen: boolean; older: boolean;
  ordered: number; received: number; pending: number; gets: number; total_after: number; percent: number; still: number; over: number; over_percent: number;
  closed: boolean; nearly: boolean; unsure: boolean; other_price: boolean;
}

/** While a number is being typed nothing is asked. ready: the rows belong to what is on the screen now. */
export function useSplit(lines: CameIn[], except?: string) {
  const now = JSON.stringify(lines.filter((l) => l.quantity > 0)), [asked, setAsked] = useState(now);
  useEffect(() => { const t = setTimeout(() => setAsked(now), 200); return () => clearTimeout(t); }, [now]);
  const q = useQuery({ queryKey: ["purchase_orders", "split", asked, except], enabled: asked !== "[]", placeholderData: keepPreviousData, queryFn: () => call("grn_split", { p_lines: JSON.parse(asked), p_except: except ?? null }) as Promise<SplitRow[]> });
  const empty = asked === "[]";
  return { rows: empty ? [] : q.data ?? [], ready: asked === now && (empty || (q.isSuccess && !q.isPlaceholderData)), error: q.error as Error | null };
}

export interface Receipt { delivery: string; po: string; invoice: string; date: string; lines: CameIn[]; shown: SplitRow[]; close: string[]; again: boolean; sure: boolean }
/** One GRN for each PO the delivery fills, all in one go. */
export function useReceive() {
  const qc = useQueryClient(), fresh = () => { for (const k of ["grn", "pending-grns", "import-po-lines", ...PLAN_KEYS]) qc.invalidateQueries({ queryKey: [k] }); };
  return useMutation({
    mutationFn: (r: Receipt) => call("grn_receive", { p_delivery: r.delivery, p_po: r.po, p_invoice: r.invoice, p_date: r.date || null, p_lines: r.lines, p_shown: r.shown.map((s) => ({ item: s.item, po_item: s.po_item, gets: s.gets, total_after: s.total_after })), p_close: r.close, p_again: r.again, p_sure: r.sure }) as Promise<{ grn_numbers: string[] }>,
    onSuccess: (d) => { fresh(); offerNext(NEXT.received(d.grn_numbers.join(", "))); },
    // somebody else may have received on the same PO: the form shows the new figures
    onError: (e: any) => { fresh(); toast.error(e?.message ?? "The GRN could not be saved"); },
  });
}

export interface PoReceived { po_id: string; percent: number; over_lines: number; nearly: string[] }
/** How far each PO is received. */
export const usePoReceived = (pos?: string[]) => useQuery({ queryKey: ["purchase_orders", "received", pos], queryFn: async () => new Map(((await call("po_received", { p_pos: pos ?? null })) as PoReceived[]).map((r) => [r.po_id, r])) });

/** The other GRNs that were made from the same delivery. */
export const useSameDelivery = (grn?: { id: string; delivery_id?: string | null }) => useQuery({
  queryKey: ["grn", "delivery", grn?.delivery_id, grn?.id], enabled: !!grn?.delivery_id,
  queryFn: async () => { const { data, error } = await db.from("grn").select("id, grn_number, purchase_orders ( po_number )").eq("delivery_id", grn!.delivery_id).neq("id", grn!.id).order("grn_number"); if (error) throw error; return data as { id: string; grn_number: string; purchase_orders: { po_number: string } | null }[]; },
});

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

const db = supabase as any;
const LINES = "purchase_order_items ( *, parts ( id, name, part_code, uom ) )";

/** What is still expected on a line. A line that was closed short is not waiting for anything more. */
export const pendingOf = (i: any) => (i.closed_at ? 0 : Math.max(0, Number(i.quantity || 0) - Number(i.received_quantity || 0)));

/** One purchase order with its vendor, its lines and why it was rejected. What a list already knows is shown at once. */
export function usePurchaseOrder(id: string) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: ["purchase_orders", "one", id],
    placeholderData: () => qc.getQueriesData<any>({ queryKey: ["purchase_orders"] }).flatMap(([, d]) => (Array.isArray(d) ? d : [])).find((po: any) => po.id === id),
    queryFn: async () => {
      const [po, decision] = await Promise.all([
        db.from("purchase_orders").select(`*, vendors ( id, name ), ${LINES}`).eq("id", id).maybeSingle(),
        db.from("approval_workflows").select("status, rejection_reason, reviewed_at").eq("workflow_type", "PURCHASE_ORDER").eq("reference_id", id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
      ]);
      if (po.error) throw po.error;
      return po.data && { ...po.data, decision: decision.data };
    },
  });
}

/** Every PO that waits for approval, of all plants, the one that waits longest first. */
export const usePosToApprove = () => useQuery({
  queryKey: ["purchase_orders", "to-approve"], refetchInterval: 30_000, refetchOnWindowFocus: true,
  queryFn: async () => {
    const { data, error } = await db.from("purchase_orders").select(`*, vendors ( id, name ), ${LINES}`).eq("status", "PENDING_APPROVAL").order("created_at");
    if (error) throw error;
    return (data ?? []) as any[];
  },
});

function useChange<T, R = void>(run: (v: T) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: () => { for (const k of ["purchase_orders", "my-tasks", "plan-lines", "plan-progress", "shortages", "import-po-lines"]) qc.invalidateQueries({ queryKey: [k] }); },
    onError: (e: any) => { toast.error(e?.message ?? "That could not be saved"); },
  });
}

export const useApprovePos = () => useChange<string[]>(async (ids) => { const { error } = await db.rpc("approve_purchase_orders", { p_ids: ids }); if (error) throw error; });
export const useRejectPo = () => useChange<{ id: string; reason: string }>(async ({ id, reason }) => { const { error } = await db.rpc("reject_purchase_order", { p_id: id, p_reason: reason }); if (error) throw error; });

export interface PoChange { id: string; vendor_id: string; delivery: string | null; notes: string; lines: { id: string; quantity: number; unit_price: number }[] }
/** Saves everything together and says which status the PO has now. */
export const useSavePo = () => useChange<PoChange, string>(async (v) => {
  const { data, error } = await db.rpc("change_purchase_order", { p_id: v.id, p_vendor: v.vendor_id, p_delivery: v.delivery, p_notes: v.notes, p_lines: v.lines });
  if (error) throw error;
  return data;
});

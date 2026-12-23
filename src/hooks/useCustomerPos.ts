import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

const db = supabase as any;

/** A confirmed order from a customer, with its products and delivery dates. */
export interface CustomerPoLine { id: string; part_id: string; quantity: number; due_on: string; parts: { part_code: string; name: string; category?: string | null; brand?: string | null; model?: { part_code: string; name: string } | null } | null }
export interface CustomerPo {
  id: string; customer_id: string; po_number: string; po_date: string; status: "OPEN" | "CANCELLED"; notes: string | null; created_at: string;
  customers: { id: string; name: string } | null; lines: CustomerPoLine[];
}
export const useCustomerPos = () => useQuery({
  queryKey: ["customer-pos"], refetchInterval: 60_000, refetchOnWindowFocus: true,
  queryFn: async (): Promise<CustomerPo[]> => {
    const { data, error } = await db.from("customer_pos")
      .select("*, customers ( id, name ), lines:customer_po_lines ( id, part_id, quantity, due_on, parts ( part_code, name, category, brand, model:model_id ( part_code, name ) ) )")
      .order("po_date", { ascending: false }).order("created_at", { ascending: false }).limit(1000);
    if (error) throw error;
    return data ?? [];
  },
});
export interface PoDraft { id?: string; customer_id: string; po_number: string; po_date: string; notes: string; lines: { part_id: string; quantity: number; due_on: string }[] }
function useDone(message: string) {
  const qc = useQueryClient();
  return { onSuccess: () => { qc.invalidateQueries({ queryKey: ["customer-pos"] }); toast.success(message); }, onError: (e: any) => { toast.error(e?.message ?? "That could not be saved"); } };
}
export const useSaveCustomerPo = () => useMutation({
  mutationFn: async (d: PoDraft) => { const { data, error } = await db.rpc("customer_po_save", { p_id: d.id ?? null, p_customer: d.customer_id, p_number: d.po_number, p_date: d.po_date, p_notes: d.notes, p_lines: d.lines }); if (error) throw error; return data as string; },
  ...useDone("Customer PO saved"),
});
export const useCustomerPoStatus = () => useMutation({
  mutationFn: async ({ id, status }: { id: string; status: "OPEN" | "CANCELLED" }) => { const { data, error } = await db.from("customer_pos").update({ status }).eq("id", id).select("id"); if (error) throw error; if (!data?.length) throw new Error("Only Planning or Sales can change a customer PO"); },
  ...useDone("Saved"),
});

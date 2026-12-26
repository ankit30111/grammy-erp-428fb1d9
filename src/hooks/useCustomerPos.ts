import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { extOf } from "@/lib/uploads";

const db = supabase as any;

/** A confirmed order from a customer, with its products and delivery dates. */
export interface CustomerPoLine { id: string; part_id: string; quantity: number; due_on: string; customer_item: string | null; parts: { part_code: string; name: string; source_type?: string; category?: string | null; brand?: string | null; model?: { part_code: string; name: string } | null } | null }
export interface CustomerPo {
  id: string; customer_id: string; po_number: string; po_date: string; status: "OPEN" | "CLOSED" | "CANCELLED"; notes: string | null; file_path: string | null; sender_gstin: string | null; created_at: string;
  customers: { id: string; name: string } | null; lines: CustomerPoLine[];
  progress?: Record<string, PoProgress>;
  /** The production plans that build it, per product. */
  plans?: { id: string; part_id: string; quantity: number; plan: { id: string; plan_number: string; status: string; quantity: number; closed_quantity: number | null } | null }[];
}
/** Worked out in the database: dispatched, left, ready for this PO, and what still needs a plan. */
export interface PoProgress { ordered: number; sent: number; left_to_send: number; ready: number; to_plan: number; first_due: string }
/** The order POs were received in: PO date, then number (2701-4, 2701-14, 2701-18). Whatever is shared over POs follows it, as po_order() does in the database. */
export const byReceived = (a: Pick<CustomerPo, "po_date" | "po_number">, b: Pick<CustomerPo, "po_date" | "po_number">) => a.po_date.localeCompare(b.po_date) || a.po_number.localeCompare(b.po_number, "en", { numeric: true });
/** Pieces of a product ordered on this PO, and how many of them are not dispatched, not ready and in no plan yet. */
export const orderedOf = (po: CustomerPo, part: string) => po.lines.filter((l) => l.part_id === part).reduce((n, l) => n + Number(l.quantity), 0);
export const unplannedOf = (po: CustomerPo, part: string) => po.progress?.[part] ? Number(po.progress[part].to_plan) : Math.max(0, orderedOf(po, part) - (po.plans ?? []).filter((k) => k.part_id === part).reduce((n, k) => n + Number(k.quantity), 0));
export const useCustomerPos = () => useQuery({
  queryKey: ["customer-pos"], refetchInterval: 60_000, refetchOnWindowFocus: true,
  queryFn: async (): Promise<CustomerPo[]> => {
    const { data, error } = await db.from("customer_pos")
      .select("*, customers ( id, name ), lines:customer_po_lines ( id, part_id, quantity, due_on, customer_item, parts ( part_code, name, source_type, category, brand, model:model_id ( part_code, name ) ) ), plans:customer_po_plans ( id, part_id, quantity, plan:production_plans ( id, plan_number, status, quantity, closed_quantity ) )")
      .order("po_date", { ascending: false }).order("created_at", { ascending: false }).limit(1000);
    if (error) throw error;
    const { data: sums, error: e2 } = await db.rpc("customer_po_progress"); if (e2) throw e2;
    const by = new Map<string, Record<string, PoProgress>>(); for (const s of sums ?? []) by.set(s.po_id, { ...by.get(s.po_id), [s.part_id]: s });
    return (data ?? []).map((p: CustomerPo) => ({ ...p, progress: by.get(p.id) }));
  },
});
export interface PoDraft { id?: string; customer_id: string; po_number: string; po_date: string; notes: string; file?: File; gstin?: string; lines: { part_id: string; quantity: number; due_on: string; customer_item?: string }[] }
/** Where the POs are kept as they were received. */
export const CUSTOMER_PO_BUCKET = "customer-pos";
function useDone(message: string) {
  const qc = useQueryClient();
  return { onSuccess: () => { qc.invalidateQueries({ queryKey: ["customer-pos"] }); toast.success(message); }, onError: (e: any) => { toast.error(e?.message ?? "That could not be saved"); } };
}
export const useSaveCustomerPo = () => useMutation({
  mutationFn: async (d: PoDraft) => {
    const files = supabase.storage.from(CUSTOMER_PO_BUCKET), path = d.file ? `${crypto.randomUUID()}${extOf(d.file.name)}` : null;
    if (path) { const { error } = await files.upload(path, d.file!, { contentType: d.file!.type || undefined }); if (error) throw error; }
    const { data, error } = await db.rpc("customer_po_save", { p_id: d.id ?? null, p_customer: d.customer_id, p_number: d.po_number, p_date: d.po_date, p_notes: d.notes, p_lines: d.lines, ...(path ? { p_file: path } : {}), ...(d.gstin ? { p_gstin: d.gstin } : {}) });
    if (error) { if (path) await files.remove([path]); throw error; }
    return data as string;
  },
  ...useDone("Customer PO saved"),
});
export const useCustomerPoStatus = () => useMutation({
  mutationFn: async ({ id, status }: { id: string; status: CustomerPo["status"] }) => { const { data, error } = await db.from("customer_pos").update({ status, closed_plan_id: null }).eq("id", id).select("id"); if (error) throw error; if (!data?.length) throw new Error("Only Planning or Sales can change a customer PO"); },
  ...useDone("Saved"),
});

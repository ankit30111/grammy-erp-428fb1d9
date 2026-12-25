import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

const db = supabase as any;
/** A price above the last one for the same part. po_number is empty when it is compared with the price kept on the part. */
export interface Rise { po_id?: string; part_id: string; part_code: string; price: number; last_price: number; percent: number; currency: string; po_number: string | null; po_date: string | null; vendor: string | null }
const call = async (fn: string, args: object) => { const { data, error } = await db.rpc(fn, args); if (error) throw error; return (data ?? []) as Rise[]; };

export const usePriceRises = (lines: { part_id: string; price: number; currency?: string | null }[], except?: string) => {
  const asked = lines.filter((l) => l.price > 0);
  return useQuery({ queryKey: ["price-rises", asked, except], enabled: asked.length > 0, staleTime: 30_000, placeholderData: (old: Rise[] | undefined) => old, queryFn: () => call("price_rises", { p_lines: asked, p_except: except ?? null }) });
};
/** The same for orders that wait for approval. */
export const usePoPriceRises = (ids: string[]) => useQuery({ queryKey: ["price-rises", "pos", ids], enabled: ids.length > 0, queryFn: () => call("po_price_rises", { p_pos: ids }) });

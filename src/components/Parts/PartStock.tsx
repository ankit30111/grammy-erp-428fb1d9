import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { num } from "@/hooks/usePlans";
import { usePlantId } from "@/hooks/usePlantId";
import { Label } from "@/components/ui/label";

/** How much there is and where. Everything about its movements is one click away, in the store's inventory. */
export function PartStock({ part }: { part: { id: string; uom?: string | null } }) {
  const plant = usePlantId(), { data = [], isLoading } = useQuery({ queryKey: ["inventory", "part-stock", plant, part.id], enabled: !!plant, queryFn: async () => { const { data, error } = await (supabase as any).from("stock_balance").select("quantity, stock_locations!inner ( name, code, location_type )").eq("plant_id", plant).eq("part_id", part.id); if (error) throw error; return (data ?? []).filter((x: any) => Number(x.quantity) !== 0) as { quantity: number; stock_locations: { name: string; code: string } }[]; } });
  if (isLoading) return null;
  return (
    <div data-part-stock className="space-y-1.5 rounded-lg border p-4"><div className="flex items-baseline justify-between gap-3"><Label className="text-sm font-medium text-muted-foreground">Stock</Label><Link className="text-sm font-medium text-primary underline-offset-4 hover:underline" to={`/store?tab=inventory&open=${part.id}`}>Where it went</Link></div>
      {data.length ? <ul className="space-y-1">{data.map((x) => <li key={x.stock_locations.code} className="flex justify-between gap-3 text-sm"><span>{x.stock_locations.name || x.stock_locations.code}</span><span className="font-medium tabular-nums">{num(x.quantity)} {(part.uom ?? "pcs").toLowerCase()}</span></li>)}</ul> : <p className="text-sm">Nothing in stock</p>}</div>
  );
}

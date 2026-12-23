import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Option, Pick, SearchPick } from "@/components/Plans/fields";
import { EntryKind, num, useOldStock, useStockEntry, useStoreParts } from "@/hooks/usePlans";
import { usePlantId } from "@/hooks/usePlantId";
import { supabase } from "@/integrations/supabase/client";

const db = supabase as any;
const KINDS: Option[] = [["REJECTED", "Rejected"], ["CONSUMED", "Consumable used"], ["SPARE_IN", "Spares received"], ["SPARE_OUT", "Spares sent"]];

/** Material that moves without a purchase order or a voucher. */
export function StockEntryDialog({ onClose }: { onClose: () => void }) {
  const plantId = usePlantId(), entry = useStockEntry(), { data: old = [] } = useOldStock();
  const [f, set] = useState({ kind: "REJECTED" as EntryKind, part: "", qty: "", by: "Production", note: "" });
  const { data: parts = [] } = useStoreParts();
  const { data: have } = useQuery({
    queryKey: ["inventory", "store-of", plantId, f.part], enabled: !!plantId && !!f.part,
    queryFn: async () => { const { data, error } = await db.from("stock_balance").select("quantity, stock_locations!inner ( code )").eq("plant_id", plantId).eq("part_id", f.part).eq("stock_locations.code", "MAIN"); if (error) throw error; return (data ?? []).reduce((n: number, r: any) => n + Number(r.quantity), 0) as number; },
  });
  const part = parts.find((p) => p.id === f.part), waiting = old.some((o) => o.part_id === f.part), over = f.kind !== "SPARE_IN" && have !== undefined && +f.qty > have, ok = !!part && +f.qty > 0 && have !== undefined && !over;
  const save = async () => {
    const left = await entry.mutateAsync({ part_id: f.part, kind: f.kind, quantity: +f.qty, note: [f.kind === "REJECTED" && `Found by ${f.by}`, f.note.trim()].filter(Boolean).join(". ") });
    onClose(); toast.success(`Saved. ${part!.part_code} now has ${num(left)} in the store.`);
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent className="max-w-xl">
      <DialogHeader><DialogTitle>New stock entry</DialogTitle><DialogDescription>For material that moves without a PO or a voucher.</DialogDescription></DialogHeader>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (ok && !entry.isPending) save().catch(() => undefined); }}>
        <Pick label="What happened" value={f.kind} onChange={(k) => set({ ...f, kind: k as EntryKind })} options={KINDS} />
        <SearchPick label="Part" value={f.part} onChange={(id) => set({ ...f, part: id })} options={parts.map((p): Option => [p.id, `${p.part_code} ${p.name}`])} placeholder="Choose a part" />
        <Field label="Quantity" type="number" min={0} step="any" value={f.qty} onChange={(e) => set({ ...f, qty: e.target.value })} hint={part && have !== undefined ? (over ? <span className="text-destructive">Only {num(have)} in the store.{waiting ? " Count this part first, under Stock Reconciliation." : ""}</span> : `${num(have)} ${(part.uom ?? "PCS").toLowerCase()} in the store now`) : undefined} />
        {f.kind === "REJECTED" && <Pick label="Found by" value={f.by} onChange={(by) => set({ ...f, by })} options={["Production", "IQC", "OQC", "Store"].map((x): Option => [x, x])} />}
        <Field label="Note" value={f.note} onChange={(e) => set({ ...f, note: e.target.value })} />
        <DialogFooter className="gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={!ok || entry.isPending}>{entry.isPending ? "Saving…" : "Save entry"}</Button></DialogFooter>
      </form></DialogContent></Dialog>
  );
}

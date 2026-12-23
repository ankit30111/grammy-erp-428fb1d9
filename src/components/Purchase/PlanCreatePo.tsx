import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Plus, ShoppingCart, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Field, Option, Panel, PartText, Pick, SearchPick } from "@/components/Plans/fields";
import { num, partsBy, planName, plural, today, useCreatePlanPos, usePlans, useVendorList } from "@/hooks/usePlans";
import { supabase } from "@/integrations/supabase/client";
import { Draft, draftId, groupDrafts } from "./drafts";

const db = supabase as any;
interface BuyPart { id: string; part_code: string; name: string; uom: string | null; unit_price: number | null; part_vendors: { vendor_id: string; is_primary: boolean | null }[] }
/** Every part that can be bought, for a line added by hand. */
export const useBuyParts = () => useQuery({
  queryKey: ["buyable-parts"], staleTime: 60_000,
  queryFn: async (): Promise<BuyPart[]> => {
    const out: BuyPart[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await db.from("parts").select("id, part_code, name, uom, unit_price, part_vendors ( vendor_id, is_primary )").eq("source_type", "PURCHASED").eq("is_active", true).eq("approval_status", "APPROVED").order("part_code").range(from, from + 999);
      if (error) throw error;
      out.push(...(data ?? []));
      if (!data || data.length < 1000) return out;
    }
  },
});

function HandForm({ onAdd, onClose }: { onAdd: (d: Draft) => void; onClose: () => void }) {
  const { data: parts = [] } = useBuyParts(), { data: vendors = [] } = useVendorList(), { data: plans = [] } = usePlans();
  const [f, set] = useState({ vendor: "", plan: "", part: "", qty: "" }), ok = f.vendor && f.part && +f.qty > 0;
  const choose = (id: string) => { const p = parts.find((x) => x.id === id), v = p?.part_vendors.find((x) => x.is_primary) ?? p?.part_vendors[0]; set({ ...f, part: id, vendor: f.vendor || v?.vendor_id || "" }); };
  const add = () => { const p = parts.find((x) => x.id === f.part)!; onAdd({ id: draftId(), plan_id: f.plan, part_id: p.id, code: p.part_code, name: p.name, uom: p.uom ?? "PCS", vendor_id: f.vendor, qty: +f.qty, price: Number(p.unit_price ?? 0) }); onClose(); };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent className="max-w-xl">
      <DialogHeader><DialogTitle>Add a part by hand</DialogTitle><DialogDescription>For consumables, spares, or a second vendor for the same part.</DialogDescription></DialogHeader>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (ok) add(); }}>
        <SearchPick label="Part" value={f.part} onChange={choose} options={parts.map((p): Option => [p.id, `${p.part_code} ${p.name}`])} placeholder="Choose a part" />
        <div className="grid gap-3 sm:grid-cols-2"><SearchPick label="Vendor" value={f.vendor} onChange={(vendor) => set({ ...f, vendor })} options={vendors.map((v): Option => [v.id, v.name])} placeholder="Choose vendor" /><Pick label="Plan" value={f.plan} onChange={(plan) => set({ ...f, plan })} options={[["", "Not for a plan"], ...plans.filter((p) => p.status === "OPEN").map((p): Option => [p.id, planName(p)])]} /></div>
        <Field label="Quantity" type="number" min={0} step="any" value={f.qty} onChange={(e) => set({ ...f, qty: e.target.value })} />
        <DialogFooter className="gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={!ok}>Add to a PO</Button></DialogFooter>
      </form>
    </DialogContent></Dialog>
  );
}

/** The POs being prepared: one for each vendor and plan. */
export function PlanCreatePo({ drafts, setDrafts }: { drafts: Draft[]; setDrafts: (d: Draft[]) => void }) {
  const nav = useNavigate(), create = useCreatePlanPos(), { data: vendors = [] } = useVendorList(), { data: plans = [] } = usePlans();
  const [hand, setHand] = useState(false), [dates, setDates] = useState<Record<string, string>>({});
  const plan = (id: string) => plans.find((p) => p.id === id), groups = groupDrafts(drafts), good = groups.filter(([k, l]) => k !== "none" && l.some((d) => d.qty > 0));
  const due = (k: string, id: string) => { const p = plan(id), d = p ? partsBy(p) : ""; return dates[k] ?? (d > today() ? d : ""); };
  const edit = (id: string, v: Partial<Draft>) => setDrafts(drafts.map((d) => (d.id === id ? { ...d, ...v } : d)));
  const choose = (d: Draft) => <SearchPick small label={`Vendor of ${d.code}`} value="" onChange={(vendor_id) => edit(d.id, { vendor_id })} options={vendors.map((v): Option => [v.id, v.name])} placeholder="Choose vendor" />;
  const submit = async () => {
    const numbers = await create.mutateAsync(good.map(([k, l]) => ({ vendor_id: l[0].vendor_id, plan_id: l[0].plan_id || null, delivery_date: due(k, l[0].plan_id) || null, items: l.filter((d) => d.qty > 0).map((d) => ({ part_id: d.part_id, quantity: d.qty, unit_price: d.price })) })));
    setDrafts(drafts.filter((d) => !d.vendor_id));
    toast.success(`${plural(numbers.length, "PO")} created and sent for approval`);
    nav("/purchase?tab=purchase-orders&show=waiting");
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-[14rem] flex-1 text-sm text-muted-foreground">{groups.length > 0 && "One PO for each vendor and plan. What you leave out stays in the shortage list."}</p>
        <Button variant="outline" onClick={() => setHand(true)}><Plus className="h-4 w-4" /> Add a part by hand</Button>
        {groups.length > 0 && <Button disabled={!good.length || create.isPending} onClick={() => submit().catch(() => undefined)}><ShoppingCart className="h-4 w-4" /> {create.isPending ? "Creating…" : `Create ${plural(good.length, "PO")}`}</Button>}
      </div>
      {!groups.length && <Panel><div className="space-y-3 px-4 py-10 text-center text-sm"><p>No PO is being prepared.</p><Button variant="outline" onClick={() => nav("/purchase?tab=material-shortages&for=plans")}>Open Material Shortages</Button></div></Panel>}
      {groups.map(([k, l]) => { const none = k === "none"; return (
        <Panel key={k} title={none ? "Choose a vendor for these parts" : vendors.find((v) => v.id === l[0].vendor_id)?.name ?? "Vendor"} note={none ? "They are not on any PO until a vendor is chosen." : l[0].plan_id ? `For ${planName(plan(l[0].plan_id))}` : "Not for a plan"}
               action={!none && <div className="flex items-end gap-2"><Field label="Delivery by" type="date" min={today()} className="w-40" value={due(k, l[0].plan_id)} onChange={(e) => setDates({ ...dates, [k]: e.target.value })} /><Button variant="ghost" size="icon" className="h-10 w-10" aria-label="Leave out this PO" onClick={() => setDrafts(drafts.filter((d) => !l.includes(d)))}><Trash2 className="h-4 w-4" /></Button></div>}>
          <Table><TableHeader><TableRow><TableHead>Part</TableHead>{none && <TableHead className="hidden sm:table-cell">Vendor</TableHead>}<TableHead className="text-right">Quantity</TableHead><TableHead className="w-12" /></TableRow></TableHeader>
            <TableBody>{l.map((d) => (
              <TableRow key={d.id}><TableCell className="text-sm"><PartText code={d.code} name={d.name} />{none && <div className="mt-2 sm:hidden">{choose(d)}</div>}</TableCell>
                {none && <TableCell className="hidden sm:table-cell"><div className="w-48">{choose(d)}</div></TableCell>}
                <TableCell><div className="flex items-center justify-end gap-2"><Input type="number" min={0} step="any" aria-label={`Quantity of ${d.code}`} className="h-9 w-28 text-right tabular-nums" value={d.qty || ""} onChange={(e) => edit(d.id, { qty: Math.max(0, +e.target.value) })} /><span className="w-8 text-xs text-muted-foreground">{d.uom.toLowerCase()}</span></div></TableCell>
                <TableCell><Button variant="ghost" size="icon" aria-label={`Leave out ${d.code}`} onClick={() => setDrafts(drafts.filter((x) => x.id !== d.id))}><Trash2 className="h-4 w-4" /></Button></TableCell></TableRow>))}
            </TableBody></Table>
        </Panel>); })}
      {drafts.length > 0 && <p className="text-xs text-muted-foreground">{num(drafts.length)} lines are kept here until you create the POs or leave them out.</p>}
      {hand && <HandForm onAdd={(d) => setDrafts([...drafts, d])} onClose={() => setHand(false)} />}
    </div>
  );
}

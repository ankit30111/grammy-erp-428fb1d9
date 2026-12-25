import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { ChevronDown } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { supabase } from "@/integrations/supabase/client";
import { dmy, Plan, shiftDate, useLinkPo, usePlannable, useSavePlan } from "@/hooks/usePlans";
import { cn } from "@/lib/utils";
import { Field, Option, Pick, SearchPick } from "./fields";

const db = supabase as any;

/** plan: edit it. copy: start a new plan from an earlier one ("Repeat"). preset: start from a projection or a customer PO. */
export function PlanForm({ plan, copy, preset, onClose }: { plan?: Plan; copy?: Plan; preset?: { part?: string; qty?: number; date?: string; /** The customer's PO it is made for: linked when the plan is added. */ po?: { id: string; number: string; due: string } }; onClose: () => void }) {
  const nav = useNavigate(), save = useSavePlan(), linkPo = useLinkPo(), from = plan ?? copy, { data: parts = [] } = usePlannable();
  const [f, set] = useState({
    part: from?.part_id ?? preset?.part ?? "", qty: from ? String(from.quantity) : preset?.qty ? String(preset.qty) : "", date: plan?.needed_on ?? preset?.date ?? "", box: from?.with_container ? "yes" : "no",
    number: plan?.container_number ?? "", link: plan?.import_container_id ?? "", received: plan?.received_on ?? "",
    parts: String(from?.parts_days ?? 7), iqc: String(from?.iqc_days ?? 4), notes: plan?.notes ?? "",
  });
  const [more, setMore] = useState(false), withBox = f.box === "yes";
  const up = (k: keyof typeof f) => (e: { target: { value: string } }) => set({ ...f, [k]: e.target.value });

  const { data: lines } = useQuery({
    queryKey: ["bom-lines", f.part], enabled: !!f.part,
    queryFn: async () => { const { count, error } = await db.from("bom").select("id", { count: "exact", head: true }).eq("parent_part_id", f.part).eq("is_active", true); if (error) throw error; return count ?? 0; },
  });
  const { data: containers = [] } = useQuery({
    queryKey: ["plan-containers"], enabled: withBox,
    queryFn: async () => { const { data, error } = await db.from("import_containers").select("id, container_number, eta, planned_factory, factory_arrival_date").order("created_at", { ascending: false }).limit(100); if (error) throw error; return data ?? []; },
  });
  // The number and the dates of a container live in Import Tracking. A linked plan takes them from there,
  // now and whenever they change; only a container that is not in Import Tracking is described here.
  const arrival = (c: any): string | undefined => c?.factory_arrival_date ?? c?.eta ?? c?.planned_factory ?? undefined;
  const linked = withBox && f.link ? containers.find((x: any) => x.id === f.link) : undefined;
  const link = (id: string) => {
    const c = containers.find((x: any) => x.id === id);
    set(c ? { ...f, link: id, number: c.container_number ?? "", date: arrival(c) ?? f.date, received: c.factory_arrival_date ?? "" } : { ...f, link: "", number: "", received: "" });
  };

  const days = (v: string) => Math.min(365, Math.max(0, Math.round(+v) || 0));
  const ok = !!f.part && +f.qty > 0 && !!f.date;
  const submit = async () => {
    const id = await save.mutateAsync({
      id: plan?.id, part_id: f.part, quantity: Math.round(+f.qty), needed_on: f.date, with_container: withBox,
      container_number: withBox ? f.number.trim().toUpperCase() || null : null, import_container_id: withBox ? f.link || null : null, received_on: withBox ? f.received || null : null,
      parts_days: days(f.parts), iqc_days: days(f.iqc), notes: f.notes.trim() || null,
    });
    const po = !plan && preset?.po && f.part === preset.part ? preset.po : undefined;
    // The plan is there already, so a link that fails says so and can be made on the plan.
    const linked = po ? await linkPo.mutateAsync({ po: po.id, part: f.part, plan: id }).then(() => true, () => false) : false;
    onClose();
    toast.success(plan ? "Plan saved" : `Plan added${linked ? ` for ${po!.number}` : ""}. ${lines === 0 ? "Add the parts list to see what is short." : "Its shortages are worked out."}`);
    if (!plan) nav(`/plans/${id}`);
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[94vh] max-w-2xl overflow-y-auto">
        <DialogHeader><DialogTitle>{plan ? `Edit ${plan.plan_number}` : "New plan"}</DialogTitle><DialogDescription>Choose what to build, how many and when. The parts to buy and the dates follow from these.</DialogDescription></DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (ok && !save.isPending && !linkPo.isPending) submit().catch(() => undefined); }}>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <SearchPick label="What to build" value={f.part} onChange={(part) => set({ ...f, part })} options={parts.map((p): Option => [p.id, `${p.name.trim()} (${p.part_code})`])} placeholder="Choose a product or a pack" />
            <Field label="Quantity" type="number" min={1} value={f.qty} onChange={up("qty")} />
          </div>
          {lines === 0 && <p className="text-sm text-warning">This product has no parts list in the ERP yet. You can plan it now; what is short shows as soon as the parts list is added.</p>}
          {preset?.po && <p className="text-sm text-muted-foreground">For {preset.po.number}, to deliver by {dmy(preset.po.due)}. The PO is linked to the plan.</p>}
          <div className="space-y-2"><Label className="text-xs">Material comes from</Label>
            <RadioGroup value={f.box} onValueChange={(box) => set({ ...f, box })} className="grid gap-2 sm:grid-cols-2">
              {[["no", "Stock and POs", "No container"], ["yes", "A container", "China kit, plus POs for the Indian parts"]].map(([v, t, n]) => (
                <label key={v} className={cn("flex cursor-pointer items-start gap-3 rounded-md border p-3", f.box === v && "border-primary bg-primary/5")}><RadioGroupItem value={v} className="mt-0.5" /><span className="text-sm"><b className="font-medium">{t}</b><span className="block text-xs text-muted-foreground">{n}</span></span></label>
              ))}
            </RadioGroup></div>
          <div className="grid gap-3 sm:grid-cols-2">
            {withBox && containers.length > 0 && <Pick className="sm:col-span-2" label="Which container" value={f.link} onChange={link} options={[["", "Not in Import Tracking"], ...containers.map((c: any): Option => [c.id, `${c.container_number}${arrival(c) ? `, ${c.factory_arrival_date ? "received" : "expected"} ${dmy(arrival(c))}` : ""}`])]} />}
            <Field label={withBox ? "Container reaches the factory on" : "Production starts on"} type="date" value={f.date} onChange={up("date")} disabled={!!arrival(linked)} hint={arrival(linked) ? "From Import Tracking. A new date there also changes it here." : undefined} />
            {withBox && !f.link && <Field label="Container number" placeholder="Can be added later" value={f.number} onChange={up("number")} />}
            {withBox && !f.link && <Field label="Received on" type="date" value={f.received} onChange={up("received")} hint="Leave empty while it is still on the way." />}
          </div>
          {f.date && <div className="grid gap-3 rounded-md border bg-muted/40 p-3 text-sm sm:grid-cols-2"><p>Parts in by <b className="whitespace-nowrap">{dmy(shiftDate(f.date, -days(f.parts)))}</b></p><p>IQC finished by <b className="whitespace-nowrap">{dmy(shiftDate(f.date, -days(f.iqc)))}</b></p></div>}
          <button type="button" className="flex items-center gap-1 text-sm text-primary" aria-expanded={more} onClick={() => setMore(!more)}><ChevronDown className={cn("h-4 w-4 transition-transform", more && "rotate-180")} /> Target days and note</button>
          {more && <div className="grid gap-3 sm:grid-cols-2"><Field label="Parts in, days before" type="number" min={0} value={f.parts} onChange={up("parts")} /><Field label="IQC done, days before" type="number" min={0} value={f.iqc} onChange={up("iqc")} /><Field className="sm:col-span-2" label="Note" value={f.notes} onChange={up("notes")} /></div>}
          <DialogFooter className="gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={!ok || save.isPending || linkPo.isPending}>{save.isPending ? "Saving…" : plan ? "Save" : "Add plan"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

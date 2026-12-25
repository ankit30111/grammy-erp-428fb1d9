import { useState } from "react";
import { Link } from "react-router-dom";
import { ClipboardList, Link2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { CustomerPo, orderedOf, unplannedOf, useCustomerPos } from "@/hooks/useCustomerPos";
import { dmy, noPartsList, num, partsListLink, Plan, useClosePlan, useLinkPo } from "@/hooks/usePlans";
import { Field, Option, Panel, PartText, SearchPick } from "./fields";

/** The customer POs a plan builds, one row per product. */
export const linkedPos = (pos: CustomerPo[], plan: string) => pos.flatMap((po) => (po.plans ?? []).filter((k) => k.plan?.id === plan).map((k) => ({ po, link: k, line: po.lines.find((l) => l.part_id === k.part_id) })));

/** On a plan: the customer POs it is for. Always the same product; the quantities may differ. */
export function PlanPos({ plan, canLink }: { plan: Plan; canLink: boolean }) {
  const { data: pos = [] } = useCustomerPos(), save = useLinkPo(), [pick, setPick] = useState(""), [qty, setQty] = useState("");
  const rows = linkedPos(pos, plan.id), open = plan.status === "OPEN";
  const free = pos.filter((po) => po.status === "OPEN").flatMap((po) => [...new Set(po.lines.map((l) => l.part_id))].map((part) => ({ po, part, line: po.lines.find((l) => l.part_id === part)!, left: unplannedOf(po, part) })))
    .filter((x) => x.left > 0 && x.part === plan.part_id && !rows.some((r) => r.po.id === x.po.id && r.link.part_id === x.part))
    .sort((a, b) => a.line.due_on.localeCompare(b.line.due_on));
  const chosen = free.find((x) => `${x.po.id}|${x.part}` === pick);
  if (!rows.length && (!open || !canLink)) return null;
  const link = async () => { if (!chosen) return; try { await save.mutateAsync({ po: chosen.po.id, part: chosen.part, plan: plan.id, quantity: +qty }); toast.success(`${chosen.po.po_number} is linked to ${plan.plan_number}`); setPick(""); setQty(""); } catch { /* the message is already shown */ } };
  const total = rows.filter((r) => r.link.part_id === plan.part_id).reduce((n, r) => n + Number(r.link.quantity), 0);
  return (
    <Panel title="Customer POs for this plan" note={total ? `${num(total)} ordered, ${num(plan.quantity)} planned${plan.closed_quantity != null ? `, ${num(plan.closed_quantity)} made` : ""}` : undefined}>
      {!!rows.length && <ul className="divide-y" data-plan-pos>{rows.map(({ po, link: k, line }) => (
        <li key={k.id} className="flex items-center gap-3 px-4 py-3 text-sm">
          <div className="min-w-0 flex-1"><Link to={`/customer-pos?open=${po.id}`} className="font-mono font-medium hover:underline">{po.po_number}</Link> <span className="text-muted-foreground">{po.customers?.name}</span>{po.status === "CLOSED" && <span className="text-muted-foreground">, closed</span>}{po.status === "CANCELLED" && <span className="text-destructive">, cancelled</span>}
            <span className="block"><PartText code={line?.parts?.part_code} name={line?.parts?.name} /></span></div>
          <span className="text-right tabular-nums"><b className="font-medium">{num(k.quantity)}</b>{line && <span className="block whitespace-nowrap text-xs text-muted-foreground">by {dmy(line.due_on)}</span>}</span>
          {open && canLink && <Button size="icon" variant="ghost" className="h-9 w-9 shrink-0" disabled={save.isPending} aria-label={`Take ${po.po_number} off this plan`} title="Take off this plan" onClick={() => save.mutate({ po: po.id, part: k.part_id, plan: plan.id, quantity: 0 }, { onSuccess: () => { toast.success(`${po.po_number} is off this plan`); } })}><X className="h-4 w-4" /></Button>}
        </li>))}</ul>}
      {open && canLink && (free.length
        ? <form className={rows.length ? "flex flex-wrap items-end gap-3 border-t p-4" : "flex flex-wrap items-end gap-3 p-4"} onSubmit={(e) => { e.preventDefault(); link(); }}>
            <SearchPick className="min-w-[14rem] flex-1" label="Link a customer PO" value={pick} placeholder="Choose the PO" onChange={(v) => { setPick(v); const x = free.find((f) => `${f.po.id}|${f.part}` === v); setQty(x ? String(x.left) : ""); }}
              options={free.map((x): Option => [`${x.po.id}|${x.part}`, `${x.po.po_number}, ${num(x.left)} pcs by ${dmy(x.line.due_on)}, ${x.po.customers?.name ?? ""}`])} />
            {chosen && <Field className="w-28" label="Pieces" type="number" min={1} step="any" value={qty} onChange={(e) => setQty(e.target.value)} />}
            <Button className="h-10" disabled={!chosen || !(+qty > 0) || save.isPending}><Link2 className="h-4 w-4" /> Link</Button>
          </form>
        : !rows.length && <p className="p-4 text-sm text-muted-foreground">No open customer PO for {plan.parts?.part_code} is waiting for a plan. <Link className="underline" to="/customer-pos">Customer POs</Link></p>)}
    </Panel>
  );
}

/** On a customer PO, under a product: the plans that build it, and a list to choose one. */
export function PoPlans({ po, part, plans, canLink, canPlan, onPlan }: { po: CustomerPo; part: string; plans: Plan[]; canLink: boolean; canPlan: boolean; onPlan: (quantity: number) => void }) {
  const save = useLinkPo(), mine = (po.plans ?? []).filter((k) => k.part_id === part && k.plan), left = unplannedOf(po, part);
  const free = plans.filter((p) => p.status === "OPEN" && p.part_id === part && !mine.some((k) => k.plan!.id === p.id)), made = ["FINISHED_GOOD", "ASSEMBLED_STOCKED"].includes(po.lines.find((l) => l.part_id === part)?.parts?.source_type ?? "");
  return (
    <div className="flex w-full flex-wrap items-center gap-2 text-sm">
      {mine.map((k) => <span key={k.id} className="inline-flex items-center gap-1 rounded-md border bg-muted/40 px-2 py-1"><Link className="font-mono hover:underline" to={`/plans/${k.plan!.id}`}>{k.plan!.plan_number}</Link> <span className="text-muted-foreground">{num(k.quantity)} pcs{k.plan!.status === "CLOSED" ? `, closed${k.plan!.closed_quantity != null ? ` at ${num(k.plan!.closed_quantity)}` : ""}` : ""}</span>
        {canLink && k.plan!.status === "OPEN" && <button type="button" className="-mr-1 rounded p-1 hover:bg-muted" disabled={save.isPending} aria-label={`Take off ${k.plan!.plan_number}`} title="Take off this plan" onClick={() => save.mutate({ po: po.id, part, plan: k.plan!.id, quantity: 0 })}><X className="h-3.5 w-3.5" /></button>}</span>)}
      {canLink && po.status === "OPEN" && left > 0 && free.length > 0 && <div className="w-full sm:w-72"><SearchPick small label={`Plan for ${po.po_number}`} value="" placeholder={mine.length ? `Plan for the other ${num(left)}` : "Link to a plan"} disabled={save.isPending}
        onChange={(plan) => save.mutate({ po: po.id, part, plan }, { onSuccess: () => { toast.success("Linked to the plan"); } })} options={free.map((p): Option => [p.id, `${p.plan_number}, ${num(p.quantity)} pcs, ${dmy(p.needed_on)}`])} /></div>}
      {mine.filter((k) => k.plan!.status === "OPEN").map((k) => noPartsList(plans.find((p) => p.id === k.plan!.id))
        ? <Link key={k.id} to={partsListLink(part)} className="text-sm font-medium text-warning underline underline-offset-2">No parts list yet, add it to see what is short</Link>
        : <Link key={k.id} to={`/purchase?tab=material-shortages&for=plans&plan=${k.plan!.id}`} className="text-sm font-medium text-primary underline underline-offset-2">What is short{mine.length > 1 ? ` for ${k.plan!.plan_number}` : ""}</Link>)}
      {canPlan && made && po.status === "OPEN" && left > 0 && <Button size="sm" variant="outline" onClick={() => onPlan(left)}><ClipboardList className="h-4 w-4" /> Make a production plan{mine.length ? ` for the other ${num(left)}` : ""}</Button>}
      {!made && po.status === "OPEN" && <span className="text-xs text-muted-foreground">A bought part. If we build it, mark it as made here under Parts, then it can be planned.</span>}
    </div>
  );
}

/** Closing a plan: how many were really made, and which customer POs are finished with it. */
export function ClosePlan({ plan, made: passed, onClose }: { plan: Plan; made: number; onClose: () => void }) {
  const { data: pos = [] } = useCustomerPos(), close = useClosePlan(), [made, setMade] = useState(String(passed || plan.quantity)), [off, setOff] = useState<string[]>([]);
  const list = [...new Map(linkedPos(pos, plan.id).filter((r) => r.po.status === "OPEN").map((r) => [r.po.id, r.po])).values()];
  // A PO that also waits for another plan, or has pieces in no plan, is not finished: its tick starts empty.
  const more = (po: CustomerPo) => (po.plans ?? []).some((k) => k.plan?.status === "OPEN" && k.plan.id !== plan.id) || po.lines.some((l) => unplannedOf(po, l.part_id) > 0);
  const on = (po: CustomerPo) => (more(po) ? off.includes(po.id) : !off.includes(po.id));
  const diff = +made - Number(plan.quantity), ok = made !== "" && +made >= 0;
  const submit = async () => { try { await close.mutateAsync({ id: plan.id, made: +made, pos: list.filter(on).map((p) => p.id) }); toast.success(`${plan.plan_number} is closed at ${num(+made)}`); onClose(); } catch { /* the message is already shown */ } };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent className="max-h-[94vh] max-w-lg overflow-y-auto">
      <DialogHeader><DialogTitle>Close {plan.plan_number}</DialogTitle><DialogDescription>It can be more or less than planned. What is still open on its purchase orders then counts for the other plans.</DialogDescription></DialogHeader>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (ok && !close.isPending) submit(); }}>
        <Field label="How many were made" type="number" min={0} step="any" autoFocus value={made} onChange={(e) => setMade(e.target.value)} hint={ok ? `Planned ${num(plan.quantity)}${diff ? `, so ${num(Math.abs(diff))} ${diff > 0 ? "more" : "fewer"}` : ""}` : undefined} />
        {!!list.length && <div className="space-y-2"><p className="text-sm font-medium">Close these customer POs too</p>
          {list.map((po) => <Label key={po.id} className="flex cursor-pointer items-start gap-3 rounded-md border p-3 text-sm font-normal"><Checkbox className="mt-0.5" checked={on(po)} onCheckedChange={() => setOff(off.includes(po.id) ? off.filter((x) => x !== po.id) : [...off, po.id])} aria-label={`Close ${po.po_number}`} />
            <span><b className="font-mono font-medium">{po.po_number}</b> {po.customers?.name}<span className="mt-1 block text-muted-foreground">{[...new Set(po.lines.map((l) => l.part_id))].map((part) => `${po.lines.find((l) => l.part_id === part)?.parts?.part_code}: ${num(orderedOf(po, part))} ordered`).join(", ")}{more(po) ? ". Other pieces of it are not built yet." : ""}</span></span></Label>)}
        </div>}
        <DialogFooter className="gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={!ok || close.isPending}>{close.isPending ? "Closing…" : "Close the plan"}</Button></DialogFooter>
      </form>
    </DialogContent></Dialog>
  );
}

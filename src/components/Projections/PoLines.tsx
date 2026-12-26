import { Link } from "react-router-dom";
import { ChevronDown, ClipboardList, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { PartText } from "@/components/Plans/fields";
import type { PlanFor } from "@/components/Plans/planFor";
import { byReceived, type CustomerPo, orderedOf, type PoProgress, unplannedOf } from "@/hooks/useCustomerPos";
import { dmy, num, type Plan, today, useLinkPo, whenOf } from "@/hooks/usePlans";
import { cn } from "@/lib/utils";

/** One product on one customer PO: the smallest thing that is planned. */
export interface PoItem { key: string; po: CustomerPo; part: string; code: string; name: string; due: string; g: PoProgress; made: boolean }
export const itemsOf = (po: CustomerPo): PoItem[] => [...new Set(po.lines.map((l) => l.part_id))].map((part): PoItem => {
  const mine = po.lines.filter((l) => l.part_id === part), l = mine[0], due = mine.map((x) => x.due_on).sort()[0], ordered = orderedOf(po, part);
  const g = po.progress?.[part] ?? { ordered, sent: 0, left_to_send: ordered, ready: 0, to_plan: unplannedOf(po, part), first_due: due };
  return { key: `${po.id}|${part}`, po, part, code: l.parts?.part_code ?? "", name: l.parts?.name ?? "", due: g.first_due ?? due, g, made: ["FINISHED_GOOD", "ASSEMBLED_STOCKED"].includes(l.parts?.source_type ?? "") };
}).sort((a, b) => a.due.localeCompare(b.due) || a.code.localeCompare(b.code, "en", { numeric: true }));
/** It is ordered, we build it, and it is not dispatched, not ready and in no plan yet. */
export const canBePlanned = (i: PoItem) => i.made && i.po.status === "OPEN" && Number(i.g.to_plan) > 0;
/** The ticked rows as plans: one per product, with all its POs. */
export const plansFor = (items: PoItem[]): PlanFor[] => [...new Set(items.map((i) => i.part))].map((part) => {
  const mine = items.filter((i) => i.part === part).sort((a, b) => byReceived(a.po, b.po));
  return { part, code: mine[0].code, name: mine[0].name, pos: mine.map((i) => ({ id: i.po.id, number: i.po.po_number, due: i.due, qty: Number(i.g.to_plan) })) };
});

const GRID = "sm:grid sm:grid-cols-[1.25rem_minmax(0,1fr)_repeat(4,4.75rem)_minmax(9rem,14rem)] sm:items-center sm:gap-x-3";
const HEADS: [string, string][] = [["Ordered", "On the PO"], ["Sent", "Dispatched already"], ["Ready", "Finished and here"], ["To plan", "Not dispatched, not ready and in no plan"]];

/** The rows below a PO (its products) or below a product (its POs): the same columns in both. */
export function PoLines({ items, by, plans, picked, onPick, canLink, canPlan, onPlan }: { items: PoItem[]; by: "po" | "product"; plans: Plan[]; picked: Set<string>; onPick: (keys: string[], on: boolean) => void; canLink: boolean; canPlan: boolean; onPlan: (items: PoItem[]) => void }) {
  return (
    <div className="rounded-lg border bg-card">
      <div className={cn("hidden border-b px-3 py-2 text-xs text-muted-foreground", GRID)}><span /><span>{by === "po" ? "Product" : "Customer PO"}</span>{HEADS.map(([h, t]) => <span key={h} className="text-right" title={t}>{h}</span>)}<span>Plan</span></div>
      <ul className="divide-y">{items.map((i) => {
        const may = canPlan && canBePlanned(i), late = i.due < today() && Number(i.g.left_to_send) > 0, figures = [i.g.ordered, i.g.sent, i.g.ready, i.g.to_plan].map(Number).slice(0, i.made ? 4 : 3);
        return (
          <li key={i.key} data-item={`${i.po.po_number}|${i.code}`} className={cn("space-y-2 px-3 py-3 text-sm sm:space-y-0 sm:py-2.5", GRID, picked.has(i.key) && "bg-accent/50")}>
            <div className="flex items-start gap-3 sm:contents">
              {may ? <Checkbox className="mt-0.5 sm:mt-0" checked={picked.has(i.key)} onCheckedChange={(v) => onPick([i.key], v === true)} aria-label={`Plan ${i.code} of ${i.po.po_number}`} /> : <span className="w-4 shrink-0" />}
              <div className="min-w-0">{by === "po" ? <PartText code={i.code} name={i.name} /> : <><Link to={`/customer-pos?open=${i.po.id}`} className="font-mono font-medium hover:underline">{i.po.po_number}</Link> <span className="text-muted-foreground">{i.po.customers?.name}</span></>}
                <span className={cn("block text-xs", late ? "font-medium text-destructive" : "text-muted-foreground")}>{late ? "Was due" : "By"} {dmy(i.due)}</span></div>
            </div>
            <dl className="grid grid-cols-4 gap-2 pl-7 sm:contents">{figures.map((v, n) => (
              <div key={HEADS[n][0]} className="sm:text-right"><dt className="text-xs text-muted-foreground sm:sr-only">{HEADS[n][0]}</dt><dd className={cn("tabular-nums", !v ? "text-muted-foreground" : n === 3 ? "font-semibold text-warning" : n === 0 ? "font-medium" : "")}>{num(v)}</dd></div>))}{!i.made && <div className="hidden sm:block" />}</dl>
            <div className="pl-7 sm:pl-0"><PlanCell i={i} plans={plans} canLink={canLink} canPlan={canPlan} onPlan={() => onPlan([i])} /></div>
          </li>);
      })}</ul>
    </div>
  );
}

/** The plans that build it, and one button for what no plan builds yet. */
function PlanCell({ i, plans, canLink, canPlan, onPlan }: { i: PoItem; plans: Plan[]; canLink: boolean; canPlan: boolean; onPlan: () => void }) {
  const save = useLinkPo(), mine = (i.po.plans ?? []).filter((k) => k.part_id === i.part && k.plan), left = unplannedOf(i.po, i.part), open = i.po.status === "OPEN";
  const free = canLink ? plans.filter((p) => p.status === "OPEN" && p.part_id === i.part && !mine.some((k) => k.plan!.id === p.id)) : [];
  const label = `Plan ${mine.length ? "the other " : ""}${num(left)}`, look = "h-8 gap-1.5 px-2.5";
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {mine.map((k) => <span key={k.id} className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-1 text-xs"><Link className="font-mono hover:underline" to={`/plans/${k.plan!.id}`} title="Open the plan">{k.plan!.plan_number}</Link> <span className="text-muted-foreground">{num(k.quantity)}{k.plan!.status === "CLOSED" && `, closed${k.plan!.closed_quantity != null ? ` at ${num(k.plan!.closed_quantity)}` : ""}`}</span>
        {canLink && k.plan!.status === "OPEN" && <button type="button" className="-mr-1 rounded p-1 hover:bg-card" disabled={save.isPending} aria-label={`Take off ${k.plan!.plan_number}`} title="Take off this plan" onClick={() => save.mutate({ po: i.po.id, part: i.part, plan: k.plan!.id, quantity: 0 })}><X className="h-3 w-3" /></button>}</span>)}
      {open && left > 0 && (free.length
        ? <DropdownMenu><DropdownMenuTrigger asChild><Button size="sm" variant="outline" className={look} disabled={save.isPending} aria-label={`Plan for ${i.po.po_number}`}><ClipboardList className="h-3.5 w-3.5" /> {label} <ChevronDown className="h-3.5 w-3.5" /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">{canPlan && i.made && <DropdownMenuItem onSelect={onPlan}>Make a new plan</DropdownMenuItem>}
              {free.map((p) => <DropdownMenuItem key={p.id} onSelect={() => save.mutate({ po: i.po.id, part: i.part, plan: p.id }, { onSuccess: () => { toast.success(`${i.po.po_number} is linked to ${p.plan_number}`); } })}>Link to {p.plan_number}, {num(p.quantity)} pcs, {whenOf(p)}</DropdownMenuItem>)}</DropdownMenuContent></DropdownMenu>
        : canPlan && i.made && <Button size="sm" variant="outline" className={look} aria-label={`Make a production plan for ${i.code} of ${i.po.po_number}`} onClick={onPlan}><ClipboardList className="h-3.5 w-3.5" /> {label}</Button>)}
      {open && !i.made && <span className="text-xs text-muted-foreground" title="If we build it, mark it as made here under Parts, then it can be planned.">A bought part, we do not build it</span>}
      {open && i.made && left === 0 && !mine.length && <span className="text-xs text-success">{Number(i.g.left_to_send) ? "Ready, no plan needed" : "All dispatched"}</span>}
    </div>
  );
}

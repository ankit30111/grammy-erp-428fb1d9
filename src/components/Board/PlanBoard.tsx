import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ChevronLeft, ChevronRight, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Field, Option, Pick, SearchPick } from "@/components/Plans/fields";
import { PlanForm } from "@/components/Plans/PlanForm";
import { nextStep, planSteps } from "@/components/Plans/steps";
import { useAuth } from "@/contexts/AuthContext";
import { useCustomerPos } from "@/hooks/useCustomerPos";
import { useCustomers } from "@/hooks/useCustomers";
import { dmy, num, today, usePlanProgress, usePlans } from "@/hooks/usePlans";
import { useFinishedGoodParts } from "@/hooks/useProducts";
import { useCreateProjection, useProjections, useUpdateProjection } from "@/hooks/useProjections";
import { cn } from "@/lib/utils";
import { CustomerPoForm, CustomerPos, useCanPlanSales } from "./CustomerPos";

const addMonths = (m: string, n: number) => { const d = new Date(`${m}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };
const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });

interface Cell { id: string; quantity: number; scheduled: number; cancelled: boolean }
interface Row { key: string; customer_id: string; customer: string; part_id: string; code: string; name: string; cells: Record<string, Cell[]>; po: Record<string, number>; plans: number }

/** One month of one product: type a new figure, cancel it, bring it back, or act on it. */
function MonthCell({ row, month, canEdit, onPlan, onPo }: { row: Row; month: string; canEdit: boolean; onPlan: (qty: number) => void; onPo: (qty: number) => void }) {
  const update = useUpdateProjection(), create = useCreateProjection();
  const cells = row.cells[month] ?? [], live = cells.filter((c) => !c.cancelled), cell = live[0] ?? cells[0], cancelled = !!cell?.cancelled;
  const qty = live.reduce((n, c) => n + c.quantity, 0), scheduled = live.reduce((n, c) => n + c.scheduled, 0), po = row.po[month] ?? 0;
  const [open, setOpen] = useState(false), [v, setV] = useState(""), busy = update.isPending || create.isPending;
  const fail = (e: any) => { toast.error(e?.message ?? "That could not be saved"); };
  const change = (updates: { quantity?: number; status?: string }, done: string, undo?: { quantity?: number; status?: string }) => update.mutate({ id: cell!.id, updates }, { onSuccess: () => { setOpen(false); toast.success(done, undo ? { action: { label: "Undo", onClick: () => update.mutate({ id: cell!.id, updates: undo }, { onError: fail }) } } : undefined); }, onError: fail });
  const save = () => {
    const n = Math.round(+v);
    if (!(n > 0)) return;
    if (!cell) create.mutate({ customer_id: row.customer_id, part_id: row.part_id, quantity: n, month: `${month}-01` }, { onSuccess: () => { setOpen(false); toast.success("Projection added"); }, onError: fail });
    else change({ quantity: n, status: "NEW" }, "Projection changed", { quantity: cell.quantity, status: cancelled ? "CANCELLED" : "NEW" });
  };
  const label = `${row.name}, ${monthName(month)}: ${cancelled ? "cancelled" : qty ? num(qty) : "no projection"}`;
  const face = (
    <span className="block w-full text-right tabular-nums">
      {qty ? <span className="text-sm font-semibold">{num(qty)}</span> : cancelled ? <span className="text-sm text-muted-foreground line-through">{num(cell.quantity)}</span> : canEdit ? <Plus className="ml-auto h-4 w-4 text-muted-foreground opacity-40 group-hover:opacity-100" /> : <span className="text-muted-foreground">—</span>}
      {cancelled && <span className="block text-xs text-muted-foreground">Cancelled</span>}
      {po > 0 && <span className={cn("block whitespace-nowrap text-xs font-medium", po > qty ? "text-warning" : "text-success")}>PO {num(po)}</span>}
    </span>
  );
  if (!canEdit) return <div className="px-1.5 py-2 sm:px-3">{face}</div>;
  return (
    <Popover open={open} onOpenChange={(o) => { setOpen(o); if (o) setV(cell ? String(cell.quantity) : ""); }}>
      <PopoverTrigger asChild><button type="button" aria-label={label} data-cell={`${row.code}|${month}`} className="group min-h-11 w-full rounded px-1.5 py-2 hover:bg-muted sm:px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{face}</button></PopoverTrigger>
      <PopoverContent align="end" className="w-72 space-y-3">
        <div><p className="text-sm font-semibold">{row.name}</p><p className="text-xs text-muted-foreground">{row.customer}, {monthName(month)}</p></div>
        <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (!busy) save(); }}>
          <Field className="flex-1" label="Projection" type="number" min={1} autoFocus value={v} onChange={(e) => setV(e.target.value)} onFocus={(e) => e.target.select()} />
          <Button type="submit" className="h-10" disabled={busy || !(+v > 0) || (!!cell && !cancelled && +v === cell.quantity)}>Save</Button>
        </form>
        {(po > 0 || scheduled > 0) && <p className="text-xs text-muted-foreground">{[po > 0 && `${num(po)} confirmed by customer PO`, scheduled > 0 && `${num(scheduled)} already scheduled`].filter(Boolean).join(", ")}</p>}
        {live.length > 1 && <p className="text-xs text-muted-foreground">There are {live.length} projections here. Change the others under Add Projection.</p>}
        <div className="grid gap-2">
          {cell && (cancelled ? <Button size="sm" variant="outline" disabled={busy} onClick={() => change({ status: "NEW" }, "Projection is back")}>Bring back</Button>
            : <Button size="sm" variant="outline" className="text-destructive hover:text-destructive" disabled={busy} onClick={() => change({ status: "CANCELLED" }, "Projection cancelled", { status: "NEW" })}>Cancel this projection</Button>)}
          {!cancelled && <Button size="sm" variant="outline" onClick={() => { setOpen(false); onPo(+v || qty); }}>Log the customer's PO</Button>}
          {!cancelled && qty > 0 && <Button size="sm" variant="outline" onClick={() => { setOpen(false); onPlan(+v || qty); }}>Make a production plan</Button>}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function AddProjection({ months, onClose }: { months: string[]; onClose: () => void }) {
  const { data: customers = [] } = useCustomers(), { data: products = [] } = useFinishedGoodParts(), create = useCreateProjection();
  const [f, set] = useState({ customer: "", part: "" }), [q, setQ] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false);
  const typed = months.filter((m) => +(q[m] ?? 0) > 0), ok = !!f.customer && !!f.part && typed.length > 0;
  const save = async () => { setBusy(true); try { for (const m of typed) await create.mutateAsync({ customer_id: f.customer, part_id: f.part, quantity: Math.round(+q[m]), month: `${m}-01` }); toast.success("Projection added"); onClose(); } catch (e: any) { toast.error(e?.message ?? "That could not be saved"); } setBusy(false); };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent className="max-w-xl"><DialogHeader><DialogTitle>Add a projection</DialogTitle><DialogDescription>One product for the next three months.</DialogDescription></DialogHeader>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (ok && !busy) save(); }}>
        <div className="grid gap-3 sm:grid-cols-2"><SearchPick label="Customer" value={f.customer} onChange={(customer) => set({ ...f, customer })} options={(customers as any[]).map((c): Option => [c.id, c.name])} placeholder="Choose customer" /><SearchPick label="Product" value={f.part} onChange={(part) => set({ ...f, part })} options={(products as any[]).map((p): Option => [p.id, `${p.part_code} ${p.name.trim()}`])} placeholder="Choose a product" /></div>
        <div className="grid grid-cols-3 gap-3">{months.map((m) => <Field key={m} label={monthName(m)} type="number" min={0} value={q[m] ?? ""} onChange={(e) => setQ({ ...q, [m]: e.target.value })} />)}</div>
        <DialogFooter className="gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={!ok || busy}>{busy ? "Saving…" : "Add"}</Button></DialogFooter>
      </form></DialogContent></Dialog>
  );
}

/**
 * What we are building and what the customers expect in the next three months, on one screen. Opened from the
 * button in the top bar on every page, or as its own page.
 */
export function PlanBoard() {
  const { canAccessModule } = useAuth() as any, canEdit = canAccessModule("planning"), canPlan = canEdit || canAccessModule("purchase"), canPo = useCanPlanSales();
  const { data: projections = [], isLoading } = useProjections(), { data: plans = [], isLoading: plansLoading } = usePlans(), { data: progress = [] } = usePlanProgress(), { data: pos = [] } = useCustomerPos();
  const now = today().slice(0, 7), [start, setStart] = useState(now), months = [0, 1, 2].map((n) => addMonths(start, n));
  const [view, setView] = useState<"board" | "pos">("board"), [q, setQ] = useState(""), [customer, setCustomer] = useState("");
  const [plan, setPlan] = useState<{ part?: string; qty?: number; date?: string } | null>(null), [po, setPo] = useState<{ customer_id: string; part_id: string; quantity: number; due_on: string } | null>(null), [add, setAdd] = useState(false);
  const by = new Map(progress.map((g) => [g.plan_id, g])), openPlans = plans.filter((p) => p.status === "OPEN");

  const all = useMemo(() => {
    const rows = new Map<string, Row>(), planned = new Map<string, number>();
    for (const p of plans) if (p.status === "OPEN") planned.set(p.part_id, (planned.get(p.part_id) ?? 0) + Number(p.quantity));
    const row = (c: { id: string; name: string } | null, part_id: string, p: any) => {
      const key = `${c?.id}|${part_id}`;
      if (!rows.has(key)) rows.set(key, { key, customer_id: c?.id ?? "", customer: c?.name ?? "", part_id, code: p?.part_code ?? "", name: (p?.name ?? "").trim(), cells: {}, po: {}, plans: planned.get(part_id) ?? 0 });
      return rows.get(key)!;
    };
    for (const p of projections as any[]) (row(p.customers, p.part_id, p.parts).cells[String(p.month).slice(0, 7)] ??= []).push({ id: p.id, quantity: Number(p.quantity), scheduled: Number(p.scheduled_quantity) || 0, cancelled: p.status === "CANCELLED" });
    for (const o of pos) if (o.status === "OPEN") for (const l of o.lines) { const r = row(o.customers, l.part_id, l.parts), m = l.due_on.slice(0, 7); r.po[m] = (r.po[m] ?? 0) + Number(l.quantity); }
    return [...rows.values()].sort((a, b) => a.customer.localeCompare(b.customer) || a.code.localeCompare(b.code));
  }, [projections, pos, plans]);
  const t = q.trim().toLowerCase();
  const rows = all.filter((r) => months.some((m) => r.cells[m]?.length || r.po[m]) && (!customer || r.customer_id === customer) && (!t || `${r.code} ${r.name} ${r.customer}`.toLowerCase().includes(t)));
  const sum = (m: string) => rows.reduce((n, r) => n + (r.cells[m] ?? []).filter((c) => !c.cancelled).reduce((s, c) => s + c.quantity, 0), 0), poSum = (m: string) => rows.reduce((n, r) => n + (r.po[m] ?? 0), 0);
  const customers = [...new Map(all.map((r) => [r.customer_id, r.customer])).entries()];

  const cell = (r: Row, m: string) => <MonthCell row={r} month={m} canEdit={canEdit} onPlan={(qty) => setPlan({ part: r.part_id, qty, date: m === now ? "" : `${m}-01` })} onPo={(quantity) => setPo({ customer_id: r.customer_id, part_id: r.part_id, quantity, due_on: "" })} />;
  return (
    <div className="space-y-5">
      <div className="inline-flex rounded-md border p-0.5" role="group" aria-label="Show">
        {([["board", "Plans and projections"], ["pos", "Customer POs"]] as const).map(([id, label]) => <Button key={id} type="button" size="sm" className="h-8" variant={view === id ? "default" : "ghost"} aria-pressed={view === id} onClick={() => setView(id)}>{label}</Button>)}
      </div>
      {view === "pos" ? <CustomerPos /> : <>
        <section className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-base font-semibold">Production plans</h2><div className="flex gap-2"><Button size="sm" variant="ghost" asChild><Link to="/plans">All plans</Link></Button>{canPlan && <Button size="sm" variant="outline" onClick={() => setPlan({})}><Plus className="h-4 w-4" /> New plan</Button>}</div></div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {!openPlans.length && <p className="rounded-md border px-4 py-6 text-center text-sm text-muted-foreground sm:col-span-2 xl:col-span-3">{plansLoading ? "Loading…" : "No open plan."}</p>}
            {openPlans.map((p) => { const g = by.get(p.id), n = nextStep(planSteps(p, g)), done = Number(g?.passed ?? 0); return (
              <div key={p.id} data-board-plan={p.plan_number} className="flex flex-col rounded-md border bg-card p-3">
                <Link to={`/plans/${p.id}`} className="flex items-baseline justify-between gap-2 hover:underline"><span className="min-w-0 truncate font-semibold">{p.parts?.name?.trim()}</span><span className="shrink-0 text-lg font-semibold tabular-nums">{num(p.quantity)}</span></Link>
                <p className="text-xs text-muted-foreground">{p.with_container ? (p.received_on ? `Container received ${dmy(p.received_on)}` : `Container expected ${dmy(p.needed_on)}`) : `Starts ${dmy(p.needed_on)}`}{done > 0 && `, ${num(done)} built`}</p>
                <div className="mt-auto pt-3">{n ? <Button size="sm" variant="outline" className="w-full justify-between" asChild><Link to={n.to ?? `/plans/${p.id}`}>{n.short} <ArrowRight className="h-4 w-4" /></Link></Button> : <p className="py-1.5 text-sm text-muted-foreground">{g ? "Nothing to do now" : "Working out the next step…"}</p>}</div>
              </div>); })}
          </div>
        </section>

        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold">Projection for 3 months</h2>
            <div className="flex items-center gap-1">
              <Button size="icon" variant="outline" className="h-9 w-9" aria-label="One month earlier" onClick={() => setStart(addMonths(start, -1))}><ChevronLeft className="h-4 w-4" /></Button>
              <Button size="sm" variant="outline" className="h-9" disabled={start === now} onClick={() => setStart(now)}>From this month</Button>
              <Button size="icon" variant="outline" className="h-9 w-9" aria-label="One month later" onClick={() => setStart(addMonths(start, 1))}><ChevronRight className="h-4 w-4" /></Button>
              {canEdit && <Button size="sm" className="ml-1 h-9" onClick={() => setAdd(true)}><Plus className="h-4 w-4" /> Add</Button>}
            </div>
          </div>
          <div className="grid gap-2 sm:grid-cols-2"><div className="relative"><Search className="absolute left-2.5 top-3 h-4 w-4 text-muted-foreground" /><Input aria-label="Search" className="pl-8" placeholder="Product or customer" value={q} onChange={(e) => setQ(e.target.value)} /></div><Pick small label="Customer" value={customer} onChange={setCustomer} options={[["", "All customers"], ...(customers as Option[])]} /></div>
          <div className="overflow-x-auto rounded-md border bg-card">
            <table className="w-full border-collapse text-sm">
              <thead><tr className="border-b bg-muted/50 text-xs text-muted-foreground"><th className="px-2 py-2 text-left font-medium sm:px-3">Product</th>{months.map((m) => <th key={m} className="whitespace-nowrap px-1.5 py-2 text-right font-medium sm:px-3">{monthName(m).slice(0, 4)}<span className="sm:hidden">{m.slice(2, 4)}</span><span className="hidden sm:inline">{m.slice(0, 4)}</span></th>)}<th className="hidden whitespace-nowrap px-3 py-2 text-right font-medium sm:table-cell">In plans</th></tr></thead>
              <tbody>
                {!rows.length && <tr><td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">{isLoading ? "Loading…" : "No projection in these months."}</td></tr>}
                {rows.map((r) => (
                  <tr key={r.key} className="border-b last:border-0"><td className="min-w-[6.5rem] px-2 py-2 sm:min-w-[8.5rem] sm:px-3"><span className="block font-medium leading-tight">{r.name}</span><span className="block text-xs text-muted-foreground"><span className="whitespace-nowrap">{r.code}</span>, {r.customer}</span></td>
                    {months.map((m) => <td key={m} className="p-0 align-middle">{cell(r, m)}</td>)}
                    <td className="hidden px-3 py-2 text-right tabular-nums sm:table-cell">{r.plans ? num(r.plans) : <span className="text-muted-foreground">—</span>}</td></tr>))}
              </tbody>
              {rows.length > 0 && <tfoot><tr className="border-t bg-muted/50 font-semibold"><td className="px-2 py-2 sm:px-3">Total</td>{months.map((m) => <td key={m} className="px-1.5 py-2 text-right tabular-nums sm:px-3">{num(sum(m))}{poSum(m) > 0 && <span className="block text-xs font-medium text-success">PO {num(poSum(m))}</span>}</td>)}<td className="hidden sm:table-cell" /></tr></tfoot>}
            </table>
          </div>
          <p className="text-xs text-muted-foreground">{canEdit ? "Click a figure to change or cancel it. " : ""}PO shows what the customer has confirmed for that month.</p>
        </section>
      </>}
      {plan && <PlanForm preset={plan} onClose={() => setPlan(null)} />}
      {po && canPo && <CustomerPoForm preset={po} onClose={() => setPo(null)} />}
      {add && <AddProjection months={months} onClose={() => setAdd(false)} />}
    </div>
  );
}

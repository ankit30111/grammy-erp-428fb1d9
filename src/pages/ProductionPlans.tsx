import { ExcelButton } from "@/components/ui/list-tools";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowRight, Check, Pencil, Plus, Repeat } from "lucide-react";
import { toast } from "sonner";
import { DashboardLayout } from "@/components/Layout/DashboardLayout";
import { PageHeader } from "@/components/shell/PageHeader";
import { TabBar } from "@/components/shell/TabBar";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TableSkeleton } from "@/components/ui/table-state";
import { useAuth } from "@/contexts/AuthContext";
import { useAsked } from "@/hooks/useAsked";
import { useListNav } from "@/hooks/useListNav";
import { RecordNav } from "@/components/shell/RecordNav";
import { dmy, iqcBy, num, partsBy, Plan, planWork, PlanProgress, today, noPartsList, usePlanProgress, usePlans, useReopenPlan, useSavePlan, whenOf } from "@/hooks/usePlans";
import { Empty, Field, Panel } from "@/components/Plans/fields";
import { ClosePlan, linkedPos, PlanPos } from "@/components/Plans/PlanPos";
import { useCustomerPos } from "@/hooks/useCustomerPos";
import { useCanPlanSales } from "@/components/Projections/CustomerPos";
import { PlanForm } from "@/components/Plans/PlanForm";
import { nextStep, planSteps } from "@/components/Plans/steps";
import { cn } from "@/lib/utils";
import { Loading } from "@/components/ui/meter";

const boxText = (p: Plan) => (!p.with_container ? "No container" : p.received_on ? `Received ${dmy(p.received_on)}` : `Expected ${whenOf(p)}`);

/** How far the parts of a plan are: in stock, on the way, to count, to order. */
function PartsBar({ g, bare }: { g?: PlanProgress; bare?: boolean }) {
  if (!g) return null;
  if (bare) return <p className="text-xs font-medium text-warning">No parts list yet</p>;
  if (!g.parts) return <p className="text-xs text-muted-foreground">No parts left to get</p>;
  const seg = (n: number, cls: string) => (n ? <i className={cn("block h-full first:rounded-l-full last:rounded-r-full", cls)} style={{ width: `${(n / g.parts) * 100}%` }} /> : null);
  const words = [g.ready && `${g.ready} in stock`, g.waiting_iqc && `${g.waiting_iqc} at IQC`, g.in_kit && `${g.in_kit} in the container`, g.ordered && `${g.ordered} on PO`, g.to_make && `${g.to_make} to make`, g.count_first && `${g.count_first} to count`, g.to_order && `${g.to_order} to order`].filter(Boolean).join(", ");
  return (
    <div className="min-w-[11rem]">
      <div className="flex h-2 gap-[2px] overflow-hidden rounded-full" aria-hidden="true">{seg(g.ready + g.waiting_iqc, "bg-primary")}{seg(g.ordered + g.to_make + g.in_kit, "bg-primary/40")}{seg(g.count_first, "bg-warning")}{seg(g.to_order, "bg-destructive")}</div>
      <p className="mt-1.5 text-xs text-muted-foreground">{words}</p>
    </div>
  );
}

/** Who may add and change plans: the departments that plan and buy. The database enforces the same. */
const useCanPlan = () => { const { canAccessModule } = useAuth() as any; return canAccessModule("planning") || canAccessModule("purchase"); };

export default function ProductionPlans() {
  const nav = useNavigate(), canPlan = useCanPlan(), [tab, setTab] = useState("open"), [form, setForm] = useState(false);
  const { data: plans = [], isLoading } = usePlans(), { data: progress = [] } = usePlanProgress(), by = new Map(progress.map((g) => [g.plan_id, g]));
  const rows = plans.filter((p) => (tab === "open" ? p.status === "OPEN" : p.status === "CLOSED"));
  const next = (p: Plan) => nextStep(planSteps(p, by.get(p.id))), open = (id: string) => nav(`/plans/${id}`, { state: { ids: rows.map((x) => x.id) } });
  const { data: pos = [] } = useCustomerPos(), forPos = (p: Plan) => { const list = [...new Set(linkedPos(pos, p.id).map((r) => r.po.po_number))]; return list.length ? <span className="block text-xs text-muted-foreground">For {list.join(", ")}</span> : null; };
  const closedAt = (p: Plan, built?: number) => (p.closed_quantity != null ? `${num(p.closed_quantity)} made, ${num(p.quantity)} planned` : `${num(built)} built`);
  useAsked("new", () => setForm(true), canPlan);
  return (
    <DashboardLayout>
      <PageHeader title="Production Plans" actions={<>{rows.length > 0 && <ExcelButton name="Production plans" header={["Plan", "Part code", "Product", "Quantity", "Production", "Parts in by", "IQC by", "Container", "Customer POs", "Dispatched", "From ready stock", "Still to build", "Note", "Status"]} rows={() => rows.map((p) => { const g = by.get(p.id); return [p.plan_number, p.parts?.part_code, p.parts?.name, Number(p.quantity), whenOf(p), dmy(partsBy(p)), dmy(iqcBy(p)), p.with_container ? p.container_number ?? "yes" : "", [...new Set(linkedPos(pos, p.id).map((r) => r.po.po_number))].join(", "), g?.sent, g?.from_ready, g?.to_build, p.notes, p.status === "OPEN" ? "Open" : "Closed"]; })} />}{canPlan && <Button onClick={() => setForm(true)}><Plus className="h-4 w-4" /> New plan</Button>}</>} />
      <TabBar tabs={[{ id: "open", label: "Open", count: plans.filter((p) => p.status === "OPEN").length }, { id: "closed", label: "Closed" }]} value={tab} onChange={setTab} />
      <div className="pt-4">
        <ul className="space-y-3 xl:hidden">
          {!rows.length && <li className="py-10 text-center text-sm text-muted-foreground">{isLoading ? <Loading className="justify-center" /> : "No plan here yet."}</li>}
          {rows.map((p) => { const n = p.status === "OPEN" ? next(p) : undefined; return (
            <li key={p.id}><Card><CardContent className="space-y-3 p-4">
              <Link to={`/plans/${p.id}`} state={{ ids: rows.map((x) => x.id) }} className="block"><span className="font-mono text-base font-semibold">{p.plan_number}</span><span className="block font-medium">{planWork(p)}</span><span className="block text-sm text-muted-foreground">{boxText(p)}</span>{forPos(p)}{p.status === "CLOSED" && <span className="block text-sm">{closedAt(p, by.get(p.id)?.passed)}</span>}</Link>
              <p className="text-sm">Parts in by <b className="whitespace-nowrap">{dmy(partsBy(p))}</b>, IQC by <b className="whitespace-nowrap">{dmy(iqcBy(p))}</b></p>
              {p.status === "OPEN" && <PartsBar g={by.get(p.id)} bare={noPartsList(p)} />}
              <div className="flex flex-wrap gap-2">{n?.to && <Button size="sm" onClick={() => nav(n.to!)}>{n.short} <ArrowRight className="h-4 w-4" /></Button>}<Button size="sm" variant="outline" onClick={() => open(p.id)}>All steps</Button></div>
            </CardContent></Card></li>); })}
        </ul>
        <Card className="hidden xl:block"><CardContent className="p-0"><Table>
          <TableHeader><TableRow><TableHead>Plan</TableHead><TableHead>Container</TableHead><TableHead>Production date</TableHead><TableHead>Parts in by</TableHead><TableHead>IQC by</TableHead><TableHead>Parts for this plan</TableHead><TableHead>Next step</TableHead></TableRow></TableHeader>
          <TableBody>
            {isLoading ? <TableSkeleton columns={7} /> : !rows.length && <Empty cols={7}>{tab === "open" ? "No open plan. Add one with New plan." : "No closed plan yet."}</Empty>}
            {rows.map((p) => { const n = p.status === "OPEN" ? next(p) : undefined; return (
              <TableRow key={p.id} data-plan={p.plan_number} data-row={p.id} className="cursor-pointer" onClick={() => open(p.id)}>
                <TableCell><Link to={`/plans/${p.id}`} state={{ ids: rows.map((x) => x.id) }} className="whitespace-nowrap font-mono font-semibold hover:underline" onClick={(e) => e.stopPropagation()}>{p.plan_number}</Link><div className="whitespace-nowrap text-sm">{p.parts?.name?.trim()}</div><div className="whitespace-nowrap text-xs text-muted-foreground">{num(p.quantity)} pcs</div>{forPos(p)}</TableCell>
                <TableCell className="text-sm">{boxText(p)}{p.container_number && <span className="block font-mono text-xs text-muted-foreground">{p.container_number}</span>}</TableCell>
                <TableCell className="whitespace-nowrap text-sm">{whenOf(p)}{p.day_known === false && <span className="block text-xs text-muted-foreground">No date yet</span>}</TableCell><TableCell className="whitespace-nowrap text-sm">{dmy(partsBy(p))}</TableCell><TableCell className="whitespace-nowrap text-sm">{dmy(iqcBy(p))}</TableCell>
                <TableCell>{p.status === "OPEN" ? <PartsBar g={by.get(p.id)} bare={noPartsList(p)} /> : <span className="text-sm">{closedAt(p, by.get(p.id)?.passed)}</span>}</TableCell>
                <TableCell onClick={(e) => e.stopPropagation()}>{n?.to ? <Button size="sm" variant="outline" className="whitespace-nowrap" onClick={() => nav(n.to!)}>{n.short} <ArrowRight className="h-4 w-4" /></Button> : n ? <Button size="sm" variant="outline" onClick={() => open(p.id)}>{n.short}</Button> : <span className="text-sm text-muted-foreground">Nothing now</span>}</TableCell>
              </TableRow>); })}
          </TableBody>
        </Table></CardContent></Card>
      </div>
      {form && <PlanForm onClose={() => setForm(false)} />}
    </DashboardLayout>
  );
}

/** A page of its own for every plan: what was opened or typed for one plan never stays on the next one. */
export function ProductionPlanPage() { const { id = "" } = useParams(); return <PlanPage key={id} id={id} />; }

function PlanPage({ id }: { id: string }) {
  const nav = useNavigate(), canPlan = useCanPlan(), save = useSavePlan();
  const { data: plans = [], isLoading } = usePlans(), { data: progress = [] } = usePlanProgress();
  const [form, setForm] = useState<"edit" | "copy" | null>(null), [date, setDate] = useState(today()), [closing, setClosing] = useState(false), reopen = useReopenPlan(), canSell = useCanPlanSales();
  const p = plans.find((x) => x.id === id), g = progress.find((x) => x.plan_id === id);
  const { ids, go } = useListNav((x) => `/plans/${x}`, plans.filter((x) => x.status === (p?.status ?? "OPEN")).map((x) => x.id), id);
  if (!p) return <DashboardLayout><PageHeader title="Production Plans" /><Panel><p className="p-10 text-center text-sm">{isLoading ? <Loading className="justify-center" /> : <>This plan is not here. <Link className="underline" to="/plans">Open all plans</Link></>}</p></Panel></DashboardLayout>;
  const open = p.status === "OPEN", list = planSteps(p, g), next = nextStep(list);
  const change = async (v: Partial<Plan>, done: string) => { try { await save.mutateAsync({ id: p.id, ...v }); toast.success(done); } catch { /* the message is already shown */ } };
  return (
    <DashboardLayout>
      <PageHeader title={planWork(p)} breadcrumb={[{ label: "Production Plans", to: "/plans" }, { label: p.plan_number }]} actions={<><RecordNav ids={ids} current={id} onGo={go} noun="plan" />{canPlan && <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => setForm("copy")}><Repeat className="h-4 w-4" /> Repeat</Button>{open && <Button variant="outline" onClick={() => setForm("edit")}><Pencil className="h-4 w-4" /> Edit</Button>}</div>}</>} />
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-md border bg-border lg:grid-cols-4">
          {[[p.with_container ? "Container" : "Material", p.with_container ? boxText(p) : "Stock and POs", p.with_container ? p.container_number || "No number yet" : "No container"], ["Production", whenOf(p), p.day_known !== false ? (p.with_container ? "Container arrival" : "Start date") : open && canPlan ? <button type="button" className="font-medium text-primary underline underline-offset-2" onClick={() => setForm("edit")}>Enter the date</button> : "No date yet"], ["Parts in by", dmy(partsBy(p)), `${p.parts_days} days before${p.day_known === false ? ` ${dmy(p.needed_on)}` : ""}`], ["IQC finished by", dmy(iqcBy(p)), `${p.iqc_days} days before${p.day_known === false ? ` ${dmy(p.needed_on)}` : ""}`]].map(([l, v, n]) => (
            <div key={String(l)} className="bg-card px-4 py-3"><div className="text-xs text-muted-foreground">{l}</div><div className="text-lg font-semibold tabular-nums">{v}</div><div className="text-xs text-muted-foreground">{n}</div></div>
          ))}
        </div>
        {p.notes && <p className="text-sm text-muted-foreground">{p.notes}</p>}
        {open && canPlan && p.with_container && !p.received_on && !p.import_container_id && (
          <Panel><form className="flex flex-wrap items-end gap-3 p-4" onSubmit={(e) => { e.preventDefault(); change({ received_on: date }, "Container marked as received"); }}><p className="min-w-[14rem] flex-1 text-sm">Has this container arrived? China parts that are missing from it show as short from then on.</p><Field label="Received on" type="date" className="w-44" max={today()} value={date} onChange={(e) => setDate(e.target.value)} /><Button className="h-10" disabled={!date || save.isPending}>Mark as received</Button></form></Panel>
        )}
        <PlanPos plan={p} canLink={canPlan || canSell} />
        {open && <Panel title="Steps for this plan" note="Each step opens the page where it is done."><ol>
          {!list.length && <li className="px-4 py-8 text-center text-sm text-muted-foreground">Working out the steps…</li>}
          {list.map((s, i) => (
            <li key={s.key} data-step={s.key} className={cn("flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3", i > 0 && "border-t")}>
              <span className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-sm", s.state === "done" ? "border-primary bg-primary text-primary-foreground" : s.state === "now" ? "border-primary font-semibold text-primary" : "text-muted-foreground")}>{s.state === "done" ? <Check className="h-4 w-4" aria-label="Done" /> : i + 1}</span>
              <div className="min-w-[12rem] flex-1"><div className={cn("text-sm font-medium", s.state === "later" && "text-muted-foreground")}>{s.title}</div><div className={cn("text-sm", s.state !== "now" && "text-muted-foreground")}>{s.text}</div></div>
              <div className="hidden w-72 text-right text-xs text-muted-foreground md:block">{s.where}</div>
              {s.to ? <Button size="sm" variant={s === next ? "default" : "outline"} className="w-24" onClick={() => nav(s.to!)} aria-label={`Open ${s.where}`}>Open</Button> : <span className="w-24" />}
            </li>
          ))}
        </ol></Panel>}
        {canPlan && <div className="flex flex-wrap items-center gap-3">
          {open ? <Button variant="outline" onClick={() => setClosing(true)}>Close this plan</Button>
            : <><p className="text-sm text-muted-foreground">Closed{p.closed_at ? ` on ${dmy(p.closed_at)}` : ""}{p.closed_quantity != null ? ` at ${num(p.closed_quantity)}, planned ${num(p.quantity)}` : ""}.</p><Button variant="outline" disabled={reopen.isPending} onClick={() => reopen.mutate(p.id, { onSuccess: () => { toast.success("Plan opened again"); } })}>Open it again</Button></>}
        </div>}
      </div>
      {closing && <ClosePlan plan={p} made={Number(g?.passed ?? 0)} onClose={() => setClosing(false)} />}
      {form && <PlanForm plan={form === "edit" ? p : undefined} copy={form === "copy" ? p : undefined} onClose={() => setForm(null)} />}
    </DashboardLayout>
  );
}

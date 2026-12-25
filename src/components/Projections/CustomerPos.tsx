import { useHanded } from "@/lib/intake/hand";
import { find } from "@/lib/find";
import { CloseNote } from "@/components/ui/close-note";
import { Fragment, useState } from "react";
import { ChevronDown, FileText, FileUp, Plus, Truck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { SignedStorageLink } from "@/components/ui/signed-storage-link";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Empty, Field, Option, PartText, Pick, SearchPick } from "@/components/Plans/fields";
import { useAuth } from "@/contexts/AuthContext";
import { CUSTOMER_PO_BUCKET, CustomerPo, useCustomerPos, useCustomerPoStatus } from "@/hooks/useCustomerPos";
import { dmy, num, plural, usePlans } from "@/hooks/usePlans";
import { PlanForm } from "@/components/Plans/PlanForm";
import { PoPlans } from "@/components/Plans/PlanPos";
import { useAsked } from "@/hooks/useAsked";
import { showRow } from "@/lib/showRow";
import { DOC_ACCEPT } from "@/lib/uploads";
import { goodFiles } from "@/components/Paper/Paper";
import { CustomerPoStack } from "@/components/Projections/CustomerPoStack";
import { cn } from "@/lib/utils";
import { useCanDispatch } from "@/components/Dispatch/Dispatches";
import { DispatchForm } from "@/components/Dispatch/DispatchForm";
import type { PoProgress } from "@/hooks/useCustomerPos";
import { CustomerPoForm } from "@/components/Projections/CustomerPoForm";
import { Loading } from "@/components/ui/meter";

export const useCanPlanSales = () => { const { canAccessModule } = useAuth() as any; return canAccessModule("planning") || canAccessModule("sales"); };
/** How much of a product went out, what is left, and what is ready for it. */
function Sent({ g }: { g?: PoProgress }) {
  if (!g) return null;
  const sent = Number(g.sent), left = Number(g.left_to_send), ready = Number(g.ready), of = Math.max(Number(g.ordered), sent, 1);
  return (
    <div data-sent className="w-full space-y-1">
      <div aria-hidden className="flex h-1.5 overflow-hidden rounded-full bg-muted"><i className="block h-full bg-primary" style={{ width: `${(Math.min(sent, of) / of) * 100}%` }} /><i className="block h-full bg-primary/40" style={{ width: `${(ready / of) * 100}%` }} /></div>
      <p className="text-xs text-muted-foreground"><b className="font-medium text-foreground">{num(sent)} dispatched</b>, {left ? `${num(left)} left` : "nothing left"}{ready > 0 && `, ${num(ready)} of them ready`}{Number(g.to_plan) > 0 && `, ${num(g.to_plan)} not planned`}</p>
    </div>
  );
}
/** The log of confirmed customer POs. */
export function CustomerPos() {
  const { data: pos = [], isLoading, error } = useCustomerPos(), status = useCustomerPoStatus(), canEdit = useCanPlanSales(), { data: plans = [] } = usePlans(), { canAccessModule } = useAuth() as any, canPlan = canAccessModule("planning") || canAccessModule("purchase");
  const [plan, setPlan] = useState<{ part: string; qty: number; po: { id: string; number: string; due: string } } | null>(null);
  const [customer, setCustomer] = useState(""), [show, setShow] = useState("OPEN"), [q, setQ] = useState(""), [open, setOpen] = useState(""), [form, setForm] = useState<CustomerPo | "new" | null>(null), [sure, setSure] = useState(""), [file, setFile] = useState<File | undefined>();
  const [many, setMany] = useState<File[]>([]), upload = (list?: Iterable<File> | null) => { const f = goodFiles(list); if (f.length > 1) setMany(f); else if (f.length) { setFile(f[0]); setForm("new"); } };
  const closeForm = () => { setForm(null); setFile(undefined); };
  useAsked("open", (id) => { setShow("all"); setOpen(id); showRow(id); }, !isLoading);
  useAsked("new", () => setForm("new"), canEdit); useHanded("customer-po", upload, canEdit);
  const customers = [...new Map(pos.map((p) => [p.customer_id, p.customers?.name ?? ""])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const { rows, close } = find(pos.filter((p) => (!customer || p.customer_id === customer) && (show === "all" || p.status === show)), q, (p) => `${p.po_number} ${p.customers?.name} ${p.lines.map((l) => `${l.parts?.part_code} ${l.parts?.name}`).join(" ")}`);
  const [send, setSend] = useState<CustomerPo | null>(null), canSend = useCanDispatch(), sum = (p: CustomerPo, k: "sent" | "left_to_send") => Object.values(p.progress ?? {}).reduce((n, g) => n + Number(g[k]), 0);
  const total = (p: CustomerPo) => p.lines.reduce((n, l) => n + Number(l.quantity), 0), due = (p: CustomerPo) => p.lines.map((l) => l.due_on).sort()[0];
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 items-end gap-3 lg:grid-cols-[repeat(3,minmax(0,1fr))_auto]">
        <SearchPick label="Customer" value={customer} onChange={setCustomer} options={[["", "All customers"], ...(customers as Option[])]} />
        <Pick label="Show" value={show} onChange={setShow} options={[["OPEN", "Confirmed"], ["CLOSED", "Closed"], ["CANCELLED", "Cancelled"], ["all", "All"]]} />
        <Field className="col-span-2 lg:col-span-1" label="Search" placeholder="PO number, customer or product" value={q} onChange={(e) => setQ(e.target.value)} />
        {canEdit && <div className="col-span-2 flex gap-2 lg:col-span-1">
          <Button asChild className="h-10 flex-1 cursor-pointer whitespace-nowrap"><label><FileUp className="h-4 w-4" /> Upload POs<input type="file" multiple className="sr-only" accept={DOC_ACCEPT} aria-label="Upload PO" onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; upload(f); }} /></label></Button>
          <Button variant="outline" className="h-10 flex-1 whitespace-nowrap" onClick={() => setForm("new")}><Plus className="h-4 w-4" /> Log a PO</Button>
        </div>}
      </div>
      <p className="text-sm text-muted-foreground">{plural(rows.length, "PO")}, {num(rows.reduce((n, p) => n + total(p), 0))} pcs</p>
      <CloseNote show={close} q={q} />
      <Card><CardContent className="p-0"><Table>
        <TableHeader><TableRow><TableHead className="w-8 pr-0" /><TableHead>PO</TableHead><TableHead className="hidden sm:table-cell">Customer</TableHead><TableHead className="hidden sm:table-cell">First delivery</TableHead><TableHead className="hidden text-right sm:table-cell">Quantity</TableHead><TableHead className="text-right">To dispatch</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
        <TableBody>
          {!rows.length && <Empty cols={7}>{error ? (error as any).message : isLoading ? <Loading className="justify-center" /> : pos.length ? "No PO matches." : "No customer PO is logged yet. Upload one or many, or drop the files here."}</Empty>}
          {rows.map((p) => { const on = open === p.id; return (
            <Fragment key={p.id}>
              <TableRow className="cursor-pointer" data-cpo={p.po_number} data-row={p.id} onClick={() => setOpen(on ? "" : p.id)}>
                <TableCell className="pr-0"><button type="button" aria-expanded={on} aria-label={`Products of ${p.po_number}`} className="block"><ChevronDown className={cn("h-4 w-4 transition-transform", on && "rotate-180")} /></button></TableCell>
                <TableCell><span className="font-mono font-medium">{p.po_number}</span><span className="block text-xs text-muted-foreground">{dmy(p.po_date)}</span><span className="block text-sm sm:hidden">{p.customers?.name}</span></TableCell>
                <TableCell className="hidden text-sm sm:table-cell">{p.customers?.name}</TableCell><TableCell className="hidden whitespace-nowrap text-sm sm:table-cell">{dmy(due(p))}</TableCell><TableCell className="hidden text-right tabular-nums sm:table-cell">{num(total(p))}</TableCell><TableCell data-left className="text-right tabular-nums">{p.status === "OPEN" && <>{sum(p, "left_to_send") ? <span className="font-medium">{num(sum(p, "left_to_send"))}</span> : <span className="text-success">Done</span>}<span className="block text-xs text-muted-foreground">{sum(p, "sent") > 0 ? `${num(sum(p, "sent"))} sent` : <span className="sm:hidden">of {num(total(p))}</span>}</span></>}</TableCell>
                <TableCell>{p.status === "OPEN" ? <Badge>Confirmed</Badge> : <Badge variant="outline">{p.status === "CLOSED" ? "Closed" : "Cancelled"}</Badge>}</TableCell>
              </TableRow>
              {on && <TableRow className="hover:bg-transparent"><TableCell colSpan={7} className="p-0"><div className="space-y-3 bg-muted/30 p-3 sm:p-4">
                <ul className="divide-y rounded-md border bg-card">{p.lines.slice().sort((a, b) => a.due_on.localeCompare(b.due_on)).map((l, i, all) => <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm"><span><PartText code={l.parts?.part_code} name={l.parts?.name} /></span><span className="tabular-nums"><b>{num(l.quantity)}</b> by {dmy(l.due_on)}</span>{all.findIndex((x) => x.part_id === l.part_id) === i && <Sent g={p.progress?.[l.part_id]} />}{all.findIndex((x) => x.part_id === l.part_id) === i && <PoPlans po={p} part={l.part_id} plans={plans} canLink={canEdit} canPlan={canPlan} onPlan={(qty) => setPlan({ part: l.part_id, qty, po: { id: p.id, number: p.po_number, due: l.due_on } })} />}</li>)}</ul>
                {p.notes && <p className="text-sm text-muted-foreground">{p.notes}</p>}
                {canEdit && <div className="flex flex-wrap gap-2">{p.file_path && <SignedStorageLink bucket={CUSTOMER_PO_BUCKET} path={p.file_path} size="sm" variant="outline"><FileText className="h-4 w-4" /> View PO</SignedStorageLink>}{p.status === "OPEN" ? <>{canSend && sum(p, "left_to_send") > 0 && <Button size="sm" onClick={() => setSend(p)}><Truck className="h-4 w-4" /> Enter a dispatch</Button>}<Button size="sm" variant="outline" onClick={() => setForm(p)}>Change</Button><Button size="sm" variant="outline" disabled={status.isPending} onClick={() => status.mutate({ id: p.id, status: "CLOSED" })}>Close PO</Button><Button size="sm" variant="outline" disabled={status.isPending} onClick={() => { if (sure !== p.id) return setSure(p.id); status.mutate({ id: p.id, status: "CANCELLED" }); setSure(""); }}>{sure === p.id ? "Click again to cancel this PO" : "Cancel PO"}</Button></> : <Button size="sm" variant="outline" disabled={status.isPending} onClick={() => status.mutate({ id: p.id, status: "OPEN" })}>{p.status === "CLOSED" ? "Open it again" : "Bring back"}</Button>}</div>}
              </div></TableCell></TableRow>}
            </Fragment>); })}
        </TableBody>
      </Table></CardContent></Card>
      {many.length > 0 && <CustomerPoStack files={many} onClose={() => setMany([])} />}
      {form && <CustomerPoForm po={form === "new" ? undefined : form} file={file} onClose={closeForm} />}
      {send && <DispatchForm po={send} onClose={() => setSend(null)} />}
      {plan && <PlanForm preset={plan} onClose={() => setPlan(null)} />}
    </div>
  );
}

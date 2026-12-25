import { find } from "@/lib/find";
import { CloseNote } from "@/components/ui/close-note";
import { Fragment, useState } from "react";
import { toast } from "sonner";
import { ChevronDown, FileText, FileUp, Plus } from "lucide-react";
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
import { DOC_ACCEPT, docFileProblem } from "@/lib/uploads";
import { cn } from "@/lib/utils";
import { CustomerPoForm } from "@/components/Projections/CustomerPoForm";
import { Loading } from "@/components/ui/meter";

export const useCanPlanSales = () => { const { canAccessModule } = useAuth() as any; return canAccessModule("planning") || canAccessModule("sales"); };
/** The log of confirmed customer POs. */
export function CustomerPos() {
  const { data: pos = [], isLoading, error } = useCustomerPos(), status = useCustomerPoStatus(), canEdit = useCanPlanSales(), { data: plans = [] } = usePlans(), { canAccessModule } = useAuth() as any, canPlan = canAccessModule("planning") || canAccessModule("purchase");
  const [plan, setPlan] = useState<{ part: string; qty: number; po: { id: string; number: string; due: string } } | null>(null);
  const [customer, setCustomer] = useState(""), [show, setShow] = useState("OPEN"), [q, setQ] = useState(""), [open, setOpen] = useState(""), [form, setForm] = useState<CustomerPo | "new" | null>(null), [sure, setSure] = useState(""), [file, setFile] = useState<File | undefined>(), [over, setOver] = useState(false);
  const upload = (f?: File | null) => { if (!f) return; const problem = docFileProblem(f); if (problem) { toast.error(problem); return; } setFile(f); setForm("new"); };
  const closeForm = () => { setForm(null); setFile(undefined); };
  useAsked("open", (id) => { setShow("all"); setOpen(id); showRow(id); }, !isLoading);
  useAsked("new", () => setForm("new"), canEdit);
  const customers = [...new Map(pos.map((p) => [p.customer_id, p.customers?.name ?? ""])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const { rows, close } = find(pos.filter((p) => (!customer || p.customer_id === customer) && (show === "all" || p.status === show)), q, (p) => `${p.po_number} ${p.customers?.name} ${p.lines.map((l) => `${l.parts?.part_code} ${l.parts?.name}`).join(" ")}`);
  const total = (p: CustomerPo) => p.lines.reduce((n, l) => n + Number(l.quantity), 0), due = (p: CustomerPo) => p.lines.map((l) => l.due_on).sort()[0];
  return (
    <div className={cn("space-y-4 rounded-lg", over && "outline-dashed outline-2 outline-offset-8 outline-primary")}
         {...(canEdit ? { onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setOver(true); } }, onDragLeave: (e: React.DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); }, onDrop: (e: React.DragEvent) => { e.preventDefault(); setOver(false); if (!form) upload(e.dataTransfer.files[0]); } } : {})}>
      <div className="grid grid-cols-2 items-end gap-3 lg:grid-cols-[repeat(3,minmax(0,1fr))_auto]">
        <SearchPick label="Customer" value={customer} onChange={setCustomer} options={[["", "All customers"], ...(customers as Option[])]} />
        <Pick label="Show" value={show} onChange={setShow} options={[["OPEN", "Confirmed"], ["CLOSED", "Closed"], ["CANCELLED", "Cancelled"], ["all", "All"]]} />
        <Field className="col-span-2 lg:col-span-1" label="Search" placeholder="PO number, customer or product" value={q} onChange={(e) => setQ(e.target.value)} />
        {canEdit && <div className="col-span-2 flex gap-2 lg:col-span-1">
          <Button asChild className="h-10 flex-1 cursor-pointer whitespace-nowrap"><label><FileUp className="h-4 w-4" /> Upload PO<input type="file" className="sr-only" accept={DOC_ACCEPT} aria-label="Upload PO" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; upload(f); }} /></label></Button>
          <Button variant="outline" className="h-10 flex-1 whitespace-nowrap" onClick={() => setForm("new")}><Plus className="h-4 w-4" /> Log a PO</Button>
        </div>}
      </div>
      <p className="text-sm text-muted-foreground">{plural(rows.length, "PO")}, {num(rows.reduce((n, p) => n + total(p), 0))} pcs</p>
      <CloseNote show={close} q={q} />
      <Card><CardContent className="p-0"><Table>
        <TableHeader><TableRow><TableHead className="w-8 pr-0" /><TableHead>PO</TableHead><TableHead className="hidden sm:table-cell">Customer</TableHead><TableHead className="hidden sm:table-cell">First delivery</TableHead><TableHead className="text-right">Quantity</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
        <TableBody>
          {!rows.length && <Empty cols={6}>{error ? (error as any).message : isLoading ? <Loading className="justify-center" /> : pos.length ? "No PO matches." : "No customer PO is logged yet. Upload one, or drop the file here."}</Empty>}
          {rows.map((p) => { const on = open === p.id; return (
            <Fragment key={p.id}>
              <TableRow className="cursor-pointer" data-cpo={p.po_number} data-row={p.id} onClick={() => setOpen(on ? "" : p.id)}>
                <TableCell className="pr-0"><button type="button" aria-expanded={on} aria-label={`Products of ${p.po_number}`} className="block"><ChevronDown className={cn("h-4 w-4 transition-transform", on && "rotate-180")} /></button></TableCell>
                <TableCell><span className="font-mono font-medium">{p.po_number}</span><span className="block text-xs text-muted-foreground">{dmy(p.po_date)}</span><span className="block text-sm sm:hidden">{p.customers?.name}</span></TableCell>
                <TableCell className="hidden text-sm sm:table-cell">{p.customers?.name}</TableCell><TableCell className="hidden whitespace-nowrap text-sm sm:table-cell">{dmy(due(p))}</TableCell><TableCell className="text-right tabular-nums">{num(total(p))}</TableCell>
                <TableCell>{p.status === "OPEN" ? <Badge>Confirmed</Badge> : <Badge variant="outline">{p.status === "CLOSED" ? "Closed" : "Cancelled"}</Badge>}</TableCell>
              </TableRow>
              {on && <TableRow className="hover:bg-transparent"><TableCell colSpan={6} className="p-0"><div className="space-y-3 bg-muted/30 p-3 sm:p-4">
                <ul className="divide-y rounded-md border bg-card">{p.lines.slice().sort((a, b) => a.due_on.localeCompare(b.due_on)).map((l, i, all) => <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm"><span><PartText code={l.parts?.part_code} name={l.parts?.name} /></span><span className="tabular-nums"><b>{num(l.quantity)}</b> by {dmy(l.due_on)}</span>{all.findIndex((x) => x.part_id === l.part_id) === i && <PoPlans po={p} part={l.part_id} plans={plans} canLink={canEdit} canPlan={canPlan} onPlan={(qty) => setPlan({ part: l.part_id, qty, po: { id: p.id, number: p.po_number, due: l.due_on } })} />}</li>)}</ul>
                {p.notes && <p className="text-sm text-muted-foreground">{p.notes}</p>}
                {canEdit && <div className="flex flex-wrap gap-2">{p.file_path && <SignedStorageLink bucket={CUSTOMER_PO_BUCKET} path={p.file_path} size="sm" variant="outline"><FileText className="h-4 w-4" /> View PO</SignedStorageLink>}{p.status === "OPEN" ? <><Button size="sm" onClick={() => setForm(p)}>Change</Button><Button size="sm" variant="outline" disabled={status.isPending} onClick={() => status.mutate({ id: p.id, status: "CLOSED" })}>Close PO</Button><Button size="sm" variant="outline" disabled={status.isPending} onClick={() => { if (sure !== p.id) return setSure(p.id); status.mutate({ id: p.id, status: "CANCELLED" }); setSure(""); }}>{sure === p.id ? "Click again to cancel this PO" : "Cancel PO"}</Button></> : <Button size="sm" variant="outline" disabled={status.isPending} onClick={() => status.mutate({ id: p.id, status: "OPEN" })}>{p.status === "CLOSED" ? "Open it again" : "Bring back"}</Button>}</div>}
              </div></TableCell></TableRow>}
            </Fragment>); })}
        </TableBody>
      </Table></CardContent></Card>
      {form && <CustomerPoForm po={form === "new" ? undefined : form} file={file} onClose={closeForm} />}
      {plan && <PlanForm preset={plan} onClose={() => setPlan(null)} />}
    </div>
  );
}

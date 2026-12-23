import { Fragment, useState } from "react";
import { ChevronDown, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Empty, Field, Option, PartText, Pick, SearchPick } from "@/components/Plans/fields";
import { useAuth } from "@/contexts/AuthContext";
import { CustomerPo, useCustomerPos, useCustomerPoStatus, useSaveCustomerPo } from "@/hooks/useCustomerPos";
import { useCustomers } from "@/hooks/useCustomers";
import { dmy, num, plural, today } from "@/hooks/usePlans";
import { useFinishedGoodParts } from "@/hooks/useProducts";
import { useAsked } from "@/hooks/useAsked";
import { showRow } from "@/lib/showRow";
import { cn } from "@/lib/utils";
import { Loading } from "@/components/ui/meter";

export const useCanPlanSales = () => { const { canAccessModule } = useAuth() as any; return canAccessModule("planning") || canAccessModule("sales"); };
interface Preset { customer_id?: string; part_id?: string; quantity?: number; due_on?: string }
interface Row { key: number; part_id: string; quantity: string; due_on: string }

/** Log a confirmed PO, or change one that is logged. */
export function CustomerPoForm({ po, preset, onClose }: { po?: CustomerPo; preset?: Preset; onClose: () => void }) {
  const save = useSaveCustomerPo(), { data: customers = [] } = useCustomers(), { data: products = [] } = useFinishedGoodParts();
  const [f, set] = useState({ customer: po?.customer_id ?? preset?.customer_id ?? "", number: po?.po_number ?? "", date: po?.po_date ?? today(), notes: po?.notes ?? "" });
  const [rows, setRows] = useState<Row[]>(() => (po ? po.lines.map((l, i) => ({ key: i, part_id: l.part_id, quantity: String(l.quantity), due_on: l.due_on })) : [{ key: 0, part_id: preset?.part_id ?? "", quantity: preset?.quantity ? String(preset.quantity) : "", due_on: preset?.due_on ?? "" }]));
  const edit = (key: number, v: Partial<Row>) => setRows((r) => r.map((x) => (x.key === key ? { ...x, ...v } : x)));
  const filled = rows.filter((r) => r.part_id || r.quantity), ok = !!f.customer && !!f.number.trim() && !!f.date && filled.length > 0 && filled.every((r) => r.part_id && +r.quantity > 0 && r.due_on);
  const submit = () => save.mutate({ id: po?.id, customer_id: f.customer, po_number: f.number, po_date: f.date, notes: f.notes, lines: filled.map((r) => ({ part_id: r.part_id, quantity: +r.quantity, due_on: r.due_on })) }, { onSuccess: onClose });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent className="max-h-[94vh] max-w-3xl overflow-y-auto">
      <DialogHeader><DialogTitle>{po ? `Change PO ${po.po_number}` : "Log a customer PO"}</DialogTitle><DialogDescription>A confirmed order. It is shown next to the projection for the same product and month.</DialogDescription></DialogHeader>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (ok && !save.isPending) submit(); }}>
        <div className="grid gap-3 sm:grid-cols-3">
          <SearchPick label="Customer" value={f.customer} onChange={(customer) => set({ ...f, customer })} options={(customers as any[]).map((c): Option => [c.id, c.name])} placeholder="Choose customer" />
          <Field label="PO number" value={f.number} onChange={(e) => set({ ...f, number: e.target.value })} />
          <Field label="PO date" type="date" max={today()} value={f.date} onChange={(e) => set({ ...f, date: e.target.value })} />
        </div>
        <div className="space-y-2">
          {rows.map((r) => (
            <div key={r.key} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 rounded-md border p-2 sm:grid-cols-[minmax(0,1fr)_7rem_10rem_2.5rem] sm:items-end sm:border-0 sm:p-0">
              <SearchPick className="col-span-2 sm:col-span-1" label="Product" value={r.part_id} onChange={(part_id) => edit(r.key, { part_id })} options={(products as any[]).map((p): Option => [p.id, `${p.part_code} ${p.name.trim()}`])} placeholder="Choose a product" />
              <Field label="Quantity" type="number" min={1} value={r.quantity} onChange={(e) => edit(r.key, { quantity: e.target.value })} />
              <Field label="Deliver by" type="date" value={r.due_on} onChange={(e) => edit(r.key, { due_on: e.target.value })} />
              <Button type="button" variant="ghost" size="icon" className="col-start-2 justify-self-end sm:col-start-auto" aria-label="Remove this product" disabled={rows.length === 1} onClick={() => setRows(rows.filter((x) => x.key !== r.key))}><Trash2 className="h-4 w-4" /></Button>
            </div>
          ))}
          <Button type="button" size="sm" variant="outline" onClick={() => setRows([...rows, { key: Date.now(), part_id: "", quantity: "", due_on: rows[rows.length - 1]?.due_on ?? "" }])}><Plus className="h-4 w-4" /> Add product</Button>
        </div>
        <Field label="Note" value={f.notes} onChange={(e) => set({ ...f, notes: e.target.value })} />
        <DialogFooter className="gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={!ok || save.isPending}>{save.isPending ? "Saving…" : "Save PO"}</Button></DialogFooter>
      </form>
    </DialogContent></Dialog>
  );
}

/** The log of confirmed customer POs. */
export function CustomerPos() {
  const { data: pos = [], isLoading, error } = useCustomerPos(), status = useCustomerPoStatus(), canEdit = useCanPlanSales();
  const [customer, setCustomer] = useState(""), [show, setShow] = useState("OPEN"), [q, setQ] = useState(""), [open, setOpen] = useState(""), [form, setForm] = useState<CustomerPo | "new" | null>(null), [sure, setSure] = useState("");
  useAsked("open", (id) => { setShow("all"); setOpen(id); showRow(id); }, !isLoading);
  useAsked("new", () => setForm("new"), canEdit);
  const t = q.trim().toLowerCase(), customers = [...new Map(pos.map((p) => [p.customer_id, p.customers?.name ?? ""])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const rows = pos.filter((p) => (!customer || p.customer_id === customer) && (show === "all" || p.status === show) && (!t || `${p.po_number} ${p.customers?.name} ${p.lines.map((l) => `${l.parts?.part_code} ${l.parts?.name}`).join(" ")}`.toLowerCase().includes(t)));
  const total = (p: CustomerPo) => p.lines.reduce((n, l) => n + Number(l.quantity), 0), due = (p: CustomerPo) => p.lines.map((l) => l.due_on).sort()[0];
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 items-end gap-3 lg:grid-cols-[repeat(3,minmax(0,1fr))_auto]">
        <SearchPick label="Customer" value={customer} onChange={setCustomer} options={[["", "All customers"], ...(customers as Option[])]} />
        <Pick label="Show" value={show} onChange={setShow} options={[["OPEN", "Confirmed"], ["CANCELLED", "Cancelled"], ["all", "All"]]} />
        <Field className="col-span-2 lg:col-span-1" label="Search" placeholder="PO number, customer or product" value={q} onChange={(e) => setQ(e.target.value)} />
        {canEdit && <Button className="col-span-2 h-10 lg:col-span-1" onClick={() => setForm("new")}><Plus className="h-4 w-4" /> Log a PO</Button>}
      </div>
      <p className="text-sm text-muted-foreground">{plural(rows.length, "PO")}, {num(rows.reduce((n, p) => n + total(p), 0))} pcs</p>
      <Card><CardContent className="p-0"><Table>
        <TableHeader><TableRow><TableHead className="w-8 pr-0" /><TableHead>PO</TableHead><TableHead className="hidden sm:table-cell">Customer</TableHead><TableHead className="hidden sm:table-cell">First delivery</TableHead><TableHead className="text-right">Quantity</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
        <TableBody>
          {!rows.length && <Empty cols={6}>{error ? (error as any).message : isLoading ? <Loading className="justify-center" /> : pos.length ? "No PO matches." : "No customer PO is logged yet."}</Empty>}
          {rows.map((p) => { const on = open === p.id; return (
            <Fragment key={p.id}>
              <TableRow className="cursor-pointer" data-cpo={p.po_number} data-row={p.id} onClick={() => setOpen(on ? "" : p.id)}>
                <TableCell className="pr-0"><button type="button" aria-expanded={on} aria-label={`Products of ${p.po_number}`} className="block"><ChevronDown className={cn("h-4 w-4 transition-transform", on && "rotate-180")} /></button></TableCell>
                <TableCell><span className="font-mono font-medium">{p.po_number}</span><span className="block text-xs text-muted-foreground">{dmy(p.po_date)}</span><span className="block text-sm sm:hidden">{p.customers?.name}</span></TableCell>
                <TableCell className="hidden text-sm sm:table-cell">{p.customers?.name}</TableCell><TableCell className="hidden whitespace-nowrap text-sm sm:table-cell">{dmy(due(p))}</TableCell><TableCell className="text-right tabular-nums">{num(total(p))}</TableCell>
                <TableCell>{p.status === "OPEN" ? <Badge>Confirmed</Badge> : <Badge variant="outline">Cancelled</Badge>}</TableCell>
              </TableRow>
              {on && <TableRow className="hover:bg-transparent"><TableCell colSpan={6} className="p-0"><div className="space-y-3 bg-muted/30 p-3 sm:p-4">
                <ul className="divide-y rounded-md border bg-card">{p.lines.slice().sort((a, b) => a.due_on.localeCompare(b.due_on)).map((l) => <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm"><span><PartText code={l.parts?.part_code} name={l.parts?.name} /></span><span className="tabular-nums"><b>{num(l.quantity)}</b> by {dmy(l.due_on)}</span></li>)}</ul>
                {p.notes && <p className="text-sm text-muted-foreground">{p.notes}</p>}
                {canEdit && <div className="flex flex-wrap gap-2">{p.status === "OPEN" ? <><Button size="sm" onClick={() => setForm(p)}>Change</Button><Button size="sm" variant="outline" disabled={status.isPending} onClick={() => { if (sure !== p.id) return setSure(p.id); status.mutate({ id: p.id, status: "CANCELLED" }); setSure(""); }}>{sure === p.id ? "Click again to cancel this PO" : "Cancel PO"}</Button></> : <Button size="sm" variant="outline" disabled={status.isPending} onClick={() => status.mutate({ id: p.id, status: "OPEN" })}>Bring back</Button>}</div>}
              </div></TableCell></TableRow>}
            </Fragment>); })}
        </TableBody>
      </Table></CardContent></Card>
      {form && <CustomerPoForm po={form === "new" ? undefined : form} onClose={() => setForm(null)} />}
    </div>
  );
}

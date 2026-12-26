import { ExcelButton } from "@/components/ui/list-tools";
import { useState } from "react";
import { Truck } from "lucide-react";
import { toast } from "sonner";
import { RecordNav } from "@/components/shell/RecordNav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { CloseNote } from "@/components/ui/close-note";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Loading } from "@/components/ui/meter";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Empty, Field, PartText, Pick, useParam } from "@/components/Plans/fields";
import { useAuth } from "@/contexts/AuthContext";
import { useAsked } from "@/hooks/useAsked";
import { type Dispatch, useCancelDispatch, useDispatchDetails, useDispatches } from "@/hooks/useDispatch";
import { dmy, num, plural, today } from "@/hooks/usePlans";
import { useSafeClose } from "@/hooks/useSafeClose";
import { useHanded } from "@/lib/intake/hand";
import { find } from "@/lib/find";
import { showRow } from "@/lib/showRow";
import { DispatchForm } from "./DispatchForm";

export const useCanDispatch = () => { const { canAccessModule } = useAuth() as any; return ["sales", "store", "planning"].some((m) => canAccessModule(m)); };

interface Item { id: string; code: string; name: string; quantity: number; po: string; packing: string | null; outside: number }
/** What is on it: the lines, or for a dispatch from before the lots that were taken. */
const itemsOf = (d: Dispatch): Item[] => (d.lines.length
  ? d.lines.map((l) => ({ id: l.id, code: l.parts?.part_code ?? "", name: l.parts?.name ?? "", quantity: Number(l.quantity), po: l.po?.po_number ?? "", packing: l.packing, outside: Number(l.quantity) - Number(l.from_stock) }))
  : d.lots.map((l, i) => ({ id: String(i), code: l.lot?.parts?.part_code ?? "", name: l.lot?.parts?.name ?? "", quantity: Number(l.quantity), po: "", packing: null, outside: 0 })));

/** Every dispatch to a customer. Those without an invoice are one click away. */
export function Dispatches() {
  const { data = [], isLoading, error } = useDispatches(), can = useCanDispatch();
  const [show, setShow] = useParam("show", "all"), [q, setQ] = useState(""), [open, setOpen] = useState(""), [form, setForm] = useState<{ file?: File } | null>(null);
  useAsked("new", () => setForm({}), can); useAsked("open", setOpen, !isLoading); useHanded("dispatch", ([file]) => setForm({ file }), can);
  const live = data.filter((d) => d.status !== "CANCELLED"), bare = live.filter((d) => !d.invoice_number), one = data.find((d) => d.id === open);
  const { rows, close } = find(show === "cancelled" ? data.filter((d) => d.status === "CANCELLED") : show === "bare" ? bare : live, q,
    (d) => `${d.dispatch_number} ${d.customers?.name} ${d.invoice_number ?? ""} ${d.vehicle_number ?? ""} ${itemsOf(d).map((i) => `${i.code} ${i.name} ${i.po}`).join(" ")}`);
  const pieces = (d: Dispatch) => itemsOf(d).reduce((n, i) => n + i.quantity, 0);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 items-end gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto]">
        <Pick label="Show" value={show} onChange={setShow} options={[["all", "All"], ["bare", bare.length ? `Without an invoice (${bare.length})` : "Without an invoice"], ["cancelled", "Cancelled"]]} />
        <Field label="Search" placeholder="Product, PO, invoice or customer" value={q} onChange={(e) => setQ(e.target.value)} />
        {can && <Button className="col-span-2 h-10 lg:col-span-1" onClick={() => setForm({})}><Truck className="h-4 w-4" /> New dispatch</Button>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm text-muted-foreground">{plural(rows.length, "dispatch", "dispatches")}, {num(rows.reduce((n, d) => n + pieces(d), 0))} pcs</p>
        {rows.length > 0 && <ExcelButton name="Dispatches" header={["Dispatch", "Date", "Customer", "Part code", "Product", "Pieces", "Packing", "Customer PO", "Invoice", "Invoice date", "Vehicle", "Note"]} rows={() => rows.flatMap((d) => itemsOf(d).map((i) => [d.dispatch_number, dmy(d.dispatch_date), d.customers?.name, i.code, i.name, i.quantity, i.packing, i.po, d.invoice_number, d.invoice_date ? dmy(d.invoice_date) : "", d.vehicle_number, d.note]))} />}</div>
      <CloseNote show={close} q={q} />
      <Card><CardContent className="p-0"><Table>
        <TableHeader><TableRow><TableHead>Dispatch</TableHead><TableHead className="hidden sm:table-cell">Products</TableHead><TableHead className="text-right">Pieces</TableHead><TableHead>Invoice</TableHead></TableRow></TableHeader>
        <TableBody>
          {!rows.length && <Empty cols={4}>{error ? (error as any).message : isLoading ? <Loading className="justify-center" /> : data.length ? "No dispatch matches." : "No dispatch is entered yet."}</Empty>}
          {rows.map((d) => {
            const items = itemsOf(d);
            const what = <>{items.slice(0, 3).map((i) => <span key={i.id} className="block text-sm"><PartText code={i.code} name={i.name} /> <span className="whitespace-nowrap text-xs text-muted-foreground">{num(i.quantity)}{i.po && `, ${i.po}`}</span></span>)}{items.length > 3 && <span className="text-xs text-muted-foreground">and {items.length - 3} more</span>}</>;
            return (
              <TableRow key={d.id} data-row={d.id} data-dispatch={d.dispatch_number} className="cursor-pointer" onClick={() => setOpen(d.id)}>
                <TableCell><button type="button" className="whitespace-nowrap font-mono font-medium">{d.dispatch_number}</button><span className="block text-xs text-muted-foreground">{dmy(d.dispatch_date)}</span><span className="block text-sm">{d.customers?.name}</span><span className="sm:hidden">{what}</span></TableCell>
                <TableCell className="hidden sm:table-cell">{what}</TableCell>
                <TableCell className="text-right font-medium tabular-nums">{num(pieces(d))}</TableCell>
                <TableCell>{d.status === "CANCELLED" ? <Badge variant="outline">Cancelled</Badge> : d.invoice_number ? <span className="text-sm">{d.invoice_number}</span> : <Badge variant="warning">No invoice yet</Badge>}</TableCell>
              </TableRow>);
          })}
        </TableBody></Table></CardContent></Card>
      {form && <DispatchForm file={form.file} onClose={() => setForm(null)} />}
      {one && <DispatchWindow d={one} ids={rows.map((x) => x.id)} can={can} onGo={setOpen} onClose={() => { showRow(open); setOpen(""); }} />}
    </div>
  );
}

function DispatchWindow({ d, ids, can, onGo, onClose }: { d: Dispatch; ids: string[]; can: boolean; onGo: (id: string) => void; onClose: () => void }) {
  const [typed, setTyped] = useState(false), close = useSafeClose(typed, onClose);
  return (
    <Dialog open onOpenChange={(o) => !o && close()}>
      <DialogContent nav={<RecordNav ids={ids} current={d.id} onGo={(id) => { setTyped(false); onGo(id); }} noun="dispatch" unsaved={typed} />} className="max-h-[94vh] max-w-2xl overflow-y-auto">
        <Body key={d.id} d={d} can={can} onTyped={setTyped} onClose={onClose} />
      </DialogContent>
    </Dialog>
  );
}

function Body({ d, can, onTyped, onClose }: { d: Dispatch; can: boolean; onTyped: (v: boolean) => void; onClose: () => void }) {
  const save = useDispatchDetails(), cancel = useCancelDispatch(), [sure, setSure] = useState(false);
  const [f, setF] = useState({ invoice: d.invoice_number ?? "", invoice_date: d.invoice_date ?? "", vehicle: d.vehicle_number ?? "", note: d.note ?? "" });
  const set = (v: Partial<typeof f>) => { onTyped(true); setF({ ...f, ...v }); };
  const items = itemsOf(d), outside = items.reduce((n, i) => n + i.outside, 0), gone = d.status === "CANCELLED", off = !can || gone;
  const takeBack = () => { if (!sure) return setSure(true); cancel.mutate(d.id, { onSuccess: () => { toast.success("Cancelled. The PO is open for these pieces again."); onClose(); } }); };
  return (<>
    <DialogHeader>
      <DialogTitle className="flex flex-wrap items-center gap-3"><span className="font-mono">{d.dispatch_number}</span>{gone ? <Badge variant="outline">Cancelled</Badge> : !d.invoice_number && <Badge variant="warning">No invoice yet</Badge>}</DialogTitle>
      <DialogDescription>{d.customers?.name}, {dmy(d.dispatch_date)}</DialogDescription>
    </DialogHeader>
    <ul className="divide-y rounded-md border">{items.map((i) => (
      <li key={i.id} className="flex items-start justify-between gap-3 px-4 py-2.5 text-sm"><span className="min-w-0"><PartText code={i.code} name={i.name} /><span className="block text-xs text-muted-foreground">{[i.po || "Not on a PO", i.packing].filter(Boolean).join(", ")}</span></span><b className="tabular-nums">{num(i.quantity)}</b></li>))}</ul>
    {outside > 0 && !gone && <p className="text-sm text-muted-foreground">{num(outside)} pieces were not in the ERP's stock when this was entered, so no stock was taken out for them.</p>}
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate({ id: d.id, ...f }, { onSuccess: () => { onTyped(false); toast.success("Saved"); onClose(); } }); }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Invoice number" disabled={off} value={f.invoice} onChange={(e) => set({ invoice: e.target.value })} />
        <Field label="Invoice date" type="date" max={today()} disabled={off} value={f.invoice_date} onChange={(e) => set({ invoice_date: e.target.value })} />
        <Field label="Vehicle" disabled={off} value={f.vehicle} onChange={(e) => set({ vehicle: e.target.value })} />
        <Field label="Note" disabled={off} value={f.note} onChange={(e) => set({ note: e.target.value })} />
      </div>
      {!off && <DialogFooter className="gap-2">
        {d.lines.length > 0 && <Button type="button" variant={sure ? "destructive" : "ghost"} className="sm:mr-auto" disabled={cancel.isPending} onClick={takeBack}>{sure ? "Click again to cancel it" : "Cancel this dispatch"}</Button>}
        <Button type="submit" disabled={save.isPending}>{save.isPending ? "Saving…" : "Save"}</Button>
      </DialogFooter>}
    </form>
  </>);
}

import { ExcelButton } from "@/components/ui/list-tools";
import { type MutableRefObject, useEffect, useRef, useState } from "react";
import { Download, Eye, FileText, Paperclip, Trash2, Truck, Undo2 } from "lucide-react";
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
import { type Dispatch, downloadPaper, INVOICE_BUCKET, NOTE_BUCKET, useCancelDispatch, useDispatchDetails, useDispatches } from "@/hooks/useDispatch";
import { dmy, num, plural, today } from "@/hooks/usePlans";
import { PaperSide } from "@/components/Paper/PaperSide";
import { Note, PaperButton, StackBar, usePaper, usePaperStack } from "@/components/Paper/Paper";
import { SignedStorageLink } from "@/components/ui/signed-storage-link";
import { useSafeClose } from "@/hooks/useSafeClose";
import { useHanded } from "@/lib/intake/hand";
import { find } from "@/lib/find";
import { showRow } from "@/lib/showRow";
import { cn } from "@/lib/utils";
import { DispatchForm } from "./DispatchForm";
import { Differ, dropAndPaste, InvoiceBox, oneInvoice, useInvoiceCheck, useInvoiceFile, useSameInvoice } from "./InvoiceFile";
import { InvoiceFor } from "./InvoiceFor";

export const useCanDispatch = () => { const { canAccessModule } = useAuth() as any; return ["sales", "store", "planning"].some((m) => canAccessModule(m)); };

interface Item { id: string; part_id: string; code: string; name: string; quantity: number; po: string; packing: string | null; outside: number }
/** What is on it: the lines, or for a dispatch from before the lots that were taken. */
const itemsOf = (d: Dispatch): Item[] => (d.lines.length
  ? d.lines.map((l) => ({ id: l.id, part_id: l.part_id, code: l.parts?.part_code ?? "", name: l.parts?.name ?? "", quantity: Number(l.quantity), po: l.po?.po_number ?? "", packing: l.packing, outside: Number(l.quantity) - Number(l.from_stock) }))
  : d.lots.map((l, i) => ({ id: String(i), part_id: "", code: l.lot?.parts?.part_code ?? "", name: l.lot?.parts?.name ?? "", quantity: Number(l.quantity), po: "", packing: null, outside: 0 })));

/** Every dispatch to a customer. Those without an invoice are one click away. */
export function Dispatches() {
  const { data = [], isLoading, error } = useDispatches(), can = useCanDispatch();
  const [show, setShow] = useParam("show", "all"), [q, setQ] = useState(""), [open, setOpen] = useState(""), [form, setForm] = useState<{ file?: File; invoice?: File } | null>(null), [add, setAdd] = useState<{ id: string; files: File[] } | null>(null);
  // invoices of ours that were dropped somewhere, one after the other
  const [paper, setPaper] = useState<File>(), stack = usePaperStack(setPaper), done = () => { setAdd(null); if (paper) stack.next(); };
  useHanded("dispatch-invoice", (files) => stack.choose(files, false), can && !isLoading);
  useAsked("new", () => setForm({}), can); useAsked("open", setOpen, !isLoading); useHanded("dispatch", ([file]) => setForm({ file }), can);
  const live = data.filter((d) => d.status !== "CANCELLED"), bare = live.filter((d) => !d.invoice_number && !d.invoice_path), half = live.filter((d) => !d.invoice_number !== !d.invoice_path), one = data.find((d) => d.id === open);
  const { rows, close } = find(show === "cancelled" ? data.filter((d) => d.status === "CANCELLED") : show === "bare" ? bare : show === "half" ? half : live, q,
    (d) => `${d.dispatch_number} ${d.customers?.name} ${d.invoice_number ?? ""} ${d.delivery_note_number ?? ""} ${d.vehicle_number ?? ""} ${itemsOf(d).map((i) => `${i.code} ${i.name} ${i.po}`).join(" ")}`);
  const pieces = (d: Dispatch) => itemsOf(d).reduce((n, i) => n + i.quantity, 0);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 items-end gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto]">
        <Pick label="Show" value={show} onChange={setShow} options={[["all", "All"], ["bare", bare.length ? `Without an invoice (${bare.length})` : "Without an invoice"], ["half", half.length ? `Invoice number or file missing (${half.length})` : "Invoice number or file missing"], ["cancelled", "Cancelled"]]} />
        <Field label="Search" placeholder="Product, PO, invoice or customer" value={q} onChange={(e) => setQ(e.target.value)} />
        {can && <Button className="col-span-2 h-10 lg:col-span-1" onClick={() => setForm({})}><Truck className="h-4 w-4" /> New dispatch</Button>}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm text-muted-foreground">{plural(rows.length, "dispatch", "dispatches")}, {num(rows.reduce((n, d) => n + pieces(d), 0))} pcs</p>
        {rows.length > 0 && <ExcelButton name="Dispatches" header={["Dispatch", "Date", "Customer", "Part code", "Product", "Pieces", "Packing", "Customer PO", "Invoice", "Invoice date", "Invoice file", "Delivery note", "Vehicle", "Note"]} rows={() => rows.flatMap((d) => itemsOf(d).map((i) => [d.dispatch_number, dmy(d.dispatch_date), d.customers?.name, i.code, i.name, i.quantity, i.packing, i.po, d.invoice_number, d.invoice_date ? dmy(d.invoice_date) : "", d.invoice_path ? "Yes" : "No", d.delivery_note_number, d.vehicle_number, d.note]))} />}</div>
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
                <TableCell>{d.status === "CANCELLED" ? <Badge variant="outline">Cancelled</Badge> : <InvoiceCell d={d} can={can} onFiles={(files) => { setAdd({ id: d.id, files }); setOpen(d.id); }} />}</TableCell>
              </TableRow>);
          })}
        </TableBody></Table></CardContent></Card>
      {form && <DispatchForm file={form.file} invoice={form.invoice} onClose={() => setForm(null)} onSaved={() => { setForm(null); if (form.invoice) done(); }} />}
      {paper && !form && !add && <InvoiceFor key={`${paper.name}${stack.at}`} file={paper} dispatches={data} stack={stack} onDispatch={(id) => { setAdd({ id, files: [paper] }); setOpen(id); }} onNew={() => setForm({ invoice: paper })} onClose={stack.stop} />}
      {one && <DispatchWindow d={one} ids={add && paper ? [one.id] : rows.map((x) => x.id)} can={can} files={add?.id === one.id ? add.files : undefined} stack={paper ? stack : undefined} onGo={(id) => { setAdd(null); setOpen(id); }} onClose={() => { showRow(open); setOpen(""); setAdd(null); }} onSaved={() => { showRow(open); setOpen(""); done(); }} />}
    </div>
  );
}

/** The number and the file. What is missing is one click away. */
function InvoiceCell({ d, can, onFiles }: { d: Dispatch; can: boolean; onFiles: (f: File[]) => void }) {
  return (
    <div className="flex flex-col items-start gap-1.5">
      <span className="flex flex-col items-start gap-x-1 sm:flex-row sm:items-center">{d.invoice_number ? <span className="break-words text-sm">{d.invoice_number}</span> : <Badge variant="warning">{d.invoice_path ? "No number yet" : "No invoice yet"}</Badge>}
        {d.invoice_path && <span onClick={(e) => e.stopPropagation()}><SignedStorageLink bucket={INVOICE_BUCKET} path={d.invoice_path} size="icon" variant="ghost" className="-ml-2 h-8 w-8 text-primary sm:ml-0" aria-label={`Open the invoice of ${d.dispatch_number}`} title="Open the invoice"><Paperclip className="h-4 w-4" /></SignedStorageLink></span>}</span>
      {!d.invoice_path && can && <span onClick={(e) => e.stopPropagation()}><PaperButton label={d.invoice_number ? "Add file" : "Add invoice"} name={`Invoice of ${d.dispatch_number}`} className="h-8 whitespace-nowrap px-2 text-xs max-sm:[&_svg]:hidden" onFiles={onFiles} /></span>}
    </div>);
}

function DispatchWindow({ d, ids, can, files, stack, onGo, onClose, onSaved }: { d: Dispatch; ids: string[]; can: boolean; files?: File[]; stack?: ReturnType<typeof usePaperStack>; onGo: (id: string) => void; onClose: () => void; onSaved: () => void }) {
  const [typed, setTyped] = useState(!!files), [wide, setWide] = useState(false), take = useRef<(f: File[]) => void>(() => undefined), close = useSafeClose(typed, onClose);
  return (
    <Dialog open onOpenChange={(o) => !o && close()}>
      <DialogContent nav={<RecordNav ids={ids} current={d.id} onGo={(id) => { setTyped(false); onGo(id); }} noun="dispatch" unsaved={typed} />} className={cn("max-h-[94vh] overflow-y-auto", wide ? "max-w-6xl" : "max-w-2xl")} {...(can && d.status !== "CANCELLED" ? dropAndPaste((f) => take.current(f)) : {})}>
        {stack && <StackBar stack={stack} what="Invoice" />}
        <Body key={d.id} d={d} can={can} files={files} take={take} onWide={setWide} onTyped={setTyped} onClose={onClose} onSaved={onSaved} />
      </DialogContent>
    </Dialog>
  );
}

function Body({ d, can, files, take, onWide, onTyped, onClose, onSaved }: { d: Dispatch; can: boolean; files?: File[]; take: MutableRefObject<(f: File[]) => void>; onWide: (v: boolean) => void; onTyped: (v: boolean) => void; onClose: () => void; onSaved: () => void }) {
  const save = useDispatchDetails(), cancel = useCancelDispatch(), [sure, setSure] = useState(false);
  const [f, setF] = useState({ invoice: d.invoice_number ?? "", invoice_date: d.invoice_date ?? "", vehicle: d.vehicle_number ?? "", note: d.note ?? "", delivery: d.delivery_note_number ?? "" }), [slip, setSlip] = useState<File | null>(), slipPaper = usePaper(slip ?? undefined, () => undefined);
  const set = (v: Partial<typeof f>) => { onTyped(true); setF((o) => ({ ...o, ...v })); };
  const items = itemsOf(d), outside = items.reduce((n, i) => n + i.outside, 0), gone = d.status === "CANCELLED", off = !can || gone;
  const inv = useInvoiceFile(f, setF, files?.length === 1 ? files[0] : undefined, () => onTyped(true)); take.current = inv.take;
  // several photos of one invoice, chosen in the list
  const once = useRef(false); useEffect(() => { if (once.current || !files || files.length < 2) return; once.current = true; void inv.take(files); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const check = useInvoiceCheck(inv.read, d.customer_id, items.filter((i) => i.part_id), items.filter((i) => i.part_id).map((i) => ({ id: i.part_id, part_code: i.code, name: i.name }))), same = useSameInvoice(d.customer_id, f.invoice, d.id, d.invoice_number);
  const before = { id: d.id, invoice: d.invoice_number ?? "", invoice_date: d.invoice_date ?? "", vehicle: d.vehicle_number ?? "", note: d.note ?? "", path: d.invoice_path ?? "", delivery: d.delivery_note_number ?? "", note_path: d.delivery_note_path ?? "" }, changed = (!!d.invoice_path && (inv.gone || !!inv.file)) || (!!d.delivery_note_path && slip !== undefined);
  const submit = () => save.mutate({ id: d.id, ...f, file: inv.file, path: inv.gone ? "" : undefined, note_file: slip ?? undefined, note_path: slip === null ? "" : undefined }, { onSuccess: () => {
    onTyped(false); onSaved();
    toast.success(changed ? (inv.gone ? "Saved. The invoice is taken off" : slip === null ? "Saved. The delivery note is taken off" : "Saved. The file is replaced") : "Saved", changed ? { action: { label: "Undo", onClick: () => save.mutate(before) } } : undefined);
  } });
  const papers = [...(slip ? [{ id: "note", label: "Delivery note", what: "delivery note", file: slip, paper: slipPaper }] : []), ...(inv.file ? [{ id: "invoice", label: "Invoice", what: "invoice", file: inv.file, paper: inv.paper }] : [])], wide = papers.length > 0;
  useEffect(() => { onWide(wide); }, [wide]); // eslint-disable-line react-hooks/exhaustive-deps
  const takeBack = () => { if (!sure) return setSure(true); cancel.mutate(d.id, { onSuccess: () => { toast.success("Cancelled. The PO is open for these pieces again."); onClose(); } }); };
  return (<>
    <DialogHeader>
      <DialogTitle className="flex flex-wrap items-center gap-3"><span className="font-mono">{d.dispatch_number}</span>{gone ? <Badge variant="outline">Cancelled</Badge> : !d.invoice_number && !d.invoice_path && <Badge variant="warning">No invoice yet</Badge>}</DialogTitle>
      <DialogDescription>{d.customers?.name}, {dmy(d.dispatch_date)}</DialogDescription>
    </DialogHeader>
    <div className={cn("grid gap-4", papers.length > 0 && "lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]")}>
    {papers.length > 0 && <PaperSide papers={papers} />}
    <div className="min-w-0 space-y-4">
    <ul className="divide-y rounded-md border">{items.map((i) => (
      <li key={i.id} className="flex items-start justify-between gap-3 px-4 py-2.5 text-sm"><span className="min-w-0"><PartText code={i.code} name={i.name} /><span className="block text-xs text-muted-foreground">{[i.po || "Not on a PO", i.packing].filter(Boolean).join(", ")}</span></span><b className="tabular-nums">{num(i.quantity)}</b></li>))}</ul>
    {outside > 0 && !gone && <p className="text-sm text-muted-foreground">{num(outside)} pieces were not in the ERP's stock when this was entered, so no stock was taken out for them.</p>}
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (!save.isPending && !same.stops && !inv.reading) submit(); }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Invoice number" disabled={off} value={f.invoice} onChange={(e) => set({ invoice: e.target.value })} />
        <Field label="Invoice date" type="date" max={today()} disabled={off} value={f.invoice_date} onChange={(e) => set({ invoice_date: e.target.value })} />
        <Field label="Vehicle" disabled={off} value={f.vehicle} onChange={(e) => set({ vehicle: e.target.value })} />
        <Field label="Delivery note number" disabled={off} value={f.delivery} onChange={(e) => set({ delivery: e.target.value })} />
        <Field className="sm:col-span-2" label="Note" disabled={off} value={f.note} onChange={(e) => set({ note: e.target.value })} />
      </div>
      <InvoiceBox inv={inv} saved={d} off={off}>
        {check.to && check.to !== d.customer_id && <Note>The invoice is to {check.toName}, this dispatch to {d.customers?.name}.</Note>}
        {!same.again && <Differ list={check.differ} />}
      </InvoiceBox>
      <NoteFile d={d} off={off} file={slip} onFile={(x) => { onTyped(true); setSlip(x); }} />
      {same.note}
      {!off && <DialogFooter className="gap-2">
        {d.lines.length > 0 && <Button type="button" variant={sure ? "destructive" : "ghost"} className="sm:mr-auto" disabled={cancel.isPending} onClick={takeBack}>{sure ? "Click again to cancel it" : "Cancel this dispatch"}</Button>}
        <Button type="submit" disabled={save.isPending || same.stops || inv.reading}>{save.isPending ? "Saving…" : "Save"}</Button>
      </DialogFooter>}
    </form></div></div>
  </>);
}

/** The delivery note the dispatch was entered from. file: a new one, null = taken off, undefined = as it is. */
function NoteFile({ d, off, file, onFile }: { d: Dispatch; off: boolean; file: File | null | undefined; onFile: (f: File | null | undefined) => void }) {
  const kept = file === undefined && !!d.delivery_note_path; if (off && !kept) return null;
  return (
    <div data-note-box className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border px-3 py-2.5 text-sm">
      <span className="flex min-w-0 flex-1 basis-40 items-center gap-2"><FileText className="h-4 w-4 shrink-0 text-muted-foreground" /><span className={cn("min-w-0 truncate", !(file || kept) && "text-muted-foreground")}>{file ? file.name : kept ? "The delivery note is attached" : file === null && d.delivery_note_path ? "The delivery note is taken off when you save" : "No delivery note is attached"}</span></span>
      <span className="flex flex-wrap items-center gap-1.5">
        {kept && <><SignedStorageLink bucket={NOTE_BUCKET} path={d.delivery_note_path} size="sm" variant="outline"><Eye className="h-4 w-4" /> Open</SignedStorageLink><Button type="button" size="sm" variant="outline" onClick={() => downloadPaper(d, "note")}><Download className="h-4 w-4" /> Download</Button></>}
        {file === null && d.delivery_note_path && <Button type="button" size="sm" variant="ghost" onClick={() => onFile(undefined)}><Undo2 className="h-4 w-4" /> Undo</Button>}
        {!off && <PaperButton label={file || kept ? "Replace" : "Add it"} name="Delivery note file" onFiles={async (f) => { const x = await oneInvoice(f); if (x) onFile(x); }} />}
        {!off && (file || kept) && <Button type="button" size="icon" variant="ghost" className="h-9 w-9" aria-label="Take the delivery note off" onClick={() => onFile(file && d.delivery_note_path ? undefined : d.delivery_note_path ? null : undefined)}><Trash2 className="h-4 w-4" /></Button>}
      </span>
    </div>);
}

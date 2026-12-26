import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { FileUp, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { PasteHint } from "@/components/ui/paste-hint";
import { Note } from "@/components/Paper/Paper";
import { Field, Option, PartText, SearchPick } from "@/components/Plans/fields";
import { byReceived, CustomerPo, useCustomerPos } from "@/hooks/useCustomerPos";
import { useCustomers } from "@/hooks/useCustomers";
import { asksTick, packed, useSaveDispatch } from "@/hooks/useDispatch";
import { partsOf, tellPasted, usePasted } from "@/hooks/usePasted";
import { dmy, num, plural, today } from "@/hooks/usePlans";
import { useSafeClose } from "@/hooks/useSafeClose";
import { type PastedRow, readPasted } from "@/lib/intake/pasted";
import { rowsOfFile, sheetOfFile } from "@/lib/intake/rowsOfFile";
import { NEXT, offerNext } from "@/lib/next";
import { cn } from "@/lib/utils";
import { Differ, dropAndPaste, InvoiceBox, useInvoiceCheck, useInvoiceFile, useSameInvoice } from "./InvoiceFile";

interface Row { key: string; po: string | null; po_number: string; due: string; part_id: string; code: string; name: string; left: number; ready: number }
type Typed = Record<string, { qty: string; packing: string }>;
const LAST = "dispatch-customer";
const lastCustomer = () => { try { return localStorage.getItem(LAST) ?? ""; } catch { return ""; } };

/** What left the factory, by the open POs of the customer. The invoice may follow later. */
export function DispatchForm({ po, file, invoice, onClose, onSaved }: { po?: CustomerPo; file?: File; /** Its invoice, when that came first. */ invoice?: File; onClose: () => void; /** Instead of onClose, when it is saved. */ onSaved?: () => void }) {
  const { data: pos = [], isSuccess } = useCustomerPos(), { data: customers = [] } = useCustomers(), save = useSaveDispatch();
  const [customer, setCustomer] = useState(() => po?.customer_id ?? ""), [f, set] = useState({ date: today(), invoice: "", invoice_date: "", vehicle: "", note: "" });
  const [typed, setTyped] = useState<Typed>({}), [extra, setExtra] = useState<Row[]>([]), [ask, setAsk] = useState(""), [again, setAgain] = useState(false), [reading, setReading] = useState(false);

  const inv = useInvoiceFile(f, set, invoice);

  // most often it is the customer of the last time
  useEffect(() => {
    if (customer || !isSuccess) return;
    const open = [...new Set(pos.filter((p) => p.status === "OPEN").map((p) => p.customer_id))], last = lastCustomer();
    setCustomer(open.length === 1 ? open[0] : open.includes(last) ? last : "");
  }, [isSuccess]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Every product of the open POs that is not dispatched completely, PO by PO in the order they were received. */
  const rowsOf = (c: string): Row[] => pos.filter((p) => p.customer_id === c && p.status === "OPEN" && (!po || p.id === po.id)).sort(byReceived)
    .flatMap((p) => [...new Set(p.lines.slice().sort((a, b) => (a.parts?.part_code ?? "").localeCompare(b.parts?.part_code ?? "", "en", { numeric: true })).map((l) => l.part_id))].map((part): Row => {
      const g = p.progress?.[part], l = p.lines.find((x) => x.part_id === part)!;
      return { key: `${p.id}|${part}`, po: p.id, po_number: p.po_number, due: g?.first_due ?? l.due_on, part_id: part, code: l.parts?.part_code ?? "", name: l.parts?.name ?? "", left: Number(g?.left_to_send ?? l.quantity), ready: Number(g?.ready ?? 0) };
    })).filter((r) => r.left > 0);
  const rows = useMemo(() => [...rowsOf(customer), ...extra], [pos, customer, extra]); // eslint-disable-line react-hooks/exhaustive-deps

  const type = (key: string, v: Partial<Typed[string]>) => {
    setAsk("");
    setTyped((t) => { const now = { qty: "", packing: "", ...t[key], ...v }; if (v.packing !== undefined) { const n = packed(v.packing); if (n !== null) now.qty = String(n); } return { ...t, [key]: now }; });
  };
  const sent = rows.filter((r) => +(typed[r.key]?.qty ?? 0) > 0), total = sent.reduce((n, r) => n + +typed[r.key].qty, 0);
  const over = sent.some((r) => r.po && +typed[r.key].qty > r.left), close = useSafeClose((sent.length > 0 || extra.length > 0 || !!inv.file) && !save.isPending, onClose);
  const loose = (p: { id: string; part_code: string; name: string }): Row => ({ key: `x|${p.id}`, po: null, po_number: "", due: "", part_id: p.id, code: p.part_code, name: p.name, left: 0, ready: 0 });

  // Rows from Excel, a photo or a packing list: each quantity goes to the PO received first, what is over to the next one.
  const fill = async (list: PastedRow[]) => {
    const good = list.filter((r) => r.code && r.quantity), known = await partsOf(good), missed: string[] = [];
    let who = customer;
    if (!who) {
      const ids = new Set([...known.values()].map((p) => p.id)), all = [...new Set(pos.filter((p) => p.status === "OPEN" && p.lines.some((l) => ids.has(l.part_id))).map((p) => p.customer_id))];
      if (all.length === 1) setCustomer(who = all[0]);
    }
    const open = rowsOf(who), add: Row[] = [], next: Typed = {}; let n = 0;
    for (const r of good) {
      const p = known.get(r.code); if (!p) { missed.push(r.code); continue; }
      n++; let rest = r.quantity!; const mine = open.filter((x) => x.part_id === p.id);
      if (!mine.length) { const x = loose(p); add.push(x); next[x.key] = { qty: String(rest), packing: r.packing }; continue; }
      mine.forEach((x, i) => { const q = i === mine.length - 1 ? rest : Math.min(rest, x.left); if (q > 0) next[x.key] = { qty: String(q), packing: q === r.quantity ? r.packing : "" }; rest -= q; });
    }
    setAsk(""); setExtra((e) => [...e.filter((x) => !add.some((a) => a.key === x.key)), ...add]); setTyped((t) => ({ ...t, ...next }));
    tellPasted(n, [...missed, ...list.filter((r) => !good.includes(r)).map((r) => r.code || r.name)], "product");
  };
  const [waiting, setWaiting] = useState<PastedRow[] | null>(null), act = useRef(fill); act.current = fill;
  useEffect(() => { if (!waiting || !isSuccess) return; setWaiting(null); act.current(waiting).catch((e) => toast.error(e?.message ?? "The rows could not be read")); }, [waiting, isSuccess]);
  usePasted((r) => setWaiting(r));
  const read = async (x: File) => {
    setReading(true);
    try { const r = readPasted(await rowsOfFile(x)); if (r.some((y) => y.code && y.quantity)) setWaiting(r); else toast.error("No part code with a quantity could be read in it. Type the quantities in."); }
    catch (e: any) { toast.error(e?.message ?? "The file could not be read"); }
    setReading(false);
  };
  useEffect(() => { if (file) read(file); }, [file]); // eslint-disable-line react-hooks/exhaustive-deps

  // The invoice: what it says against what is typed in, and the same number on another dispatch
  const items = sent.map((r) => ({ part_id: r.part_id, code: r.code, quantity: +typed[r.key].qty })), check = useInvoiceCheck(inv.read, customer, items, rows.map((r) => ({ id: r.part_id, part_code: r.code, name: r.name }))), same = useSameInvoice(customer, f.invoice);
  useEffect(() => { if (check.to && !po && !sent.length && check.to !== customer) { setCustomer(check.to); setTyped({}); setExtra([]); } }, [inv.read, check.to]); // eslint-disable-line react-hooks/exhaustive-deps
  const onIt = [...(check.on?.found ?? [])].filter(([, q]) => q).map(([id, q]): PastedRow => ({ code: check.products.find((p) => p.id === id)!.part_code, name: "", quantity: q, price: null, due: "", usage: "", packing: "" }));
  // A file dropped or pasted on the form: an invoice is attached, a packing list fills the quantities
  const sort = async (files: File[]) => {
    const [x] = files; if (/\.(xlsx|csv)$/i.test(x.name)) return read(x);
    if (files.length === 1) { setReading(true); try { const { rows: cells, words } = await sheetOfFile(x); if (!/\binvoice\b|bill\s*of\s*supply/i.test(words)) { const r = readPasted(cells); if (r.some((y) => y.code && y.quantity)) return setWaiting(r); } } catch { /* it is attached all the same */ } finally { setReading(false); } }
    await inv.take(files);
  };

  const submit = () => save.mutate({ customer, ...f, again, file: inv.file, lines: sent.map((r) => ({ part_id: r.part_id, customer_po_id: r.po, quantity: +typed[r.key].qty, packing: typed[r.key].packing.trim() })) }, {
    onSuccess: (d) => {
      try { localStorage.setItem(LAST, customer); } catch { /* chosen again next time */ }
      (onSaved ?? onClose)();
      offerNext(d.complete.length === 1 ? NEXT.dispatchedAll(d.number, d.complete[0]) : f.invoice || inv.file ? NEXT.dispatched(d.number) : NEXT.invoiceLater(d.number));
      if (Number(d.not_in_stock) > 0) toast(`${num(d.not_in_stock)} of ${num(d.quantity)} pieces were not in the ERP's stock`, { description: "They were ready before they were entered, so no stock was taken out for them.", duration: 8000 });
    },
    onError: (e: any) => { if (asksTick(e)) setAsk(e.message); },
  });
  const ok = !!customer && sent.length > 0 && !!f.date && !save.isPending && (!ask || again) && !same.stops && !inv.reading;

  return (
    <Dialog open onOpenChange={(o) => !o && close()}><DialogContent className="max-h-[94vh] max-w-4xl overflow-y-auto" data-dispatch-form {...dropAndPaste(sort)}>
      <DialogHeader><DialogTitle>{po ? `Dispatch for ${po.po_number}` : "New dispatch"}</DialogTitle><DialogDescription>Enter how much went out. The invoice can be added later.</DialogDescription></DialogHeader>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (ok) submit(); }}>
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)]">
          <SearchPick label="Customer" value={customer} disabled={!!po} onChange={(c) => { setCustomer(c); setTyped({}); setExtra([]); }} options={(customers as any[]).map((c): Option => [c.id, c.name])} placeholder="Choose customer" />
          <Field label="Dispatched on" type="date" max={today()} value={f.date} onChange={(e) => set({ ...f, date: e.target.value })} />
          <Field label="Vehicle" placeholder="HR 26 AB 1234" value={f.vehicle} onChange={(e) => set({ ...f, vehicle: e.target.value })} />
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <Button asChild size="sm" variant="outline" className="cursor-pointer"><label><FileUp className="h-4 w-4" /> {reading ? "Reading…" : "Fill from a packing list"}<input type="file" className="sr-only" aria-label="Packing list" accept=".pdf,.jpg,.jpeg,.png,.xlsx,.csv" onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ""; if (x) read(x); }} /></label></Button>
          <PasteHint of="part code and quantity" />
        </div>

        {!customer ? <p className="rounded-md border px-4 py-6 text-center text-sm text-muted-foreground">Choose the customer to see what is still to dispatch.</p>
          : !rows.length ? <p className="rounded-md border px-4 py-6 text-center text-sm text-muted-foreground">Nothing is left to dispatch on the open POs of this customer. A product without a PO can be added below.</p>
          : <ul className="divide-y rounded-md border">{rows.map((r, n) => {
              const t = typed[r.key] ?? { qty: "", packing: "" }, sum = packed(t.packing), more = !!r.po && +t.qty > r.left, next = more ? rows.slice(n + 1).find((x) => x.po && x.part_id === r.part_id) : undefined;
              const first = n === 0 || rows[n - 1].po !== r.po;
              return (<Fragment key={r.key}>
                {first && <li data-dispatch-po={r.po_number} className="flex flex-wrap items-baseline justify-between gap-x-3 bg-muted/50 px-3 py-1.5 text-xs text-muted-foreground"><b className="font-mono text-sm font-semibold text-foreground">{r.po_number || "On no PO"}</b>{r.due && <span>by {dmy(r.due)}</span>}</li>}
                <li data-dispatch-row={r.code} data-of={r.po_number} className={cn("grid grid-cols-[minmax(0,1fr)_7rem_2.25rem] items-center gap-x-3 gap-y-2 px-3 py-2.5 sm:grid-cols-[minmax(0,1fr)_10rem_7rem_2.25rem]", +t.qty > 0 && "bg-accent/40")}>
                  <div className="col-span-3 min-w-0 text-sm sm:col-span-1"><PartText code={r.code} name={r.name} />
                    <span className="block text-xs text-muted-foreground">{r.po ? <><b className="font-medium text-foreground">{num(r.left)} left</b>{r.ready > 0 && `, ${num(r.ready)} ready`}</> : "Not on a PO"}</span></div>
                  <Input aria-label={`Packing of ${r.code}`} placeholder="16 x 18 + 1 x 33" title="Boxes x pieces. The quantity is added up from it." className="h-9" value={t.packing} onChange={(e) => type(r.key, { packing: e.target.value })} />
                  <Input aria-label={`Quantity of ${r.code}`} type="number" min={0} step="any" placeholder="0" className="h-9 text-right" value={t.qty} onChange={(e) => type(r.key, { qty: e.target.value })} />
                  {r.po ? <Button type="button" variant="ghost" size="sm" className="h-9 px-1 text-xs" title="All that is left" aria-label={`All that is left of ${r.code}`} onClick={() => type(r.key, { qty: String(r.left), packing: "" })}>All</Button>
                    : <Button type="button" variant="ghost" size="icon" className="h-9 w-9" aria-label={`Leave out ${r.code}`} onClick={() => { setExtra(extra.filter((x) => x.key !== r.key)); type(r.key, { qty: "", packing: "" }); }}><Trash2 className="h-4 w-4" /></Button>}
                  {(more || (sum !== null && +t.qty !== sum)) && <p className="col-span-full text-xs text-warning">{more ? <>{num(+t.qty - r.left)} more than is left on {r.po_number}.{next && <button type="button" className="ml-1.5 font-medium text-primary underline underline-offset-2" onClick={() => { type(next.key, { qty: String(+(typed[next.key]?.qty || 0) + +t.qty - r.left) }); type(r.key, { qty: String(r.left), packing: "" }); }}>Put them on {next.po_number}</button>}</>
                    : <>The packing adds up to {num(sum!)}{t.qty ? `, not ${num(+t.qty)}` : " and no quantity is entered"}.<button type="button" className="ml-1.5 font-medium text-primary underline underline-offset-2" onClick={() => type(r.key, { qty: String(sum) })}>Use {num(sum!)}</button></>}</p>}
                </li></Fragment>);
            })}</ul>}
        {customer && !po && <AddPart onAdd={(p) => setExtra([...extra.filter((x) => x.part_id !== p.id), loose(p)])} />}

        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.4fr)]">
          <Field label="Invoice number, if you have it" value={f.invoice} onChange={(e) => set({ ...f, invoice: e.target.value })} />
          <Field label="Invoice date" type="date" max={today()} value={f.invoice_date} onChange={(e) => set({ ...f, invoice_date: e.target.value })} />
          <Field label="Note" value={f.note} onChange={(e) => set({ ...f, note: e.target.value })} />
        </div>
        <InvoiceBox inv={inv}>
          {check.to && customer && check.to !== customer && <Note>The invoice is to {check.toName}. Check the customer.</Note>}
          {!sent.length && customer && onIt.length > 0 && <button type="button" className="text-left text-xs font-medium text-primary underline underline-offset-2" onClick={() => setWaiting(onIt)}>Fill in the quantities from the invoice</button>}
          {!same.again && <Differ list={check.differ} />}
        </InvoiceBox>
        {same.note}
        {ask && <div role="alert" className="space-y-2 rounded-md border border-warning/40 bg-warning-wash px-3 py-2 text-sm"><p>{ask}.</p><label className="flex cursor-pointer items-center gap-2.5"><Checkbox checked={again} onCheckedChange={(v) => setAgain(v === true)} /> Yes, it is right</label></div>}
        <DialogFooter sticky className="gap-2">
          <span className="mr-auto self-center text-sm text-muted-foreground">{sent.length ? <><b className="text-foreground">{num(total)} pcs</b> in {plural(sent.length, "line")}{over ? ", more than ordered" : ""}</> : "Nothing entered yet"}</span>
          <Button type="button" variant="outline" onClick={close}>Cancel</Button><Button type="submit" disabled={!ok}>{save.isPending ? "Saving…" : "Save dispatch"}</Button>
        </DialogFooter>
      </form>
    </DialogContent></Dialog>
  );
}

/** A product that is on no PO of this customer: found by its code. */
function AddPart({ onAdd }: { onAdd: (p: { id: string; part_code: string; name: string }) => void }) {
  const [on, setOn] = useState(false), [code, setCode] = useState(""), [busy, setBusy] = useState(false);
  const add = async () => {
    setBusy(true);
    try { const c = code.trim().toUpperCase(), p = (await partsOf([{ code: c } as PastedRow])).get(c); if (p) { onAdd(p); setCode(""); setOn(false); } else toast.error(`There is no part ${c}`); }
    catch (e: any) { toast.error(e?.message ?? "Not found"); }
    setBusy(false);
  };
  if (!on) return <Button type="button" size="sm" variant="ghost" onClick={() => setOn(true)}><Plus className="h-4 w-4" /> A product that is on no PO</Button>;
  return (
    <div className="flex max-w-sm gap-2">
      <Input autoFocus aria-label="Part code of the product" placeholder="Part code, for example E-158" value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (code.trim()) add(); } }} />
      <Button type="button" variant="outline" disabled={busy || !code.trim()} onClick={add}>Add</Button>
    </div>
  );
}

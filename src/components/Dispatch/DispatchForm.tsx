import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { FileUp, Plus, ScanText, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { PasteHint } from "@/components/ui/paste-hint";
import { Note, usePaper } from "@/components/Paper/Paper";
import { PaperSide } from "@/components/Paper/PaperSide";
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
import { isInvoice, listOfPages, listOfRows, type PackingList } from "@/lib/intake/packingList";
import { readVehicle } from "@/lib/intake/ourInvoice";
import { matchCustomer, type ReadPo, readPo } from "@/lib/po/readPo";
import { docFileProblem } from "@/lib/uploads";
import { type FoundPart, type OpenLine, PaperCheck } from "./PaperLines";
import { Differ, dropAndPaste, InvoiceBox, oneInvoice, PhotoButton, touch, useInvoiceCheck, useInvoiceFile, useSameInvoice } from "./InvoiceFile";

interface Row { key: string; po: string | null; po_number: string; due: string; part_id: string; code: string; name: string; left: number; ready: number }
type Typed = Record<string, { qty: string; packing: string }>;
const LAST = "dispatch-customer";
const lastCustomer = () => { try { return localStorage.getItem(LAST) ?? ""; } catch { return ""; } };

/** What left the factory, by the open POs of the customer. The invoice may follow later. */
export function DispatchForm({ po, file, invoice, onClose, onSaved }: { po?: CustomerPo; file?: File; /** Its invoice, when that came first. */ invoice?: File; onClose: () => void; /** Instead of onClose, when it is saved. */ onSaved?: () => void }) {
  const { data: pos = [], isSuccess } = useCustomerPos(), { data: customers = [] } = useCustomers(), save = useSaveDispatch();
  const [customer, setCustomer] = useState(() => po?.customer_id ?? ""), [f, set] = useState({ date: today(), invoice: "", invoice_date: "", vehicle: "", note: "", delivery: "" });
  const [typed, setTyped] = useState<Typed>({}), [extra, setExtra] = useState<Row[]>([]), [ask, setAsk] = useState(""), [again, setAgain] = useState(false), [reading, setReading] = useState(false);

  const inv = useInvoiceFile(f, set, invoice), [sheet, setSheet] = useState<File>(), turn = useRef(0);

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
  const shown = useMemo(() => [...rowsOf(customer), ...extra], [pos, customer, extra]), rows = shown; // eslint-disable-line react-hooks/exhaustive-deps

  const type = (key: string, v: Partial<Typed[string]>) => {
    setAsk("");
    setTyped((t) => { const now = { qty: "", packing: "", ...t[key], ...v }; if (v.packing !== undefined) { const n = packed(v.packing); if (n !== null) now.qty = String(n); } return { ...t, [key]: now }; });
  };
  const sent = rows.filter((r) => +(typed[r.key]?.qty ?? 0) > 0), total = sent.reduce((n, r) => n + +typed[r.key].qty, 0);
  const over = sent.some((r) => r.po && +typed[r.key].qty > r.left), close = useSafeClose((sent.length > 0 || extra.length > 0 || !!inv.file || !!sheet) && !save.isPending, onClose);
  const loose = (p: { id: string; part_code: string; name: string }): Row => ({ key: `x|${p.id}`, po: null, po_number: "", due: "", part_id: p.id, code: p.part_code, name: p.name, left: 0, ready: 0 });

  // The delivery note or packing list the form is filled from: its picture stays in front, its lines are marked, none is dropped without a word.
  const [list, setList] = useState<PackingList | null>(null), [head, setHead] = useState<ReadPo | null>(null), [keep, setKeep] = useState(true), [got, setGot] = useState<Record<string, number>>({}), [open, setOpen] = useState<OpenLine[]>([]);
  const said = useRef({ date: "", delivery: "", vehicle: "" }), dated = useRef(false), kept = !!sheet && !docFileProblem(sheet);
  const drop = () => { // what an earlier paper filled in goes with it
    const was = said.current; said.current = { date: "", delivery: "", vehicle: "" }; setList(null); setHead(null); setOpen([]);
    setTyped((t) => Object.fromEntries(Object.entries(t).filter(([k, v]) => got[k] === undefined || +v.qty !== got[k]))); setExtra((e) => e.filter((x) => got[x.key] === undefined)); setGot({});
    set((o) => ({ ...o, date: was.date && o.date === was.date ? today() : o.date, delivery: was.delivery && o.delivery === was.delivery ? "" : o.delivery, vehicle: was.vehicle && o.vehicle === was.vehicle ? "" : o.vehicle }));
  };
  const take = (l: PackingList) => { setList(l); setWaiting({ rows: l.rows, paper: l }); };
  const paper = usePaper(kept ? sheet : undefined, (d) => {
    const words = d.pages.map((p) => p.words), h = readPo(words, d.scan, "note"), now = { date: h.date && h.date <= today() ? h.date : "", delivery: h.number, vehicle: readVehicle(h.words) };
    setHead(h); said.current = now; set((o) => ({ ...o, date: now.date && !dated.current ? now.date : o.date, delivery: o.delivery || now.delivery, vehicle: o.vehicle || now.vehicle })); take(listOfPages(words));
  });
  const choose = async (x: File) => { drop(); setKeep(true); setSheet(x); if (docFileProblem(x)) { try { take(listOfRows(await rowsOfFile(x))); } catch (e: any) { toast.error(e?.message ?? "The file could not be read"); } } };

  // Rows from Excel, a photo or a packing list: each quantity goes to the PO received first, what is over to the next one.
  const fill = async (from: PastedRow[], paper?: PackingList) => {
    // the same product on two lines counts together
    const sum = new Map<string, PastedRow>(); for (const r of from) if (r.code && r.quantity) { const o = sum.get(r.code); sum.set(r.code, o ? { ...o, quantity: o.quantity! + r.quantity, packing: o.packing && r.packing ? `${o.packing} + ${r.packing}` : "" } : r); }
    const good = [...sum.values()], mine = ++turn.current, known = await partsOf(good); if (mine !== turn.current) return;
    const missed: OpenLine[] = (paper?.loose ?? from.filter((r) => !(r.code && r.quantity)).map((r) => ({ text: [r.code, r.name].filter(Boolean).join(" "), quantity: r.quantity, packing: r.packing }))).map((l, i) => ({ ...l, id: `l${i}` }));
    let who = customer;
    if (!who) {
      const ids = new Set([...known.values()].map((p) => p.id)), all = [...new Set(pos.filter((p) => p.status === "OPEN" && p.lines.some((l) => ids.has(l.part_id))).map((p) => p.customer_id))];
      if (all.length === 1) setCustomer(who = all[0]);
    }
    const next: Typed = {}, add: Row[] = [], marks: Record<string, number> = {}; let n = 0;
    for (const r of good) {
      const p = known.get(r.code); if (!p) { missed.push({ id: `c${r.code}`, text: [r.code, r.name].filter(Boolean).join(" "), quantity: r.quantity, packing: r.packing, unknown: true }); continue; }
      n++; put(p, r.quantity, r.packing, rowsOf(who), next, add);
    }
    if (paper) for (const [k, v] of Object.entries(next)) if (v.qty) marks[k] = +v.qty;
    setAsk(""); setExtra((e) => [...e.filter((x) => !add.some((a) => a.key === x.key)), ...add]); setTyped((t) => ({ ...t, ...next })); setGot(paper ? marks : {}); setOpen(missed);
    if (!paper) tellPasted(n, missed.map((m) => m.text), "product"); else if (!n && !missed.length) toast.info("No part code with a quantity could be read in it. Type the quantities in beside the paper.");
  };
  const put = (p: { id: string; part_code: string; name: string }, quantity: number | null, packing: string, rows: Row[], next: Typed, add: Row[]) => {
    let rest = quantity ?? 0; const mine = rows.filter((x) => x.part_id === p.id && x.po);
    if (!mine.length) { const x = loose(p); add.push(x); next[x.key] = { qty: quantity ? String(quantity) : "", packing }; return; }
    mine.forEach((x, i) => { const have = +(next[x.key]?.qty || typed[x.key]?.qty || 0) * +(rows === shown), room = Math.max(x.left - have, 0), q = i === mine.length - 1 ? rest : Math.min(rest, room); if (q > 0) next[x.key] = { qty: String(have + q), packing: q === quantity && !have ? packing : "" }; rest -= q; });
  };
  /** A line of the paper that was not found: the person says which part it is. It is added to what is entered already. */
  const pick = (l: OpenLine, p: FoundPart) => {
    const next: Typed = {}, add: Row[] = [], here = extra.find((x) => x.part_id === p.id);
    if (here && !rows.some((r) => r.po && r.part_id === p.id)) next[here.key] = { qty: String(+(typed[here.key]?.qty || 0) + (l.quantity ?? 0) || ""), packing: "" }; else put(p, l.quantity, l.packing, shown, next, add);
    setExtra((e) => [...e, ...add]); setTyped((t) => ({ ...t, ...next })); if (list) setGot((g) => ({ ...g, ...Object.fromEntries(Object.entries(next).filter(([, v]) => v.qty).map(([k, v]) => [k, +v.qty])) })); setOpen((o) => o.filter((x) => x.id !== l.id));
  };
  const [waiting, setWaiting] = useState<{ rows: PastedRow[]; paper?: PackingList } | null>(null), act = useRef(fill); act.current = fill;
  useEffect(() => { if (!waiting || !isSuccess) return; setWaiting(null); act.current(waiting.rows, waiting.paper).catch((e) => toast.error(e?.message ?? "The rows could not be read")); }, [waiting, isSuccess]);
  usePasted((r) => setWaiting({ rows: r }));
  /** Another customer has other POs: the paper is laid on them again. */
  const change = (c: string) => { setCustomer(c); setTyped({}); setExtra([]); setGot({}); setOpen([]); if (list) setWaiting({ rows: list.rows, paper: list }); };
  const to = useMemo(() => (head ? matchCustomer(head, customers as any[], new Map()) : ""), [head, customers]), toName = (customers as any[]).find((c) => c.id === to)?.name;
  useEffect(() => { if (to && !po && to !== customer) change(to); }, [to]); // eslint-disable-line react-hooks/exhaustive-deps
  /** What a file is decides where it goes: an invoice is attached, everything else fills the form. */
  const route = async (files: File[], asked = false) => {
    const table = files.find((x) => /\.(xlsx|csv)$/i.test(x.name)); if (table) return choose(table);
    setReading(true);
    try {
      const x = await oneInvoice(files); if (!x) return;
      const { rows: cells, words } = await sheetOfFile(x).catch(() => ({ rows: [] as string[][], words: "" }));
      if (isInvoice(words)) { setWant(asked); await inv.take([x]); } else if (asked || /delivery\s*note|challan|packing\s*(?:list|slip)/i.test(words) || readPasted(cells).some((y) => y.code && y.quantity)) await choose(x); else await inv.take([x]);
    } catch (e: any) { toast.error(e?.message ?? "The file could not be used"); } finally { setReading(false); }
  };
  useEffect(() => { if (file) void route([file], true); }, [file]); // eslint-disable-line react-hooks/exhaustive-deps

  // The invoice: what it says against what is typed in, and the same number on another dispatch
  const items = sent.map((r) => ({ part_id: r.part_id, code: r.code, quantity: +typed[r.key].qty })), check = useInvoiceCheck(inv.read, customer, items, rows.map((r) => ({ id: r.part_id, part_code: r.code, name: r.name }))), same = useSameInvoice(customer, f.invoice), twice = useSameInvoice(customer, f.delivery, undefined, undefined, "note");
  useEffect(() => { if (check.to && !po && !sent.length && check.to !== customer) change(check.to); }, [inv.read, check.to]); // eslint-disable-line react-hooks/exhaustive-deps
  const onIt = [...(check.on?.found ?? [])].filter(([, q]) => q).map(([id, q]): PastedRow => ({ code: check.products.find((p) => p.id === id)!.part_code, name: "", quantity: q, price: null, due: "", usage: "", packing: "" }));
  const [want, setWant] = useState(false); useEffect(() => { if (want && onIt.length && !sent.length && isSuccess) { setWant(false); setWaiting({ rows: onIt }); } }); // the invoice was given to fill the form
  const papers = [...(sheet && kept ? [{ id: "note", label: "Delivery note", what: "delivery note", file: sheet, paper }] : []), ...(inv.file ? [{ id: "invoice", label: "Invoice", what: "invoice", file: inv.file, paper: inv.paper }] : [])];

  const submit = () => save.mutate({ customer, ...f, again, file: inv.file, note_file: kept && keep ? sheet : undefined, lines: sent.map((r) => ({ part_id: r.part_id, customer_po_id: r.po, quantity: +typed[r.key].qty, packing: typed[r.key].packing.trim() })) }, {
    onSuccess: (d) => {
      try { localStorage.setItem(LAST, customer); } catch { /* chosen again next time */ }
      (onSaved ?? onClose)();
      offerNext(d.complete.length === 1 ? NEXT.dispatchedAll(d.number, d.complete[0]) : f.invoice || inv.file ? NEXT.dispatched(d.number) : NEXT.invoiceLater(d.number));
      if (Number(d.not_in_stock) > 0) toast(`${num(d.not_in_stock)} of ${num(d.quantity)} pieces were not in the ERP's stock`, { description: "They were ready before they were entered, so no stock was taken out for them.", duration: 8000 });
    },
    onError: (e: any) => { if (asksTick(e)) setAsk(e.message); },
  });
  const ok = !!customer && sent.length > 0 && !!f.date && !save.isPending && (!ask || again) && !same.stops && !twice.stops && !inv.reading && !paper.busy;

  return (
    <Dialog open onOpenChange={(o) => !o && close()}><DialogContent className={cn("max-h-[94vh] overflow-y-auto", papers.length ? "max-w-7xl" : "max-w-4xl")} data-dispatch-form {...dropAndPaste((x) => route(x))}>
      <DialogHeader><DialogTitle>{po ? `Dispatch for ${po.po_number}` : "New dispatch"}</DialogTitle><DialogDescription>{papers.length ? "Filled from the paper. Compare it with the picture, then save." : "Enter how much went out. The invoice can be added later."}</DialogDescription></DialogHeader>
      <div className={cn("grid gap-4", papers.length > 0 && "lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]")}>
      {papers.length > 0 && <PaperSide papers={papers} />}
      <form className="min-w-0 space-y-4" onSubmit={(e) => { e.preventDefault(); if (ok) submit(); }}>
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)]">
          <SearchPick label="Customer" value={customer} disabled={!!po} onChange={change} options={(customers as any[]).map((c): Option => [c.id, c.name])} placeholder="Choose customer" />
          <Field label="Dispatched on" type="date" max={today()} value={f.date} onChange={(e) => { dated.current = true; set({ ...f, date: e.target.value }); }} />
          <Field label="Vehicle" placeholder="HR 26 AB 1234" value={f.vehicle} onChange={(e) => set({ ...f, vehicle: e.target.value })} />
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <Button asChild size="sm" variant="outline" className="cursor-pointer"><label><FileUp className="h-4 w-4" /> {reading || paper.busy ? "Reading…" : sheet ? "Another delivery note" : "Fill from a delivery note"}<input type="file" multiple className="sr-only" aria-label="Packing list" accept=".pdf,.jpg,.jpeg,.png,.xlsx,.csv" onChange={(e) => { const x = [...(e.target.files ?? [])]; e.target.value = ""; if (x.length) void route(x, true); }} /></label></Button>
          {touch() && <PhotoButton label="Photo of it" onPhoto={(x) => route([x], true)} />}
          {!sheet && <PasteHint of="part code and quantity" />}
          {sheet && <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm">{kept ? <label className="flex cursor-pointer items-center gap-2"><Checkbox checked={keep} onCheckedChange={(v) => setKeep(v === true)} /> Keep it with this dispatch as its delivery note</label> : <span className="min-w-0 truncate text-muted-foreground">{sheet.name}</span>}<button type="button" className="text-muted-foreground underline underline-offset-2" onClick={() => { drop(); setSheet(undefined); }}>Take it off</button></span>}
        </div>
        {paper.doc?.scan && list && <Note>This is a scan or photo. Compare every quantity with the paper before you save.</Note>}
        {to && customer && to !== customer && <Note>The delivery note is to {toName}. Check the customer.</Note>}

        {!customer ? <p className="rounded-md border px-4 py-6 text-center text-sm text-muted-foreground">Choose the customer to see what is still to dispatch.</p>
          : !rows.length ? <p className="rounded-md border px-4 py-6 text-center text-sm text-muted-foreground">Nothing is left to dispatch on the open POs of this customer. A product without a PO can be added below.</p>
          : <ul className="divide-y rounded-md border">{rows.map((r, n) => {
              const t = typed[r.key] ?? { qty: "", packing: "" }, sum = packed(t.packing), more = !!r.po && +t.qty > r.left, next = more ? rows.slice(n + 1).find((x) => x.po && x.part_id === r.part_id) : undefined;
              const first = n === 0 || rows[n - 1].po !== r.po;
              return (<Fragment key={r.key}>
                {first && <li data-dispatch-po={r.po_number} className="flex flex-wrap items-baseline justify-between gap-x-3 bg-muted/50 px-3 py-1.5 text-xs text-muted-foreground"><b className="font-mono text-sm font-semibold text-foreground">{r.po_number || "On no PO"}</b>{r.due && <span>by {dmy(r.due)}</span>}</li>}
                <li data-dispatch-row={r.code} data-of={r.po_number} className={cn("grid grid-cols-[minmax(0,1fr)_7rem_2.25rem] items-center gap-x-3 gap-y-2 px-3 py-2.5 sm:grid-cols-[minmax(0,1fr)_10rem_7rem_2.25rem]", +t.qty > 0 && "bg-accent/40")}>
                  <div className="col-span-3 min-w-0 text-sm sm:col-span-1"><PartText code={r.code} name={r.name} />
                    <span className="block text-xs text-muted-foreground">{r.po ? <><b className="font-medium text-foreground">{num(r.left)} left</b>{r.ready > 0 && `, ${num(r.ready)} ready`}</> : "Not on a PO"}</span>
                    {got[r.key] !== undefined && <span data-read={r.code} className={cn("flex items-center gap-1 text-xs", +t.qty === got[r.key] ? "text-primary" : "text-warning")}><ScanText className="h-3.5 w-3.5 shrink-0" />{+t.qty === got[r.key] ? "Read from the paper" : `${num(got[r.key])} was read from the paper`}</span>}</div>
                  <Input aria-label={`Packing of ${r.code}`} placeholder="16 x 18 + 1 x 33" title="Boxes x pieces. The quantity is added up from it." className="h-9" value={t.packing} onChange={(e) => type(r.key, { packing: e.target.value })} />
                  <Input aria-label={`Quantity of ${r.code}`} type="number" min={0} step="any" placeholder="0" className="h-9 text-right" value={t.qty} onChange={(e) => type(r.key, { qty: e.target.value })} />
                  {r.po ? <Button type="button" variant="ghost" size="sm" className="h-9 px-1 text-xs" title="All that is left" aria-label={`All that is left of ${r.code}`} onClick={() => type(r.key, { qty: String(r.left), packing: "" })}>All</Button>
                    : <Button type="button" variant="ghost" size="icon" className="h-9 w-9" aria-label={`Leave out ${r.code}`} onClick={() => { setExtra(extra.filter((x) => x.key !== r.key)); type(r.key, { qty: "", packing: "" }); }}><Trash2 className="h-4 w-4" /></Button>}
                  {(more || (sum !== null && +t.qty !== sum)) && <p className="col-span-full text-xs text-warning">{more ? <>{num(+t.qty - r.left)} more than is left on {r.po_number}.{next && <button type="button" className="ml-1.5 font-medium text-primary underline underline-offset-2" onClick={() => { type(next.key, { qty: String(+(typed[next.key]?.qty || 0) + +t.qty - r.left) }); type(r.key, { qty: String(r.left), packing: "" }); }}>Put them on {next.po_number}</button>}</>
                    : <>The packing adds up to {num(sum!)}{t.qty ? `, not ${num(+t.qty)}` : " and no quantity is entered"}.<button type="button" className="ml-1.5 font-medium text-primary underline underline-offset-2" onClick={() => type(r.key, { qty: String(sum) })}>Use {num(sum!)}</button></>}</p>}
                </li></Fragment>);
            })}</ul>}
        <PaperCheck list={list} entered={total} lines={open} onPart={pick} onLeave={(ids) => setOpen(open.filter((l) => !ids.includes(l.id)))} />
        {customer && !po && <AddPart onAdd={(p) => setExtra([...extra.filter((x) => x.part_id !== p.id), loose(p)])} />}

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Invoice number, if you have it" value={f.invoice} onChange={(e) => set({ ...f, invoice: e.target.value })} />
          <Field label="Invoice date" type="date" max={today()} value={f.invoice_date} onChange={(e) => set({ ...f, invoice_date: e.target.value })} />
          <Field label="Delivery note number" value={f.delivery} onChange={(e) => set({ ...f, delivery: e.target.value })} />
          <Field label="Note" value={f.note} onChange={(e) => set({ ...f, note: e.target.value })} />
        </div>
        <InvoiceBox inv={inv}>
          {check.to && customer && check.to !== customer && <Note>The invoice is to {check.toName}. Check the customer.</Note>}
          {!sent.length && customer && onIt.length > 0 && <button type="button" className="text-left text-xs font-medium text-primary underline underline-offset-2" onClick={() => setWaiting({ rows: onIt })}>Fill in the quantities from the invoice</button>}
          {!same.again && <Differ list={check.differ} />}
        </InvoiceBox>
        {same.note}{twice.note}
        {ask && <div role="alert" className="space-y-2 rounded-md border border-warning/40 bg-warning-wash px-3 py-2 text-sm"><p>{ask}.</p><label className="flex cursor-pointer items-center gap-2.5"><Checkbox checked={again} onCheckedChange={(v) => setAgain(v === true)} /> Yes, it is right</label></div>}
        <DialogFooter sticky className="gap-2">
          <span className="mr-auto self-center text-sm text-muted-foreground">{sent.length ? <><b className="text-foreground">{num(total)} pcs</b> in {plural(sent.length, "line")}{over ? ", more than ordered" : ""}</> : "Nothing entered yet"}{open.length > 0 && <span className="text-warning">. {plural(open.length, "line")} of the paper not entered</span>}</span>
          <Button type="button" variant="outline" onClick={close}>Cancel</Button><Button type="submit" disabled={!ok}>{save.isPending ? "Saving…" : "Save dispatch"}</Button>
        </DialogFooter>
      </form></div>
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

import { PasteHint } from "@/components/ui/paste-hint";
import { partsOf, tellPasted, usePasted } from "@/hooks/usePasted";
import { NEXT, offerNext } from "@/lib/next";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { Note, PaperButton, PaperPicture, usePaper } from "@/components/Paper/Paper";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Option, SearchPick } from "@/components/Plans/fields";
import { CustomerPo, useCustomerPos, useSaveCustomerPo } from "@/hooks/useCustomerPos";
import { useAddCustomer, useCustomers } from "@/hooks/useCustomers";
import { useAuth } from "@/contexts/AuthContext";
import { dmy, today } from "@/hooks/usePlans";
import { docKey, useCustomerPoTwins } from "@/hooks/useTwins";
import { useFinishedGoodParts } from "@/hooks/useProducts";
import { useSafeClose } from "@/hooks/useSafeClose";
import { supabase } from "@/integrations/supabase/client";
import { itemKey, KnownPart, matchCustomer, matchPart, plain, ReadPo, readPo } from "@/lib/po/readPo";
import { docFileProblem } from "@/lib/uploads";
import { cn } from "@/lib/utils";

interface Preset { customer_id?: string; part_id?: string; quantity?: number; due_on?: string }
interface Row { key: number; part_id: string; quantity: string; due_on: string; item?: string; code?: string; text?: string; warn?: string[]; unsure?: boolean }


/** Log a confirmed PO, by hand or from its file, or change one that is logged. */
/** One of many files that were uploaded together (CustomerPoStack): the form without its window, telling how far it is. */
export interface InStack { shown: boolean; say: (s: StackState) => void; onSaved: () => void; onSkip: () => void }
export interface StackState { reading: boolean; ok: boolean; /** Read without a doubt: may be saved together with the others. */ clear: boolean; twin: boolean; number: string; customer: string; customerName: string; about: string; submit: () => Promise<unknown> }
export function CustomerPoForm({ po, preset, file: first, onClose, stack }: { po?: CustomerPo; preset?: Preset; file?: File; onClose: () => void; stack?: InStack }) {
  const save = useSaveCustomerPo(), { data: customers = [] } = useCustomers(), { data: products = [], isSuccess: haveProducts } = useFinishedGoodParts(), { data: logged = [], isSuccess: haveLogged } = useCustomerPos();
  const [f, setF] = useState({ customer: po?.customer_id ?? preset?.customer_id ?? "", number: po?.po_number ?? "", date: po?.po_date ?? today(), notes: po?.notes ?? "" });
  const [rows, setRows] = useState<Row[]>(() => (po ? po.lines.map((l, i) => ({ key: i, part_id: l.part_id, quantity: String(l.quantity), due_on: l.due_on, item: l.customer_item ?? undefined })) : [{ key: 0, part_id: preset?.part_id ?? "", quantity: preset?.quantity ? String(preset.quantity) : "", due_on: preset?.due_on ?? "" }]));
  const [pasted, setPasted] = useState<KnownPart[]>([]), [touched, setTouched] = useState(false), [file, setFile] = useState<File | undefined>(first), [read, setRead] = useState<ReadPo | null>(null);
  const set = (v: Partial<typeof f>) => { setTouched(true); setF((o) => ({ ...o, ...v })); }, edit = (key: number, v: Partial<Row>) => { setTouched(true); setRows((r) => r.map((x) => (x.key === key ? { ...x, ...v } : x))); };
  const close = useSafeClose((touched || !!read) && !save.isPending, onClose), isNew = !po;

  // a customer that is not in the list yet: administrators add it here, everybody else only on the page Customers
  const add = useAddCustomer(), { isAdmin } = useAuth() as any, [fresh, setFresh] = useState<string | null>(null);
  const addCustomer = () => add.mutate({ name: fresh!, gst: read?.gstins.length === 1 ? read.gstins[0] : undefined }, { onSuccess: (id) => { set({ customer: id }); setFresh(null); toast.success("Customer added"); }, onError: (e: any) => toast.error(e?.message ?? "That could not be saved") });

  // read the file, here in the browser
  const { busy, doc, problem } = usePaper(file, (d) => {
    if (!isNew) return;
    const r = readPo(d.pages.map((p) => p.words), d.scan); setRead(r);
    setF((o) => ({ ...o, number: r.number || o.number, date: r.date || o.date }));
    if (r.lines.length) setRows(r.lines.map((l, i) => ({ key: Date.now() + i, part_id: "", quantity: l.quantity === null ? "" : String(l.quantity), due_on: l.due_on, item: itemKey(l), code: l.code, text: l.text, warn: l.warn })));
  });

  // the customer, once
  const known = useRef<ReadPo | null>(null);
  useEffect(() => {
    if (!read || known.current === read || !customers.length || !haveLogged) return;
    known.current = read;
    const earlier = new Map<string, string>(); for (const p of logged) if (p.sender_gstin && !earlier.has(p.sender_gstin)) earlier.set(p.sender_gstin, p.customer_id);
    const id = matchCustomer(read, customers as any[], earlier); if (id) setF((o) => ({ ...o, customer: id }));
  }, [read, customers, logged, haveLogged]);

  // the products: as chosen on an earlier PO of this customer, by our code, or by the type number
  const codes = useMemo(() => [...new Set((read?.lines ?? []).map((l) => l.code.toUpperCase().trim()).filter((c) => /^[A-Z0-9-]{3,30}$/.test(c)))], [read]);
  const { data: byCode = [], isFetched } = useQuery({ queryKey: ["parts", "codes-on-po", codes], enabled: codes.length > 0, queryFn: async () => { const { data, error } = await supabase.from("parts").select("id, part_code, name").in("part_code", codes).eq("is_active", true).neq("source_type", "MODEL"); if (error) throw error; return data as KnownPart[]; } });
  // boards are sold on their own too
  const { data: boards = [] } = useQuery({ queryKey: ["parts", "boards"], queryFn: async () => { const { data, error } = await supabase.from("parts").select("id, part_code, name").in("category", ["E", "EE"]).eq("is_active", true).order("part_code"); if (error) throw error; return data as KnownPart[]; } });
  const goods = useMemo(() => new Set((products as KnownPart[]).map((p) => p.id)), [products]);
  const learned = useMemo(() => { const m = new Map<string, string>(); for (const p of logged) if (p.customer_id === f.customer) for (const l of p.lines) if (l.customer_item && !m.has(plain(l.customer_item))) m.set(plain(l.customer_item), l.part_id); return m; }, [logged, f.customer]);
  useEffect(() => {
    if (!read || !haveProducts || !haveLogged || (codes.length > 0 && !isFetched)) return;
    setRows((r) => r.map((x) => { if (!x.item || (x.part_id && !x.unsure)) return x; const m = matchPart({ code: x.code ?? "", text: x.text ?? "" }, learned, byCode, products as KnownPart[]); return m ? { ...x, part_id: m.part_id, unsure: !m.sure } : x; }));
  }, [read, learned, byCode, products, haveProducts, haveLogged, codes, isFetched]);

  const options = useMemo(() => { const all = new Map<string, string>(); for (const p of products as KnownPart[]) all.set(p.id, `${p.part_code} ${p.name.trim()}`); for (const p of [...byCode, ...boards, ...pasted]) all.set(p.id, `${p.part_code} ${p.name.trim()}`); for (const p of logged) if (p.customer_id === f.customer || p.id === po?.id) for (const l of p.lines) if (l.parts && !all.has(l.part_id)) all.set(l.part_id, `${l.parts.part_code} ${l.parts.name.trim()}`); return [...all] as Option[]; }, [products, byCode, boards, pasted, logged, f.customer, po]);
  // rows copied from Excel: product, quantity, delivery date
  usePasted(async (list) => {
    try {
      const known = await partsOf(list), date = rows.find((r) => r.due_on)?.due_on ?? "", more = list.filter((r) => r.quantity).map((r, i): Row => ({ key: Date.now() + i, part_id: known.get(r.code)?.id ?? "", quantity: String(r.quantity), due_on: r.due || date, ...(known.has(r.code) ? {} : { item: [r.code, r.name].filter(Boolean).join(" "), code: r.code, text: r.name }) }));
      setTouched(true); setPasted((o) => [...o, ...known.values()]); setRows((old) => [...old.filter((r) => r.part_id || r.quantity || r.item), ...more]); tellPasted(more.length, more.filter((r) => !r.part_id).map((r) => r.item ?? ""), "product");
    } catch (e: any) { toast.error(e?.message ?? "The products could not be read"); }
  }, !stack || stack.shown);
  const twin = logged.find((p) => p.id !== po?.id && p.customer_id === f.customer && f.number.trim() && docKey(p.po_number) === docKey(f.number));
  const filled = rows.filter((r) => r.part_id || r.quantity || r.item), ok = !!f.customer && !!f.number.trim() && !!f.date && !twin && !busy && filled.length > 0 && filled.every((r) => r.part_id && +r.quantity > 0 && r.due_on);
  const like = useCustomerPoTwins(f.customer, ok ? filled.map((r) => ({ part_id: r.part_id, quantity: +r.quantity, due_on: r.due_on })) : [], po?.id).data?.[0];
  const what = () => ({ id: po?.id, customer_id: f.customer, po_number: f.number, po_date: f.date, notes: f.notes, file, gstin: read?.gstins.length === 1 ? read.gstins[0] : undefined, lines: filled.map((r) => ({ part_id: r.part_id, quantity: +r.quantity, due_on: r.due_on, customer_item: r.item })) }), submit = () => save.mutate(what(), { onSuccess: (id) => { if (stack) stack.onSaved(); else { onClose(); if (!po) offerNext(NEXT.customerPo(id, f.number.trim())); } } });
  const choose = (x?: File | null) => { if (!x) return; const p = docFileProblem(x); if (p) toast.error(p); else { setRead(null); setFile(x); } };
  const empty = !!read && !read.number && !read.lines.length;
  const doubt = !read || !!doc?.scan || !!problem || !!read.notes.length || !!like || !read.number || !read.date || filled.some((r) => r.unsure || !!r.warn?.length);
  const state: StackState = { reading: !!busy || (!read && !problem), ok, clear: ok && !doubt, twin: !!twin, number: f.number.trim(), customer: f.customer, customerName: (customers as any[]).find((c) => c.id === f.customer)?.name ?? "", about: `${filled.filter((r) => r.part_id).length} of ${filled.length} products, ${filled.reduce((n, r) => n + (+r.quantity || 0), 0).toLocaleString("en-IN")} pcs`, submit: () => save.mutateAsync(what()) };
  const told = JSON.stringify(state) + save.isPending;
  useEffect(() => { stack?.say(state); }, [told]); // eslint-disable-line react-hooks/exhaustive-deps

  const body = (
      <div className={cn("grid gap-4", file && "lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]")}>
        {file && <PaperPicture file={file} doc={doc} busy={busy} problem={problem} what="PO" />}
        <form className="min-w-0 space-y-4" onSubmit={(e) => { e.preventDefault(); if (ok && !save.isPending) submit(); }}>
          {file && busy && doc === null && <p className="text-sm text-muted-foreground">The form fills itself when the file is read.</p>}
          {(problem && doc || empty || !!read?.notes.length || (doc?.scan && read && !empty)) && (
            <div className="space-y-1 rounded-md border border-warning/30 bg-warning-wash px-3 py-2">
              {problem && doc && <Note>{problem}</Note>}
              {empty && !problem && <Note>No PO could be read in this file. Type it in beside the picture.</Note>}
              {doc?.scan && read && !empty && <Note>This is a scan or photo. Compare every number with the PO before you save.</Note>}
              {read?.notes.map((n) => <Note key={n}>{n}</Note>)}
            </div>
          )}
          <div className={cn("grid gap-3", file ? "sm:grid-cols-2" : "sm:grid-cols-3")}>
            <div className={cn("min-w-0 space-y-1", file && "sm:col-span-2")}>
              <SearchPick label="Customer" value={f.customer} onChange={(customer) => set({ customer })} options={(customers as any[]).map((c): Option => [c.id, c.name])} placeholder="Choose customer" />
              {read && !empty && !f.customer && customers.length > 0 && <Note>{read.buyers[0] ? `The PO is from ${read.buyers[0].replace(/\.$/, "")}. ${isAdmin ? "Choose the customer, or add it." : "Choose the customer; if it is not in the list, it is added on the page Customers first."}` : "The PO does not say clearly who sent it. Choose the customer."}</Note>}
              {isAdmin && !f.customer && (fresh === null
                ? <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={() => setFresh(read?.buyers[0]?.replace(/\.$/, "") ?? "")}><Plus className="h-3.5 w-3.5" /> Not in the list? Add the customer</Button>
                : <div className="flex items-end gap-2"><Field className="flex-1" label="Name of the new customer" value={fresh} autoFocus onChange={(e) => setFresh(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (fresh.trim().length > 2) addCustomer(); } }} /><Button type="button" disabled={fresh.trim().length < 3 || add.isPending} onClick={addCustomer}>Add</Button><Button type="button" variant="ghost" onClick={() => setFresh(null)}>Cancel</Button></div>)}
            </div>
            <div className="space-y-1"><Field label="PO number" value={f.number} onChange={(e) => set({ number: e.target.value })} />
              {twin ? <Note className="text-destructive">{twin.po_number} of {dmy(twin.po_date)} is logged already. It cannot be entered twice.</Note> : read && !empty && !read.number && <Note>Not found on the PO</Note>}</div>
            <div className="space-y-1"><Field label="PO date" type="date" max={today()} value={f.date} onChange={(e) => set({ date: e.target.value })} />{read && !empty && !read.date && <Note>Not found on the PO, today is filled in</Note>}</div>
          </div>
          <div className="space-y-2">
            {rows.map((r) => (
              <div key={r.key} data-po-line className={cn("space-y-1.5", r.item && "rounded-md border p-2.5")}>
                {r.item && <p className="text-xs text-muted-foreground">On the PO: <span className="text-foreground">{r.item}</span></p>}
                <div className={cn("grid grid-cols-[minmax(0,1fr)_auto] gap-2 sm:grid-cols-[minmax(0,1fr)_7rem_9.5rem_2.5rem] sm:items-end", !r.item && "rounded-md border p-2 sm:border-0 sm:p-0")}>
                  <SearchPick className="col-span-2 sm:col-span-1" label="Product" value={r.part_id} onChange={(part_id) => edit(r.key, { part_id, unsure: false })} options={options} placeholder="Choose a product" />
                  <Field label="Quantity" type="number" min={1} value={r.quantity} onChange={(e) => edit(r.key, { quantity: e.target.value })} />
                  <Field label="Deliver by" type="date" value={r.due_on} onChange={(e) => edit(r.key, { due_on: e.target.value })} />
                  <Button type="button" variant="ghost" size="icon" className="col-start-2 justify-self-end sm:col-start-auto" aria-label="Remove this product" disabled={rows.length === 1} onClick={() => { setTouched(true); setRows(rows.filter((x) => x.key !== r.key)); }}><Trash2 className="h-4 w-4" /></Button>
                </div>
                {r.item && read && !r.part_id && <Note>Choose which of your products this is. It is remembered for the next PO of this customer.</Note>}
                {r.part_id && haveProducts && !goods.has(r.part_id) && <p className="text-xs text-muted-foreground">A part, not a finished good. It is shown on Projections under “Parts ordered on their own”.</p>}
                {r.unsure && <Note>Best match by code. Check that it is the right product.</Note>}
                {r.item && read && !r.quantity && <Note>The quantity could not be read</Note>}
                {r.item && read && !r.due_on && <Note>The PO gives no delivery date</Note>}
                {r.warn?.map((w) => <Note key={w}>{w}</Note>)}
              </div>
            ))}
            {!file && <PasteHint of="product code, quantity and date" />}
            {read && !empty && !read.lines.length && <Note>The products could not be read. Type them in beside the PO.</Note>}
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => setRows([...rows, { key: Date.now(), part_id: "", quantity: "", due_on: rows[rows.length - 1]?.due_on ?? "" }])}><Plus className="h-4 w-4" /> Add product</Button>
              <PaperButton label={file || po?.file_path ? "Another file" : isNew ? "Fill from the PO file" : "Attach the PO"} name="PO file" onFiles={([x]) => { setRead(null); setFile(x); }} />
            </div>
          </div>
          {like && !twin && <div role="alert" className="rounded-md border border-warning/40 bg-warning-wash px-3 py-2"><Note>{like.po_number} of {dmy(like.po_date)} has the same products, quantities and dates. Save this one only if it is a second order.</Note></div>}
          <Field label="Note" value={f.notes} onChange={(e) => set({ notes: e.target.value })} />
          <DialogFooter sticky className="gap-2"><Button type="button" variant="outline" onClick={stack ? stack.onSkip : close}>{stack ? "Leave out" : "Cancel"}</Button><Button type="submit" disabled={!ok || save.isPending}>{save.isPending ? "Saving…" : stack ? "Save and next" : "Save PO"}</Button></DialogFooter>
        </form>
      </div>
  );
  if (stack) return <div hidden={!stack.shown}>{body}</div>;
  return (
    <Dialog open onOpenChange={(o) => !o && close()}><DialogContent className={cn("max-h-[94vh] overflow-y-auto", file ? "max-w-6xl" : "max-w-3xl")}
      onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); }} onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); choose(e.dataTransfer.files[0]); } }}>
      <DialogHeader><DialogTitle>{po ? `Change PO ${po.po_number}` : "Log a customer PO"}</DialogTitle><DialogDescription>{read && !empty ? "Filled from the file. Compare it with the PO, then save." : "A confirmed order. It is shown next to the projection for the same product and month."}</DialogDescription></DialogHeader>
      {body}
    </DialogContent></Dialog>
  );
}

import { tellPasted, usePasted } from "@/hooks/usePasted";
import { useHanded } from "@/lib/intake/hand";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Card, CardContent } from "@/components/ui/card";
import { usePurchaseOrders } from "@/hooks/usePurchaseOrders";
import { useToast } from "@/hooks/use-toast";
import { useReceive, useSplit } from "@/hooks/useReceive";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { PurchaseOrderWindow } from "@/components/Purchase/PurchaseOrderWindow";
import GRNFormHeader from "./GRNFormHeader";
import GRNFormInputs from "./GRNFormInputs";
import { ReceivedWires } from "@/components/Wires/WireText";
import GRNItemsTable, { type GRNItem } from "./GRNItemsTable";
import { ReceiveSplit, Sure } from "./ReceiveSplit";
import { EmptyState, Loading } from "@/components/ui/meter";
import { plural, today } from "@/hooks/usePlans";
import { Note, PaperButton, PaperPicture, StackBar, usePaper, usePaperStack } from "@/components/Paper/Paper";
import { InvoiceTwin } from "@/components/Paper/InvoiceTwin";
import { useInvoiceTwins } from "@/hooks/useTwins";
import { useVendors } from "@/hooks/useVendors";
import { type InvoiceMatch, matchInvoice, type OpenPo, readPo, type ReadPo } from "@/lib/po/readPo";
import { cn } from "@/lib/utils";

const APPROVED = ["APPROVED", "PARTIALLY_RECEIVED"];
const waitsFor = (po: any) => (po.purchase_order_items ?? []).some((i: any) => i.pending_quantity > 0);
/** The PO made first comes first: by its date, then by its number. */
const byMade = (a: any, b: any) => String(a.po_date).localeCompare(String(b.po_date)) || String(a.po_number).localeCompare(String(b.po_number), "en", { numeric: true });

const GRNForm = () => {
  const [selectedPO, setSelectedPO] = useState<string>("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [receivedDate, setReceivedDate] = useState(today());
  /** What came in, per line of the chosen PO. */
  const [came, setCame] = useState<Record<string, number>>({}), [splits, setSplits] = useState<Record<string, Record<string, number>>>({}), [editing, setEditing] = useState(""), [closing, setClosing] = useState<string[]>([]), [sure, setSure] = useState(false);
  /** Complete lines are shown when somebody asks for them. */
  const [whole, setWhole] = useState(false), [seePo, setSeePo] = useState(""), [delivery, setDelivery] = useState(() => crypto.randomUUID());

  const { data: purchaseOrders, refetch: refetchPOs, isLoading } = usePurchaseOrders();
  const { toast } = useToast(), { canAccessModule } = useAuth() as any;
  const receive = useReceive(), isSubmitting = receive.isPending;

  const clearLines = () => { setCame({}); setSplits({}); setEditing(""); setClosing([]); setSure(false); setWhole(false); setDelivery(crypto.randomUUID()); };
  const handlePOSelection = (poId: string, paper?: InvoiceMatch["found"]) => { clearLines(); setSelectedPO(poId); if (paper) setCame(Object.fromEntries([...paper].map(([id, l]) => [id, l.quantity ?? 0]))); };

  // From the vendor's invoice: the PO, the number and what came in. The person compares it with the paper and saves.
  const { vendors } = useVendors(), [file, setFile] = useState<File>(), [read, setRead] = useState<ReadPo | null>(null), [match, setMatch] = useState<InvoiceMatch | null>(null);
  const openPos = (): OpenPo[] => [...availablePOs].sort(byMade).map((po: any) => ({ id: po.id, done: !waitsFor(po), po_number: po.po_number, vendor_id: po.vendor_id, vendor: po.vendors?.name ?? "", lines: (po.purchase_order_items ?? []).map((i: any) => ({ id: i.id, part_id: i.part_id, part_code: i.parts?.part_code ?? "", name: i.parts?.name ?? "", pending: i.pending_quantity ?? i.quantity })).filter((l: any) => l.pending > 0 || !waitsFor(po)) }));
  const { busy, doc, problem } = usePaper(file, (d) => setRead(readPo(d.pages.map((p) => p.words), d.scan, "invoice")));
  useEffect(() => {
    if (!read || isLoading || !vendors.length) return;
    const m = matchInvoice(read, openPos(), vendors as any[]); setMatch(m);
    if (read.number) setInvoiceNumber(read.number);
    if (m.po) handlePOSelection(m.po.id, m.found);
  }, [read, isLoading, vendors.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const choosePO = (id: string) => { const po = openPos().find((p) => p.id === id); if (read && po) { const m = matchInvoice(read, [po], vendors as any[]), one = m.po ? m : { ...m, po, ...{ found: new Map() } }; setMatch({ ...one, po, how: null }); handlePOSelection(id, one.found); } else handlePOSelection(id); };
  const clearPaper = () => { setFile(undefined); setRead(null); setMatch(null); };
  // Many invoices at once: each is opened, compared and saved, then the next one.
  const stack = usePaperStack((f) => { setRead(null); setMatch(null); setSelectedPO(""); clearLines(); setInvoiceNumber(""); setAgain(false); setFile(f); });
  useHanded("invoice", (f) => stack.choose(f, false), !isLoading);
  const [again, setAgain] = useState(false), vendorOf = (purchaseOrders?.find((p) => p.id === selectedPO)?.vendor_id as string) || match?.vendor_id || "", { data: twins = [] } = useInvoiceTwins(vendorOf, invoiceNumber, selectedPO);
  const empty = !!read && !read.number && !read.lines.length;

  // Opened from a purchase order ("Receive material"): that PO is chosen already.
  const [params] = useSearchParams();
  const wantedPO = params.get("po");
  useEffect(() => {
    if (wantedPO && !selectedPO && purchaseOrders?.some((p) => p.id === wantedPO)) handlePOSelection(wantedPO);
  }, [wantedPO, purchaseOrders]); // eslint-disable-line react-hooks/exhaustive-deps

  const po: any = purchaseOrders?.find((p) => p.id === selectedPO), poOpen = !!po && waitsFor(po), approved = !po || APPROVED.includes(po.status);
  const lines: GRNItem[] = ((po?.purchase_order_items ?? []) as any[]).map((i) => ({ id: i.id, part_code: i.parts?.part_code ?? "", material_name: i.parts?.name ?? "", ordered: Number(i.quantity), pending: i.pending_quantity, came: came[i.id] ?? 0, paper: match?.po?.id === selectedPO ? match?.found.get(i.id) : undefined }));
  // What is complete already is out of the way, unless something came for it all the same.
  const items = lines.filter((i) => whole || !poOpen || i.pending > 0 || i.came > 0), complete = lines.length - items.length;
  // Any quantity can come in. The database lays it over this PO and the other open POs of the vendor, and says how far each one is.
  const input = lines.filter((i) => i.came > 0).map((i) => ({ item: i.id, quantity: i.came, ...(splits[i.id] && { split: splits[i.id] }) })), { rows, ready, error } = useSplit(input);
  const setQuantity = (id: string, quantity: number) => { setCame((old) => ({ ...old, [id]: quantity })); setSplits(({ [id]: _, ...rest }) => rest); setEditing((e) => (e === id ? "" : e)); setSure(false); };
  // The vendor's list copied from Excel: what was received, by part code.
  usePasted((list) => {
    const got = new Map(list.filter((r) => r.quantity !== null).map((r) => [r.code, r.quantity!])), codeOf = (i: any) => String(i.part_code).toUpperCase();
    lines.filter((i) => got.has(codeOf(i))).forEach((i) => setQuantity(i.id, got.get(codeOf(i))!)); tellPasted(lines.filter((i) => got.has(codeOf(i))).length, [...got.keys()].filter((c) => !lines.some((i) => codeOf(i) === c)), "line");
  }, lines.length > 0);
  const receiveAll = () => lines.filter((i) => i.pending > 0).forEach((i) => setQuantity(i.id, i.pending));

  const unsure = rows.some((r) => r.unsure), filled = input.length;
  const missing = !filled ? "Enter what came in." : rows.some((r) => r.gets < 0) ? "The split does not add up." : unsure && !sure ? "Tick that the quantity is right." : !invoiceNumber.trim() ? "Enter the invoice number." : "";
  const handleSubmit = () => {
    if (twins.length && !again) { toast({ title: "This invoice is received already", description: `${twins[0].grn_number}. Tick that this is other material if it is meant.`, variant: "destructive" }); return; }
    receive.mutate({ delivery, po: selectedPO, invoice: invoiceNumber.trim(), date: receivedDate, lines: input, shown: rows.filter((r) => r.gets > 0), close: closing.filter((id) => rows.some((r) => r.po_item === id && r.nearly)), again, sure }, {
      onSuccess: async () => {
        setSelectedPO(""); setInvoiceNumber(""); clearLines(); setReceivedDate(today()); setAgain(false);
        // Refresh PO data to update pending quantities: the next invoice may be for the same PO
        await refetchPOs();
        if (stack.waiting.length) stack.next(); else { clearPaper(); stack.stop(); }
      },
    });
  };

  // Every approved PO: more may come on one that is complete. Those that still wait for something come first.
  const availablePOs = (purchaseOrders ?? []).filter((p) => APPROVED.includes(p.status) && p.purchase_order_items?.length).sort((a, b) => +waitsFor(b) - +waitsFor(a)), waiting = availablePOs.filter(waitsFor).length;

  return (
    <Card>
      <GRNFormHeader
        onRefresh={() => refetchPOs()}
        isLoading={isLoading}
      />
      <CardContent className={cn("space-y-6", file && "grid gap-4 space-y-0 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]")}>
        {file && <PaperPicture file={file} doc={doc} busy={busy} problem={problem} what="invoice" />}
        <div className="min-w-0 space-y-5">
        <StackBar stack={stack} what="Invoice" />
        {!selectedPO && !file && <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed p-3"><PaperButton size="default" label="Fill from invoices" name="Invoice of the vendor" onFiles={(f) => stack.choose(f, false)} /><span className="text-sm text-muted-foreground">PDF or photo of the vendor's invoice or challan, one or many at once. It finds the PO and fills in what came. You check it and save.</span></div>}
        {file && !busy && (
          <div className="space-y-1.5 rounded-md border bg-muted/30 px-3 py-2 text-sm">
            {problem && doc && <Note>{problem}</Note>}
            {(empty || (problem && !doc)) ? <Note>Nothing could be read on this paper. Choose the PO and type it in beside the picture.</Note> : match && <>
              {match.po ? <p>{match.how === "number" ? "The PO number is on the invoice." : match.how === "vendor" ? <span className="text-warning">The PO number is not on the invoice. This is the PO of this vendor that fits best: check it.</span> : "Compared with the PO you chose."} {match.found.size} of {read!.lines.length} lines found on it.</p>
                : <Note>{match.vendor_id ? `No single PO of ${(vendors as any[]).find((v) => v.id === match.vendor_id)?.name} fits. Choose the PO, or receive it under “Without a PO”.` : "The vendor could not be read. Choose the PO."}</Note>}
              {!read!.number && <Note>The invoice number was not found. Type it in.</Note>}
              {doc?.scan && <Note>This is a scan or photo. Compare every number with the paper before you save.</Note>}
              {read!.notes.map((n) => <Note key={n}>{n}</Note>)}
              {match.po && match.rest.map((l, i) => <Note key={i}>Not found on this PO: {l.text}{l.quantity !== null && `, ${l.quantity.toLocaleString("en-IN")}`}</Note>)}
            </>}
            <div className="flex gap-2 pt-1"><PaperButton label={stack.total > 1 ? "Add files" : "Another file"} name="Invoice of the vendor" onFiles={(f) => stack.choose(f, stack.total > 1)} /><button type="button" className="text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground" onClick={() => (stack.total > 1 ? stack.next() : clearPaper())}>Remove the file</button></div>
          </div>
        )}
        <GRNFormInputs
          selectedPO={selectedPO}
          onPOSelection={choosePO}
          invoiceNumber={invoiceNumber}
          onInvoiceNumberChange={setInvoiceNumber}
          receivedDate={receivedDate}
          onReceivedDateChange={setReceivedDate}
          availablePOs={availablePOs}
          onSeePo={() => setSeePo(selectedPO)}
        />
        {!approved && <Note>{po.po_number} is not approved now, so nothing can be received on it.</Note>}

        <InvoiceTwin vendor={vendorOf} invoice={invoiceNumber} po={selectedPO} again={again} onAgain={setAgain} />

        {items.length > 0 && (
          <GRNItemsTable items={items} onQuantity={setQuantity} onReceiveAll={receiveAll}
            under={(i) => { const own = rows.filter((r) => r.item === i.id); return own.length > 0 && <ReceiveSplit rows={own} split={splits[i.id]} onSplit={(v) => { setSure(false); setSplits(({ [i.id]: _, ...rest }) => (v ? { ...rest, [i.id]: v } : rest)); }} editing={editing === i.id} onEditing={(v) => setEditing(v ? i.id : "")}
              closing={closing} onClosing={(id, on) => setClosing((c) => (on ? [...c, id] : c.filter((x) => x !== id)))} canClose={canAccessModule("purchase")} onSeePo={setSeePo} />; }}>
            {complete > 0 && <button type="button" className="text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground" onClick={() => setWhole(true)}>More came for a part that is complete ({plural(complete, "line")})</button>}
            {unsure && <Sure checked={sure} onChange={setSure} code={[...new Set(rows.filter((r) => r.unsure).map((r) => lines.find((i) => i.id === r.item)?.part_code))].join(", ")} />}
            {error && <Note>{error.message}</Note>}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted-foreground">{filled} of {items.length} lines came in. {missing}</p>
              <Button onClick={handleSubmit} disabled={!!missing || !ready || !approved || isSubmitting}>{isSubmitting ? "Saving…" : "Create GRN"}</Button>
            </div>
          </GRNItemsTable>
        )}

        <ReceivedWires po={selectedPO || null} />
        {!selectedPO && (isLoading ? <Loading className="justify-center py-12" />
          : waiting === 0 ? <EmptyState title="No PO is waiting for material" hint="A PO shows here once it is approved, until everything on it has come in." />
          : <EmptyState title="Choose the PO that came in" hint={`${plural(waiting, "approved PO")} with pending parts.`} />)}
        </div>
      </CardContent>
      {seePo && <PurchaseOrderWindow id={seePo} ids={[seePo]} onGo={setSeePo} onClose={() => setSeePo("")} />}
    </Card>
  );
};

export default GRNForm;

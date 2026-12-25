import { tellPasted, usePasted } from "@/hooks/usePasted";
import { useHanded } from "@/lib/intake/hand";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Card, CardContent } from "@/components/ui/card";
import { usePurchaseOrders } from "@/hooks/usePurchaseOrders";
import { useToast } from "@/hooks/use-toast";
import { useCreateGRN } from "@/hooks/useGRN";
import GRNFormHeader from "./GRNFormHeader";
import GRNFormInputs from "./GRNFormInputs";
import { ReceivedWires } from "@/components/Wires/WireText";
import GRNItemsTable from "./GRNItemsTable";
import { EmptyState, Loading } from "@/components/ui/meter";
import { plural, today } from "@/hooks/usePlans";
import { Note, PaperButton, PaperPicture, StackBar, usePaper, usePaperStack } from "@/components/Paper/Paper";
import { InvoiceTwin } from "@/components/Paper/InvoiceTwin";
import { useInvoiceTwins } from "@/hooks/useTwins";
import { useVendors } from "@/hooks/useVendors";
import { type InvoiceLine, type InvoiceMatch, matchInvoice, type OpenPo, readPo, type ReadPo } from "@/lib/po/readPo";
import { cn } from "@/lib/utils";

interface GRNItem {
  /** The PO line this receipt is against. Without it the PO's received/pending
   *  tracking cannot update - recalc_po_item_received returns early on NULL. */
  purchase_order_item_id: string;
  part_id: string;
  part_code: string;
  material_name: string;
  po_quantity: number;
  received_quantity: number;
  pending_quantity: number;
  /** What the invoice says for this line, when it was read from the paper. */
  paper?: InvoiceLine & { sure: boolean };
}

const GRNForm = () => {
  const [selectedPO, setSelectedPO] = useState<string>("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [receivedDate, setReceivedDate] = useState(today());
  const [grnItems, setGRNItems] = useState<GRNItem[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  
  const { data: purchaseOrders, refetch: refetchPOs, isLoading } = usePurchaseOrders();
  const { toast } = useToast();
  const createGRNMutation = useCreateGRN();

  const handlePOSelection = (poId: string, paper?: InvoiceMatch["found"]) => {
    setSelectedPO(poId);
    const po = purchaseOrders?.find(p => p.id === poId);
    if (po?.purchase_order_items) {
      const items: GRNItem[] = po.purchase_order_items
        .filter(item => (item.pending_quantity ?? item.quantity) > 0) // Only show items with pending quantities
        .map(item => ({
          purchase_order_item_id: item.id,
          part_id: item.part_id,
          part_code: item.parts?.part_code || '',
          material_name: item.parts?.name || '',
          po_quantity: item.quantity,
          received_quantity: paper?.get(item.id)?.quantity ?? 0,
          paper: paper?.get(item.id),
          pending_quantity: item.pending_quantity ?? item.quantity
        }));
      setGRNItems(items);
      
      if (items.length === 0) {
        toast({
          title: "No Pending Items",
          description: "All items in this purchase order have been fully received.",
          variant: "destructive",
        });
      }
    }
  };

  // From the vendor's invoice: the PO, the number and what came in. The person compares it with the paper and saves.
  const { vendors } = useVendors(), [file, setFile] = useState<File>(), [read, setRead] = useState<ReadPo | null>(null), [match, setMatch] = useState<InvoiceMatch | null>(null);
  const openPos = (): OpenPo[] => availablePOs.map((po: any) => ({ id: po.id, po_number: po.po_number, vendor_id: po.vendor_id, vendor: po.vendors?.name ?? "", lines: (po.purchase_order_items ?? []).map((i: any) => ({ id: i.id, part_id: i.part_id, part_code: i.parts?.part_code ?? "", name: i.parts?.name ?? "", pending: i.pending_quantity ?? i.quantity })).filter((l: any) => l.pending > 0) }));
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
  const stack = usePaperStack((f) => { setRead(null); setMatch(null); setSelectedPO(""); setGRNItems([]); setInvoiceNumber(""); setAgain(false); setFile(f); });
  useHanded("invoice", (f) => stack.choose(f, false), !isLoading);
  const [again, setAgain] = useState(false), vendorOf = (purchaseOrders?.find((p) => p.id === selectedPO)?.vendor_id as string) || match?.vendor_id || "", { data: twins = [] } = useInvoiceTwins(vendorOf, invoiceNumber, selectedPO);
  const empty = !!read && !read.number && !read.lines.length;

  // Opened from a purchase order ("Receive material"): that PO is chosen already.
  const [params] = useSearchParams();
  const wantedPO = params.get("po");
  useEffect(() => {
    if (wantedPO && !selectedPO && purchaseOrders?.some((p) => p.id === wantedPO)) handlePOSelection(wantedPO);
  }, [wantedPO, purchaseOrders]); // eslint-disable-line react-hooks/exhaustive-deps

  // More than pending is shown on the line itself, and the GRN cannot be created until it is right.
  const updateReceivedQuantity = (index: number, quantity: number) => setGRNItems(grnItems.map((item, i) => (i === index ? { ...item, received_quantity: quantity } : item)));
  // The vendor's list copied from Excel: what was received, by part code.
  usePasted((list) => {
    const got = new Map(list.filter((r) => r.quantity !== null).map((r) => [r.code, r.quantity!])), codeOf = (i: any) => String(i.part_code).toUpperCase();
    setGRNItems(grnItems.map((i) => (got.has(codeOf(i)) ? { ...i, received_quantity: got.get(codeOf(i))! } : i))); tellPasted(grnItems.filter((i) => got.has(codeOf(i))).length, [...got.keys()].filter((c) => !grnItems.some((i) => codeOf(i) === c)), "line");
  }, grnItems.length > 0);
  const receiveAll = () => setGRNItems(grnItems.map((item) => ({ ...item, received_quantity: item.pending_quantity })));

  const handleSubmit = async () => {
    if (!selectedPO || !invoiceNumber || grnItems.length === 0) {
      toast({
        title: "Missing Information",
        description: "Please select PO, enter invoice number and add items",
        variant: "destructive",
      });
      return;
    }

    if (twins.length && !again) { toast({ title: "This invoice is received already", description: `${twins[0].grn_number}. Tick that this is other material if it is meant.`, variant: "destructive" }); return; }

    // Check if any items have been received
    const hasReceivedItems = grnItems.some(item => item.received_quantity > 0);
    
    if (!hasReceivedItems) {
      toast({
        title: "No items received",
        description: "Please enter received quantities for at least one item",
        variant: "destructive",
      });
      return;
    }

    setIsSubmitting(true);
    
    try {
      const selectedPOData = purchaseOrders?.find(p => p.id === selectedPO);
      
      // Prepare data for the mutation
      const grnData = {
        purchase_order_id: selectedPO,
        vendor_id: selectedPOData?.vendor_id || '',
        received_date: receivedDate,
        invoice_number: invoiceNumber.trim(),
        items: grnItems.filter(item => item.received_quantity > 0).map(item => ({
          purchase_order_item_id: item.purchase_order_item_id,
          part_id: item.part_id,
          received_quantity: item.received_quantity
        }))
      };

      console.log('Submitting GRN data:', grnData);
      
      await createGRNMutation.mutateAsync(grnData);

      // Reset form on success
      setSelectedPO("");
      setInvoiceNumber("");
      setGRNItems([]);
      setReceivedDate(today());
      setAgain(false);

      // Refresh PO data to update pending quantities: the next invoice may be for the same PO
      await refetchPOs();
      if (stack.waiting.length) stack.next(); else { clearPaper(); stack.stop(); }

    } catch (error) {
      console.error('Error in GRN submission:', error);
      // Error handling is done by the mutation
    } finally {
      setIsSubmitting(false);
    }
  };

  // Enhanced filtering for available POs - only show APPROVED POs that have items with pending quantities > 0
  const availablePOs = purchaseOrders?.filter(po => {
    const validStatus = po.status === 'APPROVED' || po.status === 'PARTIALLY_RECEIVED';
    
    // Check if PO has any items with pending quantities
    const hasPendingItems = po.purchase_order_items?.some((item: any) => {
      const pending = item.pending_quantity ?? item.quantity;
      return pending > 0;
    });
    
    return validStatus && hasPendingItems;
  }) || [];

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
        />

        <InvoiceTwin vendor={vendorOf} invoice={invoiceNumber} po={selectedPO} again={again} onAgain={setAgain} />

        {grnItems.length > 0 && (
          <GRNItemsTable
            grnItems={grnItems}
            onQuantityUpdate={updateReceivedQuantity}
            onReceiveAll={receiveAll}
            onSubmit={handleSubmit}
            isSubmitting={isSubmitting}
            invoiceNumber={invoiceNumber}
          />
        )}

        <ReceivedWires po={selectedPO || null} />
        {selectedPO && grnItems.length === 0 && (
          <EmptyState title="Nothing is pending on this PO" hint="Everything on it has come in, or the pending lines were closed." />
        )}

        {!selectedPO && (isLoading ? <Loading className="justify-center py-12" />
          : availablePOs.length === 0 ? <EmptyState title="No PO is waiting for material" hint="A PO shows here once it is approved, until everything on it has come in." />
          : <EmptyState title="Choose the PO that came in" hint={`${plural(availablePOs.length, "approved PO")} with pending parts.`} />)}
        </div>
      </CardContent>
    </Card>
  );
};

export default GRNForm;

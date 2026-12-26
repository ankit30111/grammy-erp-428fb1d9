import { Eye } from "lucide-react";
import { Field, type Option, SearchPick } from "@/components/Plans/fields";
import { plural } from "@/hooks/usePlans";

interface GRNFormInputsProps {
  selectedPO: string;
  onPOSelection: (poId: string) => void;
  invoiceNumber: string;
  onInvoiceNumberChange: (invoice: string) => void;
  receivedDate: string;
  onReceivedDateChange: (date: string) => void;
  availablePOs: any[];
  onSeePo: () => void;
}

/** Which PO came in, with which invoice, on which day. The PO is found by its number or by the vendor. */
const GRNFormInputs = ({ selectedPO, onPOSelection, invoiceNumber, onInvoiceNumberChange, receivedDate, onReceivedDateChange, availablePOs, onSeePo }: GRNFormInputsProps) => {
  const options = availablePOs.map((po): Option => { const n = (po.purchase_order_items ?? []).filter((i: any) => i.pending_quantity > 0).length; return [po.id, `${po.po_number}, ${po.vendors?.name ?? "no vendor"} (${n ? `${plural(n, "part")} pending` : "everything came in"})`]; });
  return (
    <div className="grid gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-1"><SearchPick label="Purchase order" value={selectedPO} onChange={onPOSelection} options={options} placeholder="Type a PO number or a vendor" empty="No approved PO matches." />
        {selectedPO && <button type="button" className="inline-flex items-center gap-1.5 rounded-sm text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={onSeePo}><Eye className="h-4 w-4" /> See the PO</button>}</div>
      <Field label="Invoice number" value={invoiceNumber} onChange={(e) => onInvoiceNumberChange(e.target.value)} />
      <Field label="Received on" type="date" value={receivedDate} onChange={(e) => onReceivedDateChange(e.target.value)} />
    </div>
  );
};

export default GRNFormInputs;

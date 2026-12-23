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
}

/** Which PO came in, with which invoice, on which day. The PO is found by its number or by the vendor. */
const GRNFormInputs = ({ selectedPO, onPOSelection, invoiceNumber, onInvoiceNumberChange, receivedDate, onReceivedDateChange, availablePOs }: GRNFormInputsProps) => {
  const options = availablePOs.map((po): Option => [po.id, `${po.po_number}, ${po.vendors?.name ?? "no vendor"} (${plural((po.purchase_order_items ?? []).filter((i: any) => (i.pending_quantity ?? i.quantity) > 0).length, "part")} pending)`]);
  return (
    <div className="grid gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
      <SearchPick label="Purchase order" value={selectedPO} onChange={onPOSelection} options={options} placeholder="Type a PO number or a vendor" empty="No approved PO with pending parts matches." />
      <Field label="Invoice number" value={invoiceNumber} onChange={(e) => onInvoiceNumberChange(e.target.value)} />
      <Field label="Received on" type="date" value={receivedDate} onChange={(e) => onReceivedDateChange(e.target.value)} />
    </div>
  );
};

export default GRNFormInputs;

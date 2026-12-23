import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Card, CardContent } from "@/components/ui/card";
import { usePurchaseOrders } from "@/hooks/usePurchaseOrders";
import { useToast } from "@/hooks/use-toast";
import { useCreateGRN } from "@/hooks/useGRN";
import GRNFormHeader from "./GRNFormHeader";
import GRNFormInputs from "./GRNFormInputs";
import GRNItemsTable from "./GRNItemsTable";
import { EmptyState, Loading } from "@/components/ui/meter";
import { plural, today } from "@/hooks/usePlans";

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

  const handlePOSelection = (poId: string) => {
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
          received_quantity: 0,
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

  // Opened from a purchase order ("Receive material"): that PO is chosen already.
  const [params] = useSearchParams();
  const wantedPO = params.get("po");
  useEffect(() => {
    if (wantedPO && !selectedPO && purchaseOrders?.some((p) => p.id === wantedPO)) handlePOSelection(wantedPO);
  }, [wantedPO, purchaseOrders]); // eslint-disable-line react-hooks/exhaustive-deps

  // More than pending is shown on the line itself, and the GRN cannot be created until it is right.
  const updateReceivedQuantity = (index: number, quantity: number) => setGRNItems(grnItems.map((item, i) => (i === index ? { ...item, received_quantity: quantity } : item)));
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

      // Refresh PO data to update pending quantities
      refetchPOs();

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
      <CardContent className="space-y-6">
        <GRNFormInputs
          selectedPO={selectedPO}
          onPOSelection={handlePOSelection}
          invoiceNumber={invoiceNumber}
          onInvoiceNumberChange={setInvoiceNumber}
          receivedDate={receivedDate}
          onReceivedDateChange={setReceivedDate}
          availablePOs={availablePOs}
        />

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

        {selectedPO && grnItems.length === 0 && (
          <EmptyState title="Nothing is pending on this PO" hint="Everything on it has come in, or the pending lines were closed." />
        )}

        {!selectedPO && (isLoading ? <Loading className="justify-center py-12" />
          : availablePOs.length === 0 ? <EmptyState title="No PO is waiting for material" hint="A PO shows here once it is approved, until everything on it has come in." />
          : <EmptyState title="Choose the PO that came in" hint={`${plural(availablePOs.length, "approved PO")} with pending parts.`} />)}
      </CardContent>
    </Card>
  );
};

export default GRNForm;

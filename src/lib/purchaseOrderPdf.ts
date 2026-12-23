import { supabase } from "@/integrations/supabase/client";
import { generatePurchaseOrderFilename, generatePurchaseOrderPDF } from "@/utils/pdfTemplates";

async function make(id: string) {
  const { data: po, error } = await supabase
    .from("purchase_orders")
    .select("*, vendors:vendor_id ( name, address, contact_number, email ), purchase_order_items ( id, quantity, unit_price, line_total, parts:part_id ( name, part_code ) )")
    .eq("id", id)
    .single();
  if (error) throw error;
  const vendor = po.vendors as any;
  const pdf = generatePurchaseOrderPDF({
    poNumber: po.po_number,
    vendorName: vendor?.name || "Unknown vendor",
    vendorAddress: vendor?.address || "Address not available",
    vendorContact: vendor?.contact_number || vendor?.email || "Contact not available",
    expectedDeliveryDate: po.promised_delivery_date || new Date().toISOString(),
    items: (po.purchase_order_items ?? []).map((i: any) => ({ materialCode: i.parts?.part_code || "", materialName: i.parts?.name || "", quantity: i.quantity, unitPrice: i.unit_price || 0, totalPrice: i.line_total || 0 })),
    totalAmount: po.total_amount || 0,
    notes: po.notes || "",
    createdBy: "Purchase Department",
    createdAt: po.created_at,
  });
  return { pdf, name: generatePurchaseOrderFilename(po.po_number) };
}

export const downloadPurchaseOrder = async (id: string) => { const { pdf, name } = await make(id); pdf.save(name); };

/** Shows the PDF in a new tab. The tab is opened by the click itself, so the browser does not block it. */
export async function viewPurchaseOrder(id: string) {
  const tab = window.open("", "_blank");
  try {
    const { pdf } = await make(id);
    const url = URL.createObjectURL(await (await fetch(pdf.getDataURL())).blob());
    if (tab) tab.location.href = url; else window.location.href = url;
  } catch (e) { tab?.close(); throw e; }
}

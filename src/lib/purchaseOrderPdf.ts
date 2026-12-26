import { supabase } from "@/integrations/supabase/client";
import { bodyText, drawingText, endText } from "@/components/Wires/WireText";
import { loadPoWires, type PoWire } from "@/hooks/useWires";
import { downloadBytes, writeWorkbook } from "@/lib/xlsxLite";
import { generatePurchaseOrderFilename, generatePurchaseOrderPDF } from "@/utils/pdfTemplates";

/** Approved: only the copy saved with the PO, so a later change of a wire never shows on it. */
const printed = (wires: PoWire[], status: string) => (status === "PENDING_APPROVAL" ? wires : wires.filter((w) => w.saved_at));

async function make(id: string) {
  const { data: po, error } = await supabase
    .from("purchase_orders")
    .select("*, vendors:vendor_id ( name, address, contact_number, email ), purchase_order_items ( id, quantity, unit_price, line_total, parts:part_id ( name, part_code ) )")
    .eq("id", id)
    .single();
  if (error) throw error;
  const vendor = po.vendors as any, wires = printed(await loadPoWires(id), po.status);
  if (!vendor?.name) throw new Error("The vendor of this PO could not be read");
  const pdf = await generatePurchaseOrderPDF({
    poNumber: po.po_number,
    vendorName: vendor.name,
    vendorAddress: vendor.address || null,
    vendorContact: vendor.contact_number || vendor.email || null,
    expectedDeliveryDate: po.promised_delivery_date,
    currency: po.currency || "INR",
    items: (po.purchase_order_items ?? []).map((i: any) => ({ materialCode: i.parts?.part_code || "", materialName: i.parts?.name || "", quantity: Number(i.quantity), unitPrice: Number(i.unit_price ?? 0), totalPrice: Number(i.line_total ?? 0) })),
    wireSets: [...new Set(wires.map((w) => w.item_id))].map((item) => { const l = wires.filter((w) => w.item_id === item); return { title: `Inside ${l[0].set_code} ${l[0].set_name}: ${l.length} wires, for ${l[0].sets} sets`, lines: l.map((w) => ({ no: w.line_no, head: `${w.usage ?? "Wire"}   ${w.wire_code}`, qty: `${w.quantity} per set, ${w.total} in total`, end1: `End-1: ${endText(w.details, 1)}`, end2: `End-2: ${endText(w.details, 2)}`, body: `${bodyText(w.details)}. ${drawingText(w.details)}` })) }; }),
    totalAmount: Number(po.total_amount ?? 0),
    notes: po.notes || "",
    createdBy: "Purchase Department",
    orderDate: po.po_date,
  });
  return { pdf, name: generatePurchaseOrderFilename(po.po_number) };
}

/** The PO as a file, to share it from a phone. */
export const purchaseOrderFile = async (id: string) => { const { pdf, name } = await make(id); return new File([await (await fetch(pdf.getDataURL())).blob()], name, { type: "application/pdf" }); };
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

/** The same PO as an Excel file: the priced lines, and a sheet with every wire inside a wire set. */
export async function purchaseOrderExcel(id: string) {
  const { data: po, error } = await supabase.from("purchase_orders").select("po_number, po_date, status, currency, total_amount, vendors:vendor_id ( name ), purchase_order_items ( quantity, unit_price, line_total, parts:part_id ( name, part_code, uom ) )").eq("id", id).single();
  if (error) throw error;
  const wires = printed(await loadPoWires(id), po.status), items = (po.purchase_order_items ?? []) as any[], colours = (c: string[] | null) => c?.join(", ") ?? "";
  downloadBytes(writeWorkbook([
    { name: "Purchase order", header: ["PO", "Vendor", "Part code", "Part", "Quantity", "Unit", "Price", "Total"], widths: [16, 24, 12, 40, 10, 8, 12, 14],
      rows: [...items.map((i) => [po.po_number, (po.vendors as any)?.name, i.parts?.part_code, i.parts?.name, Number(i.quantity), i.parts?.uom, Number(i.unit_price) || null, Number(i.unit_price) ? Number(i.line_total ?? 0) : null]), ...(Number(po.total_amount) ? [["", "", "", "", "", "", `Total ${po.currency ?? "INR"}`, Number(po.total_amount)]] : [])] },
    ...(wires.length ? [{ name: "Wires in the sets", header: ["Wire set", "Line", "Usage", "Y code", "Qty per set", "Total qty", "End-1 connector", "End-1 sequence", "End-1 colours", "End-1 TT length (mm)", "Length (mm)", "Gauge", "OD (mm)", "Type", "Branched", "End-2 connector", "End-2 sequence", "End-2 colours", "End-2 TT length (mm)", "End-2 length (mm)", "Drawing", "Revision"],
      rows: wires.map((w) => { const d = w.details; return [w.set_code, w.line_no, w.usage, w.wire_code, Number(w.quantity), Number(w.total), d.end1, d.seq1, colours(d.colours1), d.tt1, d.length, d.gauge, d.od, d.type, d.branched == null ? "" : d.branched ? "Yes" : "No", d.end2, d.seq2, colours(d.colours2), d.tt2, d.length2 ?? d.length, d.drawing ? (d.drawing_pending ? "To be updated" : "Attached") : "None", d.revision]; }) }] : []),
  ]), `${po.po_number.replace(/[^A-Za-z0-9-]+/g, "-")}.xlsx`);
}

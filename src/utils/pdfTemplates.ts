import { PDFGenerator } from './pdfGenerator';
import { loadLetters } from '@/lib/paper';
import { format } from 'date-fns';

/** 3 Nov 2026 as 03-11-2026. A plain date is taken as it is written, a moment in the time of this computer. */
const day = (d: string) => format(new Date(d.length === 10 ? `${d}T00:00:00` : d), 'dd-MM-yyyy');
/** All the decimals that were entered, without the tail of a calculation (0.1 x 3 is 0.3). */
const exact = (n: number) => Number(Number(n).toFixed(6));
const qty = (n: number) => exact(n).toString();
const cents = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
/** An amount the way its currency is written: 1,20,500.00 in rupees, 120,500.00 in others. */
const figure = (n: number, currency: string, decimals = 2) => n.toLocaleString(currency === 'INR' ? 'en-IN' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: decimals });

export interface ProductionVoucherData {
  voucherNumber: string;
  productName: string;
  productionQuantity: number;
  scheduledDate: string | null;
  materials: Array<{
    materialCode: string;
    materialName: string;
    category: string;
    requiredQuantity: number;
    dispatchedQuantity: number;
    currentStock: number;
    sourceType: string;
  }>;
  dispatchedBy?: string;
  /** When it was sent, never the moment of printing. */
  dispatchedAt: string | null;
}

export interface PurchaseOrderData {
  wireSets?: { title: string; lines: { no: number; head: string; qty: string; end1: string; end2: string; body: string }[] }[];
  poNumber: string;
  vendorName: string;
  /** Left out of the paper when it is not known. */
  vendorAddress: string | null;
  vendorContact: string | null;
  /** The date that was agreed; null when there is none. */
  expectedDeliveryDate: string | null;
  currency: string;
  items: Array<{
    materialCode: string;
    materialName: string;
    quantity: number;
    unitPrice: number;
    totalPrice: number;
  }>;
  totalAmount: number;
  notes?: string;
  createdBy?: string;
  orderDate: string;
}

export const generateProductionVoucherPDF = async (data: ProductionVoucherData): Promise<PDFGenerator> => {
  const pdf = new PDFGenerator(await loadLetters());
  
  // Header
  pdf.addCompanyHeader();
  
  // Document title
  pdf.addDocumentTitle('Production Material Dispatch Voucher', data.voucherNumber);
  
  // Production details
  pdf.addSectionHeader('Production Order Details');
  pdf.addKeyValuePairs([
    { label: 'Voucher Number', value: data.voucherNumber },
    { label: 'Product Name', value: data.productName },
    { label: 'Production Quantity', value: qty(data.productionQuantity) },
    ...(data.scheduledDate ? [{ label: 'Scheduled Date', value: day(data.scheduledDate) }] : []),
    { label: 'Dispatched By', value: data.dispatchedBy || 'Store Department' },
    ...(data.dispatchedAt ? [{ label: 'Dispatch Date & Time', value: format(new Date(data.dispatchedAt), 'dd-MM-yyyy HH:mm') }] : [])
  ], 2);
  
  const isComplete = (m: { dispatchedQuantity: number; requiredQuantity: number }) => exact(m.dispatchedQuantity) >= exact(m.requiredQuantity);

  // Group materials by BOM type
  const groupedMaterials = data.materials.reduce((acc, material) => {
    // Was bom_type (sub_assembly / main_assembly / accessory), a column the rebuild
    // removed. The equivalent now lives on parts.source_type.
    const sourceType = material.sourceType || 'PURCHASED';
    const displayType = sourceType === 'ASSEMBLED_INLINE' ? 'In-line Assembly'
                      : sourceType === 'ASSEMBLED_STOCKED' ? 'Sub-assembly'
                      : 'Purchased';
    
    if (!acc[displayType]) {
      acc[displayType] = [];
    }
    acc[displayType].push(material);
    return acc;
  }, {} as Record<string, typeof data.materials>);
  
  // Materials table for each category
  Object.entries(groupedMaterials).forEach(([categoryName, materials]) => {
    pdf.addSectionHeader(`${categoryName} Materials`);
    
    const headers = [
      'Material Code',
      'Material Name', 
      'Category',
      'Required Qty',
      'Dispatched Qty',
      'Current Stock',
      'Status'
    ];
    
    const rows = materials.map(material => [
      material.materialCode,
      material.materialName,
      material.category,
      qty(material.requiredQuantity),
      qty(material.dispatchedQuantity),
      qty(material.currentStock),
      isComplete(material) ? 'Complete' : 'Partial'
    ]);
    
    pdf.addTable(headers, rows, { fontSize: 7, widths: [24, 52, 22, 19, 20, 18, 15] });
  });
  
  // Summary section
  pdf.addSectionHeader('Dispatch Summary');
  const totalMaterials = data.materials.length;
  const completeMaterials = data.materials.filter(isComplete).length;
  const totalDispatched = data.materials.reduce((sum, m) => sum + m.dispatchedQuantity, 0);
  
  pdf.addKeyValuePairs([
    { label: 'Total Materials', value: totalMaterials.toString() },
    { label: 'Complete Dispatches', value: completeMaterials.toString() },
    { label: 'Partial Dispatches', value: (totalMaterials - completeMaterials).toString() },
    { label: 'Total Quantity Dispatched', value: qty(totalDispatched) }
  ], 2);
  
  // Terms and conditions
  pdf.keepRoom(50);
  pdf.addSectionHeader('Terms & Conditions');
  const terms = [
    '1. All materials are dispatched as per BOM requirements and production schedule.',
    '2. Production department must verify received quantities and report any discrepancies immediately.',
    '3. Materials are to be used only for the specified production order.',
    '4. Any unused materials must be returned to store with proper documentation.',
    '5. This voucher serves as authorization for material usage in production.'
  ];
  
  pdf.addText(terms);
  
  // Signatures
  pdf.addSectionHeader('Authorizations');
  pdf.addKeyValuePairs([
    { label: 'Store Authorized By', value: '_________________________' },
    { label: 'Production Received By', value: '_________________________' },
    { label: 'Date', value: '_________________________' },
    { label: 'Signature', value: '_________________________' }
  ], 2);
  
  // Footer
  pdf.addFooter('Grammy Electronics - Production Material Dispatch Voucher');
  
  return pdf;
};

export const generatePurchaseOrderPDF = async (data: PurchaseOrderData): Promise<PDFGenerator> => {
  const pdf = new PDFGenerator(await loadLetters()), sign = data.currency === 'INR' ? '₹' : data.currency;
  // Rounded first and added then, so the three sums below add up to the paisa.
  const subtotal = cents(data.totalAmount), gst = cents(subtotal * 0.18), grandTotal = cents(subtotal + gst); // 18% GST
  const amount = (n: number) => `${sign} ${figure(n, data.currency)}`;
  /** Without a single price there is no total: 0.00 would read like an agreed price. */
  const priced = data.items.some((i) => i.unitPrice > 0);

  // Header
  pdf.addCompanyHeader();
  
  // Document title
  pdf.addDocumentTitle('Purchase Order', data.poNumber);
  
  // Vendor details
  pdf.addSectionHeader('Vendor Information');
  pdf.addKeyValuePairs([
    { label: 'Vendor Name', value: data.vendorName },
    ...(data.vendorAddress ? [{ label: 'Address', value: data.vendorAddress }] : []),
    ...(data.vendorContact ? [{ label: 'Contact', value: data.vendorContact }] : []),
    { label: 'Expected Delivery', value: data.expectedDeliveryDate ? day(data.expectedDeliveryDate) : 'To be agreed' }
  ], 2);
  
  // Order details
  pdf.addSectionHeader('Order Information');
  pdf.addKeyValuePairs([
    { label: 'PO Number', value: data.poNumber },
    { label: 'Order Date', value: day(data.orderDate) },
    { label: 'Created By', value: data.createdBy || 'Purchase Department' },
    ...(priced ? [{ label: 'Total Amount', value: amount(subtotal) }] : [])
  ], 2);
  
  // Items table
  pdf.addSectionHeader('Purchase Order Items');
  
  const headers = [
    'S.No',
    'Material Code',
    'Material Name',
    'Quantity',
    `Unit Price (${sign})`,
    `Total Price (${sign})`
  ];
  
  const rows = data.items.map((item, index) => [
    (index + 1).toString(),
    item.materialCode,
    item.materialName,
    qty(item.quantity),
    item.unitPrice > 0 ? figure(item.unitPrice, data.currency, 6) : '-',
    item.unitPrice > 0 ? figure(item.totalPrice, data.currency, 4) : '-'
  ]);
  
  pdf.addTable(headers, rows, { fontSize: 8, widths: [11, 27, 60, 22, 25, 25] });
  // Information for the vendor: these lines have no price and are not in the total.
  data.wireSets?.forEach((set) => pdf.addWireSet(set.title, set.lines));
  
  // Total summary
  if (priced) {
    pdf.addSectionHeader('Order Summary');
    pdf.addKeyValuePairs([
      { label: 'Subtotal', value: amount(subtotal) },
      { label: 'GST (18%)', value: amount(gst) },
      { label: 'Grand Total', value: amount(grandTotal) }
    ], 2);
  }

  // Notes
  if (data.notes) {
    pdf.addSectionHeader('Special Instructions');
    pdf.addText([data.notes]);
  }
  
  // Starts on a new page when it does not fit as a whole.
  pdf.keepRoom(55);
  // Terms and conditions
  pdf.addSectionHeader('Terms & Conditions');
  const terms = [
    '1. Please quote your best prices including all taxes and delivery charges.',
    '2. Delivery should be made as per the scheduled date mentioned above.',
    '3. All materials should be accompanied by proper quality certificates.',
    '4. Payment terms: 30 days from receipt of materials and invoice.',
    '5. Any deviation from specifications should be intimated immediately.',
    '6. This purchase order is subject to our standard terms and conditions.'
  ];
  
  pdf.addText(terms);
  
  // Signatures
  pdf.addSectionHeader('Authorizations');
  pdf.addKeyValuePairs([
    { label: 'Prepared By', value: '_________________________' },
    { label: 'Approved By', value: '_________________________' },
    { label: 'Purchase Manager', value: '_________________________' },
    { label: 'Date', value: '_________________________' }
  ], 2);
  
  // Footer
  pdf.addFooter('Grammy Electronics - Purchase Order');
  
  return pdf;
};

// Utility functions for filename generation
export const generateProductionVoucherFilename = (voucherNumber: string): string => {
  const timestamp = format(new Date(), 'yyyyMMdd_HHmm');
  return `Production_Voucher_${voucherNumber}_${timestamp}.pdf`;
};

export const generatePurchaseOrderFilename = (poNumber: string): string => {
  const timestamp = format(new Date(), 'yyyyMMdd_HHmm');
  return `Purchase_Order_${poNumber}_${timestamp}.pdf`;
};
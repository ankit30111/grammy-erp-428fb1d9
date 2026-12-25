import { tellPasted, usePasted } from '@/hooks/usePasted';
import { useHanded } from '@/lib/intake/hand';
import { PartCode } from "@/components/Parts/PartMarks";
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Trash2, Plus } from 'lucide-react';
import { VendorDropdown } from './VendorDropdown';
import { RawMaterialDropdown } from './RawMaterialDropdown';
import { useCreateGRN } from '@/hooks/useGRN';
import { useToast } from '@/hooks/use-toast';
import { useRawMaterials } from '@/hooks/useRawMaterials';
import { Note, PaperButton, PaperPicture, StackBar, usePaper, usePaperStack } from '@/components/Paper/Paper';
import { InvoiceTwin } from '@/components/Paper/InvoiceTwin';
import { useInvoiceTwins } from '@/hooks/useTwins';
import { useVendors } from '@/hooks/useVendors';
import { type InvoiceLine, lay, matchInvoice, readPo, type ReadPo } from '@/lib/po/readPo';
import { useEffect } from 'react';
import { entryUnitsFor, fmtQty, toStockQty } from '@/lib/units';

interface NonPOGRNItem {
  id: string;
  part_id: string;
  expected_quantity: number;
  received_quantity: number;
  /** Unit the bill is in: the part's stock unit, a related unit, or its purchase unit */
  unit: string;
}

export const NonPOGRNForm = () => {
  const [vendorId, setVendorId] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [receivedDate, setReceivedDate] = useState(new Date().toISOString().split('T')[0]);
  const [items, setItems] = useState<NonPOGRNItem[]>([]);
  const [newItem, setNewItem] = useState({
    part_id: '',
    expected_quantity: 0,
    received_quantity: 0,
    unit: '',
  });

  const { mutate: createGRN, isPending } = useCreateGRN();
  const { toast } = useToast();
  const { rawMaterials } = useRawMaterials();

  // From the vendor's invoice or challan: vendor, number and every line whose part is recognised.
  const { vendors } = useVendors(), [file, setFile] = useState<File>(), [read, setRead] = useState<ReadPo | null>(null), [rest, setRest] = useState<InvoiceLine[]>([]), [said, setSaid] = useState<Record<string, InvoiceLine & { sure: boolean }>>({});
  const { busy, doc, problem } = usePaper(file, (d) => setRead(readPo(d.pages.map((p) => p.words), d.scan, 'invoice')));
  const [again, setAgain] = useState(false), { data: twins = [] } = useInvoiceTwins(vendorId, invoiceNumber);
  const stack = usePaperStack((f) => { setRead(null); setItems([]); setRest([]); setSaid({}); setVendorId(''); setInvoiceNumber(''); setAgain(false); setFile(f); });
  useHanded('invoice-no-po', (f) => stack.choose(f, false));
  useEffect(() => {
    if (!read || !rawMaterials.length || !vendors.length) return;
    if (read.number) setInvoiceNumber(read.number);
    const v = matchInvoice(read, [], vendors as any[]).vendor_id; if (v) setVendorId(v);
    const { found, rest } = lay(read, rawMaterials.map((m: any) => ({ id: m.id, part_id: m.id, part_code: m.part_code, name: m.name, pending: 0 }))); setRest(rest); setSaid(Object.fromEntries(found));
    setItems([...found].filter(([, l]) => l.quantity).map(([id, l]) => ({ id: `p${id}`, part_id: id, expected_quantity: l.quantity!, received_quantity: l.quantity!, unit: defaultUnit(id) })));
  }, [read, rawMaterials.length, vendors.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // The vendor's list copied from Excel: part code and quantity.
  usePasted((list) => {
    const byCode = new Map(rawMaterials.map((m: any) => [String(m.part_code).toUpperCase(), m])), good = list.filter((r) => byCode.has(r.code) && r.quantity! > 0);
    setItems((old) => [...old.filter((o) => !good.some((r) => byCode.get(r.code)!.id === o.part_id)), ...good.map((r, i) => ({ id: `${Date.now()}-${i}`, part_id: byCode.get(r.code)!.id, expected_quantity: r.quantity!, received_quantity: r.quantity!, unit: (byCode.get(r.code) as any).uom ?? 'PCS' }))]); tellPasted(good.length, list.filter((r) => !good.includes(r)).map((r) => r.code || r.name), 'part');
  });
  const addItem = () => {
    if (!newItem.part_id || newItem.expected_quantity <= 0) {
      toast({
        title: "Invalid Item",
        description: "Please select a material and enter a valid quantity",
        variant: "destructive",
      });
      return;
    }

    const materialExists = items.some(item => item.part_id === newItem.part_id);
    if (materialExists) {
      toast({
        title: "Duplicate Material",
        description: "This material has already been added",
        variant: "destructive",
      });
      return;
    }

    const item: NonPOGRNItem = {
      id: Date.now().toString(),
      part_id: newItem.part_id,
      expected_quantity: newItem.expected_quantity,
      received_quantity: newItem.received_quantity || newItem.expected_quantity,
      unit: newItem.unit || defaultUnit(newItem.part_id),
    };

    setItems(prev => [...prev, item]);
    setNewItem({
      part_id: '',
      expected_quantity: 0,
      received_quantity: 0,
      unit: '',
    });
  };

  const removeItem = (itemId: string) => {
    setItems(prev => prev.filter(item => item.id !== itemId));
  };

  const updateItemQuantity = (itemId: string, field: 'expected_quantity' | 'received_quantity', value: number) => {
    setItems(prev => prev.map(item => 
      item.id === itemId ? { ...item, [field]: value } : item
    ));
  };

  const handleSubmit = async () => {
    if (!vendorId) {
      toast({
        title: "Missing Vendor",
        description: "Please select a vendor",
        variant: "destructive",
      });
      return;
    }

    if (!invoiceNumber) {
      toast({
        title: "Missing Invoice",
        description: "Please enter an invoice number",
        variant: "destructive",
      });
      return;
    }

    if (twins.length && !again) {
      toast({ title: "This invoice is received already", description: `${twins[0].grn_number}. Tick that this is other material if it is meant.`, variant: "destructive" });
      return;
    }

    if (items.length === 0) {
      toast({
        title: "No Items",
        description: "Please add at least one material item",
        variant: "destructive",
      });
      return;
    }

    const hasReceivedItems = items.some(item => item.received_quantity > 0);
    if (!hasReceivedItems) {
      toast({
        title: "No Received Items",
        description: "Please enter received quantities for at least one item",
        variant: "destructive",
      });
      return;
    }

    const grnData = {
      vendor_id: vendorId,
      received_date: receivedDate,
      invoice_number: invoiceNumber.trim(),
      // Stock is always posted in the part's own unit; what the bill said is kept too.
      items: items.filter(item => item.received_quantity > 0).map(item => {
        const part = getMaterialInfo(item.part_id) ?? {};
        const stockUnit = ((part as any).uom || 'PCS').toUpperCase();
        const inOther = item.unit && item.unit !== stockUnit;
        return {
          part_id: item.part_id,
          expected_quantity: toStockQty(item.expected_quantity, item.unit, part as any),
          received_quantity: toStockQty(item.received_quantity, item.unit, part as any),
          received_uom: inOther ? item.unit : null,
          received_in_uom: inOther ? item.received_quantity : null,
        };
      }),
    };

    console.log('Submitting Non-PO GRN data:', grnData);

    createGRN(grnData, {
      onSuccess: () => {
        // Reset form
        setVendorId('');
        setInvoiceNumber('');
        setReceivedDate(new Date().toISOString().split('T')[0]);
        setItems([]); setRead(null); setRest([]); setSaid({}); setAgain(false);
        if (stack.waiting.length) stack.next(); else stack.stop();
        setNewItem({
          part_id: '',
          expected_quantity: 0,
          received_quantity: 0,
          unit: '',
        });
      },
    });
  };

  const getMaterialInfo = (materialId: string) => {
    return rawMaterials.find(m => m.id === materialId);
  };
  /** Bills usually come in the purchase unit when a part has one (KG, ROLL...). */
  const defaultUnit = (materialId: string) => {
    const units = entryUnitsFor((getMaterialInfo(materialId) ?? {}) as any);
    const m: any = getMaterialInfo(materialId);
    const pu = (m?.purchase_uom || '').toUpperCase();
    return units.find(u => u.unit === pu)?.unit ?? units[0].unit;
  };
  const unitSelect = (materialId: string, value: string, onChange: (u: string) => void, id: string) => {
    const units = entryUnitsFor((getMaterialInfo(materialId) ?? {}) as any);
    return (
      <select
        id={id}
        aria-label="Unit"
        className="h-10 w-full rounded-md border border-input bg-card px-2 text-sm"
        value={value || defaultUnit(materialId)}
        disabled={!materialId}
        onChange={(e) => onChange(e.target.value)}
      >
        {units.map(u => <option key={u.unit} value={u.unit}>{u.unit}{u.hint ? ` (${u.hint})` : ''}</option>)}
      </select>
    );
  };
  const intoStock = (item: NonPOGRNItem) => {
    const part: any = getMaterialInfo(item.part_id) ?? {};
    const stockUnit = (part.uom || 'PCS').toUpperCase();
    return item.unit === stockUnit ? null : `${fmtQty(toStockQty(item.received_quantity, item.unit, part))} ${stockUnit} into stock`;
  };

  const selectedMaterialIds = items.map(item => item.part_id);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Create GRN Without Purchase Order</CardTitle>
      </CardHeader>
      <CardContent className={file ? "grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]" : undefined}>
        {file && <PaperPicture file={file} doc={doc} busy={busy} problem={problem} what="invoice" />}
        <div className="min-w-0 space-y-6">
        <StackBar stack={stack} what="Invoice" />
        <div className="space-y-1.5 rounded-lg border border-dashed p-3">
          <div className="flex flex-wrap items-center gap-3"><PaperButton size="default" label={stack.total > 1 ? "Add files" : file ? "Another file" : "Fill from invoices"} name="Invoice of the vendor" onFiles={(f) => stack.choose(f, stack.total > 1)} />{!file && <span className="text-sm text-muted-foreground">PDF or photo of the vendor's invoice or challan, one or many at once. You check each and save.</span>}</div>
          {read && !busy && <>{!read.lines.length && <Note>No lines could be read on this paper. Type them in beside the picture.</Note>}{doc?.scan && read.lines.length > 0 && <Note>This is a scan or photo. Compare every number with the paper before you save.</Note>}{!vendorId && <Note>The vendor could not be read. Choose the vendor.</Note>}{!read.number && <Note>The invoice number was not found. Type it in.</Note>}{rest.map((l, i) => <Note key={i}>Choose the part for: {l.text}{l.quantity !== null && `, ${l.quantity.toLocaleString("en-IN")}`}</Note>)}</>}
        </div>
        <InvoiceTwin vendor={vendorId} invoice={invoiceNumber} again={again} onAgain={setAgain} />
        {/* Basic Information */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="space-y-2">
            <Label htmlFor="vendor">Vendor *</Label>
            <VendorDropdown
              value={vendorId}
              onValueChange={setVendorId}
              placeholder="Select vendor"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="invoice">Invoice Number *</Label>
            <Input
              id="invoice"
              value={invoiceNumber}
              onChange={(e) => setInvoiceNumber(e.target.value)}
              placeholder="Enter invoice number"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="date">Received Date *</Label>
            <Input
              id="date"
              type="date"
              value={receivedDate}
              onChange={(e) => setReceivedDate(e.target.value)}
            />
          </div>
        </div>

        {/* Add New Item */}
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Add Material</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
              <div className="space-y-2">
                <Label>Material *</Label>
                <RawMaterialDropdown
                  value={newItem.part_id}
                  onValueChange={(value) => setNewItem(prev => ({ ...prev, part_id: value, unit: defaultUnit(value) }))}
                  excludeIds={selectedMaterialIds}
                  placeholder="Select material"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="grn-new-unit">Unit (as on bill)</Label>
                {unitSelect(newItem.part_id, newItem.unit, (u) => setNewItem(prev => ({ ...prev, unit: u })), 'grn-new-unit')}
              </div>
              <div className="space-y-2">
                <Label>Expected Qty *</Label>
                <Input
                  type="number"
                  min="0" step="any"
                  value={newItem.expected_quantity || ''}
                  onChange={(e) => setNewItem(prev => ({ 
                    ...prev, 
                    expected_quantity: parseFloat(e.target.value) || 0 
                  }))}
                  placeholder="0"
                />
              </div>
              <div className="space-y-2">
                <Label>Received Qty</Label>
                <Input
                  type="number"
                  min="0"
                  value={newItem.received_quantity || ''}
                  onChange={(e) => setNewItem(prev => ({ 
                    ...prev, 
                    received_quantity: parseFloat(e.target.value) || 0 
                  }))}
                  placeholder="Auto-fill from expected"
                />
              </div>
              <div className="flex items-end">
                <Button onClick={addItem} className="w-full">
                  <Plus className="h-4 w-4 mr-2" />
                  Add Item
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Items Table */}
        {items.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Materials</CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Material Code</TableHead>
                    <TableHead>Material Name</TableHead>
                    <TableHead>Expected Qty</TableHead>
                    <TableHead>Received Qty</TableHead>
                    <TableHead>Unit</TableHead>
                    <TableHead>Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((item) => {
                    const material = getMaterialInfo(item.part_id);
                    return (
                      <TableRow key={item.id}>
                        <TableCell><PartCode code={material?.part_code} /></TableCell>
                        <TableCell>{material?.name}{said[item.part_id] && <span className="block space-y-0.5 text-xs text-muted-foreground">On the invoice: {said[item.part_id].text}{!said[item.part_id].sure && <Note>Best match by name. Check that it is this part.</Note>}{said[item.part_id].warn.map((w) => <Note key={w}>{w.replace("on the PO", "on the invoice")}</Note>)}</span>}</TableCell>
                        <TableCell>
                          <Input
                            type="number"
                            min="0" step="any"
                            value={item.expected_quantity}
                            onChange={(e) => updateItemQuantity(item.id, 'expected_quantity', parseFloat(e.target.value) || 0)}
                            className="w-20"
                          />
                        </TableCell>
                        <TableCell>
                          <Input
                            type="number"
                            min="0"
                            max={item.expected_quantity}
                            value={item.received_quantity}
                            onChange={(e) => updateItemQuantity(item.id, 'received_quantity', parseFloat(e.target.value) || 0)}
                            className="w-24"
                          />
                        </TableCell>
                        <TableCell>
                          <div className="w-44">
                            {unitSelect(item.part_id, item.unit, (u) => setItems(prev => prev.map(i => i.id === item.id ? { ...i, unit: u } : i)), `grn-unit-${item.id}`)}
                          </div>
                          {intoStock(item) && <div className="text-xs text-muted-foreground mt-1">{intoStock(item)}</div>}
                        </TableCell>
                        <TableCell>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => removeItem(item.id)}
                            className="text-destructive hover:text-destructive"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>

              <div className="flex justify-end mt-4">
                <Button
                  onClick={handleSubmit}
                  disabled={isPending || items.length === 0}
                  className="min-w-[120px]"
                >
                  {isPending ? "Creating..." : "Create GRN"}
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {items.length === 0 && (
          <div className="text-center py-8 text-muted-foreground">
            <p>No materials added yet</p>
            <p className="text-sm">Add materials above to create the GRN</p>
          </div>
        )}
        </div>
      </CardContent>
    </Card>
  );
};
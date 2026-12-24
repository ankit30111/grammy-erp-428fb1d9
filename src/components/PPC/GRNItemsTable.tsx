import { PartCode } from "@/components/Parts/PartMarks";
import { CheckCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { QtyInput } from "@/components/ui/qty-input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { num } from "@/hooks/usePlans";
import { Note } from "@/components/Paper/Paper";
import type { InvoiceLine } from "@/lib/po/readPo";

interface GRNItem {
  purchase_order_item_id?: string;
  part_id: string;
  part_code: string;
  material_name: string;
  po_quantity: number;
  received_quantity: number;
  pending_quantity: number;
  paper?: InvoiceLine & { sure: boolean };
}

interface GRNItemsTableProps {
  grnItems: GRNItem[];
  onQuantityUpdate: (index: number, quantity: number) => void;
  /** Everything that is pending came in: one click instead of one number per line. */
  onReceiveAll: () => void;
  onSubmit: () => void;
  isSubmitting: boolean;
  invoiceNumber: string;
}

const GRNItemsTable = ({ grnItems, onQuantityUpdate, onReceiveAll, onSubmit, isSubmitting, invoiceNumber }: GRNItemsTableProps) => {
  const filled = grnItems.filter((i) => i.received_quantity > 0).length, tooMany = grnItems.some((i) => i.received_quantity > i.pending_quantity);
  const missing = !filled ? "Enter what came in." : tooMany ? "More came in than is pending on a line." : !invoiceNumber.trim() ? "Enter the invoice number." : "";

  return (
    <div className="space-y-4">
      <div className="overflow-hidden rounded-lg border">
        <Table className="max-sm:[&_td]:px-2.5 max-sm:[&_th]:px-2.5">
          <TableHeader>
            <TableRow>
              <TableHead>Part</TableHead><TableHead className="hidden text-right sm:table-cell">Ordered</TableHead><TableHead className="text-right">Pending</TableHead>
              <TableHead className="w-32 text-right sm:w-44">
                <span className="flex items-center justify-end gap-2">Came in<Button type="button" variant="outline" size="sm" className="h-8 px-2.5 text-[13px]" onClick={onReceiveAll} title="Fill in the pending quantity on every line"><CheckCheck className="h-3.5 w-3.5" /> All</Button></span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {grnItems.map((item, index) => { const over = item.received_quantity > item.pending_quantity; return (
              <TableRow key={item.purchase_order_item_id ?? item.part_id}>
                <TableCell><PartCode code={item.part_code} className="text-sm font-medium" /><span className="block text-sm text-muted-foreground">{item.material_name}</span>
                  {item.paper && <span className="mt-1 block space-y-0.5 text-xs text-muted-foreground"><span className="block">On the invoice: <span className="text-foreground">{item.paper.text}</span></span>{!item.paper.sure && <Note>Best match by name. Check that it is this part.</Note>}{item.paper.quantity === null && <Note>The quantity could not be read</Note>}{item.paper.warn.map((w) => <Note key={w}>{w.replace("on the PO", "on the invoice")}</Note>)}</span>}</TableCell>
                <TableCell className="hidden text-right sm:table-cell">{num(item.po_quantity)}</TableCell>
                <TableCell className="text-right font-medium">{num(item.pending_quantity)}</TableCell>
                <TableCell className="text-right">
                  <QtyInput aria-label={`Came in, ${item.part_code}`} aria-invalid={over} className={`ml-auto w-24 text-right sm:w-32 ${over ? "border-destructive" : ""}`} value={item.received_quantity} onChange={(n) => onQuantityUpdate(index, n)} />
                  {over && <span className="mt-1 block text-xs text-destructive">Only {num(item.pending_quantity)} pending</span>}
                </TableCell>
              </TableRow>); })}
          </TableBody>
        </Table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">{filled} of {grnItems.length} lines came in. {missing}</p>
        <Button onClick={onSubmit} disabled={!!missing || isSubmitting}>{isSubmitting ? "Saving…" : "Create GRN"}</Button>
      </div>
    </div>
  );
};

export default GRNItemsTable;

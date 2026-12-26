import { Fragment, type ReactNode } from "react";
import { PartCode } from "@/components/Parts/PartMarks";
import { CheckCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { QtyInput } from "@/components/ui/qty-input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { num } from "@/hooks/usePlans";
import { Note } from "@/components/Paper/Paper";
import type { InvoiceLine } from "@/lib/po/readPo";

export interface GRNItem {
  /** The PO line on the paper. */
  id: string;
  part_code: string;
  material_name: string;
  ordered: number;
  pending: number;
  came: number;
  /** What the invoice says for this line, when it was read from the paper. */
  paper?: InvoiceLine & { sure: boolean };
}

interface GRNItemsTableProps {
  items: GRNItem[];
  onQuantity: (id: string, quantity: number) => void;
  /** Everything that is pending came in: one click instead of one number per line. */
  onReceiveAll: () => void;
  /** Under a line: how far its POs are with what came in. */
  under: (item: GRNItem) => ReactNode;
  children: ReactNode;
}

const GRNItemsTable = ({ items, onQuantity, onReceiveAll, under, children }: GRNItemsTableProps) => (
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
          {items.map((item) => { const more = item.came > 0 && under(item); return (
            <Fragment key={item.id}>
              <TableRow className={more ? "border-b-0" : undefined}>
                <TableCell><PartCode code={item.part_code} className="text-sm font-medium" /><span className="block text-sm text-muted-foreground">{item.material_name}</span>
                  {item.paper && <span className="mt-1 block space-y-0.5 text-xs text-muted-foreground"><span className="block">On the invoice: <span className="text-foreground">{item.paper.text}</span></span>{!item.paper.sure && <Note>Best match by name. Check that it is this part.</Note>}{item.paper.quantity === null && <Note>The quantity could not be read</Note>}{item.paper.warn.map((w) => <Note key={w}>{w.replace("on the PO", "on the invoice")}</Note>)}</span>}</TableCell>
                <TableCell className="hidden text-right sm:table-cell">{num(item.ordered)}</TableCell>
                <TableCell className="text-right font-medium">{item.pending ? num(item.pending) : "—"}</TableCell>
                <TableCell className="text-right"><QtyInput aria-label={`Came in, ${item.part_code}`} className="ml-auto w-24 text-right sm:w-32" value={item.came} onChange={(n) => onQuantity(item.id, n)} /></TableCell>
              </TableRow>
              {more && <TableRow className="hover:bg-transparent"><TableCell colSpan={4} className="pt-0">{more}</TableCell></TableRow>}
            </Fragment>); })}
        </TableBody>
      </Table>
    </div>
    {children}
  </div>
);

export default GRNItemsTable;

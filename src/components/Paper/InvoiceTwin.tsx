import { Checkbox } from "@/components/ui/checkbox";
import { dmy } from "@/hooks/usePlans";
import { useInvoiceTwins } from "@/hooks/useTwins";

/** The same invoice of the same vendor was received before: said at once, and saved again only when somebody ticks that it is meant. */
export function InvoiceTwin({ vendor, invoice, po, again, onAgain }: { vendor: string; invoice: string; po?: string; again: boolean; onAgain: (v: boolean) => void }) {
  const { data = [] } = useInvoiceTwins(vendor, invoice, po);
  if (!data.length) return null;
  return (
    <div role="alert" data-invoice-twin className="space-y-2 rounded-md border border-warning/40 bg-warning-wash px-3 py-2 text-sm">
      <p><b className="font-medium">Invoice {invoice.trim()} is received already:</b> {data.slice(0, 3).map((g) => `${g.grn_number} on ${dmy(g.received_date)}${g.po_number ? `, ${g.po_number}` : ""}`).join("; ")}.</p>
      <label className="flex cursor-pointer items-start gap-2.5"><Checkbox className="mt-0.5" checked={again} onCheckedChange={(v) => onAgain(!!v)} /> This is other material on the same invoice</label>
    </div>
  );
}

import { NEXT, offerNext } from "@/lib/next";
import { usePoPriceRises } from "@/hooks/usePrices";
import { useState } from "react";
import { Check } from "lucide-react";
import { toast } from "sonner";
import { AccessDenied } from "@/components/Auth/AccessDenied";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { EmptyState, Loading } from "@/components/ui/meter";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PurchaseOrderWindow } from "@/components/Purchase/PurchaseOrderWindow";
import { useAsked } from "@/hooks/useAsked";
import { dmy, num, plural } from "@/hooks/usePlans";
import { useApprovePos, usePosToApprove } from "@/hooks/usePurchaseOrder";
import { isPermissionError } from "@/lib/permissions";
import { showRow } from "@/lib/showRow";

/** The purchase orders that wait. Tick several and approve them together, or open one and go through them. */
export function PurchaseOrderApprovals() {
  const { data: pos = [], isLoading, error } = usePosToApprove(), approve = useApprovePos();
  const [ticked, setTicked] = useState<Set<string>>(new Set()), [sure, setSure] = useState(false);
  const { data: rises = [] } = usePoPriceRises(pos.map((p) => p.id)), dearer = (id: string) => rises.filter((r) => r.po_id === id);
  // The list is fixed while a window is open: an approved PO leaves the page, not the round.
  const [open, setOpen] = useState<{ id: string; ids: string[] } | null>(null);
  const start = (id: string) => setOpen({ id, ids: pos.map((p) => p.id) });
  useAsked("open", start, !isLoading);

  if (isPermissionError(error)) return <AccessDenied area="Purchase orders to approve" variant="inline" />;
  if (error) return <p className="py-10 text-center text-sm">{(error as any).message}</p>;
  if (isLoading) return <Loading className="p-4">Purchase orders…</Loading>;
  const chosen = pos.filter((p) => ticked.has(p.id)), all = pos.length > 0 && chosen.length === pos.length;
  const tick = (id: string) => { const n = new Set(ticked); if (!n.delete(id)) n.add(id); setTicked(n); setSure(false); };
  const run = () => approve.mutate(chosen.map((p) => p.id), { onSuccess: () => { offerNext(chosen.length === 1 ? NEXT.poApproved(chosen[0].id, chosen[0].po_number) : NEXT.posApproved(chosen.length)); setTicked(new Set()); setSure(false); }, onError: () => setSure(false) });
  const value = (p: any) => (Number(p.total_amount) ? `${p.currency && p.currency !== "INR" ? `${p.currency} ` : "₹"}${num(p.total_amount)}` : "No prices yet");

  return (
    <>
      <Card><CardContent className="p-0">
        {!pos.length ? <EmptyState title="Nothing to approve" hint="Every purchase order has been decided." /> : (
          <Table>
            <TableHeader><TableRow>
              <TableHead className="w-10 pr-0"><Checkbox aria-label="Choose all" checked={all ? true : chosen.length ? "indeterminate" : false} onCheckedChange={() => { setTicked(new Set(all ? [] : pos.map((p) => p.id))); setSure(false); }} /></TableHead>
              <TableHead>PO</TableHead><TableHead className="hidden md:table-cell">Vendor</TableHead><TableHead className="hidden lg:table-cell">Parts</TableHead><TableHead className="hidden sm:table-cell">Delivery by</TableHead><TableHead className="text-right">Value</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {pos.map((p) => { const lines = p.purchase_order_items ?? []; return (
                <TableRow key={p.id} data-row={p.id} data-state={ticked.has(p.id) ? "selected" : undefined} className="cursor-pointer" onClick={() => start(p.id)}>
                  <TableCell className="pr-0" onClick={(e) => e.stopPropagation()}><Checkbox aria-label={`Choose ${p.po_number}`} checked={ticked.has(p.id)} onCheckedChange={() => tick(p.id)} /></TableCell>
                  <TableCell><button type="button" className="whitespace-nowrap font-mono font-medium">{p.po_number}</button>{p.is_import && <Badge variant="outline" className="ml-2">Import</Badge>}<span className="block text-xs text-muted-foreground">{dmy(p.po_date)}</span><span className="block text-sm md:hidden">{p.vendors?.name}</span></TableCell>
                  <TableCell className="hidden text-sm md:table-cell">{p.vendors?.name}</TableCell>
                  <TableCell className="hidden max-w-[22rem] text-sm lg:table-cell"><span className="line-clamp-2">{lines.slice(0, 3).map((i: any) => i.parts?.name?.trim() || i.parts?.part_code).join(", ")}{lines.length > 3 && ` and ${lines.length - 3} more`}</span></TableCell>
                  <TableCell className="hidden whitespace-nowrap text-sm sm:table-cell">{p.promised_delivery_date ? dmy(p.promised_delivery_date) : "Not set"}</TableCell>
                  <TableCell className="whitespace-nowrap text-right">{value(p)}{dearer(p.id).length > 0 && <span data-po-dearer className="block text-xs text-warning">{plural(dearer(p.id).length, "price")} went up</span>}</TableCell>
                </TableRow>); })}
            </TableBody>
          </Table>
        )}
      </CardContent></Card>
      {chosen.length > 0 && (
        <div className="sticky bottom-4 z-10 mt-4 flex flex-wrap items-center gap-3 rounded-xl border bg-card px-4 py-3 shadow-lg">
          <span className="mr-auto text-sm font-medium">{plural(chosen.length, "PO")} chosen</span>
          <Button variant="ghost" onClick={() => { setTicked(new Set()); setSure(false); }}>Clear</Button>
          <Button disabled={approve.isPending} onClick={() => (sure ? run() : setSure(true))}><Check className="h-4 w-4" /> {approve.isPending ? "Approving…" : sure ? "Click again to approve" : `Approve ${chosen.length}`}</Button>
        </div>
      )}
      {open && <PurchaseOrderWindow queue id={open.id} ids={open.ids} onGo={(id) => setOpen({ ...open, id })} onClose={() => { showRow(open.id); setOpen(null); }} />}
    </>
  );
}

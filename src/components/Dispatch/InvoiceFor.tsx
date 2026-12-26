import { useMemo, useState } from "react";
import { ChevronRight, Loader2, Plus } from "lucide-react";
import { StackBar, usePaper, type usePaperStack } from "@/components/Paper/Paper";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PartText } from "@/components/Plans/fields";
import { useCustomers } from "@/hooks/useCustomers";
import type { Dispatch } from "@/hooks/useDispatch";
import { dmy, num } from "@/hooks/usePlans";
import { docKey } from "@/hooks/useTwins";
import { differences, productsOn } from "@/lib/intake/ourInvoice";
import { matchCustomer, type ReadPo, readPo } from "@/lib/po/readPo";

/** An invoice of ours that was dropped somewhere: which dispatch is it for? Those without a file, the best match first. */
export function InvoiceFor({ file, dispatches, stack, onDispatch, onNew, onClose }: { file: File; dispatches: Dispatch[]; stack: ReturnType<typeof usePaperStack>; onDispatch: (id: string) => void; onNew: () => void; onClose: () => void }) {
  const [read, setRead] = useState<ReadPo | null>(null), [all, setAll] = useState(false), { data: customers = [], isSuccess } = useCustomers();
  const { busy, doc, problem } = usePaper(file, (d) => setRead(readPo(d.pages.map((p) => p.words), d.scan, "invoice")));
  const reading = !!busy || (!read && !problem);
  const customer = read && isSuccess ? matchCustomer(read, customers as any[], new Map()) : "", name = (customers as any[]).find((c) => c.id === customer)?.name;
  const found = useMemo(() => dispatches.filter((d) => d.status !== "CANCELLED" && !d.invoice_path && d.lines.length > 0 && (!customer || d.customer_id === customer)).map((d) => {
    const items = d.lines.map((l) => ({ part_id: l.part_id, code: l.parts?.part_code ?? "", name: l.parts?.name ?? "", quantity: Number(l.quantity) })), known = items.map((i) => ({ id: i.part_id, part_code: i.code, name: i.name }));
    const on = read ? productsOn(read, known) : null, wrong = on ? differences(on, items, known) : [], number = !!read?.number && docKey(d.invoice_number) === docKey(read.number), same = !!on && on.found.size > 0 && !on.open.length && !wrong.length;
    return { d, items, wrong, number, same, score: (number ? 4 : 0) + (same ? 3 : on?.found.size ? 1 : 0) };
  }).sort((a, b) => b.score - a.score), [dispatches, customer, read]);
  const good = found.filter((x) => x.score > 0), rows = all || !good.length ? found.slice(0, 50) : good;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent className="max-h-[94vh] max-w-2xl overflow-y-auto" data-invoice-for>
      <DialogHeader><DialogTitle className="px-6 sm:px-0">Which dispatch is this invoice for?</DialogTitle><DialogDescription>{reading ? "Reading the invoice" : [read?.number, read?.date && dmy(read.date), name].filter(Boolean).join(", ") || problem || file.name}</DialogDescription></DialogHeader>
      <StackBar stack={stack} what="Invoice" />
      {reading ? <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> {busy || "Opening the file"}</p> : <>
        {doc && <img src={doc.pages[0].picture} alt="The invoice" className="max-h-40 w-full rounded border object-cover object-top" />}
        {!rows.length ? <p className="rounded-md border px-4 py-6 text-center text-sm text-muted-foreground">Every dispatch{name ? ` to ${name}` : ""} has its invoice file already.</p>
          : <ul className="divide-y rounded-md border">{rows.map(({ d, items, wrong, number, same }) => (
            <li key={d.id}><button type="button" data-for={d.dispatch_number} className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm hover:bg-accent/50" onClick={() => onDispatch(d.id)}>
              <span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-x-2 gap-y-1"><b className="font-mono font-medium">{d.dispatch_number}</b><span className="text-muted-foreground">{dmy(d.dispatch_date)}</span>{number ? <Badge>Has this number</Badge> : same && <Badge>Same products and pieces</Badge>}</span>
                {!name && <span className="block">{d.customers?.name}</span>}
                {items.slice(0, 3).map((i, k) => <span key={k} className="block"><PartText code={i.code} name={i.name} /> <span className="text-xs text-muted-foreground">{num(i.quantity)}</span></span>)}{items.length > 3 && <span className="block text-xs text-muted-foreground">and {items.length - 3} more</span>}
                {wrong.length > 0 && <span className="block text-xs text-warning">{wrong[0]}</span>}</span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" /></button></li>))}</ul>}
        {!all && good.length > 0 && found.length > good.length && <Button type="button" variant="link" size="sm" className="h-auto justify-self-start p-0" onClick={() => setAll(true)}>Show the other {num(found.length - good.length)} without a file</Button>}
      </>}
      <DialogFooter className="gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="button" variant="outline" onClick={onNew}><Plus className="h-4 w-4" /> It is a new dispatch</Button></DialogFooter>
    </DialogContent></Dialog>
  );
}

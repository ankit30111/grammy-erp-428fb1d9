import { Fragment, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronDown, Copy, Pencil } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Empty, Field, Option, PartText, Pick, SearchPick, useParam } from "@/components/Plans/fields";
import { useAuth } from "@/contexts/AuthContext";
import { usePurchaseOrders } from "@/hooks/usePurchaseOrders";
import { dmy, num, partsBy, Plan, planName, plural, today, usePlans, useSetPoLine } from "@/hooks/usePlans";
import { cn } from "@/lib/utils";
import { EditablePurchaseOrders } from "./EditablePurchaseOrders";

const APPROVED = ["APPROVED", "PARTIALLY_RECEIVED"];
const pending = (i: any) => Number(i.pending_quantity);
const When = ({ d }: { d: string }) => (d ? <span className={cn("whitespace-nowrap", d < today() && "font-medium text-destructive")}>{dmy(d)}</span> : <>—</>);

/** Every purchase order, one row each. A row opens its lines and what can be done with them. */
export function PurchaseOrderRegister() {
  const nav = useNavigate(), { canAccessModule } = useAuth() as any, canBuy = canAccessModule("purchase");
  const { data: orders = [], isLoading } = usePurchaseOrders(), { data: plans = [] } = usePlans(), setLine = useSetPoLine();
  const [plan, setPlan] = useParam("plan"), [show, setShow] = useParam("show", "open"), [vendor, setVendor] = useParam("vendor");
  const [q, setQ] = useState(""), [open, setOpen] = useState(""), [sure, setSure] = useState(""), [text, setText] = useState(""), [edit, setEdit] = useState("");
  const byPlan = useMemo(() => new Map(plans.map((p) => [p.id, p])), [plans]), t = q.trim().toLowerCase();
  const needed = (po: any, i: any): string => po.promised_delivery_date ?? (byPlan.get(i.production_plan_id) ? partsBy(byPlan.get(i.production_plan_id) as Plan) : "");
  const isOpen = (po: any, i: any) => APPROVED.includes(po.status) && pending(i) > 0;
  const isLate = (po: any, i: any) => isOpen(po, i) && !!needed(po, i) && needed(po, i) < today();

  const rows = useMemo(() => (orders as any[]).map((po) => {
    const items = (po.purchase_order_items ?? []) as any[], todo = items.filter((i) => isOpen(po, i));
    const names = [...new Set(items.map((i) => (byPlan.get(i.production_plan_id) as Plan | undefined)?.parts?.name?.trim() ?? "Not for a plan"))];
    return { po, items, todo, late: items.filter((i) => isLate(po, i)).length, plans: names.join(", ") || "—", needed: todo.map((i) => needed(po, i)).filter(Boolean).sort()[0] ?? "" };
  }), [orders, byPlan]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = rows.filter((r) => (!plan || r.items.some((i) => (plan === "none" ? !i.production_plan_id : i.production_plan_id === plan))) && (!vendor || r.po.vendor_id === vendor)
    && (show === "all" || (show === "open" ? r.todo.length > 0 : show === "late" ? r.late > 0 : show === "waiting" ? r.po.status === "PENDING_APPROVAL" : !r.todo.length && r.po.status !== "PENDING_APPROVAL"))
    && (!t || `${r.po.po_number} ${r.po.vendors?.name} ${r.items.map((i) => `${i.parts?.part_code} ${i.parts?.name}`).join(" ")}`.toLowerCase().includes(t)));
  const vendors = [...new Map(rows.map((r) => [r.po.vendor_id, r.po.vendors?.name ?? "—"])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const planOptions = (first: string): Option[] => [["", first], ...plans.filter((p) => p.status === "OPEN").map((p): Option => [p.id, planName(p)])];

  const badge = (r: (typeof rows)[number]) => (r.po.status === "PENDING_APPROVAL" ? <Badge variant="warning">To approve</Badge> : r.po.status === "CANCELLED" ? <Badge variant="outline">Cancelled</Badge> : r.late ? <Badge variant="destructive">{r.late} late</Badge> : r.todo.length ? <Badge variant="secondary">Open</Badge> : <Badge variant="outline">Closed</Badge>);
  const lineBadge = (po: any, i: any) => (po.status === "PENDING_APPROVAL" ? <Badge variant="warning">To approve</Badge> : i.closed_at ? <Badge variant="secondary">Closed short</Badge> : !pending(i) ? <Badge variant="outline">Received</Badge> : isLate(po, i) ? <Badge variant="destructive">Late</Badge> : <Badge variant="secondary">{i.received_quantity > 0 ? "Part received" : "Open"}</Badge>);
  const remind = async (r: (typeof rows)[number]) => {
    const msg = `Hello ${r.po.vendors?.name},\nThese parts are pending on ${r.po.po_number}:\n${r.todo.map((i) => { const d = needed(r.po, i); return `- ${i.parts?.part_code} ${i.parts?.name ?? ""}: ${num(pending(i))} of ${num(i.quantity)}${d ? (d < today() ? ", needed urgently" : `, needed by ${dmy(d)}`) : ""}`; }).join("\n")}\nPlease confirm the dispatch date.\nGrammy Acoustics`;
    try { await navigator.clipboard.writeText(msg); toast.success("Reminder copied. Paste it in WhatsApp."); } catch { setText(msg); }
  };
  const close = (po: any, i: any) => canBuy && isOpen(po, i) && <Button size="sm" variant="ghost" className="whitespace-nowrap" disabled={setLine.isPending} onClick={() => { if (sure !== i.id) return setSure(i.id); setLine.mutate({ id: i.id, close: true }, { onSuccess: () => toast.success("Closed. The pending quantity is back in the shortage list.") }); setSure(""); }}>{sure === i.id ? "Click again" : "Close short"}</Button>;
  const link = (i: any) => (canBuy ? <Pick small label={`Plan for ${i.parts?.part_code}`} value={byPlan.get(i.production_plan_id)?.status === "OPEN" ? i.production_plan_id : ""} onChange={(v) => setLine.mutate({ id: i.id, plan_id: v || null }, { onSuccess: () => toast.success("Saved") })} options={planOptions("Not for a plan")} /> : <span className="text-sm">{byPlan.get(i.production_plan_id) ? planName(byPlan.get(i.production_plan_id)) : "Not for a plan"}</span>);

  const detail = (r: (typeof rows)[number]) => (
    <div className="space-y-3 bg-muted/30 p-3 sm:p-4">
      <ul className="divide-y rounded-md border bg-card md:hidden">{r.items.map((i) => (
        <li key={i.id} className="space-y-2 p-3 text-sm"><div className="flex items-start justify-between gap-2"><span className="min-w-0"><PartText code={i.parts?.part_code} name={i.parts?.name} /></span>{lineBadge(r.po, i)}</div>
          <p>{num(pending(i))} pending of {num(i.quantity)}{needed(r.po, i) && <>, needed on <When d={needed(r.po, i)} /></>}</p>{link(i)}{close(r.po, i)}</li>))}</ul>
      <div className="hidden overflow-hidden rounded-md border bg-card md:block"><Table>
        <TableHeader><TableRow><TableHead>Part</TableHead><TableHead>Plan</TableHead><TableHead className="text-right">Ordered</TableHead><TableHead className="text-right">Received</TableHead><TableHead className="text-right">Pending</TableHead><TableHead>Needed on</TableHead><TableHead>Status</TableHead><TableHead /></TableRow></TableHeader>
        <TableBody>{r.items.map((i) => (
          <TableRow key={i.id}><TableCell className="min-w-[11rem] text-sm"><PartText code={i.parts?.part_code} name={i.parts?.name} /></TableCell><TableCell className="min-w-[12.5rem]">{link(i)}</TableCell>
            <TableCell className="text-right tabular-nums">{num(i.quantity)}</TableCell><TableCell className="text-right tabular-nums">{i.received_quantity ? num(i.received_quantity) : "—"}</TableCell><TableCell className="text-right font-medium tabular-nums">{pending(i) ? num(pending(i)) : "—"}</TableCell>
            <TableCell className="text-sm"><When d={needed(r.po, i)} /></TableCell><TableCell className="whitespace-nowrap">{lineBadge(r.po, i)}</TableCell><TableCell className="text-right">{close(r.po, i)}</TableCell></TableRow>))}
        </TableBody></Table></div>
      {r.po.notes && <p className="text-sm text-muted-foreground">{r.po.notes}</p>}
      <div className="flex flex-wrap gap-2">
        {r.po.status === "PENDING_APPROVAL" ? <Button size="sm" onClick={() => nav("/approvals?tab=purchase-orders")}>Open approvals</Button>
          : r.todo.length > 0 && <><Button size="sm" onClick={() => nav(`/grn?tab=create&po=${r.po.id}`)}>Receive material</Button><Button size="sm" variant="outline" onClick={() => remind(r)}><Copy className="h-4 w-4" /> Copy reminder for vendor</Button></>}
        <Button size="sm" variant="outline" onClick={() => setEdit(r.po.id)}><Pencil className="h-4 w-4" /> Open this PO</Button>
      </div>
    </div>
  );
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Pick label="Show" value={show} onChange={setShow} options={[["open", "Pending"], ["late", "Late"], ["waiting", "Waiting for approval"], ["closed", "Closed"], ["all", "All"]]} />
        <Pick label="Plan" value={plan} onChange={setPlan} options={[...planOptions("All plans"), ["none", "Not for a plan"]]} />
        <SearchPick label="Vendor" value={vendor} onChange={setVendor} options={[["", "All vendors"], ...(vendors as Option[])]} />
        <Field label="Search" placeholder="PO number, part or vendor" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <p className="text-sm text-muted-foreground">{plural(shown.length, "PO")}, {plural(shown.reduce((n, r) => n + r.todo.length, 0), "line")} pending</p>
      <Card><CardContent className="p-0"><Table>
        <TableHeader><TableRow><TableHead className="w-8 pr-0" /><TableHead>PO</TableHead><TableHead className="hidden md:table-cell">Vendor</TableHead><TableHead className="hidden lg:table-cell">Plan</TableHead><TableHead className="hidden sm:table-cell">Needed on</TableHead><TableHead className="text-right">Lines pending</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
        <TableBody>
          {!shown.length && <Empty cols={7}>{isLoading ? "Loading…" : "No PO matches."}</Empty>}
          {shown.map((r) => { const on = open === r.po.id; return (
            <Fragment key={r.po.id}>
              <TableRow className="cursor-pointer" data-po={r.po.po_number} onClick={() => setOpen(on ? "" : r.po.id)}>
                <TableCell className="pr-0"><button type="button" aria-expanded={on} aria-label={`Lines of ${r.po.po_number}`} className="block"><ChevronDown className={cn("h-4 w-4 transition-transform", on && "rotate-180")} /></button></TableCell>
                <TableCell><span className="whitespace-nowrap font-mono font-medium">{r.po.po_number}</span><span className="block text-xs text-muted-foreground">{dmy(r.po.po_date)}</span><span className="block text-sm md:hidden">{r.po.vendors?.name}</span></TableCell>
                <TableCell className="hidden text-sm md:table-cell">{r.po.vendors?.name}</TableCell><TableCell className="hidden text-sm lg:table-cell">{r.plans}</TableCell><TableCell className="hidden text-sm sm:table-cell"><When d={r.needed} /></TableCell>
                <TableCell className="text-right tabular-nums">{r.todo.length} of {r.items.length}</TableCell><TableCell className="whitespace-nowrap">{badge(r)}</TableCell>
              </TableRow>
              {on && <TableRow className="hover:bg-transparent"><TableCell colSpan={7} className="p-0">{detail(r)}</TableCell></TableRow>}
            </Fragment>); })}
        </TableBody>
      </Table></CardContent></Card>
      {edit && <Dialog open onOpenChange={(o) => !o && setEdit("")}><DialogContent className="max-h-[92vh] max-w-5xl overflow-y-auto"><DialogHeader><DialogTitle>Purchase order</DialogTitle><DialogDescription>Change the vendor, the delivery date or the remarks.</DialogDescription></DialogHeader><EditablePurchaseOrders poId={edit} /></DialogContent></Dialog>}
      {text && <Dialog open onOpenChange={() => setText("")}><DialogContent><DialogHeader><DialogTitle>Reminder for the vendor</DialogTitle><DialogDescription>Select the text and copy it.</DialogDescription></DialogHeader><textarea readOnly rows={12} className="w-full rounded-md border bg-background p-3 text-sm" value={text} onFocus={(e) => e.target.select()} /></DialogContent></Dialog>}
    </div>
  );
}

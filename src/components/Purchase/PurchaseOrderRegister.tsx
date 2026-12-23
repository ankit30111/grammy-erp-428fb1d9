import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Loading } from "@/components/ui/meter";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Empty, Field, Option, Pick, SearchPick, useParam } from "@/components/Plans/fields";
import { useAsked } from "@/hooks/useAsked";
import { usePurchaseOrders } from "@/hooks/usePurchaseOrders";
import { dmy, partsBy, Plan, planName, plural, today, usePlans } from "@/hooks/usePlans";
import { showRow } from "@/lib/showRow";
import { cn } from "@/lib/utils";
import { PurchaseOrderWindow } from "./PurchaseOrderWindow";

const APPROVED = ["APPROVED", "PARTIALLY_RECEIVED"];

/** Every purchase order, one row each. A row opens the purchase order. */
export function PurchaseOrderRegister() {
  const { data: orders = [], isLoading } = usePurchaseOrders(), { data: plans = [] } = usePlans();
  const [plan, setPlan] = useParam("plan"), [show, setShow] = useParam("show", "open"), [vendor, setVendor] = useParam("vendor");
  const [q, setQ] = useState(""), [open, setOpen] = useState(""), t = q.trim().toLowerCase();

  const rows = useMemo(() => {
    const byPlan = new Map(plans.map((p) => [p.id, p]));
    return (orders as any[]).map((po) => {
      const items = (po.purchase_order_items ?? []) as any[], planOf = (i: any) => byPlan.get(i.production_plan_id) as Plan | undefined;
      const needed = (i: any): string => po.promised_delivery_date ?? (planOf(i) ? partsBy(planOf(i)!) : "");
      const todo = APPROVED.includes(po.status) ? items.filter((i) => i.pending_quantity > 0) : [];
      const names = [...new Set(items.map((i) => planOf(i)?.parts?.name?.trim() ?? "Not for a plan"))];
      return { po, items, todo, late: todo.filter((i) => needed(i) && needed(i) < today()).length, plans: names.join(", ") || "—", needed: todo.map(needed).filter(Boolean).sort()[0] ?? "" };
      // Newest first. The POs from before the ERP were entered in one go, so the date of entry says nothing.
    }).sort((a, b) => String(b.po.po_date ?? "").localeCompare(String(a.po.po_date ?? "")) || String(b.po.po_number).localeCompare(String(a.po.po_number), "en", { numeric: true }));
  }, [orders, plans]);
  const shown = rows.filter((r) => (!plan || r.items.some((i) => (plan === "none" ? !i.production_plan_id : i.production_plan_id === plan))) && (!vendor || r.po.vendor_id === vendor)
    && (show === "all" || (show === "open" ? r.todo.length > 0 : show === "late" ? r.late > 0 : show === "waiting" ? r.po.status === "PENDING_APPROVAL" : !r.todo.length && r.po.status !== "PENDING_APPROVAL"))
    && (!t || `${r.po.po_number} ${r.po.vendors?.name} ${r.items.map((i) => `${i.parts?.part_code} ${i.parts?.name}`).join(" ")}`.toLowerCase().includes(t)));
  const vendors = [...new Map(rows.map((r) => [r.po.vendor_id, r.po.vendors?.name ?? "—"])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const waiting = rows.filter((r) => r.po.status === "PENDING_APPROVAL").length;
  useAsked("open", setOpen, !isLoading);

  const badge = (r: (typeof rows)[number]) => (r.po.status === "PENDING_APPROVAL" ? <Badge variant="warning">To approve</Badge> : r.po.status === "CANCELLED" ? <Badge variant="outline">Cancelled</Badge> : r.late ? <Badge variant="destructive">{r.late} late</Badge> : r.todo.length ? <Badge variant="secondary">Open</Badge> : <Badge variant="outline">Closed</Badge>);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Pick label="Show" value={show} onChange={setShow} options={[["open", "Pending"], ["late", "Late"], ["waiting", waiting ? `Waiting for approval (${waiting})` : "Waiting for approval"], ["closed", "Closed"], ["all", "All"]]} />
        <Pick label="Plan" value={plan} onChange={setPlan} options={[["", "All plans"], ...plans.filter((p) => p.status === "OPEN").map((p): Option => [p.id, planName(p)]), ["none", "Not for a plan"]]} />
        <SearchPick label="Vendor" value={vendor} onChange={setVendor} options={[["", "All vendors"], ...(vendors as Option[])]} />
        <Field label="Search" placeholder="PO number, part or vendor" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <p className="text-sm text-muted-foreground">{plural(shown.length, "PO")}, {plural(shown.reduce((n, r) => n + r.todo.length, 0), "line")} pending</p>
      <Card><CardContent className="p-0"><Table>
        <TableHeader><TableRow><TableHead>PO</TableHead><TableHead className="hidden md:table-cell">Vendor</TableHead><TableHead className="hidden lg:table-cell">Plan</TableHead><TableHead className="hidden sm:table-cell">Needed on</TableHead><TableHead className="text-right">Lines pending</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
        <TableBody>
          {!shown.length && <Empty cols={6}>{isLoading ? <Loading className="justify-center" /> : "No PO matches."}</Empty>}
          {shown.map((r) => (
            <TableRow key={r.po.id} className="cursor-pointer" data-po={r.po.po_number} data-row={r.po.id} onClick={() => setOpen(r.po.id)}>
              <TableCell><button type="button" className="whitespace-nowrap font-mono font-medium">{r.po.po_number}</button><span className="block text-xs text-muted-foreground">{dmy(r.po.po_date)}</span><span className="block text-sm md:hidden">{r.po.vendors?.name}</span></TableCell>
              <TableCell className="hidden text-sm md:table-cell">{r.po.vendors?.name}</TableCell><TableCell className="hidden text-sm lg:table-cell">{r.plans}</TableCell>
              <TableCell className={cn("hidden whitespace-nowrap text-sm sm:table-cell", r.needed && r.needed < today() && "font-medium text-destructive")}>{r.needed ? dmy(r.needed) : "—"}</TableCell>
              <TableCell className="text-right tabular-nums">{r.todo.length} of {r.items.length}</TableCell><TableCell className="whitespace-nowrap">{badge(r)}</TableCell>
            </TableRow>))}
        </TableBody>
      </Table></CardContent></Card>
      {open && <PurchaseOrderWindow id={open} ids={shown.map((r) => r.po.id)} onGo={setOpen} onClose={() => { showRow(open); setOpen(""); }} />}
    </div>
  );
}

import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ExcelButton, TickBar } from "@/components/ui/list-tools";
import { useTicks } from "@/hooks/useTicks";
import { saveMany } from "@/lib/bulk";
import type { Cell } from "@/lib/xlsxLite";
import { PartCode } from "@/components/Parts/PartMarks";
import { find } from "@/lib/find";
import { CloseNote } from "@/components/ui/close-note";
import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Loading } from "@/components/ui/meter";
import { SortHead } from "@/components/ui/sort-head";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Empty, Field, Option, Pick, SearchPick, useParam } from "@/components/Plans/fields";
import { useAsked } from "@/hooks/useAsked";
import { useImportContainers } from "@/hooks/useImports";
import { usePoReceived } from "@/hooks/useReceive";
import { usePurchaseOrders } from "@/hooks/usePurchaseOrders";
import { dmy, num, partsBy, Plan, planName, planWork, plural, today, usePlans } from "@/hooks/usePlans";
import { showRow } from "@/lib/showRow";
import { cn } from "@/lib/utils";
import { PurchaseOrderWindow } from "./PurchaseOrderWindow";

const APPROVED = ["APPROVED", "PARTIALLY_RECEIVED"];

const SORTS: Option[] = [["closing", "Closing date, earliest first"], ["-closing", "Closing date, latest first"], ["-date", "Newest PO first"], ["date", "Oldest PO first"], ["vendor", "Vendor, A to Z"], ["-vendor", "Vendor, Z to A"], ["-pending", "Most lines pending"], ["pending", "Fewest lines pending"]];
const HEAD = ["PO", "PO date", "Vendor", "Part code", "Part", "Ordered", "Received", "Received %", "More than ordered", "Pending", "Plan", "Closing date", "Status"];
const CLOSING = "The delivery date on the PO. Without one, the day the plan needs its parts.";

/** Every purchase order, one row each. A row opens the purchase order. With a plan or container chosen, only its lines count. */
export function PurchaseOrderRegister() {
  const { data: orders = [], isLoading } = usePurchaseOrders(), { data: plans = [] } = usePlans(), { data: containers = [] } = useImportContainers(), { data: got } = usePoReceived();
  const [made, setMade] = useParam("plan"), [show, setShow] = useParam("show", "open"), [vendor, setVendor] = useParam("vendor"), [sorted, setSort] = useParam("sort");
  const [q, setQ] = useState(""), [open, setOpen] = useState(""), t = q.trim().toLowerCase();
  // What is pending is read by its date; in the other lists the newest PO comes first.
  const sort = sorted || (show === "open" || show === "late" ? "closing" : "-date");

  // a line belongs to a container when it is loaded in it, or when its plan is built from that container
  const boxes = useMemo(() => containers.map((c) => {
    const own = plans.filter((p) => p.import_container_id === c.id || (!!p.container_number && p.container_number === c.container_number));
    return { id: `c:${c.id}`, plans: new Set(own.map((p) => p.id)), lines: new Set(c.lines.map((l) => l.purchase_order_item_id).filter(Boolean)), label: [`Container ${c.container_number}`, ...own.map(planName)].join(", ") };
  }).filter((b) => b.plans.size || b.lines.size), [containers, plans]);
  const all = useMemo(() => {
    const byPlan = new Map(plans.map((p) => [p.id, p])), box = boxes.find((b) => b.id === made);
    const mine = (i: any) => !made || (made === "none" ? !i.production_plan_id : box ? box.plans.has(i.production_plan_id) || box.lines.has(i.id) : i.production_plan_id === made);
    return (orders as any[]).map((po) => {
      const items = ((po.purchase_order_items ?? []) as any[]).filter(mine), planOf = (i: any) => byPlan.get(i.production_plan_id) as Plan | undefined;
      const needed = (i: any): string => po.promised_delivery_date ?? (planOf(i) ? partsBy(planOf(i)!) : "");
      const todo = APPROVED.includes(po.status) ? items.filter((i) => i.pending_quantity > 0) : [];
      const own = [...new Set(items.map(planOf).filter(Boolean))] as Plan[];
      return { po, items, todo, late: todo.filter((i) => needed(i) && needed(i) < today()).length, plans: own, closing: (todo.length ? todo : items).map(needed).filter(Boolean).sort()[0] ?? "" };
    }).filter((r) => !made || r.items.length > 0);
  }, [orders, plans, boxes, made]);

  const { rows: found, close } = find(all.filter((r) => !vendor || r.po.vendor_id === vendor), t,
    (r) => `${r.po.po_number} ${r.po.vendors?.name} ${r.plans.map((p) => p.plan_number).join(" ")} ${r.items.map((i) => `${i.parts?.part_code} ${i.parts?.name}`).join(" ")}`);
  const shown = useMemo(() => {
    const key = sort.replace("-", ""), way = sort.startsWith("-") ? -1 : 1, number = (r: (typeof all)[number]) => String(r.po.po_number);
    const value = (r: (typeof all)[number]): string | number => (key === "closing" ? r.closing : key === "vendor" ? r.po.vendors?.name ?? "" : key === "pending" ? r.todo.length : String(r.po.po_date ?? ""));
    return found.filter((r) => show === "all" || (show === "open" ? r.todo.length > 0 : show === "late" ? r.late > 0 : show === "waiting" ? r.po.status === "PENDING_APPROVAL" : !r.todo.length && r.po.status !== "PENDING_APPROVAL"))
      .sort((a, b) => {
        const x = value(a), y = value(b); if (x === "" || y === "") return x === y ? 0 : x === "" ? 1 : -1; // without a date: last, both ways
        return way * (typeof x === "number" ? x - (y as number) : x.localeCompare(y as string)) || String(b.po.po_date ?? "").localeCompare(String(a.po.po_date ?? "")) || number(b).localeCompare(number(a), "en", { numeric: true });
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, vendor, t, show, sort]);
  const vendors = [...new Map((orders as any[]).map((po) => [po.vendor_id, po.vendors?.name ?? "—"])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const waiting = (orders as any[]).filter((po) => po.status === "PENDING_APPROVAL").length, hidden = found.length - shown.length;
  const used = new Set((orders as any[]).flatMap((po) => (po.purchase_order_items ?? []).map((i: any) => i.production_plan_id)));
  const planLabel = (p: Plan) => [planName(p), p.container_number ? `container ${p.container_number}` : "", p.status === "OPEN" ? "" : "closed"].filter(Boolean).join(", ");
  const choices: Option[] = [["", "All plans and containers"], ...plans.filter((p) => p.status === "OPEN").map((p): Option => [p.id, planLabel(p)]), ...boxes.map((b): Option => [b.id, b.label]), ["none", "Not for a plan"], ...plans.filter((p) => p.status !== "OPEN" && used.has(p.id)).map((p): Option => [p.id, planLabel(p)])];
  useAsked("open", setOpen, !isLoading);
  const t2 = useTicks(shown.map((r) => r.po.id)), picked = shown.filter((r) => t2.has(r.po.id));
  const pdfs = async () => { const { purchaseOrderFile } = await import("@/lib/purchaseOrderPdf"); await saveMany(picked.map((r) => ({ name: `${String(r.po.po_number).replace(/\//g, "-")}.pdf`, load: () => purchaseOrderFile(r.po.id) })), "Purchase orders"); };
  const sheet = (list: typeof shown) => list.flatMap((r) => r.items.map((i): Cell[] => [r.po.po_number, dmy(r.po.po_date), r.po.vendors?.name, i.parts?.part_code, i.parts?.name, Number(i.quantity), Number(i.received_quantity ?? 0), Number(i.received_percent ?? 0), Number(i.over_quantity ?? 0) || "", r.todo.includes(i) ? Number(i.pending_quantity) : 0, plans.find((p) => p.id === i.production_plan_id)?.plan_number ?? "", r.closing ? dmy(r.closing) : "", String(r.po.status).toLowerCase().replace(/_/g, " ")]));

  const badge = (r: (typeof all)[number]) => (r.po.status === "PENDING_APPROVAL" ? <Badge variant="warning">To approve</Badge> : r.po.status === "CANCELLED" ? <Badge variant="outline">Cancelled</Badge> : r.late ? <Badge variant="destructive">{r.late} late</Badge> : r.todo.length ? <Badge variant="secondary">Open</Badge> : <Badge variant="outline">Closed</Badge>);
  /** How much of the PO came in; every line counts the same. */
  const far = (r: (typeof all)[number]) => { const g = got?.get(r.po.id); return g && g.percent > 0 && r.po.status !== "CANCELLED" && <span className="block text-xs text-muted-foreground" title="How much came in. Every line counts the same.">{g.percent} % in{g.over_lines > 0 && <span className="block text-warning">more than ordered{r.items.length > 1 ? ` on ${plural(g.over_lines, "line")}` : ""}</span>}</span>; };
  const closing = (r: (typeof all)[number], className: string) => <span className={cn("whitespace-nowrap", r.closing && r.closing < today() && r.todo.length > 0 && "font-medium text-destructive", className)}>{r.closing ? dmy(r.closing) : "—"}{r.closing && !r.po.promised_delivery_date && <span className="block text-xs font-normal text-muted-foreground">from the plan</span>}</span>;
  /** What is on the PO: in short, or with a plan chosen every part and how much of it was ordered for that plan. */
  const parts = (r: (typeof all)[number]) => (made
    ? r.items.map((i) => <span key={i.id} className="block text-xs text-muted-foreground"><PartCode code={i.parts?.part_code} /> {i.parts?.name}, <span className="whitespace-nowrap font-medium tabular-nums text-foreground">{num(i.quantity)} {(i.parts?.uom ?? "pcs").toLowerCase()}</span>{i.received_quantity > 0 && <span className="whitespace-nowrap">, {num(i.received_quantity)} received</span>}</span>)
    : r.items[0] && <span className="block text-xs text-muted-foreground"><PartCode code={r.items[0].parts?.part_code} /> {r.items[0].parts?.name}{r.items.length > 1 && ` and ${r.items.length - 1} more`}</span>);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-[1fr_1.5fr_1.2fr_1.2fr_1.2fr]">
        <Pick label="Show" value={show} onChange={setShow} options={[["open", "Pending"], ["late", "Late"], ["waiting", waiting ? `Waiting for approval (${waiting})` : "Waiting for approval"], ["closed", "Closed"], ["all", "All"]]} />
        <SearchPick className="order-first col-span-2 lg:order-none lg:col-span-1" label="Plan or container" value={made} onChange={setMade} options={choices} />
        <SearchPick label="Vendor" value={vendor} onChange={setVendor} options={[["", "All vendors"], ...(vendors as Option[])]} />
        <Pick label="Sort by" value={sort} onChange={setSort} options={SORTS} />
        <Field className="col-span-2 lg:col-span-1" label="Search" placeholder="PO number, part or vendor" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm text-muted-foreground">{plural(shown.length, "PO")}, {plural(shown.reduce((n, r) => n + r.todo.length, 0), "line")} pending
        {made && hidden > 0 && <>. {num(hidden)} more for this choice. <button type="button" className="font-medium text-primary underline-offset-4 hover:underline" onClick={() => setShow("all")}>Show all {num(found.length)}</button></>}</p>{shown.length > 0 && <ExcelButton name="Purchase orders" header={HEAD} rows={() => sheet(picked.length ? picked : shown)} />}</div>
      <CloseNote show={close} q={q} />
      <Card><CardContent className="p-0"><Table>
        <TableHeader><TableRow><TableHead className="w-10 pr-0"><Checkbox aria-label="Tick all POs" checked={t2.all} onCheckedChange={(on) => t2.tickAll(on === true)} /></TableHead><SortHead name="date" down sort={sort} onSort={setSort}>PO</SortHead><SortHead name="vendor" sort={sort} onSort={setSort} className="hidden md:table-cell">Vendor</SortHead><TableHead className="hidden lg:table-cell">Plan</TableHead><SortHead name="closing" sort={sort} onSort={setSort} title={CLOSING} className="hidden sm:table-cell">Closing date</SortHead><SortHead name="pending" down sort={sort} onSort={setSort} className="text-right">Lines pending</SortHead><TableHead>Status</TableHead></TableRow></TableHeader>
        <TableBody>
          {!shown.length && <Empty cols={7}>{isLoading ? <Loading className="justify-center" /> : "No PO matches."}</Empty>}
          {shown.map((r) => (
            <TableRow key={r.po.id} className="cursor-pointer" data-po={r.po.po_number} data-row={r.po.id} onClick={() => setOpen(r.po.id)}>
              <TableCell className="w-10 pr-0" onClick={(e) => e.stopPropagation()}><Checkbox aria-label={`Tick ${r.po.po_number}`} checked={t2.has(r.po.id)} onCheckedChange={(on) => t2.tick(r.po.id, on === true)} /></TableCell>
              <TableCell><button type="button" className="whitespace-nowrap font-mono font-medium">{r.po.po_number}</button><span className="block text-xs text-muted-foreground">{dmy(r.po.po_date)}</span><span className="block text-sm md:hidden">{r.po.vendors?.name}{parts(r)}</span>{r.closing && <span className="mt-0.5 block text-xs sm:hidden">Closing {closing(r, "")}</span>}</TableCell>
              <TableCell className="hidden text-sm md:table-cell">{r.po.vendors?.name}{parts(r)}</TableCell><TableCell className="hidden text-sm lg:table-cell">{r.plans.map((p) => <span key={p.id} className="block"><span className="whitespace-nowrap font-mono">{p.plan_number}</span><span className="block text-xs text-muted-foreground">{planWork(p)}</span></span>)}{!r.plans.length && <span className="text-muted-foreground">Not for a plan</span>}</TableCell>
              <TableCell className="hidden text-sm sm:table-cell">{closing(r, "block")}</TableCell>
              <TableCell className="text-right tabular-nums">{r.todo.length} of {r.items.length}{far(r)}</TableCell><TableCell className="whitespace-nowrap">{badge(r)}</TableCell>
            </TableRow>))}
        </TableBody>
      </Table></CardContent></Card>
      {picked.length > 0 && <TickBar label="The ticked POs" text={`${plural(picked.length, "PO")} ticked`} onClear={t2.clear}><Button size="sm" onClick={pdfs}><Download className="h-4 w-4" /> Download PDFs</Button></TickBar>}
      {open && <PurchaseOrderWindow id={open} ids={shown.map((r) => r.po.id)} onGo={setOpen} onClose={() => { showRow(open); setOpen(""); }} />}
    </div>
  );
}

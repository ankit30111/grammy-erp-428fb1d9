import { ExcelButton } from "@/components/ui/list-tools";
import { useHanded } from "@/lib/intake/hand";
import { find } from "@/lib/find";
import { CloseNote } from "@/components/ui/close-note";
import { Fragment, useMemo, useState } from "react";
import { ChevronDown, ClipboardList, FileText, FileUp, MoreHorizontal, Plus, Truck } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { SignedStorageLink } from "@/components/ui/signed-storage-link";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Checkbox } from "@/components/ui/checkbox";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Segmented } from "@/components/ui/segmented";
import { Empty, Field, Option, PartText, Pick, SearchPick, useParam } from "@/components/Plans/fields";
import { useAuth } from "@/contexts/AuthContext";
import { byReceived, CUSTOMER_PO_BUCKET, CustomerPo, useCustomerPos, useCustomerPoStatus } from "@/hooks/useCustomerPos";
import { dmy, num, plural, usePlans } from "@/hooks/usePlans";
import { PlanForm } from "@/components/Plans/PlanForm";
import { PlanMany } from "@/components/Plans/PlanMany";
import { firstDue, orderFor, type PlanFor } from "@/components/Plans/planFor";
import { canBePlanned, itemsOf, type PoItem, PoLines, plansFor } from "@/components/Projections/PoLines";
import { useAsked } from "@/hooks/useAsked";
import { showRow } from "@/lib/showRow";
import { DOC_ACCEPT } from "@/lib/uploads";
import { goodFiles } from "@/components/Paper/Paper";
import { CustomerPoStack } from "@/components/Projections/CustomerPoStack";
import { cn } from "@/lib/utils";
import { useCanDispatch } from "@/components/Dispatch/Dispatches";
import { DispatchForm } from "@/components/Dispatch/DispatchForm";
import { CustomerPoForm } from "@/components/Projections/CustomerPoForm";
import { Loading } from "@/components/ui/meter";

export const useCanPlanSales = () => { const { canAccessModule } = useAuth() as any; return canAccessModule("planning") || canAccessModule("sales"); };
type View = "po" | "product";
const sumOf = (items: PoItem[], k: "ordered" | "sent" | "left_to_send" | "ready" | "to_plan") => items.reduce((n, i) => n + Number(i.g[k]), 0);

/** The log of confirmed customer POs: PO by PO, or product by product to plan several POs in one go. */
export function CustomerPos() {
  const { data: pos = [], isLoading, error } = useCustomerPos(), status = useCustomerPoStatus(), canEdit = useCanPlanSales(), { data: plans = [] } = usePlans(), { canAccessModule } = useAuth() as any, canPlan = canAccessModule("planning") || canAccessModule("purchase"), canSend = useCanDispatch();
  const [asked, setView] = useParam("view", "po"), view: View = asked === "product" ? "product" : "po";
  const [customer, setCustomer] = useState(""), [show, setShow] = useState("OPEN"), [q, setQ] = useState(""), [open, setOpen] = useState(""), [form, setForm] = useState<CustomerPo | "new" | null>(null), [file, setFile] = useState<File | undefined>();
  const [picked, setPicked] = useState<Set<string>>(new Set()), [plan, setPlan] = useState<PlanFor[]>([]), [send, setSend] = useState<CustomerPo | null>(null);
  const [many, setMany] = useState<File[]>([]), upload = (list?: Iterable<File> | null) => { const f = goodFiles(list); if (f.length > 1) setMany(f); else if (f.length) { setFile(f[0]); setForm("new"); } };
  const closeForm = () => { setForm(null); setFile(undefined); };
  useAsked("open", (id) => { setView("po"); setShow("all"); setOpen(id); showRow(id); }, !isLoading);
  useAsked("new", () => setForm("new"), canEdit); useHanded("customer-po", upload, canEdit);

  const customers = [...new Map(pos.map((p) => [p.customer_id, p.customers?.name ?? ""])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const all = useMemo(() => new Map(pos.map((p) => [p.id, itemsOf(p)])), [pos]), items = (p: CustomerPo) => all.get(p.id) ?? [];
  const words = (i: PoItem) => `${i.po.po_number} ${i.po.customers?.name} ${i.code} ${i.name}`, mine = pos.filter((p) => !customer || p.customer_id === customer);
  const byPo = find(view === "po" ? mine.filter((p) => show === "all" || p.status === show).sort((a, b) => (show === "OPEN" ? byReceived(a, b) : byReceived(b, a))) : [], q, (p) => items(p).map(words).join(" ") || p.po_number);
  const groups = useMemo(() => { const m = new Map<string, PoItem[]>(); for (const p of pos) if (p.status === "OPEN" && (!customer || p.customer_id === customer)) for (const i of all.get(p.id) ?? []) if (Number(i.g.left_to_send) > 0) m.set(i.part, [...(m.get(i.part) ?? []), i]);
    return [...m].map(([id, list]) => ({ id, due: list.map((i) => i.due).sort()[0], list: list.sort((a, b) => byReceived(a.po, b.po)) })).sort((a, b) => a.due.localeCompare(b.due) || a.list[0].code.localeCompare(b.list[0].code, "en", { numeric: true })); }, [pos, all, customer]);
  const byProduct = find(view === "product" ? groups : [], q, (g) => g.list.map(words).join(" "));

  // What is ticked stays ticked when the view, the filter or the search changes. A row that needs no plan any more drops out by itself.
  const chosen = [...all.values()].flat().filter((i) => picked.has(i.key) && canBePlanned(i));
  const pick = (keys: string[], on: boolean) => setPicked((old) => { const n = new Set(old); keys.forEach((k) => (on ? n.add(k) : n.delete(k))); return n; });
  const make = (list: PoItem[]) => setPlan(plansFor(list)), added = () => setPicked(new Set());
  const tick = (list: PoItem[], label: string) => { const may = list.filter(canBePlanned), n = may.filter((i) => picked.has(i.key)).length;
    return canPlan && may.length > 0 && <Checkbox aria-label={label} checked={n === may.length ? true : n ? "indeterminate" : false} onCheckedChange={() => pick(may.map((i) => i.key), n < may.length)} />; };
  const lines = { plans, picked, onPick: pick, canLink: canEdit, canPlan, onPlan: make };
  const cancel = (p: CustomerPo) => status.mutate({ id: p.id, status: "CANCELLED" }, { onSuccess: () => { toast(`${p.po_number} is cancelled`, { duration: 10_000, action: { label: "Undo", onClick: () => status.mutate({ id: p.id, status: "OPEN" }) } }); } });
  const message = (none: string) => (error ? (error as any).message : isLoading ? <Loading className="justify-center" /> : pos.length ? none : "No customer PO is logged yet. Upload one or many, or drop the files here.");
  const right = "text-right tabular-nums", muted = (n: number) => (n ? "" : "text-muted-foreground");
  const arrow = (on: boolean, label: string) => <button type="button" aria-expanded={on} aria-label={label} className="block"><ChevronDown className={cn("h-4 w-4 transition-transform", on && "rotate-180")} /></button>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented label="Show the POs" value={view} onChange={(v) => { setView(v); setOpen(""); }} options={[["po", "By PO"], ["product", "By product"]]} />
        <div className="flex flex-wrap gap-2">
          <ExcelButton className="h-10" name="Customer POs" header={["PO", "PO date", "Customer", "Part code", "Product", "Delivery", "Ordered", "Dispatched", "To dispatch", "Ready", "To plan", "Plans", "Status"]} rows={() => (view === "po" ? byPo.rows.flatMap(items) : byProduct.rows.flatMap((g) => g.list)).map((i) => [i.po.po_number, dmy(i.po.po_date), i.po.customers?.name, i.code, i.name, dmy(i.due), Number(i.g.ordered), Number(i.g.sent), Number(i.g.left_to_send), Number(i.g.ready), i.made ? Number(i.g.to_plan) : "", (i.po.plans ?? []).filter((k) => k.part_id === i.part && k.plan).map((k) => k.plan!.plan_number).join(", "), i.po.status === "OPEN" ? "Confirmed" : i.po.status === "CLOSED" ? "Closed" : "Cancelled"])} />
          {canEdit && <>
          <Button asChild className="h-10 cursor-pointer whitespace-nowrap"><label><FileUp className="h-4 w-4" /> Upload POs<input type="file" multiple className="sr-only" accept={DOC_ACCEPT} aria-label="Upload PO" onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; upload(f); }} /></label></Button>
          <Button variant="outline" className="h-10 whitespace-nowrap" onClick={() => setForm("new")}><Plus className="h-4 w-4" /> Log a PO</Button></>}
        </div>
      </div>
      <div className={cn("grid grid-cols-2 items-end gap-3", view === "po" ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
        <SearchPick className={view === "product" ? "col-span-2 sm:col-span-1" : ""} label="Customer" value={customer} onChange={setCustomer} options={[["", "All customers"], ...(customers as Option[])]} />
        {view === "po" && <Pick label="Show" value={show} onChange={setShow} options={[["OPEN", "Confirmed"], ["CLOSED", "Closed"], ["CANCELLED", "Cancelled"], ["all", "All"]]} />}
        <Field className="col-span-2 sm:col-span-1" label="Search" placeholder="PO number, customer or product" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <p className="text-sm text-muted-foreground">{view === "po" ? `${plural(byPo.rows.length, "PO")}, ${num(byPo.rows.reduce((n, p) => n + sumOf(items(p), "ordered"), 0))} pcs` : `${plural(byProduct.rows.length, "product")} to dispatch`}{canPlan && ". Tick what you want to build, then plan it in one go."}</p>
      <CloseNote show={view === "po" ? byPo.close : byProduct.close} q={q} />

      <Card><CardContent className="p-0"><Table>
        <TableHeader><TableRow><TableHead className="w-8 pr-0" /><TableHead className="w-8 px-2" />
          <TableHead>{view === "po" ? "PO" : "Product"}</TableHead><TableHead className="hidden md:table-cell">{view === "po" ? "Customer" : "POs"}</TableHead><TableHead className="hidden sm:table-cell">First delivery</TableHead>
          <TableHead className="hidden text-right md:table-cell">Ordered</TableHead><TableHead className="text-right" title="Ordered and not dispatched yet">To dispatch</TableHead><TableHead className="text-right" title="Not dispatched, not ready and in no plan">To plan</TableHead>{view === "po" && show !== "OPEN" && <TableHead className="hidden sm:table-cell">Status</TableHead>}</TableRow></TableHeader>
        <TableBody>
          {view === "po" ? <>
            {!byPo.rows.length && <Empty cols={9}>{message("No PO matches.")}</Empty>}
            {byPo.rows.map((p) => { const on = open === p.id, list = items(p), live = p.status === "OPEN", left = sumOf(list, "left_to_send"), sent = sumOf(list, "sent"), todo = sumOf(list.filter((i) => i.made), "to_plan"); return (
              <Fragment key={p.id}>
                <TableRow className={cn("cursor-pointer", on && "border-b-0 bg-muted/40")} data-cpo={p.po_number} data-row={p.id} onClick={() => setOpen(on ? "" : p.id)}>
                  <TableCell className="pr-0">{arrow(on, `Products of ${p.po_number}`)}</TableCell><TableCell className="px-2" onClick={(e) => e.stopPropagation()}>{tick(list, `Plan all of ${p.po_number}`)}</TableCell>
                  <TableCell><span className="font-mono font-medium">{p.po_number}</span><span className="block text-xs text-muted-foreground">{plural(list.length, "product")}<span className="md:hidden">, {p.customers?.name}</span></span></TableCell>
                  <TableCell className="hidden text-sm md:table-cell">{p.customers?.name}</TableCell><TableCell className="hidden whitespace-nowrap text-sm sm:table-cell">{list[0] && dmy(list[0].due)}</TableCell><TableCell className={cn("hidden md:table-cell", right)}>{num(sumOf(list, "ordered"))}</TableCell>
                  <TableCell data-left className={right}>{live && <>{left ? <span className="font-medium">{num(left)}</span> : <span className="text-success">Done</span>}{sent > 0 && <span className="block text-xs text-muted-foreground">{num(sent)} sent</span>}</>}</TableCell>
                  <TableCell data-todo className={cn(right, muted(todo), todo > 0 && "font-medium text-warning")}>{live && num(todo)}</TableCell>
                  {show !== "OPEN" && <TableCell className="hidden sm:table-cell">{live ? <Badge>Confirmed</Badge> : <Badge variant="outline">{p.status === "CLOSED" ? "Closed" : "Cancelled"}</Badge>}</TableCell>}
                </TableRow>
                {on && <TableRow className="hover:bg-transparent"><TableCell colSpan={9} className="space-y-3 bg-muted/40 p-3 pt-0 sm:px-4 sm:pb-4">
                  <PoLines items={list} by="po" {...lines} />
                  {p.notes && <p className="text-sm text-muted-foreground">{p.notes}</p>}
                  <div className="flex flex-wrap items-center gap-2">
                    {canSend && live && left > 0 && <Button size="sm" onClick={() => setSend(p)}><Truck className="h-4 w-4" /> Enter a dispatch</Button>}
                    {canEdit && p.file_path && <SignedStorageLink bucket={CUSTOMER_PO_BUCKET} path={p.file_path} size="sm" variant="outline"><FileText className="h-4 w-4" /> View PO</SignedStorageLink>}
                    {canEdit && (live ? <DropdownMenu><DropdownMenuTrigger asChild><Button size="sm" variant="ghost" disabled={status.isPending}><MoreHorizontal className="h-4 w-4" /> More</Button></DropdownMenuTrigger>
                      <DropdownMenuContent><DropdownMenuItem onSelect={() => setForm(p)}>Change the PO</DropdownMenuItem><DropdownMenuItem onSelect={() => status.mutate({ id: p.id, status: "CLOSED" })}>Close the PO</DropdownMenuItem><DropdownMenuItem className="text-destructive" onSelect={() => cancel(p)}>Cancel the PO</DropdownMenuItem></DropdownMenuContent></DropdownMenu>
                      : <Button size="sm" variant="outline" disabled={status.isPending} onClick={() => status.mutate({ id: p.id, status: "OPEN" })}>{p.status === "CLOSED" ? "Open it again" : "Bring back"}</Button>)}
                    <span className="ml-auto text-xs text-muted-foreground">PO of {dmy(p.po_date)}</span>
                  </div>
                </TableCell></TableRow>}
              </Fragment>); })}
          </> : <>
            {!byProduct.rows.length && <Empty cols={9}>{message(q || customer ? "No product matches." : "Everything on the open POs is dispatched.")}</Empty>}
            {byProduct.rows.map(({ id, list, due }) => { const on = open === id, one = list[0], todo = one.made ? sumOf(list, "to_plan") : 0, ready = sumOf(list, "ready"); return (
              <Fragment key={id}>
                <TableRow className={cn("cursor-pointer", on && "border-b-0 bg-muted/40")} data-product={one.code} data-row={id} onClick={() => setOpen(on ? "" : id)}>
                  <TableCell className="pr-0">{arrow(on, `POs for ${one.code}`)}</TableCell><TableCell className="px-2" onClick={(e) => e.stopPropagation()}>{tick(list, `Plan ${one.code} for all its POs`)}</TableCell>
                  <TableCell className="text-sm"><PartText code={one.code} name={one.name} /><span className="block text-xs text-muted-foreground md:hidden">{plural(list.length, "PO")}</span></TableCell>
                  <TableCell className="hidden text-sm md:table-cell">{plural(list.length, "PO")}</TableCell><TableCell className="hidden whitespace-nowrap text-sm sm:table-cell">{dmy(due)}</TableCell><TableCell className={cn("hidden md:table-cell", right)}>{num(sumOf(list, "ordered"))}</TableCell>
                  <TableCell className={right}><span className="font-medium">{num(sumOf(list, "left_to_send"))}</span>{ready > 0 && <span className="block text-xs text-success">{num(ready)} ready</span>}</TableCell>
                  <TableCell data-todo className={cn(right, muted(todo), todo > 0 && "font-medium text-warning")}>{one.made ? num(todo) : <span className="text-xs font-normal">Bought</span>}</TableCell>
                </TableRow>
                {on && <TableRow className="hover:bg-transparent"><TableCell colSpan={9} className="bg-muted/40 p-3 pt-0 sm:px-4 sm:pb-4"><PoLines items={list} by="product" {...lines} /></TableCell></TableRow>}
              </Fragment>); })}
          </>}
        </TableBody>
      </Table></CardContent></Card>

      {chosen.length > 0 && <div role="toolbar" aria-label="Plan what is ticked" data-plan-bar className="sticky bottom-3 z-20 mx-auto flex w-fit max-w-full flex-wrap items-center justify-center gap-x-4 gap-y-2 rounded-xl border bg-popover px-4 py-2 shadow-lg">
        <span className="text-sm"><b>{num(sumOf(chosen, "to_plan"))} pcs</b> of {plural(new Set(chosen.map((i) => i.part)).size, "product")} on {plural(new Set(chosen.map((i) => i.po.id)).size, "PO")}</span>
        <span className="flex gap-1"><Button size="sm" variant="ghost" onClick={() => setPicked(new Set())}>Clear</Button><Button size="sm" onClick={() => make(chosen)}><ClipboardList className="h-4 w-4" /> Make the plan{new Set(chosen.map((i) => i.part)).size > 1 && "s"}</Button></span>
      </div>}
      {many.length > 0 && <CustomerPoStack files={many} onClose={() => setMany([])} />}
      {form && <CustomerPoForm po={form === "new" ? undefined : form} file={file} onClose={closeForm} />}
      {send && <DispatchForm po={send} onClose={() => setSend(null)} />}
      {plan.length === 1 && <PlanForm preset={{ part: plan[0].part, qty: orderFor(plan[0].pos), month: firstDue(plan[0].pos), pos: plan[0].pos }} onClose={() => setPlan([])} />}
      {plan.length > 1 && <PlanMany list={plan} onAdded={added} onClose={() => setPlan([])} />}
    </div>
  );
}

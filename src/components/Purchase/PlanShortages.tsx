import { ExcelButton } from "@/components/ui/list-tools";
import { find, textOf } from "@/lib/find";
import { CloseNote } from "@/components/ui/close-note";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Empty, Option, PartText, Pick, useParam } from "@/components/Plans/fields";
import { dmy, type LooseNeed, noPartsList, num, partsListLink, type Plan, PlanLine, planName, planWork, plural, today, useLooseLines, useLooseNeeds, usePlanLines, usePlans } from "@/hooks/usePlans";
import { cn } from "@/lib/utils";
import { Draft, fromLoose, fromPlan } from "./drafts";
import { PrepareBar } from "./PrepareBar";
import { Loading } from "@/components/ui/meter";

const SOURCES: Option[] = [["LOCAL", "India"], ["IMPORTED", "China"]];
const sourceText = (s: string) => (s === "MADE" ? "Made here" : SOURCES.find(([v]) => v === s)?.[1] ?? "Not set");
const key = (l: PlanLine) => `${l.plan_id}|${l.part_id}`;
const canOrder = (l: PlanLine) => l.to_order > 0 && !l.count_first;
const When = ({ d }: { d: string }) => <span className={cn("whitespace-nowrap", d < today() && "font-medium text-destructive")}>{dmy(d)}</span>;

interface For { id: string; name: string; short: string; detail: string; to: string }
const KIND = { PO: "Customer POs without a plan", BOUGHT: "Bought parts on customer POs", SPARE: "Spare orders", VOUCHER: "Vouchers without a plan" } as const;
const toNeed = (n: LooseNeed): For => ({ id: n.id, name: `${n.label}, ${num(n.quantity)} pcs`, short: n.kind === "BOUGHT" ? n.detail : n.label, detail: n.kind === "BOUGHT" ? `${num(n.quantity)} pcs, sold as it is` : `${n.detail}, ${num(n.quantity)} pcs`, to: n.kind === "SPARE" ? "/spare-orders" : n.kind === "VOUCHER" ? "/production" : "/customer-pos?view=product" });
const toPlan = (p: Plan): For => ({ id: p.id, name: planName(p), short: p.plan_number, detail: planWork(p), to: `/plans/${p.id}` });

/** What each open plan is short of, after stock, IQC, purchase orders and the container. loose: the same for what is in no plan; the plans have taken their stock first. */
export function PlanShortages({ onPrepare, loose = false }: { onPrepare: (d: Draft[]) => void; loose?: boolean }) {
  const ofPlans = usePlanLines(), ofNone = useLooseLines(), { data: lines = [], isLoading, error } = loose ? ofNone : ofPlans, { data: plans = [] } = usePlans(), { data: needs = [] } = useLooseNeeds();
  const [plan, setPlan] = useParam("plan"), [src, setSrc] = useParam("source"), [show, setShow] = useParam("show", "short");
  const [q, setQ] = useState(""), [ticked, setTicked] = useState<Set<string>>(new Set());
  const open = plans.filter((p) => p.status === "OPEN"), whose: For[] = loose ? needs.map(toNeed) : open.map(toPlan), by = new Map(whose.map((w) => [w.id, w]));
  const { rows, close } = find(lines.filter((l) => (!plan || l.plan_id === plan) && (!src || (src === "unset" ? !l.source : l.source === src))
    && (show === "all" || (show === "count" ? l.count_first : l.to_order > 0 || l.to_make > 0 || l.in_kit > 0))), q, (l) => textOf(l.part_code, l.name, l.vendor_name));
  const picked = rows.filter((l) => ticked.has(key(l))), use = picked.length ? picked : rows, ready = use.filter(canOrder), toCount = rows.filter((l) => l.count_first).length;
  const tick = (l: PlanLine, on: boolean) => { const n = new Set(ticked); if (on) n.add(key(l)); else n.delete(key(l)); setTicked(n); };

  const status = (l: PlanLine) => {
    if (l.count_first) return <Link to={`/store?tab=stock-reconciliation&show=old&q=${encodeURIComponent(l.part_code)}`} className="whitespace-nowrap text-sm font-medium text-warning underline underline-offset-2" title={`Short by ${num(l.to_order)} on paper`}>Count first</Link>;
    if (l.to_order > 0) return <Badge variant="destructive">{num(l.to_order)}</Badge>;
    if (l.to_make > 0) return <Link to="/planning?tab=schedule" className="whitespace-nowrap text-sm text-primary underline underline-offset-2">Make {num(l.to_make)}</Link>;
    return <Badge variant="outline">Covered</Badge>;
  };
  // Where a part comes from and who supplies it belong to the part and change only by an ECN or a 4M change, so here they are only read.
  const missing = (l: PlanLine, what: string) => <Link to={`/management/parts?open=${l.part_id}`} className="whitespace-nowrap text-sm text-warning underline underline-offset-2" title={`Add the ${what} on the part`}>No {what} yet</Link>;
  const source = (l: PlanLine) => (l.source ? <span className="text-sm">{sourceText(l.source)}</span> : missing(l, "source"));
  const vendor = (l: PlanLine) => (l.source === "MADE" ? <span className="text-sm text-muted-foreground">Our production</span> : l.vendor_name ? <span className="text-sm">{l.vendor_name}</span> : missing(l, "vendor"));
  const onOrder = (l: PlanLine) => (l.in_kit > 0 ? <span className="whitespace-nowrap text-sm">In the container</span> : l.on_order ? num(l.on_order) : "—");
  const forPlan = (l: PlanLine) => <>{by.has(l.plan_id) && <><Link to={by.get(l.plan_id)!.to} className={loose ? "hover:underline" : "whitespace-nowrap font-mono hover:underline"}>{by.get(l.plan_id)!.short}</Link><span className="block text-xs text-muted-foreground">{by.get(l.plan_id)!.detail}</span></>}<span className="block text-xs text-muted-foreground">by <When d={l.needed_on} /></span></>;

  if (error) return <Card><CardContent className="py-10 text-center text-sm text-destructive">The shortages could not be worked out. {(error as Error).message}</CardContent></Card>;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Pick label={loose ? "Needed for" : "Plan"} value={plan} onChange={setPlan} options={[["", loose ? "Everything without a plan" : "All open plans"], ...whose.map((w): Option => [w.id, w.name])]} />
        <Pick label="Source" value={src} onChange={setSrc} options={[["", "All sources"], ["LOCAL", "India"], ["IMPORTED", "China"], ["MADE", "Made here"], ["unset", "Not set"]]} />
        <Pick label="Show" value={show} onChange={setShow} options={[["short", "Only what is short"], ["count", "To count first"], ["all", "Every part"]]} />
        <div className="space-y-1"><span className="text-xs font-medium">Search</span><div className="relative"><Search className="absolute left-2.5 top-3 h-4 w-4 text-muted-foreground" /><Input aria-label="Search" className="pl-8" placeholder="Part or vendor" value={q} onChange={(e) => setQ(e.target.value)} /></div></div>
      </div>

      <PrepareBar lines={ready.map(loose ? fromLoose : fromPlan)} ticked={picked.length} loading={isLoading} onPrepare={onPrepare} excel={<ExcelButton name={loose ? "Shortages without a plan" : "Shortages of the plans"} header={["Part code", "Part", loose ? "Needed for" : "Plan", "Source", "Vendor", "Needed", "Unit", "In store", "At IQC", "On order", "In the container", "To make", "To order", "Count first", "Needed by"]} rows={() => (picked.length ? picked : rows).map((l) => [l.part_code, l.name, by.get(l.plan_id)?.name, l.source ? sourceText(l.source) : "", l.vendor_name, l.need, l.uom, l.in_store, l.at_iqc, l.on_order, l.in_kit, l.to_make, l.to_order, l.count_first ? "yes" : "", dmy(l.needed_on)].map((v) => (typeof v === "string" || v == null ? v : Number(v))))} />} note={toCount > 0 && <> {plural(toCount, "part")} to count before ordering.</>} />

      {loose && !isLoading && needs.length > 0 && <p data-loose className="text-sm text-muted-foreground">Needed without a plan: {(Object.keys(KIND) as (keyof typeof KIND)[]).filter((k) => needs.some((n) => n.kind === k)).map((k) => `${KIND[k]} (${needs.filter((n) => n.kind === k).length})`).join(", ")}. Stock and orders go to the plans first; make a plan and it moves there.</p>}
      {loose && needs.filter((n) => !n.has_list && (!plan || n.id === plan)).map((n) => (
        <p key={n.id} data-no-list className="rounded-md border border-warning/30 bg-warning-wash px-3 py-2 text-sm"><b className="font-medium">{n.label}, {num(n.quantity)} pcs</b> has no parts list yet, so nothing of it is counted here. <Link className="font-medium underline underline-offset-2" to={partsListLink(n.part_id!)}>Add the parts list</Link></p>))}
      {!loose && open.filter((p) => noPartsList(p) && (!plan || p.id === plan)).map((p) => (
        <p key={p.id} data-no-list className="rounded-md border border-warning/30 bg-warning-wash px-3 py-2 text-sm"><b className="font-medium">{planName(p)}</b> has no parts list yet, so nothing of it is counted here. <Link className="font-medium underline underline-offset-2" to={partsListLink(p.part_id)}>Add the parts list</Link></p>))}
      <CloseNote show={close} q={q} />
      {/* Phones: one card per part */}
      <ul className="space-y-3 lg:hidden">
        {rows.map((l) => (
          <li key={key(l)}><Card><CardContent className="space-y-3 p-4">
            <label className="flex items-start gap-3"><Checkbox className="mt-1" checked={ticked.has(key(l))} onCheckedChange={(c) => tick(l, !!c)} /><span className="min-w-0 flex-1 text-sm"><PartText code={l.part_code} name={l.name} /><span className="block text-xs text-muted-foreground">{by.get(l.plan_id)?.name}, by {dmy(l.needed_on)}</span></span>{status(l)}</label>
            <p className="text-sm text-muted-foreground">Needed {num(l.need)}, in store {num(l.in_store)}{l.at_iqc ? `, at IQC ${num(l.at_iqc)}` : ""}, on order {num(l.on_order)}</p>
            <div className="grid grid-cols-2 items-center gap-2">{source(l)}{vendor(l)}</div>
          </CardContent></Card></li>
        ))}
        {!rows.length && <li className="py-10 text-center text-sm text-muted-foreground">{isLoading ? <Loading className="justify-center" /> : (loose && !needs.length ? "Everything that is needed is in a plan." : "Nothing is short here.")}</li>}
      </ul>
      <Card className="hidden lg:block"><CardContent className="p-0"><Table className="[&_td]:px-3 [&_th]:px-3">
        <TableHeader><TableRow>
          <TableHead className="w-10"><Checkbox aria-label="Tick all" checked={rows.length > 0 && picked.length === rows.length} onCheckedChange={(c) => setTicked(c ? new Set(rows.map(key)) : new Set())} /></TableHead>
          <TableHead>Part</TableHead><TableHead>{loose ? "Needed for" : "Plan"}</TableHead><TableHead>Source</TableHead><TableHead>Vendor</TableHead>
          <TableHead className="text-right">Needed</TableHead><TableHead className="text-right" title={loose ? "Stock that the plans left over" : "Stock set aside for this plan. Earlier plans take first."}>In store</TableHead><TableHead className="text-right">On order</TableHead><TableHead className="text-right">To order</TableHead>
        </TableRow></TableHeader>
        <TableBody>
          {!rows.length && <Empty cols={9}>{isLoading ? <Loading className="justify-center" /> : (loose && !needs.length ? "Everything that is needed is in a plan." : "Nothing is short here.")}</Empty>}
          {rows.map((l) => (
            <TableRow key={key(l)} data-part={l.part_code} className={ticked.has(key(l)) ? "bg-primary/5" : undefined}>
              <TableCell className="pr-0"><Checkbox aria-label={`Tick ${l.part_code}`} checked={ticked.has(key(l))} onCheckedChange={(c) => tick(l, !!c)} /></TableCell>
              <TableCell className="min-w-[10rem] text-sm"><PartText code={l.part_code} name={l.name} /></TableCell>
              <TableCell className="min-w-[9rem] text-sm">{forPlan(l)}</TableCell>
              <TableCell>{source(l)}</TableCell><TableCell><div className="max-w-[12rem]">{vendor(l)}</div></TableCell>
              <TableCell className="whitespace-nowrap text-right tabular-nums">{num(l.need)}{l.uom !== "PCS" && <span className="ml-1 text-xs text-muted-foreground">{l.uom.toLowerCase()}</span>}</TableCell>
              <TableCell className="text-right tabular-nums">{l.in_store ? num(l.in_store) : "—"}{l.at_iqc > 0 && <span className="block whitespace-nowrap text-xs text-muted-foreground">{num(l.at_iqc)} at IQC</span>}{!l.counted && l.in_store > 0 && <span className="block whitespace-nowrap text-xs text-warning">not counted</span>}</TableCell>
              <TableCell className="text-right tabular-nums">{onOrder(l)}</TableCell>
              <TableCell className="text-right tabular-nums">{status(l)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table></CardContent></Card>
    </div>
  );
}

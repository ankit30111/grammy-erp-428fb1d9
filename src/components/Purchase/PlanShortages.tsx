import { find, textOf } from "@/lib/find";
import { CloseNote } from "@/components/ui/close-note";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Search } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Empty, Option, PartText, Pick, SearchPick, useParam } from "@/components/Plans/fields";
import { dmy, noPartsList, num, partsListLink, PlanLine, planName, planWork, plural, today, usePlanLines, usePlans, useSetSupply, useVendorList } from "@/hooks/usePlans";
import { usePermissions } from "@/hooks/usePermissions";
import { cn } from "@/lib/utils";
import { Draft, fromPlan } from "./drafts";
import { PrepareBar } from "./PrepareBar";
import { Loading } from "@/components/ui/meter";

const SOURCES: Option[] = [["LOCAL", "India"], ["IMPORTED", "China"]];
const sourceText = (s: string) => (s === "MADE" ? "Made here" : SOURCES.find(([v]) => v === s)?.[1] ?? "Not set");
const key = (l: PlanLine) => `${l.plan_id}|${l.part_id}`;
const canOrder = (l: PlanLine) => l.to_order > 0 && !l.count_first;
const When = ({ d }: { d: string }) => <span className={cn("whitespace-nowrap", d < today() && "font-medium text-destructive")}>{dmy(d)}</span>;

/** What each open plan is short of, after stock, IQC, purchase orders and the container. */
export function PlanShortages({ onPrepare }: { onPrepare: (d: Draft[]) => void }) {
  const { data: lines = [], isLoading, error } = usePlanLines(), { data: plans = [] } = usePlans(), { data: vendors = [] } = useVendorList();
  const supply = useSetSupply(), { canEditMasters } = usePermissions();
  const [plan, setPlan] = useParam("plan"), [src, setSrc] = useParam("source"), [show, setShow] = useParam("show", "short");
  const [q, setQ] = useState(""), [ticked, setTicked] = useState<Set<string>>(new Set());
  const open = plans.filter((p) => p.status === "OPEN"), byPlan = new Map(plans.map((p) => [p.id, p]));
  const { rows, close } = find(lines.filter((l) => (!plan || l.plan_id === plan) && (!src || (src === "unset" ? !l.source : l.source === src))
    && (show === "all" || (show === "count" ? l.count_first : l.to_order > 0 || l.to_make > 0 || l.in_kit > 0))), q, (l) => textOf(l.part_code, l.name, l.vendor_name));
  const picked = rows.filter((l) => ticked.has(key(l))), use = picked.length ? picked : rows, ready = use.filter(canOrder), toCount = rows.filter((l) => l.count_first).length;
  const ids = [...new Set(picked.filter((l) => l.source !== "MADE").map((l) => l.part_id))];
  const tick = (l: PlanLine, on: boolean) => { const n = new Set(ticked); if (on) n.add(key(l)); else n.delete(key(l)); setTicked(n); };
  const vendorOptions = vendors.map((v): Option => [v.id, v.name]);
  const save = (parts: string[], v: { source?: "LOCAL" | "IMPORTED"; vendor?: string }) => supply.mutate({ parts, ...v }, { onSuccess: () => toast.success(`Saved for ${plural(parts.length, "part")}`) });

  const status = (l: PlanLine) => {
    if (l.count_first) return <Link to={`/store?tab=stock-reconciliation&show=old&q=${encodeURIComponent(l.part_code)}`} className="whitespace-nowrap text-sm font-medium text-warning underline underline-offset-2" title={`Short by ${num(l.to_order)} on paper`}>Count first</Link>;
    if (l.to_order > 0) return <Badge variant="destructive">{num(l.to_order)}</Badge>;
    if (l.to_make > 0) return <Link to="/planning?tab=schedule" className="whitespace-nowrap text-sm text-primary underline underline-offset-2">Make {num(l.to_make)}</Link>;
    return <Badge variant="outline">Covered</Badge>;
  };
  const source = (l: PlanLine) => (l.source === "MADE" || !canEditMasters ? <span className="text-sm">{sourceText(l.source)}</span> : <Pick small label={`Source of ${l.part_code}`} value={l.source} onChange={(v) => save([l.part_id], { source: v as "LOCAL" | "IMPORTED" })} options={SOURCES} placeholder="Choose source" />);
  const vendor = (l: PlanLine) => (l.source === "MADE" ? <span className="text-sm text-muted-foreground">Our production</span> : !canEditMasters ? <span className="text-sm">{l.vendor_name ?? "Not set"}</span> : <SearchPick small label={`Vendor of ${l.part_code}`} value={l.vendor_id ?? ""} onChange={(v) => save([l.part_id], { vendor: v })} options={vendorOptions} placeholder="Choose vendor" />);
  const onOrder = (l: PlanLine) => (l.in_kit > 0 ? <span className="whitespace-nowrap text-sm">In the container</span> : l.on_order ? num(l.on_order) : "—");
  const forPlan = (l: PlanLine) => <><Link to={`/plans/${l.plan_id}`} className="whitespace-nowrap font-mono hover:underline">{byPlan.get(l.plan_id)?.plan_number}</Link>{byPlan.has(l.plan_id) && <span className="block text-xs text-muted-foreground">{planWork(byPlan.get(l.plan_id)!)}</span>}<span className="block text-xs text-muted-foreground">by <When d={l.needed_on} /></span></>;

  if (error) return <Card><CardContent className="py-10 text-center text-sm text-destructive">The shortages could not be worked out. {(error as Error).message}</CardContent></Card>;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Pick label="Plan" value={plan} onChange={setPlan} options={[["", "All open plans"], ...open.map((p): Option => [p.id, planName(p)])]} />
        <Pick label="Source" value={src} onChange={setSrc} options={[["", "All sources"], ["LOCAL", "India"], ["IMPORTED", "China"], ["MADE", "Made here"], ["unset", "Not set"]]} />
        <Pick label="Show" value={show} onChange={setShow} options={[["short", "Only what is short"], ["count", "To count first"], ["all", "Every part"]]} />
        <div className="space-y-1"><span className="text-xs font-medium">Search</span><div className="relative"><Search className="absolute left-2.5 top-3 h-4 w-4 text-muted-foreground" /><Input aria-label="Search" className="pl-8" placeholder="Part or vendor" value={q} onChange={(e) => setQ(e.target.value)} /></div></div>
      </div>

      <PrepareBar lines={ready.map(fromPlan)} ticked={picked.length} loading={isLoading} onPrepare={onPrepare} note={toCount > 0 && <> {plural(toCount, "part")} to count before ordering.</>}>
        {canEditMasters && ids.length > 0 && <div className="w-40"><Pick small label="Set source of ticked parts" placeholder="Set source" value="?" onChange={(v) => save(ids, { source: v as "LOCAL" | "IMPORTED" })} options={SOURCES} /></div>}
        {canEditMasters && ids.length > 0 && <div className="w-52"><SearchPick small label="Set vendor of ticked parts" placeholder="Set vendor" value="" onChange={(v) => save(ids, { vendor: v })} options={vendorOptions} /></div>}
      </PrepareBar>

      {open.filter((p) => noPartsList(p) && (!plan || p.id === plan)).map((p) => (
        <p key={p.id} data-no-list className="rounded-md border border-warning/30 bg-warning-wash px-3 py-2 text-sm"><b className="font-medium">{planName(p)}</b> has no parts list yet, so nothing of it is counted here. <Link className="font-medium underline underline-offset-2" to={partsListLink(p.part_id)}>Add the parts list</Link></p>))}
      <CloseNote show={close} q={q} />
      {/* Phones: one card per part */}
      <ul className="space-y-3 lg:hidden">
        {rows.map((l) => (
          <li key={key(l)}><Card><CardContent className="space-y-3 p-4">
            <label className="flex items-start gap-3"><Checkbox className="mt-1" checked={ticked.has(key(l))} onCheckedChange={(c) => tick(l, !!c)} /><span className="min-w-0 flex-1 text-sm"><PartText code={l.part_code} name={l.name} /><span className="block text-xs text-muted-foreground">{planName(byPlan.get(l.plan_id))}, by {dmy(l.needed_on)}</span></span>{status(l)}</label>
            <p className="text-sm text-muted-foreground">Needed {num(l.need)}, in store {num(l.in_store)}{l.at_iqc ? `, at IQC ${num(l.at_iqc)}` : ""}, on order {num(l.on_order)}</p>
            <div className="grid grid-cols-2 items-center gap-2">{source(l)}{vendor(l)}</div>
          </CardContent></Card></li>
        ))}
        {!rows.length && <li className="py-10 text-center text-sm text-muted-foreground">{isLoading ? <Loading className="justify-center" /> : "Nothing is short here."}</li>}
      </ul>
      <Card className="hidden lg:block"><CardContent className="p-0"><Table className="[&_td]:px-3 [&_th]:px-3">
        <TableHeader><TableRow>
          <TableHead className="w-10"><Checkbox aria-label="Tick all" checked={rows.length > 0 && picked.length === rows.length} onCheckedChange={(c) => setTicked(c ? new Set(rows.map(key)) : new Set())} /></TableHead>
          <TableHead>Part</TableHead><TableHead>Plan</TableHead><TableHead>Source</TableHead><TableHead>Vendor</TableHead>
          <TableHead className="text-right">Needed</TableHead><TableHead className="text-right" title="Stock set aside for this plan. Earlier plans take first.">In store</TableHead><TableHead className="text-right">On order</TableHead><TableHead className="text-right">To order</TableHead>
        </TableRow></TableHeader>
        <TableBody>
          {!rows.length && <Empty cols={9}>{isLoading ? <Loading className="justify-center" /> : "Nothing is short here."}</Empty>}
          {rows.map((l) => (
            <TableRow key={key(l)} data-part={l.part_code} className={ticked.has(key(l)) ? "bg-primary/5" : undefined}>
              <TableCell className="pr-0"><Checkbox aria-label={`Tick ${l.part_code}`} checked={ticked.has(key(l))} onCheckedChange={(c) => tick(l, !!c)} /></TableCell>
              <TableCell className="min-w-[10rem] text-sm"><PartText code={l.part_code} name={l.name} /></TableCell>
              <TableCell className="min-w-[9rem] text-sm">{forPlan(l)}</TableCell>
              <TableCell><div className="w-[7.5rem]">{source(l)}</div></TableCell><TableCell><div className="w-44">{vendor(l)}</div></TableCell>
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

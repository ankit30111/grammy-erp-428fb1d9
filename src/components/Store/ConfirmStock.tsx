import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Empty, Option, PartText, Pick, useParam } from "@/components/Plans/fields";
import { num, planName, plural, useConfirmStock, useOldStock, usePlanLines, usePlans } from "@/hooks/usePlans";
import { usePartCategories } from "@/hooks/usePartCategories";

/**
 * Material that was in the store before the ERP started. The figure shown is the old one; once a part is
 * counted here, the count becomes its stock and the part leaves this list.
 */
const ConfirmStock = () => {
  const { data: old = [], isLoading } = useOldStock(), { data: lines = [] } = usePlanLines(), { data: plans = [] } = usePlans(), { categories } = usePartCategories(), confirm = useConfirmStock();
  const [plan, setPlan] = useParam("plan"), [cat, setCat] = useParam("category"), [q, setQ] = useParam("q");
  const [typed, setTyped] = useState<Record<string, string>>({}), [ask, setAsk] = useState(false);
  const inPlan = useMemo(() => new Set(lines.filter((l) => l.plan_id === plan).map((l) => l.part_id)), [lines, plan]);
  const first = useMemo(() => new Set(lines.filter((l) => l.count_first).map((l) => l.part_id)), [lines]), t = q.trim().toLowerCase();
  const rows = old.filter((o) => (!plan || inPlan.has(o.part_id)) && (!cat || o.parts.category === cat) && (!t || `${o.parts.part_code} ${o.parts.name}`.toLowerCase().includes(t)))
    .sort((a, b) => Number(first.has(b.part_id)) - Number(first.has(a.part_id)));
  const counts = old.filter((o) => typed[o.part_id] !== undefined && typed[o.part_id] !== "" && +typed[o.part_id] >= 0).map((o) => ({ ...o, counted: +typed[o.part_id] }));
  const differ = counts.filter((c) => c.counted !== Number(c.quantity)).length, set = (id: string, v: string) => setTyped((x) => ({ ...x, [id]: v }));
  const save = async () => { const r = await confirm.mutateAsync(counts.map((c) => ({ part_id: c.part_id, counted: c.counted }))); setTyped({}); toast.success(`${plural(r?.confirmed ?? counts.length, "part")} confirmed`); };
  const diff = (o: (typeof rows)[number]) => { const v = typed[o.part_id]; if (v === undefined || v === "") return <span className="text-muted-foreground">—</span>; const d = +v - Number(o.quantity); return d ? <span className="font-medium text-destructive">{d > 0 ? "+" : ""}{num(d)}</span> : "Matches"; };
  const input = (o: (typeof rows)[number]) => <Input type="number" min={0} step="any" inputMode="decimal" aria-label={`Counted ${o.parts.part_code}`} className="h-9 w-28 text-right tabular-nums" value={typed[o.part_id] ?? ""} onChange={(e) => set(o.part_id, e.target.value)} />;
  const cats = [...new Set(old.map((o) => o.parts.category).filter(Boolean) as string[])].sort();

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Pick label="Plan" value={plan} onChange={setPlan} options={[["", "All plans"], ...plans.filter((p) => p.status === "OPEN").map((p): Option => [p.id, planName(p)])]} />
        <Pick label="Category" value={cat} onChange={setCat} options={[["", "All categories"], ...cats.map((c): Option => [c, categories.find((x) => x.prefix === c)?.name ?? c])]} />
        <div className="col-span-2 space-y-1 lg:col-span-1"><span className="text-xs font-medium">Search</span><div className="relative"><Search className="absolute left-2.5 top-3 h-4 w-4 text-muted-foreground" /><Input aria-label="Search" className="pl-8" placeholder="Part code or name" value={q} onChange={(e) => setQ(e.target.value)} /></div></div>
      </div>
      <div className="flex flex-wrap items-center gap-3 rounded-md border bg-card px-4 py-3">
        <p className="min-w-[14rem] flex-1 text-sm">{isLoading ? "Loading…" : old.length ? <><b>{plural(old.length, "part")}</b> still to confirm. Type what you count. The count becomes the stock.</> : "All old stock is confirmed."}</p>
        <Button variant="outline" disabled={!rows.length} onClick={() => setTyped((x) => ({ ...x, ...Object.fromEntries(rows.filter((o) => !x[o.part_id]).map((o) => [o.part_id, String(Number(o.quantity))])) }))}>All shown match</Button>
        <Button disabled={!counts.length || confirm.isPending} onClick={() => setAsk(true)}>{confirm.isPending ? "Saving…" : `Confirm ${plural(counts.length, "part")}`}</Button>
      </div>
      <Card><CardContent className="p-0"><Table>
        <TableHeader><TableRow><TableHead>Part</TableHead><TableHead className="hidden text-right sm:table-cell">Old figure</TableHead><TableHead className="text-right">Counted</TableHead><TableHead className="hidden text-right sm:table-cell">Difference</TableHead><TableHead className="hidden sm:table-cell" /></TableRow></TableHeader>
        <TableBody>
          {!rows.length && <Empty cols={5}>{isLoading ? "Loading…" : old.length ? "No part matches." : "Nothing left to confirm."}</Empty>}
          {rows.map((o) => (
            <TableRow key={o.part_id} data-old={o.parts.part_code}>
              <TableCell className="min-w-[9rem] text-sm"><PartText code={o.parts.part_code} name={o.parts.name} /><span className="block font-medium sm:hidden">{o.known ? `Old figure ${num(o.quantity)}` : "Old figure not known"}{(typed[o.part_id] ?? "") !== "" && <>, {diff(o)}</>}</span>{first.has(o.part_id) && <span className="block text-xs font-medium text-warning">Count this first: a plan looks short of it</span>}{o.note && <span className="block text-xs text-muted-foreground">{o.note}</span>}</TableCell>
              <TableCell className="hidden whitespace-nowrap text-right tabular-nums sm:table-cell">{o.known ? <>{num(o.quantity)} <span className="text-xs text-muted-foreground">{(o.parts.uom ?? "PCS").toLowerCase()}</span></> : <span className="text-sm text-warning">Not known</span>}</TableCell>
              <TableCell><div className="flex justify-end">{input(o)}</div></TableCell>
              <TableCell className="hidden text-right tabular-nums sm:table-cell">{diff(o)}</TableCell>
              <TableCell className="hidden text-right sm:table-cell">{o.known && <Button size="sm" variant="outline" onClick={() => set(o.part_id, String(Number(o.quantity)))}>Matches</Button>}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table></CardContent></Card>
      <AlertDialog open={ask} onOpenChange={setAsk}><AlertDialogContent>
        <AlertDialogHeader><AlertDialogTitle>Confirm {plural(counts.length, "part")}?</AlertDialogTitle><AlertDialogDescription>The stock in the ERP becomes what you counted{differ ? `. ${plural(differ, "part")} differ from the old figure` : ""}. To correct a part later, use Stock Reconciliation.</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel>Go back</AlertDialogCancel><AlertDialogAction onClick={() => save().catch(() => undefined)}>Confirm</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent></AlertDialog>
    </div>
  );
};
export default ConfirmStock;

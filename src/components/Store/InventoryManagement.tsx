import { ExcelButton } from "@/components/ui/list-tools";
import { useAsked } from "@/hooks/useAsked";
import { PartCode } from "@/components/Parts/PartMarks";
import { find } from "@/lib/find";
import { CloseNote } from "@/components/ui/close-note";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Search } from "lucide-react";
import { RecordNav } from "@/components/shell/RecordNav";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Loading } from "@/components/ui/meter";
import { Segmented } from "@/components/ui/segmented";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TableEmpty } from "@/components/ui/table-state";
import { useGrowingList } from "@/hooks/useGrowingList";
import { useInventory } from "@/hooks/useInventory";
import { dmy, num, plural, useOldStock } from "@/hooks/usePlans";
import { showRow } from "@/lib/showRow";
import { PartStatement } from "./PartStatement";

type Show = "all" | "low" | "none" | "old";
interface Row { id: string; code: string; name: string; uom: string; quantity: number; minimum: number; moved: string | null; old: boolean }

/**
 * What the main store holds. A row opens every movement of the part, so "where did it go" is one click
 * away. Stock from before the ERP shows its old figure until the store has counted it.
 */
export default function InventoryManagement() {
  const nav = useNavigate();
  const { data: inventory = [], isLoading } = useInventory(), { data: oldStock = [] } = useOldStock();
  const [q, setQ] = useState(""), [show, setShow] = useState<Show>("all"), [open, setOpen] = useState("");

  const rows = useMemo<Row[]>(() => {
    const old = new Set(oldStock.map((o) => o.part_id));
    return [
      ...oldStock.map((o): Row => ({ id: o.part_id, code: o.parts.part_code, name: o.parts.name, uom: o.parts.uom ?? "PCS", quantity: Number(o.quantity), minimum: 0, moved: null, old: true })),
      ...(inventory as any[]).filter((i) => !old.has(i.part_id)).map((i): Row => ({ id: i.part_id, code: i.parts?.part_code ?? "", name: i.parts?.name ?? "", uom: i.parts?.uom ?? "PCS", quantity: i.quantity, minimum: i.minimum_stock || 0, moved: i.last_updated, old: false })),
    ].sort((a, b) => a.code.localeCompare(b.code, "en", { numeric: true }));
  }, [inventory, oldStock]);
  const is = (r: Row, s: Show) => (s === "all" ? true : s === "old" ? r.old : r.old ? false : s === "none" ? r.quantity === 0 : r.quantity > 0 && r.quantity <= r.minimum);
  const count = (s: Show) => rows.filter((r) => is(r, s)).length, anyMinimum = rows.some((r) => r.minimum > 0);
  const t = q.trim().toLowerCase(), { rows: list, close } = find(rows.filter((r) => is(r, show)), q, (r) => `${r.code} ${r.name}`);
  const { shown, hasMore, more, reach } = useGrowingList(list.length, `${t}|${show}`);
  const ids = list.filter((r) => !r.old).map((r) => r.id), opened = rows.find((r) => r.id === open);
  const go = (id: string) => { reach(list.findIndex((r) => r.id === id)); setOpen(id); };

  useAsked("open", go, !isLoading && rows.length > 0);
  if (isLoading) return <Loading className="justify-center py-12" />;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[14rem] flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Search the stock" placeholder="Part code or name" className="pl-9" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Segmented label="Parts to show" value={show} onChange={setShow} className="max-w-full overflow-x-auto"
          options={[["all", `All ${num(count("all"))}`], ...(anyMinimum ? [["low", `Low ${num(count("low"))}`] as const] : []), ["none", `Nothing left ${num(count("none"))}`], ...(oldStock.length ? [["old", `Not counted ${num(count("old"))}`] as const] : [])]} />
        <span className="ml-auto text-sm text-muted-foreground">{plural(list.length, "part")}</span>
        <ExcelButton name="Stock" header={["Part code", "Part", "Quantity", "Unit", "Counted"]} rows={() => list.map((r) => [r.code, r.name, Number(r.quantity), r.uom, r.old ? "not counted yet" : "yes"])} />
      </div>
      <CloseNote show={close} q={q} />
      <Card><CardContent className="p-0"><Table>
        <TableHeader><TableRow><TableHead>Part</TableHead><TableHead className="text-right">In the store</TableHead>{anyMinimum && <TableHead className="hidden text-right sm:table-cell">Minimum</TableHead>}<TableHead className="hidden sm:table-cell">Last movement</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
        <TableBody>
          {!list.length && <TableEmpty columns={5} message={rows.length ? "No part matches" : "The store is empty"} hint={rows.length ? undefined : "Parts show here once they have been received or counted."} />}
          {list.slice(0, shown).map((r) => (
            <TableRow key={r.id} data-row={r.id} className="cursor-pointer" onClick={() => (r.old ? nav(`/store?tab=stock-reconciliation&show=old&q=${encodeURIComponent(r.code)}`) : go(r.id))}>
              <TableCell><button type="button" className="text-sm font-medium"><PartCode code={r.code} /></button><span className="block text-sm text-muted-foreground">{r.name}</span></TableCell>
              <TableCell className="whitespace-nowrap text-right font-medium">{num(r.quantity)} <span className="text-xs font-normal text-muted-foreground">{r.uom.toLowerCase()}</span></TableCell>
              {anyMinimum && <TableCell className="hidden text-right text-muted-foreground sm:table-cell">{r.minimum ? num(r.minimum) : "—"}</TableCell>}
              <TableCell className="hidden whitespace-nowrap text-sm text-muted-foreground sm:table-cell">{r.moved ? dmy(r.moved) : "—"}</TableCell>
              <TableCell>{r.old ? <Badge variant="warning" title="The figure from before the ERP. Click to count it.">Not counted</Badge> : r.quantity === 0 ? <Badge variant="destructive">Nothing left</Badge> : is(r, "low") ? <Badge variant="warning">Low</Badge> : <Badge variant="outline">In stock</Badge>}</TableCell>
            </TableRow>))}
        </TableBody>
      </Table>{hasMore && <div ref={more} className="h-8" />}</CardContent></Card>
      {opened && (
        <Dialog open onOpenChange={(o) => { if (!o) { showRow(open); setOpen(""); } }}>
          <DialogContent nav={<RecordNav ids={ids} current={open} onGo={go} noun="part" />} className="max-h-[92vh] min-h-[min(34rem,80vh)] max-w-4xl">
            <DialogHeader><DialogTitle className="leading-snug"><PartCode code={opened.code} /> {opened.name}</DialogTitle><DialogDescription>{num(opened.quantity)} {opened.uom.toLowerCase()} in the store. Where all of it came from and went.</DialogDescription></DialogHeader>
            <PartStatement key={opened.code} code={opened.code} />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

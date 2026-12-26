import { ExcelButton } from "@/components/ui/list-tools";
import { PartCode } from "@/components/Parts/PartMarks";
import { find, textOf } from "@/lib/find";
import { CloseNote } from "@/components/ui/close-note";
import { useMemo, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { TableSkeleton, TableEmpty } from "@/components/ui/table-state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Search } from "lucide-react";
import { useShortages, ShortageRow } from "@/hooks/useShortages";
import { usePlantId } from "@/hooks/usePlantId";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { Draft, fromShortage } from "./drafts";
import { PrepareBar } from "./PrepareBar";
import MaterialShortageDetails from "./MaterialShortageDetails";

const num = (v: number) => (v ? v.toLocaleString("en-IN") : "—");
const fmtDate = (iso?: string | null) => (iso ? iso.slice(0, 10).split("-").reverse().join("-") : "—");

/**
 * What open vouchers and projections are short of. Worked out in the database every time it is read,
 * so everyone sees the same figures; it re-reads itself every 30 seconds. Ticked parts (or all that
 * are shown) go to Create PO.
 */
export const MaterialShortagesPage = ({ onPrepare }: { onPrepare: (d: Draft[]) => void }) => {
  const plantId = usePlantId();
  const { data: shortages = [], isLoading, dataUpdatedAt } = useShortages(plantId);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<ShortageRow | null>(null);
  const [ticked, setTicked] = useState<Set<string>>(new Set());

  const { rows, close } = useMemo(() => find(shortages, search, (row) => textOf(row.part_code, row.name, row.vendor_name)), [shortages, search]);

  const orderable = rows.filter((row) => row.to_order > 0), picked = orderable.filter((row) => ticked.has(row.part_id));
  const onOrder = rows.filter((row) => row.status === "ON_ORDER").length;
  const tick = (id: string, on: boolean) => setTicked((now) => { const next = new Set(now); if (on) next.add(id); else next.delete(id); return next; });

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input className="pl-8" placeholder="Search by part code, name or vendor..." value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline">{onOrder} covered by POs placed</Badge>
          {dataUpdatedAt > 0 && (
            <span className="text-xs text-muted-foreground">
              Read at {new Date(dataUpdatedAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
            </span>
          )}
        </div>
      </div>

      <PrepareBar lines={(picked.length ? picked : orderable).map(fromShortage)} ticked={picked.length} loading={isLoading} onPrepare={onPrepare} excel={<ExcelButton name="Shortages of the projections" header={["Part code", "Part", "Vendor", "Still to issue", "Not yet on a voucher", "In store", "At IQC", "Shortage", "On order", "To order", "Needed on"]} rows={() => (picked.length ? picked : rows).map((r) => [r.part_code, r.name, r.vendor_name, r.hold, r.required, r.available, r.at_iqc, r.shortage, r.on_order, r.to_order, fmtDate(r.needed_on)])} />} />

      <Card>
        <CardContent className="p-0">
          <CloseNote show={close} q={search} className="px-4 pb-3 pt-1" />
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10 pr-0"><Checkbox aria-label="Tick all to order" checked={orderable.length > 0 && picked.length === orderable.length} onCheckedChange={(on) => setTicked(on ? new Set(orderable.map((row) => row.part_id)) : new Set())} /></TableHead>
                  <TableHead>Part</TableHead>
                  <TableHead>Vendor</TableHead>
                  <TableHead className="text-right" title="What open vouchers still need from the store">Still to issue</TableHead>
                  <TableHead className="text-right" title="Demand of projections that are not on a voucher yet">Not yet on a voucher</TableHead>
                  <TableHead className="text-right">In store</TableHead>
                  <TableHead className="text-right" title="Received, waiting for incoming inspection">At IQC</TableHead>
                  <TableHead className="text-right">Shortage</TableHead>
                  <TableHead className="text-right" title="On purchase orders already approved, not yet received">On order</TableHead>
                  <TableHead className="text-right">To order</TableHead>
                  <TableHead>Needed on</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  <TableSkeleton columns={11} />
                ) : rows.length === 0 ? (
                  <TableEmpty
                    columns={11}
                    message="Nothing is short"
                    hint="Shortages come from open vouchers and from projections that are not on a voucher yet. Add a projection first."
                  />
                ) : (
                  rows.map((row) => (
                    <TableRow key={row.part_id} className={cn("cursor-pointer", ticked.has(row.part_id) && "bg-primary/5")} onClick={() => setSelected(row)}>
                      <TableCell className="pr-0" onClick={(e) => e.stopPropagation()}>{row.to_order > 0 && <Checkbox aria-label={`Tick ${row.part_code}`} checked={ticked.has(row.part_id)} onCheckedChange={(on) => tick(row.part_id, on === true)} />}</TableCell>
                      <TableCell>
                        <PartCode code={row.part_code} className="font-medium" />{" "}
                        <span className="text-muted-foreground">{row.name}</span>
                      </TableCell>
                      <TableCell className="text-sm">{row.vendor_name || <span className="text-destructive">No vendor</span>}</TableCell>
                      <TableCell className="text-right tabular-nums">{num(row.hold)}</TableCell>
                      <TableCell className="text-right tabular-nums">{num(row.required)}</TableCell>
                      <TableCell className="text-right tabular-nums">{num(row.available)}</TableCell>
                      <TableCell className="text-right tabular-nums">{num(row.at_iqc)}</TableCell>
                      <TableCell className="text-right tabular-nums font-medium">{num(row.shortage)}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {row.on_order ? num(row.on_order) : row.pending_pos.length ? <span className="text-xs text-muted-foreground">PO not approved</span> : "—"}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {row.to_order > 0 ? <Badge variant="destructive">{num(row.to_order)}</Badge>
                          : row.shortage > 0 ? <Badge variant="secondary">On order</Badge>
                          : <Badge variant="outline">Covered</Badge>}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm">{fmtDate(row.needed_on)}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <MaterialShortageDetails shortage={selected} isOpen={!!selected} onClose={() => setSelected(null)} />
    </div>
  );
};

export default MaterialShortagesPage;

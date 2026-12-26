import { ExcelButton } from "@/components/ui/list-tools";
import { SortHead } from "@/components/ui/sort-head";
import { sortRows } from "@/lib/sortRows";
import { find, textOf } from "@/lib/find";
import { CloseNote } from "@/components/ui/close-note";
import { Input } from "@/components/ui/input";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Plus, Ship } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DashboardLayout } from "@/components/Layout/DashboardLayout";
import { PageHeader } from "@/components/shell/PageHeader";
import { TabBar } from "@/components/shell/TabBar";
import { useAuth } from "@/contexts/AuthContext";
import { ContainerDialog, StageTrack } from "@/components/Container/ContainerDialog";
import { ImportContainer, ImportPoLine, STAGES, stageIndex, useContainerTimes, useImportContainers, useImportPoLines } from "@/hooks/useImports";
import { useAsked } from "@/hooks/useAsked";
import { plural } from "@/hooks/usePlans";
import { showRow } from "@/lib/showRow";
import { Loading } from "@/components/ui/meter";

const fmtDate = (iso?: string | null) => (iso ? iso.slice(0, 10).split("-").reverse().join("-") : "");
const num = (v: number | null | undefined) => (v == null ? "" : Number(v).toLocaleString("en-IN"));

/**
 * Import tracking. An import purchase starts as a PO ticked "Imported purchase".
 * Approved import POs are listed here; their lines are loaded into containers,
 * and each container is followed until it reaches the factory.
 */
export default function ContainerTracking() {
  const { canAccessModule, isAdmin } = useAuth() as any;
  const canEdit = isAdmin || !!canAccessModule?.("purchase");
  const [tab, setTab] = useState("pos");
  const { data: lines = [], isLoading: loadingLines } = useImportPoLines();
  const { data: containers = [], isLoading: loadingContainers } = useImportContainers();
  const [dialog, setDialog] = useState<{ container: ImportContainer | null; poId?: string | null } | null>(null);

  const openById = (id: string) => { const container = containers.find((c) => c.id === id); if (container) setDialog({ container }); };
  useAsked("open", openById, !loadingContainers);

  const pos = useMemo(() => {
    const byPo = new Map<string, ImportPoLine[]>();
    for (const l of lines) byPo.set(l.purchase_order_id, [...(byPo.get(l.purchase_order_id) ?? []), l]);
    return [...byPo.values()];
  }, [lines]);

  const [q, setQ] = useState(""), [sort, setSort] = useState("");
  const poNos = (c: ImportContainer) => [...new Set(c.lines.map((l) => l.po_item?.purchase_order?.po_number).filter(Boolean))].join(", ");
  const { rows: shownPos, close: posClose } = find(pos, q, (po) => textOf(po[0].po_number, po[0].vendor_name, po[0].origin_country, ...po.flatMap((l) => [l.part_code, l.part_name])));
  const { rows: found, close: boxClose } = find(containers, q, (c) => textOf(c.container_number, c.shipping_line, c.vessel_name, poNos(c), STAGES[stageIndex(c.current_status)]?.label, c.last_location, ...c.lines.flatMap((l) => [l.part?.part_code, l.part?.name])));
  const boxes = sortRows(found, sort, (c, key) => (key === "stage" ? stageIndex(c.current_status) : key === "place" ? c.last_location : key === "eta" ? c.eta ?? c.planned_factory : key === "freight" ? (c.freight_cost == null ? null : Number(c.freight_cost)) : c.container_number));

  const onTheWay = containers.filter((c) => c.current_status !== "AT_FACTORY");
  const { data: times = [] } = useContainerTimes();
  // Average days per leg, from containers that have completed that leg.
  const avg = (key: "days_to_load" | "days_at_sea" | "days_in_customs" | "days_port_to_factory" | "days_loaded_to_factory" | "days_late") => {
    const v = times.map((t) => t[key]).filter((d): d is number => d != null);
    return v.length ? { days: Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10, n: v.length } : null;
  };
  const legs: [string, ReturnType<typeof avg>][] = [
    ["Order to loading", avg("days_to_load")], ["At sea", avg("days_at_sea")], ["In customs", avg("days_in_customs")], ["Port to factory", avg("days_port_to_factory")],
    ["Loading to factory", avg("days_loaded_to_factory")], ["Later than expected", avg("days_late")],
  ];
  const tabs = [
    { id: "pos", label: "Import POs", count: pos.length },
    { id: "containers", label: "Containers", count: onTheWay.length },
  ];

  return (
    <DashboardLayout>
      <PageHeader
        title="Import Tracking"
        actions={canEdit && (
          <Button onClick={() => setDialog({ container: null })} disabled={!lines.some((l) => l.received < l.ordered)}>
            <Plus className="mr-2 h-4 w-4" /> New container
          </Button>
        )}
      />
      <TabBar tabs={tabs} value={tab} onChange={(id) => { setTab(id); setQ(""); }} />

      <div className="space-y-4 pt-4">
        {(tab === "pos" ? pos : containers).length > 0 && <div className="flex flex-wrap items-center gap-2">
          <Input aria-label={tab === "pos" ? "Search import POs" : "Search containers"} className="min-w-0 flex-1 sm:max-w-sm" placeholder={tab === "pos" ? "PO, vendor or part" : "Container, PO, part, stage or place"} value={q} onChange={(e) => setQ(e.target.value)} />
          {tab === "pos" && shownPos.length > 0 && <ExcelButton name="Import POs" header={["PO", "PO date", "Vendor", "Country", "Promised loading", "Promised delivery", "Part code", "Part", "Unit", "Ordered", "Not loaded yet", "On the way", "Received"]}
            rows={() => shownPos.flat().map((l) => [l.po_number, fmtDate(l.po_date), l.vendor_name, l.origin_country, fmtDate(l.promised_loading_date), fmtDate(l.promised_delivery_date), l.part_code, l.part_name, l.uom, l.ordered, Math.max(0, l.to_load), l.on_the_way, l.received])} />}
          {tab === "containers" && boxes.length > 0 && <ExcelButton name="Containers" header={["Container", "Shipping line", "Vessel", "POs", "Lines", "Stage", "Since", "Where it is", "Checked", "Expected at factory", "Freight", "Invoice", "Currency"]}
            rows={() => boxes.map((c) => { const s = STAGES[stageIndex(c.current_status)]; return [c.container_number, c.shipping_line, c.vessel_name, poNos(c), c.lines.length, s?.label, fmtDate((c as any)[s?.dateField]), c.last_location, fmtDate(c.last_tracked_at), fmtDate(c.eta ?? c.planned_factory), c.freight_cost == null ? "" : Number(c.freight_cost), c.invoice_amount == null ? "" : Number(c.invoice_amount), c.invoice_amount == null ? "" : c.currency]; })} />}
        </div>}
        <CloseNote show={tab === "pos" ? posClose : boxClose} q={q} />
        {tab === "pos" && (loadingLines ? <Loading className="justify-center py-10" />
          : !pos.length ? (
            <Card><CardContent className="space-y-2 py-10 text-center">
              <Ship className="mx-auto h-8 w-8 text-muted-foreground" />
              <p className="font-medium">No approved import PO yet</p>
              <p className="mx-auto max-w-md text-sm text-muted-foreground">
                Create a PO in <Link className="underline underline-offset-2" to="/purchase?tab=create-po">Purchase</Link> and tick
                "Imported purchase". Once it is approved it appears here, ready to be loaded into a container.
              </p>
            </CardContent></Card>
          ) : !shownPos.length ? <p className="py-8 text-center text-sm text-muted-foreground">No import PO matches.</p> : shownPos.map((po) => {
            const h = po[0], left = po.reduce((n, l) => n + l.to_load, 0);
            return (
              <Card key={h.purchase_order_id}>
                <CardContent className="space-y-3 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <span className="font-mono text-base font-semibold">{h.po_number}</span>
                        <span>{h.vendor_name}</span>
                        {h.origin_country && <Badge variant="outline">{h.origin_country}</Badge>}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        PO date {fmtDate(h.po_date)}{h.promised_loading_date ? ` · promised loading ${fmtDate(h.promised_loading_date)}` : ""}
                        {h.promised_delivery_date ? ` · promised delivery ${fmtDate(h.promised_delivery_date)}` : ""}
                      </p>
                    </div>
                    {left > 0 ? (canEdit && <Button size="sm" variant="outline" onClick={() => setDialog({ container: null, poId: h.purchase_order_id })}>Load into a container</Button>)
                      : <Badge variant="secondary">Fully loaded</Badge>}
                  </div>
                  <div className="overflow-x-auto rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Part</TableHead><TableHead className="text-right">Ordered</TableHead>
                          <TableHead className="text-right">Not loaded yet</TableHead><TableHead className="text-right">On the way</TableHead>
                          <TableHead className="text-right">Received (GRN)</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {po.map((l) => (
                          <TableRow key={l.po_item_id}>
                            <TableCell className="text-sm"><span className="font-mono">{l.part_code}</span> <span className="text-muted-foreground">{l.part_name}</span></TableCell>
                            <TableCell className="text-right tabular-nums">{num(l.ordered)} <span className="text-xs text-muted-foreground">{l.uom ?? ""}</span></TableCell>
                            <TableCell className="text-right tabular-nums">{l.to_load > 0 ? num(l.to_load) : "—"}</TableCell>
                            <TableCell className="text-right tabular-nums">{l.on_the_way > 0 ? num(l.on_the_way) : "—"}</TableCell>
                            <TableCell className="text-right tabular-nums">{l.received > 0 ? num(l.received) : "—"}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </CardContent>
              </Card>
            );
          }))}

        {tab === "containers" && (
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-md border bg-border sm:grid-cols-3 xl:grid-cols-6">
            {legs.map(([label, a]) => (
              <div key={label} className="bg-card px-3 py-2">
                <div className="text-xs text-muted-foreground">{label}</div>
                <div className="text-lg font-semibold tabular-nums">{a ? `${a.days} days` : "—"}</div>
                <div className="text-[11px] text-muted-foreground">{a ? `average of ${a.n} container${a.n === 1 ? "" : "s"}` : "no container yet"}</div>
              </div>
            ))}
          </div>
        )}

        {tab === "containers" && (
          <Card>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <SortHead name="number" sort={sort} onSort={setSort}>Container</SortHead><TableHead>PO</TableHead><SortHead name="stage" sort={sort} onSort={setSort}>Stage</SortHead>
                      <SortHead name="place" sort={sort} onSort={setSort}>Where it is</SortHead><SortHead name="eta" sort={sort} onSort={setSort}>Expected at factory</SortHead><SortHead name="freight" down sort={sort} onSort={setSort} className="text-right">Freight</SortHead>
                      <TableHead className="text-right">Invoice</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {loadingContainers ? <TableRow><TableCell colSpan={7} className="py-8"><Loading className="justify-center" /></TableCell></TableRow>
                      : !containers.length ? <TableRow><TableCell colSpan={7} className="py-8 text-center text-sm text-muted-foreground">No container yet. Load an import PO into one from the Import POs tab.</TableCell></TableRow>
                      : !boxes.length ? <TableRow><TableCell colSpan={7} className="py-8 text-center text-sm text-muted-foreground">No container matches.</TableCell></TableRow>
                      : boxes.map((c) => {
                        const at = stageIndex(c.current_status), s = STAGES[at];
                        return (
                          <TableRow key={c.id} data-row={c.id} className="cursor-pointer" onClick={() => setDialog({ container: c })}>
                            <TableCell>
                              <div className="font-mono font-medium">{c.container_number}</div>
                              <div className="text-xs text-muted-foreground">{[c.shipping_line, c.vessel_name].filter(Boolean).join(" · ") || "—"}</div>
                            </TableCell>
                            <TableCell className="text-sm"><span className="font-mono">{poNos(c) || "—"}</span>
                              <div className="text-xs text-muted-foreground">{plural(c.lines.length, "line")}</div></TableCell>
                            <TableCell>
                              <div className="text-sm font-medium">{s.label}{(c as any)[s.dateField] ? <span className="ml-2 font-normal text-muted-foreground">{fmtDate((c as any)[s.dateField])}</span> : null}</div>
                              <div className="mt-1.5"><StageTrack container={c} compact /></div>
                            </TableCell>
                            <TableCell className="max-w-[14rem] text-sm">
                              <div className="truncate">{c.last_location || "—"}</div>
                              {c.last_tracked_at && <div className="text-xs text-muted-foreground">checked {fmtDate(c.last_tracked_at)}</div>}
                            </TableCell>
                            <TableCell className="whitespace-nowrap text-sm">{fmtDate(c.eta ?? c.planned_factory) || "—"}</TableCell>
                            <TableCell className="text-right tabular-nums">{num(c.freight_cost) || "—"}</TableCell>
                            <TableCell className="text-right text-sm tabular-nums">{c.invoice_amount != null ? `${c.currency ?? ""} ${num(c.invoice_amount)}`.trim() : "—"}</TableCell>
                          </TableRow>
                        );
                      })}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        )}
      </div>

      {dialog && <ContainerDialog container={dialog.container} presetPoId={dialog.poId} poLines={lines} canEdit={canEdit}
                                  ids={boxes.map((c) => c.id)} onGo={openById} onClose={() => { showRow(dialog.container?.id); setDialog(null); }} />}
    </DashboardLayout>
  );
}

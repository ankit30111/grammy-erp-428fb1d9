import { NoticeBar } from "@/components/Wires/WireText";
import { Fragment, useState } from "react";
import { cclRow, fitsMark, MarkBar, type MarkFilter, MarkLegend, PartCode } from "@/components/Parts/PartMarks";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TableEmpty, TableSkeleton } from "@/components/ui/table-state";
import { useBomLines, useBomTree, type BomTreeNode } from "@/hooks/useBOM";
import { usePartMarks } from "@/hooks/usePartMarks";
import { cn } from "@/lib/utils";

/**
 * The bill of materials of one part, as saved on the Bill of Materials tab. A sub-assembly inside it is
 * opened underneath its line, so a finished good shows everything down to the purchased parts.
 *
 * Critical components (CCL) and the country of every part show by colour. The legend counts them and shows
 * only those on a click; Management and R&D mark them right here ("Mark parts").
 */
export const PartBomView = ({ partId, onOpenPart, canMark = false }: { partId: string; onOpenPart?: (partId: string) => void; canMark?: boolean }) => {
  const { tree, isLoading } = useBomTree(partId), known = usePartMarks();
  const [only, setOnly] = useState<MarkFilter>(""), [marking, setMarking] = useState(false), [ticked, setTicked] = useState<Set<string>>(new Set());
  const bought = (n: BomTreeNode) => n.source_type === "PURCHASED", fits = (n: BomTreeNode) => fitsMark(only, known(n.part_code), bought(n));
  const holds = (n: BomTreeNode): boolean => fits(n) || n.children.some(holds);

  // Every part of the BOM once, however often it is used.
  const parts = new Map<string, BomTreeNode>(); const walk = (ns: BomTreeNode[]) => ns.forEach((n) => { parts.set(n.part_id, n); walk(n.children); }); walk(tree);
  const count = (f: MarkFilter) => [...parts.values()].filter((n) => fitsMark(f, known(n.part_code), bought(n))).length;
  const counts = { ccl: count("ccl"), LOCAL: count("LOCAL"), IMPORTED: count("IMPORTED"), none: count("none") };
  const shownIds = [...parts.values()].filter(fits).map((n) => n.part_id), allOn = shownIds.length > 0 && shownIds.every((id) => ticked.has(id));
  const tick = (ids: string[], on: boolean) => setTicked((now) => { const next = new Set(now); ids.forEach((id) => (on ? next.add(id) : next.delete(id))); return next; });
  const columns = marking ? 5 : 4;

  // With onOpenPart, a line opens that part's own page (documents, vendors, specification). While marking, it ticks.
  const open = (n: BomTreeNode) => {
    const act = marking ? () => tick([n.part_id], !ticked.has(n.part_id)) : onOpenPart && (() => onOpenPart(n.part_id));
    return act ? {
      role: "button" as const, tabIndex: 0, title: marking ? undefined : `Open ${n.part_code}`, onClick: act,
      onKeyDown: (e: React.KeyboardEvent) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); act(); } },
    } : {};
  };

  const rows = (nodes: BomTreeNode[]): JSX.Element[] =>
    nodes.filter(holds).map((n) => {
      const m = known(n.part_code);
      return (
        <Fragment key={`${n.bom_id}-${n.level}`}>
          <TableRow data-part={n.part_code} {...open(n)}
            className={cn((marking || onOpenPart) && "cursor-pointer hover:bg-accent focus-visible:bg-accent focus-visible:outline-none", cclRow(m.ccl), !fits(n) && "opacity-55")}>
            {marking && <TableCell className="w-10 pr-0" onClick={(e) => e.stopPropagation()}><Checkbox aria-label={`Tick ${n.part_code}`} checked={ticked.has(n.part_id)} onCheckedChange={(c) => tick([n.part_id], !!c)} /></TableCell>}
            <TableCell className="whitespace-nowrap" style={{ paddingLeft: `${12 + n.level * 20}px` }}>
              {n.level > 0 && <span className="mr-1 font-mono text-muted-foreground">└</span>}
              <PartCode code={n.part_code} marks={m} slot={bought(n) || "made"} />
            </TableCell>
            <TableCell>{n.name}</TableCell>
            <TableCell className="text-right tabular-nums">{n.bulk ? "Bulk" : n.quantity}</TableCell>
            <TableCell>{n.uom}</TableCell>
          </TableRow>
          {rows(n.children)}
        </Fragment>
      );
    });

  return (
    <div className="space-y-3">
      <NoticeBar parts={[partId, ...parts.keys()]} className="mb-3" />
      {tree.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <MarkLegend counts={counts} value={only} onChange={setOnly} />
          {canMark && <Button variant={marking ? "default" : "outline"} size="sm" onClick={() => { setMarking(!marking); setTicked(new Set()); }}>{marking ? "Done" : "Mark parts"}</Button>}
        </div>
      )}
      <Table>
        <TableHeader>
          <TableRow>
            {marking && <TableHead className="w-10 pr-0"><Checkbox aria-label="Tick all shown" checked={allOn} onCheckedChange={(c) => tick(shownIds, !!c)} /></TableHead>}
            <TableHead className="w-44">Part Code</TableHead>
            <TableHead>Part Name</TableHead>
            <TableHead className="w-20 text-right">QPS</TableHead>
            <TableHead className="w-20">Unit</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {isLoading ? (
            <TableSkeleton columns={columns} rows={3} />
          ) : tree.length === 0 ? (
            <TableEmpty columns={columns} message="No bill of materials yet" hint="Make one on the Bill of Materials tab." />
          ) : (
            rows(tree)
          )}
        </TableBody>
      </Table>
      {marking && ticked.size > 0 && (
        <MarkBar parts={[...ticked].map((id) => parts.get(id)).filter((n): n is BomTreeNode => !!n).map((n) => ({ id: n.part_id, marks: known(n.part_code), bought: bought(n) }))}
          onDone={() => setTicked(new Set())} onClear={() => setTicked(new Set())} />
      )}
    </div>
  );
};

/**
 * Used In, worked out from the production BOMs (never typed):
 *   goes into   the parts whose BOM lists this one directly (sub-assembly or finished good)
 *   used in     the finished goods at the end of every chain
 */
export const PartWhereUsed = ({ partId }: { partId: string }) => {
  const { data: lines = [] } = useBomLines();
  const all = lines as any[];
  const direct = all.filter((l) => l.child_part_id === partId)
    .sort((a, b) => (a.parent?.part_code ?? "").localeCompare(b.parent?.part_code ?? ""));
  if (!direct.length) return <p className="text-sm text-muted-foreground">Not in any BOM yet.</p>;

  // Walk up through sub-assemblies to the finished goods.
  const fgs = new Map<string, any>();
  const seen = new Set<string>();
  const up = (id: string, depth: number) => {
    if (seen.has(id) || depth > 10) return;
    seen.add(id);
    for (const l of all.filter((x) => x.child_part_id === id)) {
      if (l.parent?.source_type === "FINISHED_GOOD") fgs.set(l.parent.id, l.parent);
      else up(l.parent_part_id, depth + 1);
    }
  };
  up(partId, 0);
  const chip = (code: string, name: string, extra?: string) => (
    <span key={code} className="rounded border px-2 py-1 text-sm">
      <span className="font-mono">{code}</span> {name}{extra && <span className="text-muted-foreground"> · {extra}</span>}
    </span>
  );
  const viaSub = direct.some((l) => l.parent?.source_type !== "FINISHED_GOOD");
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground w-24">Goes into</span>
        {direct.map((l) => chip(l.parent?.part_code ?? "?", l.parent?.name ?? "",
          `${l.parent?.source_type === "FINISHED_GOOD" ? "finished good" : "sub-assembly"}, QPS ${l.issue_mode === "BULK" ? "bulk" : Number(l.quantity)}`))}
      </div>
      {viaSub && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground w-24">Finished goods</span>
          {fgs.size ? [...fgs.values()].sort((a, b) => a.part_code.localeCompare(b.part_code)).map((f) => chip(f.part_code, f.name))
            : <span className="text-sm text-muted-foreground">none yet</span>}
        </div>
      )}
    </div>
  );
};

/**
 * Where a part is used, as two tables: the BOMs it goes into directly, and the
 * finished goods it ends up in (walking up through sub-assemblies), with the
 * quantity of it in one finished good.
 */
export const PartUsedInTables = ({ partId, note }: { partId: string; note?: string | null }) => {
  const { data: lines = [], isLoading } = useBomLines();
  const all = lines as any[];
  const direct = all.filter((l) => l.child_part_id === partId)
    .sort((a, b) => (a.parent?.part_code ?? "").localeCompare(b.parent?.part_code ?? ""));

  // Every path up to a finished good: the sub-assemblies on the way and the quantity multiplied along it.
  const fgs = new Map<string, { part: any; qty: number | null; via: Set<string> }>();
  const up = (id: string, qty: number | null, via: string[], seen: Set<string>) => {
    if (seen.has(id) || via.length > 10) return;
    const next = new Set(seen).add(id);
    for (const l of all.filter((x) => x.child_part_id === id)) {
      const q = qty == null || l.issue_mode === "BULK" ? null : qty * Number(l.quantity ?? 0);
      if (l.parent?.source_type === "FINISHED_GOOD") {
        const cur = fgs.get(l.parent.id) ?? { part: l.parent, qty: 0, via: new Set<string>() };
        cur.qty = cur.qty == null || q == null ? null : cur.qty + q;
        via.forEach((v) => cur.via.add(v));
        fgs.set(l.parent.id, cur);
      } else {
        up(l.parent_part_id, q, [...via, l.parent?.part_code ?? "?"], next);
      }
    }
  };
  up(partId, 1, [], new Set());
  const fgRows = [...fgs.values()].sort((a, b) => a.part.part_code.localeCompare(b.part.part_code));
  const num = (n: number) => Number.isInteger(n) ? String(n) : n.toFixed(3).replace(/0+$/, "");

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="space-y-2 min-w-0">
        <h4 className="text-sm font-semibold">Used In <span className="font-normal text-muted-foreground">· BOMs it goes into directly</span></h4>
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow><TableHead>Code</TableHead><TableHead>Name</TableHead><TableHead>Type</TableHead><TableHead className="text-right">QPS</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? <TableSkeleton columns={4} rows={2} />
                : direct.length === 0 ? <TableEmpty columns={4} message="Not in any BOM yet" />
                : direct.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell><PartCode code={l.parent?.part_code} /></TableCell>
                    <TableCell>{l.parent?.name}</TableCell>
                    <TableCell className="whitespace-nowrap text-muted-foreground">{l.parent?.source_type === "FINISHED_GOOD" ? "Finished good" : "Sub-assembly"}</TableCell>
                    <TableCell className="text-right tabular-nums">{l.issue_mode === "BULK" ? "Bulk" : num(Number(l.quantity))}</TableCell>
                  </TableRow>
                ))}
            </TableBody>
          </Table>
        </div>
        {note && <p className="text-xs text-muted-foreground">Earlier typed note: {note}</p>}
      </div>
      <div className="space-y-2 min-w-0">
        <h4 className="text-sm font-semibold">Finished Goods <span className="font-normal text-muted-foreground">· products it ends up in</span></h4>
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow><TableHead>Code</TableHead><TableHead>Name</TableHead><TableHead>Via</TableHead><TableHead className="text-right">Qty / unit</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? <TableSkeleton columns={4} rows={2} />
                : fgRows.length === 0 ? <TableEmpty columns={4} message="No finished good uses it yet" />
                : fgRows.map((f) => (
                  <TableRow key={f.part.id}>
                    <TableCell><PartCode code={f.part.part_code} /></TableCell>
                    <TableCell>{f.part.name}</TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">{f.via.size ? [...f.via].join(", ") : "direct"}</TableCell>
                    <TableCell className="text-right tabular-nums">{f.qty == null ? "Bulk" : num(f.qty)}</TableCell>
                  </TableRow>
                ))}
            </TableBody>
          </Table>
        </div>
      </div>
    </div>
  );
};

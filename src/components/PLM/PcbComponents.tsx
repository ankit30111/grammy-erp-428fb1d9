import { Fragment, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CircuitBoard, FileText, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { IcForm } from "./ModelIcs";
import { type Ic, type PcbComponent, openDatasheet, useIcCategoryRows, useIcLibrary, useIcMutations, usePcbComponents } from "@/hooks/useIcs";
import { Loading } from "@/components/ui/meter";

const label = (ic: Ic) => [ic.value_rating, ic.manufacturer].filter(Boolean).join(" · ");

/** Add a component to a PCB, or an approved alternate make for one of its components. */
function AddComponentDialog({ pcbId, alternateFor, existingIds, onClose }: {
  pcbId: string; alternateFor?: PcbComponent | null; existingIds: Set<string>; onClose: () => void;
}) {
  const { data: library = [] } = useIcLibrary();
  const m = useIcMutations();
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState(false);
  const [picked, setPicked] = useState<Ic | null>(null);
  const [qty, setQty] = useState("1");
  const [positions, setPositions] = useState("");
  const found = useMemo(() => {
    const s = q.trim().toLowerCase();
    return library
      .filter((c) => !existingIds.has(c.id) && (!alternateFor || c.category === alternateFor.ic.category))
      .filter((c) => !s || `${c.ic_number} ${c.manufacturer ?? ""} ${c.value_rating ?? ""} ${c.category}`.toLowerCase().includes(s))
      .slice(0, 40);
  }, [library, q, existingIds, alternateFor]);

  const add = () => picked && m.addToPcb.mutate(
    { pcb_part_id: pcbId, component_id: picked.id, alternate_of: alternateFor?.id ?? null,
      quantity: alternateFor ? null : Number(qty) || 1, positions: alternateFor ? null : positions.trim() || null },
    { onSuccess: onClose });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{alternateFor ? `Alternate make for ${alternateFor.ic.ic_number}` : "Add component to this PCB"}</DialogTitle>
          <DialogDescription>{alternateFor ? "An approved replacement if the main make is not used." : "Pick it from the component library, or add a new one."}</DialogDescription>
        </DialogHeader>
        {creating ? (
          <IcForm initial={alternateFor ? { category: alternateFor.ic.category, value_rating: alternateFor.ic.value_rating } : undefined}
                  onSaved={(c) => { setPicked(c); setCreating(false); }} onCancel={() => setCreating(false)} />
        ) : picked ? (
          <div className="space-y-3">
            <div className="rounded-md border px-3 py-2 text-sm">
              <span className="font-mono font-semibold">{picked.ic_number}</span>
              <span className="text-muted-foreground"> · {picked.category}{label(picked) ? ` · ${label(picked)}` : ""}</span>
            </div>
            {!alternateFor && (
              <div className="grid gap-3 sm:grid-cols-[6rem_minmax(0,1fr)]">
                <div><Label htmlFor="pc-qty">Qty on board</Label><Input id="pc-qty" type="number" min="1" value={qty} onChange={(e) => setQty(e.target.value)} /></div>
                <div><Label htmlFor="pc-pos">Positions</Label><Input id="pc-pos" value={positions} placeholder="e.g. C1, C5, C12" onChange={(e) => setPositions(e.target.value)} /></div>
              </div>
            )}
            <DialogFooter className="gap-2">
              <Button variant="outline" onClick={() => setPicked(null)}>Choose another</Button>
              <Button disabled={m.addToPcb.isPending} onClick={add}>{alternateFor ? "Add alternate" : "Add component"}</Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="space-y-3">
            <Input autoFocus placeholder="Search part number, make, value or type" value={q} onChange={(e) => setQ(e.target.value)} />
            <ul className="max-h-72 divide-y overflow-y-auto rounded-md border">
              {found.map((c) => (
                <li key={c.id}>
                  <button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-accent" onClick={() => setPicked(c)}>
                    <span className="font-mono font-medium">{c.ic_number}</span>
                    <span className="text-muted-foreground"> · {c.category}{label(c) ? ` · ${label(c)}` : ""}</span>
                  </button>
                </li>
              ))}
              {!found.length && <li className="px-3 py-3 text-sm text-muted-foreground">{library.length ? "No match in the library." : "The library is empty."}</li>}
            </ul>
            <Button variant="outline" className="w-full" onClick={() => setCreating(true)}><Plus className="mr-1 h-4 w-4" /> New component (not in the library yet)</Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * What is on a bought PCB (E-, EE- codes): each component with type, part number, value, make,
 * quantity and positions, and approved alternate makes under it. R&D edits; IQC and everyone else
 * read it (IQC checks the makes and values on incoming boards against it).
 * hideWhenEmpty: show nothing at all if no list exists (used in the IQC window).
 */
export function PcbComponentsCard({ partId, canEdit, hideWhenEmpty }: { partId?: string | null; canEdit?: boolean; hideWhenEmpty?: boolean }) {
  const { data: lines = [], isLoading } = usePcbComponents(partId);
  const { data: types = [] } = useIcCategoryRows();
  const m = useIcMutations();
  const [adding, setAdding] = useState<{ alternateFor: PcbComponent | null } | null>(null);
  if (!partId) return null;
  const order = (cat: string) => types.find((t) => t.name === cat)?.sort ?? 500;
  const mains = lines.filter((l) => !l.alternate_of)
    .sort((a, b) => order(a.ic.category) - order(b.ic.category) || a.ic.ic_number.localeCompare(b.ic.ic_number));
  const altsOf = (id: string) => lines.filter((l) => l.alternate_of === id);
  const existing = new Set(lines.map((l) => l.component_id));
  if (hideWhenEmpty && !isLoading && !mains.length) return null;
  const total = mains.reduce((s, l) => s + (l.quantity ?? 1), 0);

  const ds = (ic: Ic) => ic.datasheet_path
    ? <Button variant="link" className="h-auto p-0 text-sm" onClick={() => openDatasheet(ic.datasheet_path!)}><FileText className="mr-1 h-3.5 w-3.5" />Open</Button>
    : <span className="text-xs text-muted-foreground">—</span>;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground">
          <CircuitBoard className="h-4 w-4" /> Components on this PCB
          {mains.length > 0 && <span className="font-normal">· {mains.length} line{mains.length === 1 ? "" : "s"}, {total} pcs</span>}
        </span>
        <div className="flex items-center gap-2">
          <Link to="/rnd/ics" className="text-xs text-primary underline-offset-2 hover:underline">Component library</Link>
          {canEdit && <Button size="sm" variant="outline" onClick={() => setAdding({ alternateFor: null })}><Plus className="mr-1 h-4 w-4" /> Add component</Button>}
        </div>
      </div>
      {isLoading ? <Loading /> : !mains.length ? (
        <p className="text-sm text-muted-foreground">No components recorded yet.{canEdit ? "" : " R&D adds them."}</p>
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <Table className="min-w-[40rem] text-sm">
            <TableHeader>
              <TableRow>
                <TableHead>Type</TableHead>
                <TableHead>Part number</TableHead>
                <TableHead>Value / rating</TableHead>
                <TableHead>Make</TableHead>
                <TableHead className="w-12 text-right">Qty</TableHead>
                <TableHead>Positions</TableHead>
                <TableHead className="w-20">Datasheet</TableHead>
                {canEdit && <TableHead className="w-28" />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {mains.map((l) => (
                <Fragment key={l.id}>
                  <TableRow>
                    <TableCell className="whitespace-nowrap">{l.ic.category}</TableCell>
                    <TableCell className="font-mono">{l.ic.ic_number}</TableCell>
                    <TableCell>{l.ic.value_rating ?? "—"}</TableCell>
                    <TableCell>{l.ic.manufacturer ?? "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{l.quantity ?? 1}</TableCell>
                    <TableCell className="max-w-[12rem] break-words text-xs">{l.positions ?? "—"}</TableCell>
                    <TableCell>{ds(l.ic)}</TableCell>
                    {canEdit && (
                      <TableCell className="whitespace-nowrap text-right">
                        <Button size="sm" variant="ghost" className="h-7 px-2" onClick={() => setAdding({ alternateFor: l })}>+ Alternate</Button>
                        <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Remove ${l.ic.ic_number}`}
                                onClick={() => window.confirm(`Remove ${l.ic.ic_number} (and its alternates) from this PCB?`) && m.removePcbLine.mutate(l.id)}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </TableCell>
                    )}
                  </TableRow>
                  {altsOf(l.id).map((a) => (
                    <TableRow key={a.id} className="bg-muted/30">
                      <TableCell className="pl-6 text-xs text-muted-foreground">└ alternate make</TableCell>
                      <TableCell className="font-mono">{a.ic.ic_number}</TableCell>
                      <TableCell>{a.ic.value_rating ?? "—"}</TableCell>
                      <TableCell>{a.ic.manufacturer ?? "—"}</TableCell>
                      <TableCell /><TableCell className="text-xs text-muted-foreground">instead of {l.ic.ic_number}</TableCell>
                      <TableCell>{ds(a.ic)}</TableCell>
                      {canEdit && (
                        <TableCell className="text-right">
                          <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Remove alternate ${a.ic.ic_number}`}
                                  onClick={() => m.removePcbLine.mutate(a.id)}><Trash2 className="h-4 w-4" /></Button>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </Fragment>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {adding && <AddComponentDialog pcbId={partId} alternateFor={adding.alternateFor} existingIds={existing} onClose={() => setAdding(null)} />}
    </div>
  );
}

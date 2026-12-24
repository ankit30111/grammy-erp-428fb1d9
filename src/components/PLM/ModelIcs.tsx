import { Fragment, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Cpu, FileText, Plus, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { type Ic, type ModelIc, openDatasheet, useIcCategories, useIcLibrary, useIcMutations, useModelIcs } from "@/hooks/useIcs";
import { Loading } from "@/components/ui/meter";
import { Checkbox } from "@/components/ui/checkbox";
import { toolLabel, useChipsetMutations, useChipsets } from "@/hooks/useChipsets";
import { FamilySelect } from "./SoftwareTools";

const sel = "h-9 w-full rounded-md border border-input bg-card px-2 text-sm";

/**
 * Create or edit one component of the library (an IC, capacitor, resistor…): part number, make,
 * type, value / rating, datasheet. onlyIc offers only IC types (for a model's "ICs used").
 */
export function IcForm({ initial, onSaved, onCancel, onlyIc }: { initial?: Partial<Ic>; onSaved: (ic: Ic) => void; onCancel?: () => void; onlyIc?: boolean }) {
  const { data: categories = [] } = useIcCategories(onlyIc), { data: icTypes = [] } = useIcCategories(true);
  const m = useIcMutations();
  const [f, setF] = useState({ ic_number: initial?.ic_number ?? "", manufacturer: initial?.manufacturer ?? "", category: initial?.category ?? "", description: initial?.description ?? "", value_rating: initial?.value_rating ?? "", chipset_id: initial?.chipset_id ?? null });
  const [file, setFile] = useState<File | null>(null);
  const [newCat, setNewCat] = useState<string | null>(null);
  const ok = f.ic_number.trim() && f.category;
  return (
    <form className="space-y-3" onSubmit={(e) => {
      e.preventDefault();
      if (!ok) return;
      m.saveIc.mutate({ id: initial?.id, ...f, file }, { onSuccess: (ic) => onSaved(ic) });
    }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><Label htmlFor="ic-no">Part number</Label><Input id="ic-no" required value={f.ic_number} placeholder="e.g. ATS2853, EEU-FR1E102" onChange={(e) => setF({ ...f, ic_number: e.target.value })} /></div>
        <div><Label htmlFor="ic-mfr">Make / brand</Label><Input id="ic-mfr" value={f.manufacturer} placeholder="e.g. Actions, Panasonic" onChange={(e) => setF({ ...f, manufacturer: e.target.value })} /></div>
        <div><Label htmlFor="ic-val">Value / rating</Label><Input id="ic-val" value={f.value_rating} placeholder="e.g. 1000µF 25V, 10kΩ 1% 0603" onChange={(e) => setF({ ...f, value_rating: e.target.value })} /></div>
        <div>
          <Label htmlFor="ic-cat">Type</Label>
          {newCat === null ? (
            <select id="ic-cat" className={sel} required value={f.category}
                    onChange={(e) => e.target.value === "__new" ? setNewCat("") : setF({ ...f, category: e.target.value })}>
              <option value="">{onlyIc ? "What kind of IC is it?" : "What kind of component is it?"}</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
              <option value="__new">+ New category…</option>
            </select>
          ) : (
            <div className="flex gap-2">
              <Input autoFocus value={newCat} placeholder="New category name" onChange={(e) => setNewCat(e.target.value)} />
              <Button type="button" variant="outline" disabled={!newCat.trim() || m.addCategory.isPending}
                      onClick={() => m.addCategory.mutate({ name: newCat, isIc: !!onlyIc }, { onSuccess: () => { setF({ ...f, category: newCat.trim() }); setNewCat(null); } })}>Add</Button>
              <Button type="button" variant="ghost" onClick={() => setNewCat(null)}>Cancel</Button>
            </div>
          )}
        </div>
      </div>
      {icTypes.includes(f.category) && <div><Label htmlFor="ic-fam">Chipset, for its software</Label><FamilySelect id="ic-fam" value={f.chipset_id} onChange={(chipset_id) => setF({ ...f, chipset_id })} /></div>}
      <div><Label htmlFor="ic-desc">Notes</Label><Textarea id="ic-desc" rows={2} value={f.description} placeholder="Package, key specs, anything R&D should know" onChange={(e) => setF({ ...f, description: e.target.value })} /></div>
      <div>
        <Label htmlFor="ic-ds">Datasheet</Label>
        <div className="flex flex-wrap items-center gap-2">
          <Input id="ic-ds" type="file" accept=".pdf,image/*" className="max-w-xs" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          {initial?.datasheet_path && !file && (
            <Button type="button" variant="link" className="h-auto p-0" onClick={() => openDatasheet(initial.datasheet_path!)}>
              <FileText className="mr-1 h-4 w-4" /> {initial.datasheet_name ?? "Current datasheet"}
            </Button>
          )}
        </div>
      </div>
      <DialogFooter className="gap-2">
        {onCancel && <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>}
        <Button type="submit" disabled={!ok || m.saveIc.isPending}><Upload className="mr-1 h-4 w-4" />{m.saveIc.isPending ? "Saving…" : initial?.id ? "Save" : "Save to library"}</Button>
      </DialogFooter>
    </form>
  );
}

/**
 * Add an IC to a model, or an alternate for one of its ICs: pick from the library or add a new one.
 * forSoftware: choose the IC that the product's software goes into; it is put on the product if it is not there.
 */
export function AddIcDialog({ modelId, alternateFor, existingIds, forSoftware, onClose }: {
  modelId: string; alternateFor?: ModelIc | null; existingIds: Set<string>; forSoftware?: boolean; onClose: () => void;
}) {
  const { data: library = [] } = useIcLibrary();
  const { data: icTypes = [] } = useIcCategories(true);
  const m = useIcMutations(), chips = useChipsetMutations();
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState(false);
  const [picked, setPicked] = useState<Ic | null>(null);
  const [fn, setFn] = useState("");
  const [qty, setQty] = useState("1");
  const found = useMemo(() => {
    const s = q.trim().toLowerCase();
    return library.filter((ic) => icTypes.includes(ic.category) && (forSoftware || !existingIds.has(ic.id)) && (!s || `${ic.ic_number} ${ic.manufacturer ?? ""} ${ic.category}`.toLowerCase().includes(s)))
      .sort((a, b) => Number(existingIds.has(b.id)) - Number(existingIds.has(a.id))).slice(0, 30);
  }, [library, q, existingIds, icTypes, forSoftware]);

  // a chipset chosen here belongs to the IC, in every product
  const family = async (chipset: string | null) => { if (!picked) return; await chips.setFamily.mutateAsync({ ic: picked.id, chipset }); setPicked({ ...picked, chipset_id: chipset }); };
  const add = () => picked && (forSoftware ? chips.linkSoftware.mutate({ model: modelId, ic: picked.id }, { onSuccess: onClose }) : m.addToModel.mutate(
    { model_id: modelId, ic_id: picked.id, alternate_of: alternateFor?.id ?? null, function: alternateFor ? null : fn.trim() || null, quantity: alternateFor ? null : Number(qty) || 1 },
    { onSuccess: onClose }));

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{forSoftware ? "Which IC is this software for?" : alternateFor ? `Alternate for ${alternateFor.ic.ic_number}` : "Add IC to this product"}</DialogTitle>
          <DialogDescription>
            {forSoftware ? "The IC then offers its own tools only. It counts for every brand of this model." : alternateFor ? "Used if the main IC is not available." : "Every brand of this model uses the same ICs."}
          </DialogDescription>
        </DialogHeader>
        {creating ? (
          <IcForm onlyIc onSaved={(ic) => { setPicked(ic); setCreating(false); }} onCancel={() => setCreating(false)} />
        ) : picked ? (
          <div className="space-y-3">
            <div className="rounded-md border px-3 py-2 text-sm">
              <span className="font-mono font-semibold">{picked.ic_number}</span>
              <span className="text-muted-foreground"> · {picked.manufacturer ?? "maker not set"} · {picked.category}</span>
            </div>
            <div><Label htmlFor="ic-family">Chipset, for its software</Label><FamilySelect id="ic-family" value={picked.chipset_id} onChange={family} none={forSoftware ? "Choose the chipset" : undefined} /></div>
            {!alternateFor && !forSoftware && (
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_6rem]">
                <div><Label htmlFor="ic-fn">Used for</Label><Input id="ic-fn" value={fn} placeholder="e.g. Main BT, left channel amp" onChange={(e) => setFn(e.target.value)} /></div>
                <div><Label htmlFor="ic-qty">Qty / product</Label><Input id="ic-qty" type="number" min="1" value={qty} onChange={(e) => setQty(e.target.value)} /></div>
              </div>
            )}
            <DialogFooter className="gap-2">
              <Button variant="outline" onClick={() => setPicked(null)}>Choose another</Button>
              <Button disabled={m.addToModel.isPending || chips.linkSoftware.isPending || (forSoftware && !picked.chipset_id)} onClick={add}>{forSoftware ? "This is the IC" : alternateFor ? "Add alternate" : "Add IC"}</Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="space-y-3">
            <Input autoFocus placeholder="Search IC number, manufacturer or category" value={q} onChange={(e) => setQ(e.target.value)} />
            <ul className="max-h-72 divide-y overflow-y-auto rounded-md border">
              {found.map((ic) => (
                <li key={ic.id}>
                  <button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-accent" onClick={() => setPicked(ic)}>
                    <span className="font-mono font-medium">{ic.ic_number}</span>
                    <span className="text-muted-foreground"> · {ic.manufacturer ?? "—"} · {ic.category}{forSoftware && existingIds.has(ic.id) ? " · on this product" : ""}</span>
                  </button>
                </li>
              ))}
              {!found.length && <li className="px-3 py-3 text-sm text-muted-foreground">{library.length ? "No match in the library." : "The library is empty."}</li>}
            </ul>
            <Button variant="outline" className="w-full" onClick={() => setCreating(true)}><Plus className="mr-1 h-4 w-4" /> New IC (not in the library yet)</Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** The chipset of an IC, and which of its ways of loading this product uses. */
function IcSoftwareDialog({ line, onClose }: { line: ModelIc; onClose: () => void }) {
  const { data: families = [] } = useChipsets(), m = useChipsetMutations();
  const [family, setFamily] = useState(line.ic.chipset_id), all = families.find((c) => c.id === family)?.tools ?? [];
  const [off, setOff] = useState<string[] | null>(null), chosen = line.tools.map((t) => t.tool_id);
  // nothing written down means every way of the chipset
  const left = off ?? (chosen.length && family === line.ic.chipset_id ? all.filter((t) => !chosen.includes(t.id)).map((t) => t.id) : []), on = all.filter((t) => !left.includes(t.id));
  const save = async () => {
    try {
      if (family !== line.ic.chipset_id) await m.setFamily.mutateAsync({ ic: line.ic_id, chipset: family });
      await m.setWays.mutateAsync({ line: line.id, tools: on.length === all.length ? [] : on.map((t) => t.id) });
      onClose();
    } catch { /* the message is already shown */ }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>Software of {line.ic.ic_number}</DialogTitle><DialogDescription>The chipset counts for every product with this IC, the ways of loading for this product.</DialogDescription></DialogHeader>
        <div><Label htmlFor="is-fam">Chipset</Label><FamilySelect id="is-fam" value={family} onChange={(v) => { setFamily(v); setOff(null); }} /></div>
        {family && <div className="space-y-1.5"><Label>Loaded with</Label>
          {all.map((t) => <label key={t.id} className="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm"><Checkbox checked={!left.includes(t.id)} onCheckedChange={(c) => setOff(c ? left.filter((x) => x !== t.id) : [...left, t.id])} />{toolLabel(t)}</label>)}
          {!all.length && <p className="text-sm text-muted-foreground">This chipset has no tool yet. Add it under <Link className="underline" to="/rnd/ics?tab=tools">Software tools</Link>.</p>}</div>}
        <DialogFooter className="gap-2"><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={m.setFamily.isPending || m.setWays.isPending || (all.length > 0 && !on.length)} onClick={save}>Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The ICs used in a model (JA-006) - shared by all its brand codes - with alternates under each.
 * R&D edits here; everyone else reads it on the part page.
 */
export function ModelIcsCard({ modelId, canEdit, compact }: { modelId?: string | null; canEdit?: boolean; compact?: boolean }) {
  const { data: lines = [], isLoading } = useModelIcs(modelId);
  const m = useIcMutations();
  const [adding, setAdding] = useState<{ alternateFor: ModelIc | null } | null>(null), [software, setSoftware] = useState<ModelIc | null>(null);
  const { data: families = [] } = useChipsets();
  /** The chipset of the IC and how its software is loaded; R&D clicks it to change. */
  const loading = (l: ModelIc) => {
    const c = families.find((x) => x.id === l.ic.chipset_id), ways = c?.tools.filter((t) => !l.tools.length || l.tools.some((x) => x.tool_id === t.id)) ?? [];
    const text = c ? <><span className="block font-medium">{c.name}</span><span className="block text-xs text-muted-foreground">{ways.map(toolLabel).join("; ") || "no tool yet"}</span></> : <span className="text-xs text-muted-foreground">{canEdit ? "Set chipset" : "—"}</span>;
    return canEdit ? <button type="button" className="text-left underline-offset-2 hover:underline" aria-label={`Software of ${l.ic.ic_number}`} onClick={() => setSoftware(l)}>{text}</button> : text;
  };
  if (!modelId) return null;
  const mains = lines.filter((l) => !l.alternate_of)
    .sort((a, b) => a.ic.category.localeCompare(b.ic.category) || a.ic.ic_number.localeCompare(b.ic.ic_number));
  const altsOf = (id: string) => lines.filter((l) => l.alternate_of === id);
  const existing = new Set(lines.map((l) => l.ic_id));

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground"><Cpu className="h-4 w-4" /> ICs used</span>
        <div className="flex items-center gap-2">
          <Link to="/rnd/ics" className="text-xs text-primary underline-offset-2 hover:underline">Component library</Link>
          {canEdit && <Button size="sm" variant="outline" onClick={() => setAdding({ alternateFor: null })}><Plus className="mr-1 h-4 w-4" /> Add IC</Button>}
        </div>
      </div>
      {isLoading ? <Loading /> : !mains.length ? (
        <p className="text-sm text-muted-foreground">No ICs recorded yet.{canEdit ? "" : " R&D adds them on the model."}</p>
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <Table className={compact ? "text-sm" : undefined}>
            <TableHeader>
              <TableRow>
                <TableHead>Category</TableHead>
                <TableHead>IC</TableHead>
                <TableHead>Used for</TableHead>
                <TableHead>Software</TableHead>
                <TableHead className="w-14 text-right">Qty</TableHead>
                <TableHead className="w-24">Datasheet</TableHead>
                {canEdit && <TableHead className="w-28" />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {mains.map((l) => (
                <Fragment key={l.id}>
                  <TableRow>
                    <TableCell className="whitespace-nowrap">{l.ic.category}</TableCell>
                    <TableCell><span className="font-mono font-medium">{l.ic.ic_number}</span>
                      {l.ic.manufacturer && <span className="block text-xs text-muted-foreground">{l.ic.manufacturer}</span>}</TableCell>
                    <TableCell>{l.function ?? "—"}</TableCell>
                    <TableCell>{loading(l)}</TableCell>
                    <TableCell className="text-right tabular-nums">{l.quantity ?? 1}</TableCell>
                    <TableCell>{l.ic.datasheet_path
                      ? <Button variant="link" className="h-auto p-0 text-sm" onClick={() => openDatasheet(l.ic.datasheet_path!)}><FileText className="mr-1 h-3.5 w-3.5" />Open</Button>
                      : <span className="text-xs text-muted-foreground">none</span>}</TableCell>
                    {canEdit && (
                      <TableCell className="whitespace-nowrap text-right">
                        <Button size="sm" variant="ghost" className="h-7 px-2" onClick={() => setAdding({ alternateFor: l })}>+ Alternate</Button>
                        <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Remove ${l.ic.ic_number}`}
                                onClick={() => window.confirm(`Remove ${l.ic.ic_number} (and its alternates) from this product?`) && m.removeLine.mutate(l.id)}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </TableCell>
                    )}
                  </TableRow>
                  {altsOf(l.id).map((a) => (
                    <TableRow key={a.id} className="bg-muted/30">
                      <TableCell className="pl-6 text-xs text-muted-foreground">└ alternate</TableCell>
                      <TableCell><span className="font-mono">{a.ic.ic_number}</span>
                        {a.ic.manufacturer && <span className="block text-xs text-muted-foreground">{a.ic.manufacturer}</span>}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">if {l.ic.ic_number} is not available</TableCell>
                      <TableCell>{loading(a)}</TableCell>
                      <TableCell />
                      <TableCell>{a.ic.datasheet_path
                        ? <Button variant="link" className="h-auto p-0 text-sm" onClick={() => openDatasheet(a.ic.datasheet_path!)}><FileText className="mr-1 h-3.5 w-3.5" />Open</Button>
                        : <span className="text-xs text-muted-foreground">none</span>}</TableCell>
                      {canEdit && (
                        <TableCell className="text-right">
                          <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Remove alternate ${a.ic.ic_number}`}
                                  onClick={() => m.removeLine.mutate(a.id)}><Trash2 className="h-4 w-4" /></Button>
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
      {!canEdit && mains.length > 0 && <p className="text-xs text-muted-foreground">Same for every brand of this model.</p>}
      {software && <IcSoftwareDialog line={software} onClose={() => setSoftware(null)} />}
      {adding && <AddIcDialog modelId={modelId} alternateFor={adding.alternateFor} existingIds={existing} onClose={() => setAdding(null)} />}
      {mains.length > 0 && canEdit && <p className="text-xs text-muted-foreground">Same for every brand of this model. <Badge variant="secondary" className="ml-1">{mains.length} IC{mains.length === 1 ? "" : "s"}</Badge></p>}
    </div>
  );
}

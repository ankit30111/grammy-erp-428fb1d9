import { PasteHint } from "@/components/ui/paste-hint";
import { partsOf, tellPasted, usePasted } from "@/hooks/usePasted";
import { useHanded } from "@/lib/intake/hand";
import { type PastedRow, readPasted } from "@/lib/intake/pasted";
import { readSpreadsheetFile } from "@/lib/xlsxLite";
import { NEXT, offerNext } from "@/lib/next";
import { type Rise, usePriceRises } from "@/hooks/usePrices";
import { PriceRise } from "./PriceRise";
import { NoticeBar } from "@/components/Wires/WireText";
import { useWireWarnings } from "@/hooks/useWires";
import { PoTwin, usePoTwins } from "@/hooks/useTwins";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { ChevronDown, Plus, ShoppingCart, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { QtyInput } from "@/components/ui/qty-input";
import { EmptyState } from "@/components/ui/meter";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Field, Option, Panel, PartText, Pick, SearchPick } from "@/components/Plans/fields";
import { dmy, num, partsBy, planName, plural, today, useCreatePlanPos, usePlans, useVendorList } from "@/hooks/usePlans";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { addDrafts, Draft, draftId, groupDrafts, PoOptions, usePoOptions } from "./drafts";

const db = supabase as any;
interface BuyPart { id: string; part_code: string; name: string; uom: string | null; unit_price: number | null; sourcing_type: string | null; part_vendors: { vendor_id: string; is_primary: boolean | null }[] }
/** Every part that can be bought, for a line added by hand. */
const useBuyParts = () => useQuery({
  queryKey: ["buyable-parts"], staleTime: 60_000,
  queryFn: async (): Promise<BuyPart[]> => {
    const out: BuyPart[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await db.from("parts").select("id, part_code, name, uom, unit_price, sourcing_type, part_vendors ( vendor_id, is_primary )").eq("lifecycle", "ACTIVE").in("source_type", ["PURCHASED", "ASSEMBLED_STOCKED"]).eq("is_active", true).eq("approval_status", "APPROVED").order("part_code").range(from, from + 999);
      if (error) throw error;
      out.push(...(data ?? []));
      if (!data || data.length < 1000) return out;
    }
  },
});

/** Said while the PO is being made; nothing is stopped. */
function DraftWires({ parts }: { parts: string[] }) {
  const { data = [] } = useWireWarnings(parts);
  return <><NoticeBar parts={parts} className="m-4" />{data.length > 0 && <ul data-wire-warnings className="space-y-1 border-b bg-warning-wash px-4 py-3 text-sm">{data.map((w) => <li key={w.message}>{w.message}.</li>)}</ul>}</>;
}

/** An order that is there already. The whole order again needs a tick; single lines are only said. */
export function PoTwins({ twins, again, onAgain }: { twins: PoTwin[]; again?: boolean; onAgain?: (v: boolean) => void }) {
  const whole = twins.filter((t) => t.whole), lines = twins.filter((t) => !t.whole);
  return <>{whole.length > 0 && <div role="alert" data-po-twin className="space-y-2 border-b bg-warning-wash px-4 py-3 text-sm"><p><b className="font-medium">{whole.map((t) => t.po_number).join(", ")}</b> of {dmy(whole[0].po_date)} is the same order: {whole[0].parts}.</p>{onAgain && <label className="flex cursor-pointer items-center gap-2.5"><Checkbox checked={!!again} onCheckedChange={(v) => onAgain(v === true)} /> This is a second order, on purpose</label>}</div>}
    {lines.length > 0 && <ul data-po-twin-lines className="space-y-1 border-b bg-warning-wash px-4 py-3 text-sm">{lines.slice(0, 5).map((t) => <li key={t.po_id}>{t.po_number} of {dmy(t.po_date)} has {t.parts} already, with the same vendor.</li>)}</ul>}</>;
}

/** A part that is on no shortage list: consumables, spares, a second vendor for the same part. */
function HandForm({ onAdd, onClose }: { onAdd: (d: Draft) => void; onClose: () => void }) {
  const { data: parts = [] } = useBuyParts(), { data: vendors = [] } = useVendorList(), { data: plans = [] } = usePlans();
  const [f, set] = useState({ vendor: "", plan: "", part: "", qty: "" }), ok = f.vendor && f.part && +f.qty > 0;
  const choose = (id: string) => { const p = parts.find((x) => x.id === id), v = p?.part_vendors.find((x) => x.is_primary) ?? p?.part_vendors[0]; set({ ...f, part: id, vendor: f.vendor || v?.vendor_id || "" }); };
  const add = (more: boolean) => {
    const p = parts.find((x) => x.id === f.part)!;
    onAdd({ id: draftId(), plan_id: f.plan, part_id: p.id, code: p.part_code, name: p.name, uom: p.uom ?? "PCS", vendor_id: f.vendor, qty: +f.qty, price: Number(p.unit_price ?? 0), imported: p.sourcing_type === "IMPORTED" });
    if (more) { toast.success(`${p.part_code} added`); set({ ...f, part: "", qty: "" }); } else onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent className="max-w-xl">
      <DialogHeader><DialogTitle>Add a part by hand</DialogTitle><DialogDescription>For consumables, spares, or a second vendor for the same part. Parts of the same vendor go on one PO.</DialogDescription></DialogHeader>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (ok) add(false); }}>
        <SearchPick label="Part" value={f.part} onChange={choose} options={parts.map((p): Option => [p.id, `${p.part_code} ${p.name}`])} placeholder="Choose a part" />
        <div className="grid gap-3 sm:grid-cols-2"><SearchPick label="Vendor" value={f.vendor} onChange={(vendor) => set({ ...f, vendor })} options={vendors.map((v): Option => [v.id, v.name])} placeholder="Choose vendor" /><Pick label="Plan" value={f.plan} onChange={(plan) => set({ ...f, plan })} options={[["", "Not for a plan"], ...plans.filter((p) => p.status === "OPEN").map((p): Option => [p.id, planName(p)])]} /></div>
        <Field label="Quantity" type="number" min={0} step="any" value={f.qty} onChange={(e) => set({ ...f, qty: e.target.value })} />
        <DialogFooter className="gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="button" variant="outline" disabled={!ok} onClick={() => add(true)}>Add and next part</Button><Button type="submit" disabled={!ok}>Add to a PO</Button></DialogFooter>
      </form>
    </DialogContent></Dialog>
  );
}

/**
 * The only place where purchase orders are made: one PO for each vendor and plan. The parts come from
 * the shortage lists (plans or projections) or are added by hand.
 */
export function CreatePo({ drafts, setDrafts }: { drafts: Draft[]; setDrafts: (d: Draft[]) => void }) {
  const nav = useNavigate(), create = useCreatePlanPos(), { data: vendors = [] } = useVendorList(), { data: plans = [] } = usePlans();
  const [hand, setHand] = useState(false), [open, setOpen] = useState(""), [options, setOptions] = usePoOptions();
  const plan = (id: string) => plans.find((p) => p.id === id), groups = groupDrafts(drafts), good = groups.filter(([k, l]) => k !== "none" && l.some((d) => d.qty > 0));
  /** What was typed for a PO, on top of what its plan and its parts already say. */
  const about = (k: string, l: Draft[]) => {
    const p = plan(l[0].plan_id), by = p ? partsBy(p) : "", o = options[k] ?? {}, imported = o.imported ?? (l.length > 0 && l.every((d) => d.imported));
    return { date: o.date ?? (by > today() ? by : ""), imported, origin: o.origin ?? (imported ? "China" : ""), loading: o.loading ?? "", currency: o.currency ?? (imported ? "USD" : "INR"), note: o.note ?? "" };
  };
  // The same parts and quantities are on an open PO of this vendor already: only as a second order that is meant.
  const found = usePoTwins(good.map(([, l]) => ({ vendor: l[0].vendor_id, plan: l[0].plan_id || null, items: l.filter((d) => d.qty > 0).map((d) => ({ part_id: d.part_id, quantity: d.qty })) }))), twinsOf = (k: string) => found[good.findIndex(([x]) => x === k)] ?? [];
  const doubled = good.filter(([k]) => twinsOf(k).some((t) => t.whole) && !options[k]?.again);
  // a price above the last one for the same part and currency
  const byMoney = new Map<string, Rise>(), { data: rises = [] } = usePriceRises(good.flatMap(([k, l]) => { const a = about(k, l); return l.map((d) => ({ part_id: d.part_id, price: d.price, currency: a.imported ? a.currency : "INR" })); }));
  for (const r of rises) byMoney.set(`${r.part_id}|${Number(r.price)}|${r.currency}`, r);
  const riseOf = (k: string, l: Draft[], d: Draft) => { if (k === "none" || !d.price) return undefined; const a = about(k, l); return byMoney.get(`${d.part_id}|${d.price}|${a.imported ? a.currency.toUpperCase() : "INR"}`); };
  const worth = (l: Draft[]) => Math.round(l.reduce((n, d) => n + d.qty * d.price, 0) * 100) / 100;
  const say = (k: string, v: PoOptions) => setOptions({ ...options, [k]: { ...options[k], ...v } });
  const edit = (id: string, v: Partial<Draft>) => setDrafts(drafts.map((d) => (d.id === id ? { ...d, ...v } : d)));
  const choose = (d: Draft) => <SearchPick small label={`Vendor of ${d.code}`} value="" onChange={(vendor_id) => edit(d.id, { vendor_id })} options={vendors.map((v): Option => [v.id, v.name])} placeholder="Choose vendor" />;
  const fill = async (rows: PastedRow[]) => {
    try {
      const known = await partsOf(rows), more: Draft[] = [], missed: string[] = [];
      for (const r of rows) { const p = known.get(r.code); if (!p || !(r.quantity! > 0) || !["PURCHASED", "ASSEMBLED_STOCKED"].includes(p.source_type ?? "")) { missed.push(r.code || r.name); continue; } const v = p.part_vendors.find((x) => x.is_primary) ?? p.part_vendors[0]; more.push({ id: draftId(), plan_id: "", part_id: p.id, code: p.part_code, name: p.name, uom: p.uom ?? "PCS", vendor_id: v?.vendor_id ?? "", qty: r.quantity!, price: r.price ?? Number(p.unit_price ?? 0), imported: p.sourcing_type === "IMPORTED" }); }
      setDrafts(addDrafts(drafts, more)); tellPasted(more.length, missed, "part");
    } catch (e: any) { toast.error(e?.message ?? "The parts could not be read"); }
  };
  usePasted(fill); useHanded("part-rows", async ([file]) => fill(readPasted(await readSpreadsheetFile(file))));
  const submit = async () => {
    const numbers = await create.mutateAsync(good.map(([k, l]) => { const a = about(k, l); return {
      vendor_id: l[0].vendor_id, plan_id: l[0].plan_id || null, delivery_date: a.date || null, notes: a.note.trim() || null, is_import: a.imported, currency: a.imported ? a.currency : "INR",
      origin_country: a.imported ? a.origin.trim() || null : null, loading_date: a.imported ? a.loading || null : null, again: !!options[k]?.again,
      items: l.filter((d) => d.qty > 0).map((d) => ({ part_id: d.part_id, quantity: d.qty, unit_price: d.price })) }; }));
    setDrafts(drafts.filter((d) => !d.vendor_id));
    setOptions({});
    offerNext(NEXT.posMade(numbers.length));
    nav("/purchase?tab=purchase-orders&show=waiting");
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-[14rem] flex-1 text-sm text-muted-foreground">{groups.length > 0 && "One PO for each vendor and plan. What you leave out stays in the shortage list."}</p>
        {drafts.length > 0 && <Button variant="ghost" onClick={() => { const was = drafts; setDrafts([]); toast("All parts left out", { action: { label: "Undo", onClick: () => setDrafts(was) } }); }}>Leave out all</Button>}
        <Button variant="outline" onClick={() => setHand(true)}><Plus className="h-4 w-4" /> Add a part by hand</Button>
        {groups.length > 0 && <Button disabled={!good.length || create.isPending || doubled.length > 0} title={doubled.length ? "One of these orders exists already" : undefined} onClick={() => submit().catch(() => undefined)}><ShoppingCart className="h-4 w-4" /> {create.isPending ? "Creating…" : `Create ${plural(good.length, "PO")}`}</Button>}
      </div>
      <PasteHint of="part code and quantity" />
      {!groups.length && <Panel><EmptyState title="No PO is being prepared" hint="Choose the parts in Material Shortages, for a production plan or for the projections, or add a part by hand." action={<Button variant="outline" onClick={() => nav("/purchase?tab=material-shortages")}>Open Material Shortages</Button>} /></Panel>}
      {groups.map(([k, l]) => { const none = k === "none", a = none ? null : about(k, l), on = open === k; return (
        <Panel key={k} title={none ? "Choose a vendor for these parts" : vendors.find((v) => v.id === l[0].vendor_id)?.name ?? "Vendor"} note={none ? "They are not on any PO until a vendor is chosen." : `${l[0].plan_id ? `For ${planName(plan(l[0].plan_id))}` : "Not for a plan"}${worth(l) ? `, total ${a!.imported ? a!.currency : "₹"} ${num(worth(l))}` : ""}`}
               action={a && <div className="flex flex-wrap items-end gap-2"><Field label="Delivery by" type="date" min={today()} className="w-40" value={a.date} onChange={(e) => say(k, { date: e.target.value })} />
                 <Button variant="ghost" className="h-10" aria-expanded={on} onClick={() => setOpen(on ? "" : k)}>{a.imported ? "Import" : a.note ? "Note" : "Import or note"} <ChevronDown className={cn("h-4 w-4 transition-transform", on && "rotate-180")} /></Button>
                 <Button variant="ghost" size="icon" className="h-10 w-10" aria-label="Leave out this PO" onClick={() => setDrafts(drafts.filter((d) => !l.includes(d)))}><Trash2 className="h-4 w-4" /></Button></div>}>
          {a && on && (
            <div className="space-y-3 border-b bg-surface-2 px-4 py-3">
              <label className="flex w-fit cursor-pointer items-center gap-2.5 text-sm"><Checkbox checked={a.imported} onCheckedChange={(c) => say(k, { imported: c === true })} /> Imported purchase <span className="text-muted-foreground">(shown in Import Tracking once it is approved)</span></label>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[repeat(3,minmax(0,1fr))_minmax(0,2fr)]">
                {a.imported && <><Field label="Country" value={a.origin} onChange={(e) => say(k, { origin: e.target.value })} /><Field label="Loading by" type="date" value={a.loading} onChange={(e) => say(k, { loading: e.target.value })} /><Field label="Currency" maxLength={3} value={a.currency} onChange={(e) => say(k, { currency: e.target.value.toUpperCase() })} /></>}
                <Field label="Note on the PO" className={cn(!a.imported && "sm:col-span-2 lg:col-span-4")} value={a.note} onChange={(e) => say(k, { note: e.target.value })} />
              </div>
            </div>
          )}
          {!none && <PoTwins twins={twinsOf(k)} again={!!options[k]?.again} onAgain={(again) => say(k, { again })} />}
          <DraftWires parts={l.map((d) => d.part_id)} />
          <Table><TableHeader><TableRow><TableHead>Part</TableHead>{none && <TableHead className="hidden sm:table-cell">Vendor</TableHead>}<TableHead className="text-right">Quantity</TableHead><TableHead className="hidden text-right sm:table-cell">Price, if known</TableHead><TableHead className="w-12" /></TableRow></TableHeader>
            <TableBody>{l.map((d) => (
              <TableRow key={d.id}><TableCell className="text-sm"><PartText code={d.code} name={d.name} /><PriceRise rise={riseOf(k, l, d)} />{none && <div className="mt-2 sm:hidden">{choose(d)}</div>}</TableCell>
                {none && <TableCell className="hidden sm:table-cell"><div className="w-48">{choose(d)}</div></TableCell>}
                <TableCell><div className="flex items-center justify-end gap-2"><QtyInput aria-label={`Quantity of ${d.code}`} className="h-9 w-28 text-right tabular-nums" value={d.qty} onChange={(qty) => edit(d.id, { qty: Math.max(0, qty) })} /><span className="w-8 text-xs text-muted-foreground">{d.uom.toLowerCase()}</span></div></TableCell>
                <TableCell className="hidden sm:table-cell"><QtyInput aria-label={`Price of ${d.code}`} placeholder="" className="ml-auto h-9 w-28 text-right tabular-nums" value={d.price} onChange={(price) => edit(d.id, { price: Math.max(0, price) })} /></TableCell>
                <TableCell><Button variant="ghost" size="icon" aria-label={`Leave out ${d.code}`} onClick={() => setDrafts(drafts.filter((x) => x.id !== d.id))}><Trash2 className="h-4 w-4" /></Button></TableCell></TableRow>))}
            </TableBody></Table>
        </Panel>); })}
      {drafts.length > 0 && <p className="text-xs text-muted-foreground">{num(drafts.length)} lines are kept here until you create the POs or leave them out.</p>}
      {hand && <HandForm onAdd={(d) => setDrafts([...drafts, d])} onClose={() => setHand(false)} />}
    </div>
  );
}

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Pick } from "@/components/Plans/fields";
import { Input } from "@/components/ui/input";
import { num } from "@/hooks/usePlans";
import { usePermissions } from "@/hooks/usePermissions";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { useOldStock, useVendorSource, useWire, useWireSets, WireDetails } from "@/hooks/useWires";
import { drawingText, endText, gaugeText, WireLine } from "./WireText";

const Row = ({ label, value, field, d }: { label: string; value: React.ReactNode; field?: string; d: WireDetails }) => <div className="min-w-0 bg-card px-4 py-2.5"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="break-words text-sm">{value ?? <span className="text-muted-foreground">Not known</span>}{field && d.unverified.includes(field) && <span className="ml-1.5 text-xs text-warning">from old text, not checked</span>}</dd></div>;

/** In a part's window: the details of a wire, or what is inside a wire set. */
export function WirePanel({ part }: { part: { id: string; category?: string | null; part_code: string } }) {
  return part.category === "Y" ? <One id={part.id} code={part.part_code} /> : part.category === "C" ? <Inside id={part.id} /> : null;
}
function Inside({ id }: { id: string }) {
  const { data = [] } = useWireSets(), s = data.find((x) => x.id === id);
  if (!s || !(s.is_set || s.looks_like)) return null;
  return <section className="rounded-lg border"><h3 className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 text-sm font-semibold">Inside this wire set <Link className="font-medium text-primary underline underline-offset-2" to="/rnd?tab=wires&view=sets">{s.lines.length ? "Change" : "Add the wires"}</Link></h3>
    {s.lines.length ? <ol className="divide-y">{s.lines.map((l, i) => <li key={i} className="px-4 py-2.5 text-sm"><b className="font-medium">{l.usage ?? "Wire"}</b> <span className="font-mono">{l.details.code}</span>, {num(l.quantity)} per set<WireLine d={l.details} /></li>)}</ol> : <p className="px-4 py-3 text-sm text-muted-foreground">No contents yet, so a PO does not say which wires are inside.</p>}</section>;
}
function One({ id, code }: { id: string; code: string }) {
  const { data: d } = useWire(id), { data: more } = useQuery({ queryKey: ["wires", "part", id], queryFn: async () => {
    const [v, s, p] = await Promise.all([(supabase as any).from("part_vendors").select("id, source, vendors ( name )").eq("part_id", id), (supabase as any).from("stock_balance").select("quantity, location_id, stock_locations ( name, location_type )").eq("part_id", id), (supabase as any).from("parts").select("lifecycle, by:replaced_by ( part_code )").eq("id", id).single()]);
    if (v.error || s.error || p.error) throw v.error ?? s.error ?? p.error; return { vendors: v.data as any[], stock: (s.data as any[]).filter((x) => x.quantity > 0 && x.stock_locations?.location_type === "STORE"), life: p.data.lifecycle as string, by: p.data.by?.part_code as string | undefined }; } });
  const { canEditMasters, canApprove } = usePermissions(), { canAccessModule } = useAuth() as any, source = useVendorSource(), move = useOldStock(), [fits, setFits] = useState(false), [qty, setQty] = useState("");
  if (!d) return null;
  const old = more?.by && more.life !== "ACTIVE" ? more.stock[0] : null;
  return (
    <section data-wire-panel className="rounded-lg border"><h3 className="flex flex-wrap items-center gap-2 border-b px-4 py-3 text-sm font-semibold">Wire details <Badge variant="outline">Revision {d.revision ?? 1}</Badge>{d.drawing_pending && <Badge variant="warning">Drawing to be updated</Badge>}{more?.by && <span className="font-normal text-warning">Replaced by {more.by}. Use up the stock, do not reorder.</span>}</h3>
      <dl className="grid gap-px bg-border sm:grid-cols-2"><Row d={d} label="End-1" field="end1" value={d.end1 && endText(d, 1)} /><Row d={d} label="End-2" field="end2" value={d.end2 && endText(d, 2)} /><Row d={d} label="Length" field="length" value={d.length != null && `${num(d.length)} mm`} /><Row d={d} label="Gauge" field="gauge" value={gaugeText(d)} />
        <Row d={d} label="Number of wires" field="wire_count" value={d.wires} /><Row d={d} label="Wire OD" value={d.od != null ? `${num(d.od)} mm` : null} /><Row d={d} label="Type" value={d.type && `${d.type}${d.branched ? ", branched" : ""}`} /><Row d={d} label="Drawing" value={<>{drawingText(d)}<span className="block text-xs text-muted-foreground">The specification sheet of this part is its drawing</span></>} /></dl>
      {!!more?.vendors.length && <div className="space-y-2 border-t px-4 py-3"><p className="text-xs text-muted-foreground">India or China for each vendor, under this one code</p>{more.vendors.map((v) => <div key={v.id} className="flex items-center justify-between gap-3 text-sm"><span className="min-w-0">{v.vendors?.name}</span><div className="w-40"><Pick small label={`Country for ${v.vendors?.name}`} disabled={!canEditMasters} value={v.source ?? ""} onChange={(x) => source.mutate({ id: v.id, source: x || null }, { onSuccess: () => { toast.success("Saved"); } })} options={[["", "As on the part"], ["LOCAL", "India"], ["IMPORTED", "China"]]} /></div></div>)}</div>}
      {old && (canApprove || canAccessModule("store")) && <form className="space-y-3 border-t px-4 py-3 text-sm" data-old-stock onSubmit={(e) => { e.preventDefault(); move.mutate({ old: id, location: old.location_id, quantity: +qty }, { onSuccess: () => { toast.success(`${num(+qty)} pieces are stock of ${more!.by} now`); setQty(""); setFits(false); } }); }}>
        <p><b className="font-medium">{num(old.quantity)} old pieces in the store.</b> To issue them as {more!.by}, confirm that they fit.</p>
        <label className="flex cursor-pointer items-start gap-3"><Checkbox className="mt-0.5" checked={fits} onCheckedChange={(v) => setFits(!!v)} /><span>I checked that {code} fits in place of {more!.by}. A shorter wire may not reach.</span></label>
        <div className="flex items-center gap-2"><Input type="number" min={0} step="any" aria-label="Old pieces to use" placeholder="Pieces" className="h-9 w-28 text-right" value={qty} onChange={(e) => setQty(e.target.value)} /><Button size="sm" className="h-9" disabled={!fits || !(+qty > 0) || +qty > old.quantity || move.isPending}>Use as {more!.by}</Button></div></form>}
    </section>
  );
}

import { ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Option, Pick, SearchPick } from "@/components/Plans/fields";
import { usePermissions } from "@/hooks/usePermissions";
import { Connector, positions, useAddConnector, useConnectors, wiresIn, WireSpec } from "@/hooks/useWires";
import { cn } from "@/lib/utils";

export const COLOURS = ["Red", "Black", "Blue", "Yellow", "Violet", "Green", "Orange", "Brown", "White", "Grey", "Pink"];
type Set = (v: Partial<WireSpec>) => void;
/** A word after a label: "not checked", or what the ERP says when the sheet says something else. */
export type Marks = Partial<Record<keyof WireSpec, ReactNode>>;

const Cell = ({ label, mark, children, className }: { label: string; mark?: ReactNode; children: ReactNode; className?: string }) => (
  <div className={cn("min-w-0 space-y-1", className)}><p className="flex min-w-0 items-baseline gap-1.5 text-xs font-medium leading-none"><span className="shrink-0">{label}</span>{mark && <span className="min-w-0 truncate font-normal text-warning">{mark}</span>}</p>{children}</div>
);
const Text = ({ label, mark, className, ...p }: { label: string; mark?: ReactNode } & React.InputHTMLAttributes<HTMLInputElement>) => <Cell label={label} mark={mark} className={className}><Input aria-label={(p["aria-label"] as string) ?? label} className={cn("h-9", !!mark && "border-warning/60")} {...p} /></Cell>;

/** One end as on the sheet: connector, sequence, a colour for each wire, length, and the TT length of a bare end. */
function End({ n, spec, set, connectors, marks }: { n: 1 | 2; spec: WireSpec; set: Set; connectors: Connector[]; marks: Marks }) {
  const k = <T extends string>(f: T) => `${f}${n}` as `${T}${1 | 2}`, id = spec[k("end")], seq = spec[k("seq")], colours = spec[k("colours")], c = connectors.find((x) => x.id === id);
  const { canEditMasters } = usePermissions(), add = useAddConnector(), [adding, setAdding] = useState<{ pins: string; family: string } | null>(null);
  const wires = wiresIn(seq), first = wiresIn(spec.seq1), at = positions(seq), wrong = !!c?.pins && at.length > 0 && at.length !== c.pins;
  const count = c?.pins ?? (n === 2 ? first.length : wiresIn(spec.seq2).length), like1 = n === 2 && !!spec.seq1 && (c?.is_bare || positions(spec.seq1).length === count), fill = like1 ? positions(spec.seq1).join(" ") : Array.from({ length: count }, (_, i) => i + 1).join(" ");
  // The colour goes with the wire: at End-2 it follows from the same wire at End-1.
  const typeSeq = (v: string) => set({ [k("seq")]: v, [k("colours")]: wiresIn(v).map((w, i) => (n === 2 ? spec.colours1[first.indexOf(w)] : undefined) || colours[i] || "") });
  const colour = (i: number, v: string) => {
    const mine = wires.map((_, j) => (j === i ? v : colours[j] ?? ""));
    set(n === 1 ? { colours1: mine, colours2: wiresIn(spec.seq2).map((w, j) => (first.indexOf(w) === i ? v : spec.colours2[j] ?? "")) } : { colours2: mine });
  };
  return (
    <fieldset className="min-w-0 rounded-lg border p-3"><legend className="px-1 text-sm font-semibold">End-{n} <span className="font-normal text-muted-foreground">{n === 1 ? "A side" : "B side"}</span></legend>
      <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
        <Cell label="Connector" mark={marks[k("end")]}><SearchPick small label={`End-${n} connector`} value={id} placeholder="4 Pin 201, TT" empty="Not on the list. Choose Add a connector." onChange={(v) => (v === "+" ? setAdding({ pins: "", family: "" }) : set({ [k("end")]: v, ...(connectors.find((x) => x.id === v)?.is_bare ? {} : { [k("tt")]: "" }) }))}
          options={[...connectors.filter((x) => x.is_listed || x.id === id).map((x): Option => [x.id, x.is_bare ? "TT, bare end" : x.name]), ...(canEditMasters ? [["+", "Add a connector"] as Option] : [])]} /></Cell>
        <Text label="Sequence" aria-label={`End-${n} sequence`} mark={marks[k("seq")]} placeholder={fill || "1 2 3, x = empty"} value={seq} aria-invalid={wrong} onChange={(e) => typeSeq(e.target.value)} />
        {adding && <div className="col-span-2 flex items-end gap-2 rounded-md bg-muted/50 p-2"><Text label="Pins" className="w-16" type="number" min={1} autoFocus value={adding.pins} onChange={(e) => setAdding({ ...adding, pins: e.target.value })} /><Text label="Family" className="flex-1" placeholder="2515" value={adding.family} onChange={(e) => setAdding({ ...adding, family: e.target.value })} />
          <Button type="button" size="sm" className="h-9" disabled={!(+adding.pins > 0) || !adding.family.trim() || add.isPending} onClick={() => add.mutate({ pins: +adding.pins, family: adding.family }, { onSuccess: (x) => { set({ [k("end")]: x }); setAdding(null); } })}>Add</Button><Button type="button" size="sm" variant="ghost" className="h-9" onClick={() => setAdding(null)}>Cancel</Button></div>}
        {(wrong || (!seq && count > 0)) && <p className="col-span-2 -mt-1 text-xs">{wrong ? <span className="text-destructive">{c!.name} has {c!.pins} positions, {at.length} given. Write x for an empty one.</span>
          : <button type="button" className="font-medium text-primary underline underline-offset-2" onClick={() => typeSeq(fill)}>{like1 ? "Same sequence as End-1" : `Sequence ${fill}`}</button>}</p>}
        <Text label="Length (mm)" aria-label={`End-${n} length (mm)`} mark={marks[n === 1 ? "length" : "length2"]} type="number" min={0} step="any" value={n === 1 ? spec.length : spec.length2 || spec.length} onChange={(e) => set(n === 1 ? { length: e.target.value } : { length2: e.target.value === spec.length ? "" : e.target.value })} />
        {c?.is_bare && <Text label="TT length (mm)" aria-label={`End-${n} TT length (mm)`} mark={marks[k("tt")]} type="number" min={0} step="any" placeholder="3" value={spec[k("tt")]} onChange={(e) => set({ [k("tt")]: e.target.value })} />}
        {wires.length > 0 && <Cell label="Wire colours" mark={marks[k("colours")]} className="col-span-2"><div className="grid grid-cols-2 gap-x-2 gap-y-1.5 sm:grid-cols-3">{wires.map((w, i) => (
          <label key={i} className="flex items-center gap-1.5 text-sm"><span className="w-3 shrink-0 text-right tabular-nums text-muted-foreground">{w}</span><Input list="wire-colours" className="h-8 min-w-0 px-2" aria-label={`End-${n} colour of wire ${w}`} value={colours[i] ?? ""} onChange={(e) => colour(i, e.target.value)} /></label>))}</div></Cell>}
      </div>
    </fieldset>
  );
}

/** The whole specification sheet at once, in its own order: End-1, the wire, End-2. */
export function WireFields({ spec, set, marks = {} }: { spec: WireSpec; set: Set; marks?: Marks }) {
  const { data: connectors = [] } = useConnectors(), count = Math.max(wiresIn(spec.seq1).length, wiresIn(spec.seq2).length);
  return (
    <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,5fr)_minmax(0,4fr)_minmax(0,5fr)]" data-wire-sheet>
      <datalist id="wire-colours">{COLOURS.map((c) => <option key={c} value={c} />)}</datalist>
      <End n={1} spec={spec} set={set} connectors={connectors} marks={marks} />
      <fieldset className="min-w-0 rounded-lg border p-3"><legend className="px-1 text-sm font-semibold">Wire <span className="font-normal text-muted-foreground">{count ? `${count} wires` : "specification"}</span></legend>
        <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
          <Text label="Gauge or strands" mark={marks.gauge} placeholder="7/38 or 11" value={spec.gauge} onChange={(e) => set({ gauge: e.target.value })} />
          <Text label="Wire OD (mm)" mark={marks.od} type="number" min={0} step="any" value={spec.od} onChange={(e) => set({ od: e.target.value })} />
          <Cell label="Wire type" mark={marks.type}><Pick small label="Wire type" value={spec.type} onChange={(type) => set({ type })} options={[["Ribbon", "Ribbon"], ["Single Core", "Single Core"], ["Twisted Pair", "Twisted Pair"]]} /></Cell>
          <Cell label="Branched" mark={marks.branched}><Pick small label="Branched" value={spec.branched} onChange={(branched) => set({ branched })} options={[["false", "No"], ["true", "Yes"]]} /></Cell>
        </div></fieldset>
      <End n={2} spec={spec} set={set} connectors={connectors} marks={marks} />
    </div>
  );
}

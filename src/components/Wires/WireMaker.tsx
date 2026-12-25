import { Fragment, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Plus, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Loading } from "@/components/ui/meter";
import { Field, Option, Panel, Pick } from "@/components/Plans/fields";
import { num, plural } from "@/hooks/usePlans";
import { useWhereUsed } from "@/hooks/useEcns";
import { usePermissions } from "@/hooks/usePermissions";
import { Connector, EMPTY_SPEC, Match, positions, useAddConnector, useCloseMm, useConnectors, useMakeWire, useMatches, useMissing, useReplaceWire, useSetCloseMm, useUseWire, wiresIn, WireSpec } from "@/hooks/useWires";
import { cn } from "@/lib/utils";
import { WireLine } from "./WireText";

const GOOD = "border-success/20 bg-success-wash text-success";
const COLOURS = ["Red", "Black", "Blue", "Yellow", "Violet", "Green", "Orange", "Brown", "White", "Grey", "Pink"];

/** The connector of one end. Who may edit parts can add one to the list. */
function ConnectorPick({ n, spec, set, connectors }: { n: 1 | 2; spec: WireSpec; set: (v: Partial<WireSpec>) => void; connectors: Connector[] }) {
  const k = <T extends string>(f: T) => `${f}${n}` as `${T}${1 | 2}`, id = spec[k("end")], add = useAddConnector(), [adding, setAdding] = useState<{ pins: string; family: string } | null>(null), { canEditMasters } = usePermissions();
  return (<div className="space-y-3">
    <Pick label={`End-${n} connector`} value={id} placeholder="Choose the connector" onChange={(v) => (v === "+" ? setAdding({ pins: "", family: "" }) : set({ [k("end")]: v, ...(connectors.find((x) => x.id === v)?.is_bare ? {} : { [k("tt")]: "" }) }))}
        options={[...connectors.filter((x) => x.is_listed || x.id === id).map((x): Option => [x.id, x.is_bare ? "TT, bare end" : x.name]), ...(canEditMasters ? [["+", "Add a connector"] as Option] : [])]} />
      {adding && <form className="flex items-end gap-2 rounded-md border p-3" onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); add.mutate({ pins: +adding.pins, family: adding.family }, { onSuccess: (x) => { set({ [k("end")]: x }); setAdding(null); } }); }}>
        <Field label="Pins" className="w-20" type="number" min={1} autoFocus value={adding.pins} onChange={(e) => setAdding({ ...adding, pins: e.target.value })} /><Field label="Family" className="flex-1" placeholder="2515" value={adding.family} onChange={(e) => setAdding({ ...adding, family: e.target.value })} />
        <Button size="sm" className="h-10" disabled={!(+adding.pins > 0) || !adding.family.trim() || add.isPending}>Add</Button><Button type="button" size="sm" variant="ghost" className="h-10" onClick={() => setAdding(null)}>Cancel</Button></form>}
  </div>);
}

/** End-1 or End-2 of the sheet: connector, sequence, a colour for each wire, length, and the TT length when the end is bare. */
function End({ n, spec, set, connectors }: { n: 1 | 2; spec: WireSpec; set: (v: Partial<WireSpec>) => void; connectors: Connector[] }) {
  const k = <T extends string>(f: T) => `${f}${n}` as `${T}${1 | 2}`, id = spec[k("end")], seq = spec[k("seq")], colours = spec[k("colours")], c = connectors.find((x) => x.id === id);
  const wires = wiresIn(seq), first = wiresIn(spec.seq1), at = positions(seq);
  const count = c?.pins ?? (n === 2 ? first.length : wiresIn(spec.seq2).length), straight = Array.from({ length: count }, (_, i) => i + 1).join(" ");
  const typeSeq = (v: string) => {
    const now = wiresIn(v);
    // The colour goes with the wire: at End-2 it follows from the same wire at End-1.
    set({ [k("seq")]: v, [k("colours")]: now.map((w, i) => (n === 2 ? spec.colours1[first.indexOf(w)] : undefined) ?? colours[i] ?? "") });
  };
  const colour = (i: number, v: string) => {
    const mine = wires.map((_, j) => (j === i ? v : colours[j] ?? ""));
    set(n === 1 ? { colours1: mine, colours2: wiresIn(spec.seq2).map((w, j) => (first.indexOf(w) === i ? v : spec.colours2[j] ?? "")) } : { colours2: mine });
  };
  const wrong = !!c?.pins && at.length > 0 && at.length !== c.pins;
  return (
    <fieldset className="min-w-0 space-y-3"><legend className="mb-2 text-sm font-semibold">End-{n} <span className="font-normal text-muted-foreground">{n === 1 ? "A side" : "B side"}</span></legend>
      {n === 2 && <ConnectorPick n={2} spec={spec} set={set} connectors={connectors} />}
      {c?.is_bare && <Field label={`End-${n} TT length (mm)`} type="number" min={0} step="any" placeholder="3" value={spec[k("tt")]} onChange={(e) => set({ [k("tt")]: e.target.value })} />}
      <div><Field label={n === 1 ? "Sequence" : "Pin sequence, pins used"} placeholder={straight || "1 2 3"} value={seq} aria-invalid={wrong} onChange={(e) => typeSeq(e.target.value)}
          hint={wrong ? <span className="text-destructive">{c!.name} has {c!.pins} positions. Write x for an empty one.</span> : c?.is_bare ? "Which wires end here, for example 1 2" : "Position by position. x = empty"} />
        {!seq && count > 0 && <button type="button" className="mt-1 text-xs font-medium text-primary underline underline-offset-2" onClick={() => typeSeq(n === 2 && spec.seq1 && positions(spec.seq1).length === count ? spec.seq1 : straight)}>Fill {n === 2 && spec.seq1 && positions(spec.seq1).length === count ? spec.seq1.trim() : straight}</button>}</div>
      {wires.length > 0 && <div className="space-y-1"><Label className="text-xs">Wire colour</Label><div className="grid grid-cols-2 gap-2">{wires.map((w, i) => (
        <label key={i} className="flex items-center gap-2 text-sm"><span className="w-4 shrink-0 text-right tabular-nums text-muted-foreground">{w}</span><Input list="wire-colours" className="h-9" aria-label={`End-${n} colour of wire ${w}`} value={colours[i] ?? ""} onChange={(e) => colour(i, e.target.value)} /></label>))}</div></div>}
      <Field label={`${n === 1 ? "Length" : "Length at End-2"} (mm)`} type="number" min={0} step="any" value={n === 1 ? spec.length : spec.length2 || spec.length} onChange={(e) => set(n === 1 ? { length: e.target.value } : { length2: e.target.value === spec.length ? "" : e.target.value })} hint={n === 2 && !spec.length2 ? "Same as End-1" : undefined} />
    </fieldset>
  );
}

/** What a stored wire has that the wanted one does not. Grey = not known, so somebody has to look. */
const Differences = ({ m }: { m: Match }) => {
  const real = m.differences.filter((d) => d.text && ["different", "doubtful"].includes(d.state)), blind = m.differences.filter((d) => d.text && d.state === "unknown");
  return (
    <div className="mt-1.5 flex flex-wrap gap-1.5">
      {m.identical && <Badge variant="outline" className={GOOD}>Exactly the same</Badge>}
      {real.map((d) => <Badge key={d.field} className={d.field === "length" && m.very_close ? GOOD : undefined} variant={d.field === "length" && m.very_close ? "outline" : ["sequence", "wire_count", "end1", "end2"].includes(d.field) && d.state === "different" ? "destructive" : "warning"}>{d.text}</Badge>)}
      {!m.identical && !real.length && !blind.length && <Badge variant="secondary">Same so far</Badge>}
      {blind.length > 0 && <span className="self-center text-xs text-muted-foreground">{blind.map((d) => d.text).join(", ")}</span>}
    </div>
  );
};

/**
 * R&D, Wires. The details in the order of the sheet, and right below every wire with the same connectors,
 * closest first. The person decides: use the old code, make a new one, or let a new one replace an old one.
 */
export function WireMaker() {
  const [spec, setSpec] = useState<WireSpec>(EMPTY_SPEC), [slow, setSlow] = useState(spec), [wide, setWide] = useState(false), [act, setAct] = useState<{ kind: "use" | "replace"; m: Match } | { kind: "new" } | null>(null);
  const [done, setDone] = useState<{ code: string; id: string; text: string } | null>(null), [all, setAll] = useState(false), first = useRef<HTMLDivElement>(null);
  useEffect(() => { const t = setTimeout(() => setSlow(spec), 200); return () => clearTimeout(t); }, [spec]);
  const { data: connectors = [] } = useConnectors(), { data: found = [], isFetching } = useMatches(slow, wide), { data: need } = useMissing(slow), { data: close = 10 } = useCloseMm(), setClose = useSetCloseMm(), { canEditMasters, canApprove } = usePermissions();
  const set = (v: Partial<WireSpec>) => { setDone(null); setSpec((s) => ({ ...s, ...v })); };
  const picked = !!spec.end1 || !!spec.end2, unsure = (m: Match) => m.differences.some((d) => /^end[12]$/.test(d.field) && d.state === "unknown"), rows = slow.end1 || slow.end2 ? [...found.filter((m) => !unsure(m)), ...found.filter(unsure)] : [], sure = rows.filter((m) => !unsure(m)).length, ready = canEditMasters && !!need && !need.missing.length && slow === spec, shown = all ? rows : rows.slice(0, 12);
  const count = Math.max(wiresIn(spec.seq1).length, wiresIn(spec.seq2).length), near = rows.filter((m) => m.very_close || m.identical).slice(0, 6).map((m) => m.part_code);
  const finish = (code: string, id: string, text: string) => { setAct(null); setSpec(EMPTY_SPEC); setAll(false); setDone({ code, id, text }); first.current?.scrollIntoView({ behavior: "smooth", block: "start" }); };

  return (
    <div className="space-y-4" ref={first}>
      <datalist id="wire-colours">{COLOURS.map((c) => <option key={c} value={c} />)}</datalist>
      {done && <div role="status" data-wire-done className="flex flex-wrap items-center gap-3 rounded-lg border border-success/40 bg-success-wash px-4 py-3 text-sm"><b className="font-mono text-base">{done.code}</b><span className="min-w-0 flex-1">{done.text}</span><Link className="font-medium underline underline-offset-2" to={`/management/parts?open=${done.id}`}>Open the wire</Link></div>}
      <Card><CardContent className="grid items-end gap-x-6 gap-y-3 p-4 lg:grid-cols-3"><ConnectorPick n={1} spec={spec} set={set} connectors={connectors} /><p className="text-sm text-muted-foreground lg:col-span-2 lg:pb-2.5">{spec.end1 ? "The list below follows every detail you fill in under it." : "Start with the End-1 connector, as on the specification sheet. Every wire that has it is listed first."}</p></CardContent></Card>

      {picked && <Panel title={!slow.end1 && !slow.end2 ? "Looking for wires" : `${plural(sure, "wire")} with ${slow.end1 && slow.end2 ? "these connectors" : "this connector"}`} note="Closest first. A wire is found whichever end was written first."
        action={<div className="flex flex-wrap items-center gap-4 text-sm"><span className={cn("hidden sm:block", !isFetching && "sm:invisible")}><Loading /></span>
          <label className={cn("flex items-center gap-2", !(slow.end1 && slow.end2) && "text-muted-foreground")}><Checkbox disabled={!(slow.end1 && slow.end2)} checked={wide} onCheckedChange={(v) => setWide(!!v)} /> Also with one connector the same</label>
          <label className="flex items-center gap-2 whitespace-nowrap">Very close within <Input type="number" min={0} aria-label="Very close within, mm" className="h-8 w-16 px-2 text-right" disabled={!(canApprove || canEditMasters)} key={close} defaultValue={close} onBlur={(e) => { const v = +e.target.value; if (e.target.value !== "" && v !== close) setClose.mutate(v, { onSuccess: () => { toast.success(`Very close is within ${num(v)} mm now, for everybody`); } }); }} /> mm</label></div>}>
        <ul className="h-[19rem] divide-y overflow-y-auto overscroll-contain sm:h-[21rem]" data-matches>
          {shown.map((m, i) => { const open = m.lifecycle === "ACTIVE", ok = m.details.state === "APPROVED"; return (<Fragment key={m.part_id}>
            {i === sure && <li className="bg-surface-2 px-4 py-2 text-sm text-muted-foreground">{plural(rows.length - sure, "wire")} without a known connector. One of them may be the same, so look at the drawing.</li>}
            <li data-match={m.part_code} className={cn("flex flex-wrap items-start gap-x-4 gap-y-2 px-4 py-3", (m.very_close || m.identical) && open && "bg-success-wash/60")}>
              <div className="min-w-0 flex-1 basis-72"><div className="flex flex-wrap items-center gap-2"><Link to={`/management/parts?open=${m.part_id}`} className="font-mono font-medium hover:underline">{m.part_code}</Link><span className="text-sm">{m.name}</span>{!open && <Badge variant="secondary">Replaced, use up the stock</Badge>}{!ok && <Badge variant="warning">Waiting for approval</Badge>}</div>
                <WireLine d={m.details} /><Differences m={m} />
                <p className="mt-1.5 text-xs text-muted-foreground">{m.used_count ? `Used in ${m.used_in}${m.used_count > 6 ? ` and ${m.used_count - 6} more` : ""}` : "Not used anywhere"}, {m.stock ? `${num(m.stock)} in stock` : "no stock"}</p></div>
              {canEditMasters && open && <div className="flex flex-wrap items-center gap-2">
                {m.blocked ? <span className="max-w-[11rem] text-xs text-muted-foreground">Another connector, sequence or number of wires, so it cannot be used here</span> : <Button size="sm" variant="outline" disabled={!ready || !ok} title={ready ? undefined : "Fill in every detail first"} onClick={() => setAct({ kind: "use", m })}>Use this code</Button>}
                <Button size="sm" variant="ghost" disabled={!ready} title={ready ? undefined : "Fill in every detail first"} onClick={() => setAct({ kind: "replace", m })}>Replace it</Button></div>}
            </li></Fragment>); })}
          {!rows.length && !isFetching && slow === spec && <li className="px-4 py-8 text-center text-sm text-muted-foreground">No wire in the ERP has this. A new code is right.</li>}
          {rows.length > shown.length && <li><Button variant="ghost" className="w-full rounded-none" onClick={() => setAll(true)}>Show all {rows.length}</Button></li>}
        </ul>
      </Panel>}

      {picked && <Card><CardContent className="p-4">
        <div className="grid gap-6 lg:grid-cols-3">
          <End n={1} spec={spec} set={set} connectors={connectors} />
          <fieldset className="min-w-0 space-y-3"><legend className="mb-2 text-sm font-semibold">Wire <span className="font-normal text-muted-foreground">specification and branching</span></legend>
            <Field label="Gauge or strands" placeholder="7/38, 14/36 or 11" value={spec.gauge} onChange={(e) => set({ gauge: e.target.value })} />
            <Field label="Wire OD (mm)" type="number" min={0} step="any" value={spec.od} onChange={(e) => set({ od: e.target.value })} />
            <Pick label="Wire type" value={spec.type} onChange={(type) => set({ type })} options={[["Ribbon", "Ribbon"], ["Single Core", "Single Core"], ["Twisted Pair", "Twisted Pair"]]} />
            <Pick label="Branched" value={spec.branched} onChange={(branched) => set({ branched })} options={[["false", "No"], ["true", "Yes"]]} />
            <div className="space-y-1 text-sm"><span className="text-xs font-medium">Number of wires</span><p className="tabular-nums">{count || "Counted from the sequence"}</p></div>
          </fieldset>
          <End n={2} spec={spec} set={set} connectors={connectors} />
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-3 border-t pt-4">
          <p className="min-w-0 flex-1 text-sm">{ready ? <>New name: <span className="font-medium">{need!.new_name}</span></> : !canEditMasters ? <span className="text-muted-foreground">You can look for wires. R&D makes new ones.</span> : need?.missing.length && picked ? <span className="text-muted-foreground">Still needed: {need.missing.join("; ")}</span> : null}
            {sure > 0 && <span className="mt-1 block text-muted-foreground">Closest: <button type="button" data-closest className="font-mono font-medium text-foreground underline underline-offset-2" onClick={() => first.current?.scrollIntoView({ behavior: "smooth", block: "start" })}>{rows[0].part_code}</button> {rows[0].identical ? "is exactly the same" : rows[0].differences.map((d) => d.text).filter(Boolean).join(", ") || "is the same so far"}</span>}</p>
          <Button type="button" variant="ghost" onClick={() => { setSpec(EMPTY_SPEC); setDone(null); }}><RotateCcw className="h-4 w-4" /> Clear</Button>
          <Button type="button" disabled={!ready} onClick={() => setAct({ kind: "new" })}><Plus className="h-4 w-4" /> Make a new code</Button>
        </div>
      </CardContent></Card>}

      {act?.kind === "new" && <NewDialog spec={spec} name={need?.new_name ?? ""} same={rows.filter((m) => m.identical && m.lifecycle === "ACTIVE")} near={near} onClose={() => setAct(null)} onDone={finish} />}
      {act?.kind === "use" && <UseDialog spec={spec} m={act.m} near={near} onClose={() => setAct(null)} onDone={finish} />}
      {act?.kind === "replace" && <ReplaceDialog spec={spec} name={need?.new_name ?? ""} m={act.m} same={rows.some((m) => m.identical && m.lifecycle === "ACTIVE")} near={near} onClose={() => setAct(null)} onDone={finish} />}
    </div>
  );
}

interface Act { spec: WireSpec; near: string[]; onClose: () => void; onDone: (code: string, id: string, text: string) => void }
const Shell = ({ title, about, children, onClose }: { title: string; about: string; children: React.ReactNode; onClose: () => void }) => <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent className="max-h-[94vh] max-w-xl overflow-y-auto"><DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{about}</DialogDescription></DialogHeader>{children}</DialogContent></Dialog>;

function NewDialog({ spec, name, same, near, onClose, onDone }: Act & { name: string; same: Match[] }) {
  const make = useMakeWire(), [reason, setReason] = useState(""), must = same.length > 0, others = near.filter((c) => !same.some((m) => m.part_code === c));
  return (
    <Shell title="Make a new code" about={name} onClose={onClose}><form className="space-y-4" onSubmit={(e) => { e.preventDefault(); make.mutate({ spec, reason, shown: near }, { onSuccess: (d) => onDone(d.part_code, d.id, d.approval_status === "APPROVED" ? "is made." : "is made and waits for Management.") }); }}>
      {must ? <p className="rounded-md bg-warning-wash px-3 py-2 text-sm"><b className="font-medium">{same.map((m) => m.part_code).join(", ")}</b> is exactly the same wire. A second code needs a reason.</p> : others.length > 0 && <p className="text-sm">Very close already: <span className="font-mono">{others.join(", ")}</span>. This is kept with the new code.</p>}
      {must && <Label className="text-xs">Why is a new code needed?<Textarea required minLength={5} rows={2} className="mt-1" value={reason} onChange={(e) => setReason(e.target.value)} /></Label>}
      <DialogFooter className="gap-2"><Button type="button" variant="outline" onClick={onClose}>Back</Button><Button disabled={make.isPending || (must && reason.trim().length < 5)}>{make.isPending ? "Making…" : "Make the new code"}</Button></DialogFooter>
    </form></Shell>
  );
}

/** Everything that uses a wire. With onTick the lines can be unticked. */
function UsedList({ part, off, onTick }: { part: string; off?: string[]; onTick?: (id: string) => void }) {
  const { data = [], isLoading } = useWhereUsed(part), name = { VERSION: "R&D version", PRODUCTION: "BOM", SET: "Wire set" } as Record<string, string>;
  if (isLoading) return <Loading />;
  if (!data.length) return <p className="text-sm text-muted-foreground">Nothing uses it today.</p>;
  return <ul className="max-h-64 divide-y overflow-y-auto rounded-md border text-sm" data-used>{data.map((u) => { const text = <span className="min-w-0 flex-1"><span className="font-mono font-medium">{u.part_code}</span> {u.name}<span className="block text-xs text-muted-foreground">{name[u.kind]}, {/^[\d.]+$/.test(u.usage) ? `${u.usage} in one` : u.usage}{u.busy_in ? `. Already being changed in ${u.busy_in}` : ""}</span></span>; return (
    <li key={u.kind + u.item_id}>{onTick ? <label className="flex cursor-pointer items-start gap-3 px-3 py-2"><Checkbox className="mt-0.5" disabled={!!u.busy_in} checked={!u.busy_in && !off!.includes(u.item_id)} onCheckedChange={() => onTick(u.item_id)} aria-label={`Change ${u.part_code}`} />{text}</label> : <span className="flex px-3 py-2">{text}</span>}</li>); })}</ul>;
}

function UseDialog({ spec, m, near, onClose, onDone }: Act & { m: Match }) {
  const use = useUseWire(), [checked, setChecked] = useState(false), longer = m.details.length == null || +spec.length > Number(m.details.length), shorter = !longer && +spec.length < Number(m.details.length);
  return (
    <Shell title={`Use ${m.part_code}`} about={m.name} onClose={onClose}><form className="space-y-4" onSubmit={(e) => { e.preventDefault(); use.mutate({ part: m.part_id, spec, checked, shown: near }, { onSuccess: (d) => onDone(d.part_code, d.id, d.ecn_no ? `is used. Its new length of ${num(+spec.length)} mm waits for Management as ${d.ecn_no}.` : "is used. No new code was made.") }); }}>
      <Differences m={m} />
      {longer ? <div className="space-y-2"><p className="rounded-md bg-warning-wash px-3 py-2 text-sm"><b className="font-medium">{m.part_code} becomes {num(+spec.length)} mm{m.details.length != null ? `, it is ${num(m.details.length)} mm today` : ""}.</b> The higher length stays, for everything below. Management approves it first.</p><UsedList part={m.part_id} /></div>
        : <p className="text-sm">{shorter ? `It stays ${num(m.details.length)} mm, the longer one. ` : ""}Nothing changes and no new code is made.</p>}
      {m.needs_check && <label className="flex cursor-pointer items-start gap-3 rounded-md border p-3 text-sm"><Checkbox className="mt-0.5" checked={checked} onCheckedChange={(v) => setChecked(!!v)} /><span>I checked the wire or its drawing: the connectors, the sequence and the number of wires are the same.<span className="block text-xs text-muted-foreground">They are saved for {m.part_code}, so nobody has to check again.</span></span></label>}
      <DialogFooter className="gap-2"><Button type="button" variant="outline" onClick={onClose}>Back</Button><Button disabled={use.isPending || (m.needs_check && !checked)}>{use.isPending ? "Saving…" : longer ? "Use it and send the new length" : "Use this code"}</Button></DialogFooter>
    </form></Shell>
  );
}

function ReplaceDialog({ spec, name, m, same, near, onClose, onDone }: Act & { name: string; m: Match; same: boolean }) {
  const save = useReplaceWire(), { data: used = [], isLoading } = useWhereUsed(m.part_id), [off, setOff] = useState<string[]>([]), [reason, setReason] = useState("");
  const on = used.filter((u) => !u.busy_in && !off.includes(u.item_id)), left = used.length - on.length, of = (k: string) => on.filter((u) => u.kind === k).map((u) => u.item_id);
  return (
    <Shell title={`Close ${m.part_code} and move to a new code`} about={name} onClose={onClose}><form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate({ old: m.part_id, spec, reason, items: of("VERSION"), production: of("PRODUCTION"), sets: of("SET"), shown: near }, { onSuccess: (d) => onDone(d.part_code, d.id, `is ready to replace ${m.part_code}. ${d.ecn_no} waits for Management; nothing changes before that.`) }); }}>
      <Differences m={m} />
      <div className="space-y-2"><p className="text-sm font-medium">Changes to the new code after approval</p><UsedList part={m.part_id} off={off} onTick={(id) => setOff(off.includes(id) ? off.filter((x) => x !== id) : [...off, id])} />
        {left > 0 && <p className="text-sm text-warning">{plural(left, "place")} will still use {m.part_code}, so it stays open until {left === 1 ? "that is" : "those are"} changed too.</p>}</div>
      <p className="text-sm text-muted-foreground">{m.stock ? `${num(m.stock)} pieces of ${m.part_code} are in stock. They stay visible and can be used up. ` : ""}{m.part_code} cannot be ordered again once it is closed.</p>
      <Label className="text-xs">Why{same ? ", there is already a wire exactly like the new one" : ""}<Textarea required minLength={5} rows={2} className="mt-1" value={reason} onChange={(e) => setReason(e.target.value)} /></Label>
      <DialogFooter className="gap-2"><Button type="button" variant="outline" onClick={onClose}>Back</Button><Button disabled={save.isPending || isLoading || reason.trim().length < 5 || (used.length > 0 && !on.length)}>{save.isPending ? "Sending…" : "Send to Management"}</Button></DialogFooter>
    </form></Shell>
  );
}

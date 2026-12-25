import { Fragment, ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Loading } from "@/components/ui/meter";
import { RecordNav } from "@/components/shell/RecordNav";
import { num, plural } from "@/hooks/usePlans";
import { usePermissions } from "@/hooks/usePermissions";
import { useSafeClose } from "@/hooks/useSafeClose";
import { EMPTY_SPEC, hasDetail, Match, specOf, useCloseMm, useMatches, useMissing, useSaveDetails, useSetCloseMm, WireDetails, WireRow, WireSpec } from "@/hooks/useWires";
import { cn } from "@/lib/utils";
import { Differences, NewDialog, ReplaceDialog, UseDialog } from "./WireDecide";
import { Marks, WireFields } from "./WireFields";
import { WireLine } from "./WireText";

export interface Outcome { id: string; code: string; text: string }
const SHELL = "flex h-[calc(100dvh-1.5rem)] max-w-7xl flex-col gap-3 overflow-hidden p-0 sm:p-0";

/** What the form compares with, a moment after the last key. */
function useSearch(spec: WireSpec) {
  const [slow, setSlow] = useState(spec), [wide, setWide] = useState(false);
  useEffect(() => { const t = setTimeout(() => setSlow(spec), 200); return () => clearTimeout(t); }, [spec]);
  const { data = [], isFetching } = useMatches(slow, wide), { data: need } = useMissing(slow), unsure = (m: Match) => m.differences.some((d) => /^end[12]$/.test(d.field) && d.state === "unknown");
  const any = hasDetail(spec), found = any && hasDetail(slow) ? data : [];
  return { any, wide, setWide, busy: isFetching || slow !== spec, need, settled: slow === spec, rows: [...found.filter((m) => !unsure(m)), ...found.filter(unsure)], sure: found.filter((m) => !unsure(m)).length };
}
type Search = ReturnType<typeof useSearch>;

/** Under the sheet: every wire that is like it, closest first, new with every key. */
function Similar({ s, both, not, action }: { s: Search; both: boolean; not?: string; action: (m: Match) => ReactNode }) {
  const [all, setAll] = useState(false), { data: close = 10 } = useCloseMm(), setClose = useSetCloseMm(), { canEditMasters, canApprove } = usePermissions();
  const rows = s.rows.filter((m) => m.part_id !== not), sure = s.sure - (s.rows.length - rows.length ? 1 : 0), shown = all ? rows : rows.slice(0, 15);
  return (
    <section className="flex min-h-[15rem] flex-1 flex-col rounded-lg border bg-surface-2/40 lg:min-h-0" data-similar>
      <header className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b px-4 py-2 text-sm"><h3 className="min-w-0 flex-1 font-semibold">{!s.any ? "Similar wires" : !rows.length && s.busy ? "Looking for similar wires" : `${plural(Math.max(sure, 0), "similar wire")}`}</h3>
        <span className={cn(!s.busy && "invisible")}><Loading /></span>
        {both && <label className="flex items-center gap-2"><Checkbox checked={s.wide} onCheckedChange={(v) => s.setWide(!!v)} /> Also with one connector the same</label>}
        <label className="flex items-center gap-2 whitespace-nowrap">Very close within <Input type="number" min={0} aria-label="Very close within, mm" className="h-7 w-14 px-2 text-right" disabled={!(canApprove || canEditMasters)} key={close} defaultValue={close} onBlur={(e) => { const v = +e.target.value; if (e.target.value !== "" && v !== close) setClose.mutate(v, { onSuccess: () => { toast.success(`Very close is within ${num(v)} mm now, for everybody`); } }); }} /> mm</label></header>
      <ul className="min-h-0 flex-1 divide-y overflow-y-auto overscroll-contain" data-matches>
        {!s.any && <li className="px-4 py-8 text-center text-sm text-muted-foreground">Fill in any field above, in any order. Wires that are like it come up here.</li>}
        {shown.map((m, i) => { const open = m.lifecycle === "ACTIVE"; return (<Fragment key={m.part_id}>
          {i === sure && <li className="px-4 py-2 text-sm text-muted-foreground">{plural(rows.length - sure, "wire")} without a known connector. One of them may be the same, so look at the drawing.</li>}
          <li data-match={m.part_code} className={cn("flex flex-wrap items-start gap-x-4 gap-y-2 bg-card px-4 py-2.5", (m.very_close || m.identical) && open && "bg-success-wash/60")}>
            <div className="min-w-0 flex-1 basis-72"><div className="flex flex-wrap items-center gap-2"><span className="font-mono font-medium">{m.part_code}</span><span className="text-sm">{m.name}</span>{!open && <Badge variant="secondary">Replaced, use up the stock</Badge>}{m.details.state !== "APPROVED" && <Badge variant="warning">Waiting for approval</Badge>}</div>
              <WireLine d={m.details} /><Differences m={m} />
              <p className="mt-1 text-xs text-muted-foreground">{m.used_count ? `Used in ${m.used_in}${m.used_count > 6 ? ` and ${m.used_count - 6} more` : ""}` : "Not used anywhere"}, {m.stock ? `${num(m.stock)} in stock` : "no stock"}</p></div>
            <div className="flex flex-wrap items-center gap-2">{action(m)}</div></li></Fragment>); })}
        {s.any && !rows.length && !s.busy && <li className="px-4 py-8 text-center text-sm text-muted-foreground">No other wire is like this.</li>}
        {rows.length > shown.length && <li><Button variant="ghost" className="w-full rounded-none" onClick={() => setAll(true)}>Show all {rows.length}</Button></li>}
      </ul>
    </section>
  );
}
const Closest = ({ s, not, onGo }: { s: Search; not?: string; onGo: () => void }) => { const m = s.rows.slice(0, s.sure).find((x) => x.part_id !== not); return m ? <span className="block text-muted-foreground lg:hidden">Closest: <button type="button" data-closest className="font-mono font-medium text-foreground underline underline-offset-2" onClick={onGo}>{m.part_code}</button> {m.identical ? "is exactly the same" : m.differences.map((d) => d.text).filter(Boolean).join(", ") || "is the same so far"}</span> : null; };

/** The frame of both windows: title, sheet, similar wires, and the buttons that stay in sight. */
function Frame({ title, about, children, similar, foot }: { title: ReactNode; about: ReactNode; children: ReactNode; similar: ReactNode; foot: ReactNode }) {
  return (<>
    <DialogHeader className="px-4 pr-12 pt-4 sm:px-6"><DialogTitle>{title}</DialogTitle><DialogDescription asChild><div>{about}</div></DialogDescription></DialogHeader>
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-4 sm:px-6"><div className="shrink-0">{children}</div>{similar}</div>
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t bg-card px-4 py-3 sm:px-6">{foot}</div>
  </>);
}

/** New wire: the empty sheet, or one line of an uploaded sheet. */
export function NewWire({ start, title = "New wire", note, onClose, onDone }: { start?: WireSpec; title?: string; note?: ReactNode; onClose: () => void; onDone: (o: Outcome) => void }) {
  const begin = useMemo(() => start ?? { ...EMPTY_SPEC, branched: "false" }, [start]), [spec, setSpec] = useState(begin), s = useSearch(spec), close = useSafeClose(spec !== begin, onClose), list = useRef<HTMLDivElement>(null);
  const [act, setAct] = useState<{ kind: "use" | "replace"; m: Match } | { kind: "new" } | null>(null), { canEditMasters } = usePermissions();
  const ready = canEditMasters && s.settled && !!s.need && !s.need.missing.length, near = s.rows.filter((m) => m.very_close || m.identical).slice(0, 6).map((m) => m.part_code), hint = ready ? undefined : "Fill in every detail first", twin = s.need && !s.need.missing.length ? s.rows.find((m) => m.identical) : undefined;
  const finish = (code: string, id: string, text: string) => { setAct(null); onDone({ code, id, text }); };
  return (
    <Dialog open onOpenChange={(o) => !o && close()}><DialogContent className={SHELL} onOpenAutoFocus={start ? (e) => e.preventDefault() : undefined}>
      <Frame title={title} about={note ?? "Fill in the specification sheet. Wires you already have come up below as you type."}
        similar={<div ref={list} className="flex min-h-0 flex-1 flex-col max-lg:min-h-fit"><Similar s={s} both={!!spec.end1 && !!spec.end2} action={(m) => canEditMasters && m.lifecycle === "ACTIVE" && <>
          {m.blocked ? <span className="max-w-[11rem] text-xs text-muted-foreground">Another connector, sequence or number of wires, so it cannot be used here</span> : <Button size="sm" variant="outline" disabled={!ready || m.details.state !== "APPROVED"} title={hint} onClick={() => setAct({ kind: "use", m })}>Use this code</Button>}
          <Button size="sm" variant="ghost" disabled={!ready} title={hint} onClick={() => setAct({ kind: "replace", m })}>Replace it</Button></>} /></div>}
        foot={<><p className="min-w-0 flex-1 basis-60 text-sm">{ready ? <>New name: <span className="font-medium">{s.need!.new_name}</span></> : !canEditMasters ? <span className="text-muted-foreground">You can look for wires. R&D makes new ones.</span> : s.any && s.need?.missing.length ? <span className="text-muted-foreground">Still needed: {s.need.missing.join("; ")}</span> : null}<Closest s={s} onGo={() => list.current?.scrollIntoView({ behavior: "smooth", block: "start" })} /></p>
          <Button type="button" variant="outline" onClick={close}>Cancel</Button><Button type="button" disabled={!ready} onClick={() => setAct({ kind: "new" })}>Make a new code</Button></>}>
        {twin && <div role="alert" data-wire-twin className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-warning/40 bg-warning-wash px-4 py-2.5 text-sm"><span className="min-w-0 flex-1"><b className="font-medium">You have this wire already: <span className="font-mono">{twin.part_code}</span></b> {twin.name}</span>{twin.lifecycle === "ACTIVE" && canEditMasters && <Button size="sm" disabled={!ready || twin.details.state !== "APPROVED"} onClick={() => setAct({ kind: "use", m: twin })}>Use {twin.part_code}</Button>}</div>}
        <WireFields spec={spec} set={(v) => setSpec((x) => ({ ...x, ...v }))} />
      </Frame>
      {act?.kind === "new" && <NewDialog spec={spec} name={s.need?.new_name ?? ""} same={s.rows.filter((m) => m.identical && m.lifecycle === "ACTIVE")} near={near} onClose={() => setAct(null)} onDone={finish} />}
      {act?.kind === "use" && <UseDialog spec={spec} m={act.m} near={near} onClose={() => setAct(null)} onDone={finish} />}
      {act?.kind === "replace" && <ReplaceDialog spec={spec} name={s.need?.new_name ?? ""} m={act.m} same={s.rows.some((m) => m.identical && m.lifecycle === "ACTIVE")} near={near} onClose={() => setAct(null)} onDone={finish} />}
    </DialogContent></Dialog>
  );
}

const KEYS = { end1: "end1", seq1: "end1", end2: "end2", seq2: "end2", length: "length", gauge: "gauge", branched: "branched" } as Record<keyof WireSpec, string>;
const same = (a: unknown, b: unknown) => String(a ?? "").replace(/\s+/g, " ").trim().toLowerCase() === String(b ?? "").replace(/\s+/g, " ").trim().toLowerCase();

/** Edit a wire that has a code: complete it, or correct it. The code and its name stay. */
export function EditWire({ row, ids, onGo, fill, onClose, onDone }: { row: WireRow; ids: string[]; onGo: (id: string) => void; /** From an uploaded sheet: written over what is stored, for the person to compare. */ fill?: Partial<WireSpec>; onClose: () => void; onDone?: (o: Outcome) => void }) {
  const [typed, setTyped] = useState(false), close = useSafeClose(typed, onClose), id = row.details.part_id;
  return <Dialog open onOpenChange={(o) => !o && close()}><DialogContent className={SHELL} onOpenAutoFocus={(e) => e.preventDefault()} nav={ids.length > 1 ? <div className="px-4 pt-3 sm:px-6"><RecordNav ids={ids} current={id} onGo={(x) => { setTyped(false); onGo(x); }} noun="wire" unsaved={typed} /></div> : undefined}>
    <EditBody key={id} row={row} fill={fill} next={ids[ids.indexOf(id) + 1]} onGo={onGo} onTyped={setTyped} onClose={close} onSaved={(o) => { setTyped(false); if (onDone) onDone(o); else onClose(); }} /></DialogContent></Dialog>;
}
function EditBody({ row, fill, next, onGo, onTyped, onClose, onSaved }: { row: WireRow; fill?: Partial<WireSpec>; next?: string; onGo: (id: string) => void; onTyped: (v: boolean) => void; onClose: () => void; onSaved: (o: Outcome) => void }) {
  const d: WireDetails = row.details, stored = useMemo(() => specOf(d), [d]), shorter = !!fill?.length && !!stored.length && +fill.length < +stored.length, [spec, setSpec] = useState<WireSpec>(() => ({ ...stored, ...Object.fromEntries(Object.entries(fill ?? {}).filter(([k, v]) => !(shorter && /^length/.test(k)) && (Array.isArray(v) ? v.length : v))) })), [checked, setChecked] = useState(false), [reason, setReason] = useState("");
  const s = useSearch(spec), save = useSaveDetails(), { canEditMasters, canApprove } = usePermissions(), list = useRef<HTMLDivElement>(null), old = (k: keyof WireSpec) => d.unverified.includes(KEYS[k]);
  const had = (k: keyof WireSpec) => (Array.isArray(stored[k]) ? (stored[k] as string[]).length > 0 : !!stored[k]), differs = (k: keyof WireSpec) => !same(spec[k], stored[k]), keys = Object.keys(stored) as (keyof WireSpec)[];
  // What is known, and any length, is a correction: Management or Admin, with a reason. The database checks it again.
  const wrong = keys.filter((k) => had(k) && differs(k) && (Array.isArray(spec[k]) ? (spec[k] as string[]).length : spec[k]) && (k === "length" || !old(k)) && !(k === "length2")), fresh = keys.some((k) => differs(k));
  const marks: Marks = Object.fromEntries(keys.filter((k) => had(k) && (fill && differs(k) || old(k) && !differs(k))).map((k) => [k, fill && differs(k) && !/^end|^colours/.test(k) ? `ERP says ${stored[k]}` : fill && differs(k) ? "other than in the ERP" : "not checked"]));
  if (shorter) marks.length = `sheet says ${fill!.length}, the longer one stays`;
  const set = (v: Partial<WireSpec>) => { onTyped(true); setSpec((x) => ({ ...x, ...v })); }, names = { end1: "End-1 connector", seq1: "End-1 sequence", colours1: "End-1 colours", tt1: "End-1 TT length", end2: "End-2 connector", seq2: "End-2 sequence", colours2: "End-2 colours", tt2: "End-2 TT length", length: "Length", length2: "End-2 length", gauge: "Gauge", od: "Wire OD", type: "Wire type", branched: "Branched" } as Record<keyof WireSpec, string>;
  const go = (then?: string) => save.mutate({ part: d.part_id, spec, checked, reason }, { onSuccess: (x) => { toast.success(`${x.part_code} is saved${x.details.missing.length ? `. Still missing: ${x.details.missing.join("; ")}` : ""}`); onTyped(false); if (then) onGo(then); else onSaved({ id: d.part_id, code: x.part_code, text: "has the details of the sheet." }); } });
  const twin = s.need && !s.need.missing.length ? s.rows.find((m) => m.identical && m.part_id !== d.part_id) : undefined;
  const can = canEditMasters && (fresh || checked) && (!wrong.length || (canApprove && reason.trim().length >= 5)) && !save.isPending;
  return (
    <Frame title={<><span className="font-mono">{d.code}</span> {d.name}</>}
      about={<><span className="block">{row.old_text ? `Old text: ${row.old_text}. ` : ""}{row.used_count ? `Used in ${plural(row.used_count, "place")}.` : "Not used anywhere."}</span>{row.issues.map((i) => <span key={i.field} className="block text-warning">{i.field}: {i.name ? `the name says ${i.name}, the text says ${i.text}` : `the text says "${i.text}"`}</span>)}</>}
      similar={<div ref={list} className="flex min-h-0 flex-1 flex-col max-lg:min-h-fit"><Similar s={s} not={d.part_id} both={!!spec.end1 && !!spec.end2} action={() => null} /></div>}
      foot={<><div className="min-w-0 flex-1 basis-72 space-y-1.5 text-sm">
        {wrong.length > 0 && <div className="space-y-1.5" data-correct><p>{canApprove ? <><b className="font-medium">{wrong.map((k) => names[k]).join(", ")}</b> {wrong.length === 1 ? "is" : "are"} in the ERP already. This corrects a wrong entry. If the wire itself changes, use New wire and choose this code.</> : <span className="text-warning">{wrong.map((k) => names[k]).join(", ")}: in the ERP already. Management or Admin corrects it.</span>}</p>
          {canApprove && <Input className="h-9 max-w-lg" aria-label="Why is it corrected" placeholder="Why is it corrected?" value={reason} onChange={(e) => setReason(e.target.value)} />}</div>}
        {canEditMasters && (d.unverified.length > 0 || fill) && <label className="flex cursor-pointer items-start gap-2.5"><Checkbox className="mt-0.5" checked={checked} onCheckedChange={(v) => { setChecked(!!v); onTyped(true); }} /><span>Everything here is compared with the wire or its drawing</span></label>}
        {s.need && s.need.missing.length > 0 && <p className="text-muted-foreground">Still missing: {s.need.missing.join("; ")}</p>}
        <Closest s={s} not={d.part_id} onGo={() => list.current?.scrollIntoView({ behavior: "smooth", block: "start" })} /></div>
        <Button type="button" variant="outline" onClick={onClose}>Close</Button>{next && !fill && <Button type="button" variant="outline" disabled={!can} onClick={() => go(next)}>Save and next</Button>}{canEditMasters && <Button type="button" disabled={!can} onClick={() => go()}>{save.isPending ? "Saving…" : "Save"}</Button>}</>}>
      {twin && <p role="alert" data-wire-twin className="mb-3 rounded-lg border border-warning/40 bg-warning-wash px-4 py-2.5 text-sm"><b className="font-medium"><span className="font-mono">{twin.part_code}</span> is exactly the same wire.</b> Two codes for one wire: replace one of them.</p>}
      <fieldset disabled={!canEditMasters} className="contents"><WireFields spec={spec} set={set} marks={marks} /></fieldset>
    </Frame>
  );
}

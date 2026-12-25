import { PasteHint } from "@/components/ui/paste-hint";
import { tellPasted, usePasted } from "@/hooks/usePasted";
import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CloseNote } from "@/components/ui/close-note";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Loading } from "@/components/ui/meter";
import { Segmented } from "@/components/ui/segmented";
import { RecordNav } from "@/components/shell/RecordNav";
import { Option, Panel, SearchPick } from "@/components/Plans/fields";
import { num, plural } from "@/hooks/usePlans";
import { usePermissions } from "@/hooks/usePermissions";
import { useSafeClose } from "@/hooks/useSafeClose";
import { useSaveSet, useUnmarkSet, useWireList, useWireSets, WireSet } from "@/hooks/useWires";
import { find, textOf } from "@/lib/find";
import { NoticeBar, WireLine } from "./WireText";

/** C codes that are wire sets, and what is inside each. */
export function WireSets() {
  const { data = [], isLoading } = useWireSets(), [show, setShow] = useState<"set" | "all">("set"), [q, setQ] = useState(""), [open, setOpen] = useState<string | null>(null);
  const { rows, close } = find(data.filter((s) => show === "all" || s.is_set || s.looks_like), q, (s) => textOf(s.part_code, s.name)), one = data.find((s) => s.id === open);
  return (
    <Panel title="Wire sets" note="The order is placed for the C code. The vendor sees every wire inside it." action={<div className="flex flex-wrap items-center gap-2"><Segmented label="C codes to show" value={show} onChange={setShow} options={[["set", "Wire sets"], ["all", "Every C code"]]} /><Input aria-label="Search wire sets" placeholder="Code or name" className="h-9 w-44" value={q} onChange={(e) => setQ(e.target.value)} /></div>}>
      <CloseNote show={close} q={q} />
      {isLoading ? <Loading className="justify-center py-10" /> : <ul className="divide-y">{rows.map((s) => (
        <li key={s.id}><button type="button" data-set={s.part_code} className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm hover:bg-muted/50" onClick={() => setOpen(s.id)}>
          <span className="min-w-0 flex-1"><span className="font-mono font-medium">{s.part_code}</span> {s.name}{s.open_pos > 0 && <span className="block text-xs text-muted-foreground">On {plural(s.open_pos, "open PO")}</span>}</span>
          {s.lines.length ? <span className="text-muted-foreground">{plural(s.lines.length, "wire")}</span> : s.is_set || s.looks_like ? <Badge variant={s.open_pos ? "warning" : "outline"}>No contents</Badge> : <span className="text-xs text-muted-foreground">Not a wire set</span>}</button></li>))}
        {!rows.length && <li className="py-10 text-center text-sm text-muted-foreground">Nothing matches.</li>}</ul>}
      {one && <SetWindow set={one} ids={rows.map((s) => s.id)} onGo={setOpen} onClose={() => setOpen(null)} />}
    </Panel>
  );
}

export function SetWindow({ set, ids, onGo, onClose }: { set: WireSet; ids: string[]; onGo: (id: string) => void; onClose: () => void }) {
  const [typed, setTyped] = useState(false), close = useSafeClose(typed, onClose);
  return <Dialog open onOpenChange={(o) => !o && close()}><DialogContent nav={<RecordNav ids={ids} current={set.id} onGo={onGo} noun="wire set" unsaved={typed} />} className="max-h-[94vh] max-w-3xl overflow-y-auto"><SetBody key={set.id} set={set} onTyped={setTyped} onClose={onClose} /></DialogContent></Dialog>;
}

type Row = { usage: string; wire: string; quantity: string };
function SetBody({ set, onTyped, onClose }: { set: WireSet; onTyped: (v: boolean) => void; onClose: () => void }) {
  const { canEditMasters } = usePermissions(), { data: wires = [] } = useWireList(), save = useSaveSet(), unmark = useUnmarkSet();
  const [rows, setRows] = useState<Row[]>(set.lines.map((l) => ({ usage: l.usage ?? "", wire: l.wire, quantity: String(l.quantity) }))), of = (id: string) => wires.find((w) => w.details.part_id === id)?.details;
  const change = (next: Row[]) => { onTyped(true); setRows(next); }, line = (i: number, v: Partial<Row>) => change(rows.map((r, j) => (j === i ? { ...r, ...v } : r)));
  usePasted((list) => {
    const byCode = new Map(wires.filter((w) => w.lifecycle === "ACTIVE" && w.details.state === "APPROVED").map((w) => [w.details.code.toUpperCase(), w.details.part_id])), good = list.filter((r) => byCode.has(r.code));
    if (good.length) change([...rows.filter((r) => r.wire || r.usage), ...good.map((r): Row => ({ usage: r.usage || r.name, wire: byCode.get(r.code)!, quantity: String(r.quantity || 1) }))]); tellPasted(good.length, list.filter((r) => !byCode.has(r.code)).map((r) => r.code || r.name), "wire");
  }, canEditMasters);
  const move = (i: number, by: number) => { const next = [...rows]; [next[i], next[i + by]] = [next[i + by], next[i]]; change(next); };
  const options = wires.filter((w) => w.lifecycle === "ACTIVE" && w.details.state === "APPROVED" || rows.some((r) => r.wire === w.details.part_id)).map((w): Option => [w.details.part_id, `${w.details.code} ${w.details.name}`]);
  const ok = rows.every((r) => r.wire && +r.quantity > 0), store = () => save.mutate({ id: set.id, lines: rows.map((r) => ({ ...r, quantity: +r.quantity })) }, { onSuccess: () => { onTyped(false); toast.success(`${set.part_code} has ${plural(rows.length, "wire")}`); onClose(); } });
  return (<>
    <DialogHeader><DialogTitle><span className="font-mono">{set.part_code}</span> {set.name}</DialogTitle><DialogDescription>{rows.length ? `${plural(rows.length, "line")}, ${num(rows.reduce((n, r) => n + (+r.quantity || 0), 0))} wires in one set. They are printed on every new PO for this set.` : "Add each wire that is inside, with the name of its use."}</DialogDescription></DialogHeader>
    <NoticeBar parts={[set.id]} />
    {set.open_pos > 0 && <p className="text-sm text-muted-foreground">On {plural(set.open_pos, "open PO")}. An approved PO keeps the details it was approved with.</p>}
    <ol className="space-y-3">{rows.map((r, i) => { const d = of(r.wire); return (
      <li key={i} data-set-line={i + 1} className="rounded-md border p-3"><div className="grid grid-cols-[1.25rem_minmax(0,1fr)_5rem_auto] items-center gap-2 sm:grid-cols-[1.25rem_11rem_minmax(0,1fr)_5rem_auto]">
        <span className="text-sm tabular-nums text-muted-foreground">{i + 1}</span>
        <Input aria-label={`Usage of line ${i + 1}`} placeholder="Used as, for example Mic wire" className="col-span-3 h-9 sm:col-span-1" disabled={!canEditMasters} value={r.usage} onChange={(e) => line(i, { usage: e.target.value })} />
        <span className="col-start-2 min-w-0 sm:col-start-auto"><SearchPick small label={`Wire of line ${i + 1}`} value={r.wire} disabled={!canEditMasters} placeholder="Choose the wire" options={options} onChange={(wire) => line(i, { wire })} /></span>
        <Input type="number" min={0} step="any" aria-label={`Quantity per set of line ${i + 1}`} className="h-9 text-right" disabled={!canEditMasters} value={r.quantity} onChange={(e) => line(i, { quantity: e.target.value })} />
        {canEditMasters && <span className="flex"><Button type="button" size="icon" variant="ghost" className="h-9 w-8" disabled={!i} aria-label="Up" onClick={() => move(i, -1)}><ArrowUp className="h-4 w-4" /></Button><Button type="button" size="icon" variant="ghost" className="h-9 w-8" disabled={i === rows.length - 1} aria-label="Down" onClick={() => move(i, 1)}><ArrowDown className="h-4 w-4" /></Button><Button type="button" size="icon" variant="ghost" className="h-9 w-8" aria-label={`Take out line ${i + 1}`} onClick={() => change(rows.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button></span>}</div>
        {d && <div className="mt-2 pl-7"><WireLine d={d} />{(d.missing.length > 0 || d.unverified.length > 0) && <span className="block text-xs text-warning">{d.missing.length ? `Missing: ${d.missing.join("; ")}` : "Copied from old text, not checked yet"}</span>}</div>}</li>); })}</ol>
    {canEditMasters && <PasteHint of="usage, Y code and quantity" />}
    {canEditMasters && <DialogFooter sticky className="gap-2"><Button type="button" variant="outline" className="mr-auto" onClick={() => change([...rows, { usage: "", wire: "", quantity: "1" }])}><Plus className="h-4 w-4" /> Add a wire</Button>
      {set.is_set && !set.lines.length && <Button type="button" variant="ghost" disabled={unmark.isPending} onClick={() => unmark.mutate(set.id, { onSuccess: onClose })}>Not a wire set</Button>}
      <Button type="button" disabled={!ok || save.isPending} onClick={store}>{save.isPending ? "Saving…" : rows.length ? "Save the contents" : "Mark as a wire set"}</Button></DialogFooter>}
  </>);
}

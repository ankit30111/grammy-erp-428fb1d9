import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Loading } from "@/components/ui/meter";
import { num, plural } from "@/hooks/usePlans";
import { useWhereUsed } from "@/hooks/useEcns";
import { Match, useMakeWire, useReplaceWire, useUseWire, WireSpec } from "@/hooks/useWires";

const GOOD = "border-success/20 bg-success-wash text-success";

/** What a stored wire has that the wanted one does not. Grey = not known, so somebody has to look. */
export const Differences = ({ m }: { m: Match }) => {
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

interface Act { spec: WireSpec; near: string[]; onClose: () => void; onDone: (code: string, id: string, text: string) => void }
const Shell = ({ title, about, children, onClose }: { title: string; about: string; children: React.ReactNode; onClose: () => void }) => <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent className="max-h-[94vh] max-w-xl overflow-y-auto"><DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{about}</DialogDescription></DialogHeader>{children}</DialogContent></Dialog>;

export function NewDialog({ spec, name, same, near, onClose, onDone }: Act & { name: string; same: Match[] }) {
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

export function UseDialog({ spec, m, near, onClose, onDone }: Act & { m: Match }) {
  const use = useUseWire(), [checked, setChecked] = useState(false), longer = m.details.length == null || +spec.length > Number(m.details.length), shorter = !longer && +spec.length < Number(m.details.length), blank = m.differences.some((d) => d.state === "unknown"), ask = m.needs_check || blank;
  return (
    <Shell title={`Use ${m.part_code}`} about={m.name} onClose={onClose}><form className="space-y-4" onSubmit={(e) => { e.preventDefault(); use.mutate({ part: m.part_id, spec, checked, shown: near }, { onSuccess: (d) => onDone(d.part_code, d.id, d.ecn_no ? `is used. Its new length of ${num(+spec.length)} mm waits for Management as ${d.ecn_no}.` : "is used. No new code was made.") }); }}>
      <Differences m={m} />
      {longer ? <div className="space-y-2"><p className="rounded-md bg-warning-wash px-3 py-2 text-sm"><b className="font-medium">{m.part_code} becomes {num(+spec.length)} mm{m.details.length != null ? `, it is ${num(m.details.length)} mm today` : ""}.</b> The higher length stays, for everything below. Management approves it first.</p><UsedList part={m.part_id} /></div>
        : <p className="text-sm">{shorter ? `It stays ${num(m.details.length)} mm, the longer one. ` : ""}Nothing changes and no new code is made.</p>}
      {ask && <label className="flex cursor-pointer items-start gap-3 rounded-md border p-3 text-sm"><Checkbox className="mt-0.5" checked={checked} onCheckedChange={(v) => setChecked(!!v)} /><span>I checked the wire or its drawing: the connectors, the sequence and the number of wires are the same.<span className="block text-xs text-muted-foreground">{blank ? `What the ERP did not know about ${m.part_code} is filled in from this sheet.` : `Saved for ${m.part_code}, so nobody has to check again.`}</span></span></label>}
      <DialogFooter className="gap-2"><Button type="button" variant="outline" onClick={onClose}>Back</Button><Button disabled={use.isPending || (m.needs_check && !checked)}>{use.isPending ? "Saving…" : longer ? "Use it and send the new length" : "Use this code"}</Button></DialogFooter>
    </form></Shell>
  );
}

export function ReplaceDialog({ spec, name, m, same, near, onClose, onDone }: Act & { name: string; m: Match; same: boolean }) {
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

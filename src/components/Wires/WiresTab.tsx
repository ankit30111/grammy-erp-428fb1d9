import { useHanded } from "@/lib/intake/hand";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Pencil, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CloseNote } from "@/components/ui/close-note";
import { Input } from "@/components/ui/input";
import { Loading } from "@/components/ui/meter";
import { Segmented } from "@/components/ui/segmented";
import { Panel, Pick, useParam } from "@/components/Plans/fields";
import { plural } from "@/hooks/usePlans";
import { usePermissions } from "@/hooks/usePermissions";
import { useAsked } from "@/hooks/useAsked";
import { useWireList, WireRow } from "@/hooks/useWires";
import { find, textOf } from "@/lib/find";
import { showRow } from "@/lib/showRow";
import { WireSets } from "./WireSets";
import { WireLine } from "./WireText";
import { SheetButton, WireUpload } from "./WireUpload";
import { EditWire, NewWire, Outcome } from "./WireWindow";

/** R&D, Wires: every wire, and the only place where a wire code is made or its details are changed. */
export function WiresTab() {
  const [view, setView] = useParam("view", "all"), [making, setMaking] = useState(false), [files, setFiles] = useState<File[]>([]), [edit, setEdit] = useState<string | null>(null), [done, setDone] = useState<Outcome | null>(null), { canEditMasters } = usePermissions(), { data = [] } = useWireList();
  useAsked("new", () => setMaking(true)); useAsked("open", setEdit); useHanded("wire-sheet", setFiles, canEditMasters);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2"><Segmented label="Wires" value={view === "sets" ? "sets" : "all"} onChange={setView} options={[["all", "All wires"], ["sets", "Wire sets"]]} />
        <div className="ml-auto flex flex-wrap gap-2">{canEditMasters && <SheetButton onFiles={setFiles} />}<Button onClick={() => { setDone(null); setMaking(true); }}><Plus /> {canEditMasters ? "New wire" : "Find a wire"}</Button></div></div>
      {done && <div role="status" data-wire-done className="flex flex-wrap items-center gap-3 rounded-lg border border-success/40 bg-success-wash px-4 py-3 text-sm"><b className="font-mono text-base">{done.code}</b><span className="min-w-0 flex-1">{done.text}</span><button type="button" className="font-medium underline underline-offset-2" onClick={() => setEdit(done.id)}>Open the wire</button></div>}
      {view === "sets" ? <WireSets /> : <AllWires edit={edit} setEdit={setEdit} />}
      {view === "sets" && edit && data.some((w) => w.details.part_id === edit) && <EditWire row={data.find((w) => w.details.part_id === edit)!} ids={[]} onGo={setEdit} onClose={() => setEdit(null)} />}
      {making && <NewWire onClose={() => setMaking(false)} onDone={(o) => { setMaking(false); setDone(o); }} />}
      {files.length > 0 && <WireUpload files={files} onClose={() => setFiles([])} />}
    </div>
  );
}

const PASS: Record<string, (w: WireRow) => boolean> = { "": () => true, issue: (w) => w.issues.length > 0, open: (w) => w.details.unverified.length > 0 || w.details.missing.length > 0, ready: (w) => !w.details.unverified.length && !w.details.missing.length, old: (w) => w.lifecycle !== "ACTIVE" };
/** "8 details missing" says more in a list than all their names. */
const state = (w: WireRow) => [w.details.missing.length > 0 && `${plural(w.details.missing.length, "detail")} missing`, w.details.unverified.length > 0 && "not checked"].filter(Boolean).join(", ");

function AllWires({ edit, setEdit }: { edit: string | null; setEdit: (id: string | null) => void }) {
  const { data = [], isLoading } = useWireList(), [show, setShow] = useParam("show"), [q, setQ] = useState(""), { canEditMasters } = usePermissions();
  const { rows, close } = find(data.filter(PASS[show] ?? PASS[""]), q, (w) => textOf(w.details.code, w.details.name, w.old_text, w.details.end1, w.details.end2)), n = (k: string) => data.filter(PASS[k]).length, one = data.find((w) => w.details.part_id === edit);
  const ids = rows.map((w) => w.details.part_id);
  return (
    <Panel title={plural(rows.length, "wire")} note={`${n("ready")} of ${data.length} are complete and checked`}
      action={<div className="flex flex-wrap items-center gap-2"><div className="w-60"><Pick small label="Wires to show" value={show} onChange={setShow} options={[["", `Every wire (${data.length})`], ["open", `Something missing or not checked (${n("open")})`], ["issue", `Name and text disagree (${n("issue")})`], ["ready", `Complete and checked (${n("ready")})`], ["old", `Replaced (${n("old")})`]]} /></div><Input aria-label="Search wires" placeholder="Code, connector or text" className="h-9 w-52" value={q} onChange={(e) => setQ(e.target.value)} /></div>}>
      <CloseNote show={close} q={q} />
      {isLoading ? <Loading className="justify-center py-10" /> : <ul className="divide-y">{rows.slice(0, 400).map((w) => (
        <li key={w.details.part_id} data-wire={w.details.code} data-row={w.details.part_id} className="flex items-start gap-3 px-4 py-3 text-sm">
          <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><Link className="font-mono font-medium hover:underline" to={`/management/parts?open=${w.details.part_id}`}>{w.details.code}</Link><span>{w.details.name}</span>{w.lifecycle !== "ACTIVE" && <Badge variant="secondary">Replaced by {w.replaced_by}</Badge>}{w.details.state !== "APPROVED" && <Badge variant="warning">Waiting for approval</Badge>}{w.details.drawing_pending && <Badge variant="warning">Drawing to be updated</Badge>}</div>
            <WireLine d={w.details} />{state(w) && <span className="block text-xs text-warning">{state(w)}</span>}{w.issues.map((i) => <span key={i.field} className="block text-warning">{i.field}: {i.name ? <>the name says {i.name}, the text says {i.text}</> : <>the text says "{i.text}", which is not a connector the ERP knows</>}</span>)}</div>
          <Button size="sm" variant="outline" aria-label={`${canEditMasters ? "Edit" : "Open"} ${w.details.code}`} onClick={() => setEdit(w.details.part_id)}>{canEditMasters && <Pencil className="h-4 w-4" />} {canEditMasters ? "Edit" : "Open"}</Button></li>))}
        {!rows.length && <li className="py-10 text-center text-muted-foreground">Nothing here.</li>}</ul>}
      {one && <EditWire row={one} ids={ids.includes(edit!) ? ids : []} onGo={setEdit} onClose={() => { showRow(edit!); setEdit(null); }} />}
    </Panel>
  );
}

import { useState } from "react";
import { Link } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { CloseNote } from "@/components/ui/close-note";
import { Input } from "@/components/ui/input";
import { Loading } from "@/components/ui/meter";
import { Segmented } from "@/components/ui/segmented";
import { Panel, Pick, useParam } from "@/components/Plans/fields";
import { plural } from "@/hooks/usePlans";
import { useWireList } from "@/hooks/useWires";
import { find, textOf } from "@/lib/find";
import { WireMaker } from "./WireMaker";
import { WireSets } from "./WireSets";
import { WireLine } from "./WireText";

/** R&D, Wires: the only place where a wire code is made. */
export function WiresTab() {
  const [view, setView] = useParam("view", "maker");
  return <div className="space-y-4"><Segmented label="Wires" value={view} onChange={setView} options={[["maker", "Wire Maker"], ["all", "All wires"], ["sets", "Wire sets"]]} />{view === "sets" ? <WireSets /> : view === "all" ? <AllWires /> : <WireMaker />}</div>;
}

function AllWires() {
  const { data = [], isLoading } = useWireList(), [show, setShow] = useParam("show"), [q, setQ] = useState("");
  const pass = { "": () => true, issue: (w: (typeof data)[number]) => w.issues.length > 0, open: (w: (typeof data)[number]) => w.details.unverified.length > 0 || w.details.missing.length > 0, ready: (w: (typeof data)[number]) => !w.details.unverified.length && !w.details.missing.length, old: (w: (typeof data)[number]) => w.lifecycle !== "ACTIVE" } as Record<string, (w: (typeof data)[number]) => boolean>;
  const { rows, close } = find(data.filter(pass[show] ?? pass[""]), q, (w) => textOf(w.details.code, w.details.name, w.old_text, w.details.end1, w.details.end2)), n = (k: string) => data.filter(pass[k]).length;
  return (
    <Panel title={plural(rows.length, "wire")} note="Details from old names and texts count as not known until somebody checks them in the Wire Maker."
      action={<div className="flex flex-wrap items-center gap-2"><div className="w-60"><Pick small label="Wires to show" value={show} onChange={setShow} options={[["", `Every wire (${data.length})`], ["issue", `Name and text disagree (${n("issue")})`], ["open", `Details missing or not checked (${n("open")})`], ["ready", `Complete and checked (${n("ready")})`], ["old", `Replaced (${n("old")})`]]} /></div><Input aria-label="Search wires" placeholder="Code, connector or text" className="h-9 w-52" value={q} onChange={(e) => setQ(e.target.value)} /></div>}>
      <CloseNote show={close} q={q} />
      {isLoading ? <Loading className="justify-center py-10" /> : <ul className="divide-y">{rows.slice(0, 300).map((w) => (
        <li key={w.details.part_id} data-wire={w.details.code} className="px-4 py-3 text-sm"><div className="flex flex-wrap items-center gap-2"><Link className="font-mono font-medium hover:underline" to={`/management/parts?open=${w.details.part_id}`}>{w.details.code}</Link><span>{w.details.name}</span>{w.lifecycle !== "ACTIVE" && <Badge variant="secondary">Replaced by {w.replaced_by}</Badge>}{w.details.drawing_pending && <Badge variant="warning">Drawing to be updated</Badge>}{w.details.unverified.length > 0 && <span className="text-xs text-muted-foreground">not checked</span>}</div>
          <WireLine d={w.details} />{w.issues.map((i) => <span key={i.field} className="block text-warning">{i.field}: {i.name ? <>the name says {i.name}, the text says {i.text}</> : <>the text says "{i.text}", which is not a connector the ERP knows</>}</span>)}</li>))}
        {!rows.length && <li className="py-10 text-center text-muted-foreground">Nothing here.</li>}</ul>}
    </Panel>
  );
}

import { ExcelButton } from "@/components/ui/list-tools";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Boxes, Factory, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { CloseNote } from "@/components/ui/close-note";
import { Input } from "@/components/ui/input";
import { Loading } from "@/components/ui/meter";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Empty, PartText } from "@/components/Plans/fields";
import { useAuth } from "@/contexts/AuthContext";
import { useAsked } from "@/hooks/useAsked";
import { type Entry, useCancelEntry, useEntries, usePositions } from "@/hooks/useDispatch";
import { dmy, num, plural, today } from "@/hooks/usePlans";
import { useHanded } from "@/lib/intake/hand";
import { find } from "@/lib/find";
import { cn } from "@/lib/utils";
import { EntryForm, type EntryKind } from "./EntryForm";

const said = (e: Entry) => [
  e.kind === "MADE" ? "Production" : `Counted${e.before != null && Number(e.before) !== Number(e.quantity) ? `, was ${num(e.before)}` : ""}`,
  e.parts_used.length > 0 && `${plural(e.parts_used.length, "part")} taken from the store`, e.note,
].filter(Boolean).join(", ");

/** Per product: ready, still to dispatch, being built, still to build, and what nobody has planned yet. */
export function ReadyStock() {
  const { data = [], isLoading, error } = usePositions(), { data: entries = [] } = useEntries(), cancel = useCancelEntry(), { canAccessModule } = useAuth() as any;
  const can = ["production", "store", "planning", "quality"].some((m) => canAccessModule(m));
  const [form, setForm] = useState<{ kind: EntryKind; file?: File } | null>(null), [q, setQ] = useState(""), [sure, setSure] = useState("");
  const { rows, close } = find(data, q, (p) => `${p.part_code} ${p.name}`);
  useAsked("new", (v) => setForm({ kind: v === "ready" ? "COUNTED" : "MADE" }), can);
  useHanded("ready-stock", ([file]) => setForm({ kind: "COUNTED", file }), can);
  const n = (v: number, cls = "") => <span className={cn("tabular-nums", Number(v) ? cls : "text-muted-foreground")}>{num(v)}</span>;
  const link = (v: number, to: string, title: string, cls = "") => (Number(v) > 0 ? <Link className={cn("font-medium tabular-nums underline-offset-2 hover:underline", cls)} to={to} title={title}>{num(v)}</Link> : n(0));
  const takeBack = (id: string) => { if (sure !== id) return setSure(id); cancel.mutate(id, { onSuccess: () => { setSure(""); toast.success("Taken back"); } }); };
  return (
    <section className="space-y-3" aria-label="Ready stock">
      <div className="flex flex-wrap items-center gap-2">
        <Input aria-label="Search products" placeholder="Product or code" className="h-10 w-full sm:w-56" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="flex flex-wrap gap-2 sm:ml-auto">{rows.length > 0 && <ExcelButton name="Ready stock" header={["Part code", "Product", "Ready", "To dispatch", "Being built", "To build", "Not planned", "First delivery"]} rows={() => rows.map((p) => [p.part_code, p.name, Number(p.ready), Number(p.to_send), Number(p.building), Number(p.to_build), Number(p.to_plan), p.first_due ? dmy(p.first_due) : ""])} />}{can && <><Button variant="outline" onClick={() => setForm({ kind: "COUNTED" })}><Boxes className="h-4 w-4" /> Enter ready stock</Button><Button onClick={() => setForm({ kind: "MADE" })}><Factory className="h-4 w-4" /> Enter production</Button></>}</div>
      </div>
      <CloseNote show={close} q={q} />
      <Card><CardContent className="p-0"><Table>
        <TableHeader><TableRow>
          <TableHead>Product</TableHead><TableHead className="text-right" title="Finished pieces that are here now">Ready</TableHead><TableHead className="text-right" title="On open customer POs and not dispatched yet">To dispatch</TableHead>
          <TableHead className="hidden text-right md:table-cell" title="On a voucher">Being built</TableHead><TableHead className="hidden text-right sm:table-cell" title="In production plans, after what is ready">To build</TableHead>
          <TableHead className="hidden text-right sm:table-cell" title="Ordered, not ready and in no plan">Not planned</TableHead><TableHead className="hidden lg:table-cell">First delivery</TableHead>
        </TableRow></TableHeader>
        <TableBody>
          {!rows.length && <Empty cols={7}>{error ? (error as any).message : isLoading ? <Loading className="justify-center" /> : data.length ? "No product matches." : "Nothing is ordered, planned or ready yet."}</Empty>}
          {rows.map((p) => (
            <TableRow key={p.part_id} data-position={p.part_code}>
              <TableCell className="text-sm"><PartText code={p.part_code} name={p.name} />{!p.counted && <span className="block text-xs text-warning">Old stock not counted yet. Enter how many are ready.</span>}<span className="block text-xs text-muted-foreground sm:hidden">{num(p.to_build)} to build{Number(p.to_plan) > 0 && `, ${num(p.to_plan)} not planned`}</span></TableCell>
              <TableCell className="text-right font-medium">{n(p.ready, "text-success")}</TableCell>
              <TableCell className="text-right">{link(p.to_send, "/sales?tab=dispatch&new=1", "Enter a dispatch")}</TableCell>
              <TableCell className="hidden text-right md:table-cell">{n(p.building)}</TableCell>
              <TableCell className="hidden text-right sm:table-cell">{n(p.to_build)}</TableCell>
              <TableCell className="hidden text-right sm:table-cell">{link(p.to_plan, "/customer-pos", "Make the plan on the customer PO", "text-warning")}</TableCell>
              <TableCell className={cn("hidden whitespace-nowrap text-sm lg:table-cell", p.first_due && p.first_due < today() && "font-medium text-destructive")}>{p.first_due ? dmy(p.first_due) : ""}</TableCell>
            </TableRow>))}
        </TableBody></Table></CardContent></Card>
      {entries.length > 0 && <Card><CardContent className="p-0"><h3 className="border-b px-4 py-3 text-sm font-semibold">Entered by day</h3>
        <ul className="max-h-80 divide-y overflow-y-auto">{entries.map((e) => (
          <li key={e.id} data-entry className="flex items-center gap-3 px-4 py-2.5 text-sm">
            <span className="w-24 shrink-0 whitespace-nowrap text-muted-foreground">{dmy(e.made_on)}</span>
            <span className="min-w-0 flex-1"><PartText code={e.parts?.part_code} name={e.parts?.name} /><span className="block text-xs text-muted-foreground">{said(e)}</span></span>
            <b className="tabular-nums">{e.kind === "MADE" ? "+" : ""}{num(e.quantity)}</b>
            {can && e.kind === "MADE" ? <Button size="sm" variant={sure === e.id ? "destructive" : "ghost"} disabled={cancel.isPending} title="Take this entry back" aria-label={`Take back ${num(e.quantity)} of ${e.parts?.part_code}`} onClick={() => takeBack(e.id)}>{sure === e.id ? "Click again" : <Undo2 className="h-4 w-4" />}</Button> : <span className="w-10" />}
          </li>))}</ul></CardContent></Card>}
      {form && <EntryForm kind={form.kind} file={form.file} onClose={() => setForm(null)} />}
    </section>
  );
}

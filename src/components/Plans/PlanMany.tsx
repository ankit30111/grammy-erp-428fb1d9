import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { dayIn, num, plural, useLinkPo, useSavePlan } from "@/hooks/usePlans";
import { useSafeClose } from "@/hooks/useSafeClose";
import { NEXT, offerNext } from "@/lib/next";
import { Field, MonthDate, PartText, type When } from "./fields";
import { firstDue, firstMonth, orderFor, type PlanFor, PosOfPlan, shareOut } from "./planFor";

/** Several products at once: one plan for each, each with all its customer POs. One product opens PlanForm. */
export function PlanMany({ list, onClose, onAdded }: { list: PlanFor[]; onClose: () => void; onAdded: () => void }) {
  const save = useSavePlan(), link = useLinkPo(), [rows, setRows] = useState(() => list.map((p) => ({ ...p, quantity: String(orderFor(p.pos)), month: firstMonth(firstDue(p.pos)), date: "" }))), [busy, setBusy] = useState(false), [failed, setFailed] = useState(""), [typed, setTyped] = useState(false);
  const close = useSafeClose(typed && !busy, onClose), ok = rows.length > 0 && rows.every((r) => +r.quantity > 0 && r.month);
  const edit = (part: string, v: Partial<When> & { quantity?: string }) => { setTyped(true); setRows((all) => all.map((r) => (r.part === part ? { ...r, ...v } : r))); };
  const submit = async () => {
    setBusy(true); setFailed(""); let left = rows, added = 0; const loose: string[] = [];
    for (const r of rows) {
      try {
        const id = await save.mutateAsync({ part_id: r.part, quantity: Math.round(+r.quantity), needed_on: r.date || dayIn(r.month), day_known: !!r.date, with_container: false, parts_days: 7, iqc_days: 4 });
        added++; left = left.filter((x) => x !== r); setRows(left);
        for (const p of shareOut(+r.quantity, r.pos)) await link.mutateAsync({ po: p.id, part: r.part, plan: id, quantity: p.qty }).catch(() => loose.push(`${p.number} (${r.code})`));
      } catch { break; /* the message is already shown; what is not saved stays here */ }
    }
    setBusy(false); if (added) onAdded();
    if (loose.length) setFailed(`The plans are added, but these POs could not be linked: ${loose.join(", ")}. Link them on the plan.`);
    else if (!left.length) { onClose(); offerNext(NEXT.plansAdded(added)); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && close()}><DialogContent className="max-h-[94vh] max-w-3xl overflow-y-auto" data-plan-many>
      <DialogHeader><DialogTitle>Plan {plural(list.length, "product")}</DialogTitle><DialogDescription>Each product gets its own plan with all its POs. The month is needed, the date can be added later.</DialogDescription></DialogHeader>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (ok && !busy) submit(); }}>
        {rows.length > 0 && <ul className="divide-y rounded-lg border">{rows.map((r) => (
          <li key={r.part} data-plan-row={r.code} className="grid grid-cols-2 items-start gap-3 p-3 sm:grid-cols-[minmax(0,1fr)_6.5rem_minmax(0,21rem)]">
            <div className="col-span-2 min-w-0 text-sm sm:col-span-1"><PartText code={r.code} name={r.name} /><PosOfPlan pos={r.pos} quantity={+r.quantity} /></div>
            <Field label="Quantity" type="number" min={1} value={r.quantity} onChange={(e) => edit(r.part, { quantity: e.target.value })} />
            <MonthDate className="col-span-2 sm:col-span-1" value={r} onChange={(v) => edit(r.part, { month: v.month, date: v.date })} />
          </li>))}</ul>}
        {failed && <p role="alert" className="rounded-md border border-warning/40 bg-warning-wash px-3 py-2 text-sm">{failed}</p>}
        <DialogFooter sticky className="gap-2"><span className="mr-auto self-center text-sm text-muted-foreground"><b className="text-foreground">{num(rows.reduce((n, r) => n + (+r.quantity || 0), 0))} pcs</b>. A container can be added on the plan.</span>
          <Button type="button" variant="outline" onClick={close}>{rows.length ? "Cancel" : "Close"}</Button>{rows.length > 0 && <Button type="submit" disabled={!ok || busy}>{busy ? "Saving…" : `Add ${plural(rows.length, "plan")}`}</Button>}</DialogFooter>
      </form>
    </DialogContent></Dialog>
  );
}

import { PartCode } from "@/components/Parts/PartMarks";
import { useMemo, useState } from "react";
import { Copy, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Option, SearchPick } from "@/components/Plans/fields";
import { useStoreParts } from "@/hooks/usePlans";
import { useComplaintMutations } from "@/hooks/useComplaints";

/** What the customer can be told: the unit and every part its repair took. */
export const partsUsedText = (c: any) => (c.used ?? []).map((u: any) => `${u.part?.part_code} ${u.part?.name} × ${Number(u.quantity)}`).join(", ");

/** Why the complaint cannot be closed yet, as far as the repair goes. Empty: nothing missing. */
export const repairMissing = (c: any) => {
  if (["FAULTY_PARTS_ONLY", "DATA_ONLY"].includes(c.receipt?.receipt_type)) return "";
  if (c.repaired === null || c.repaired === undefined) return "Say whether it was repaired";
  return c.repaired && !c.no_parts_used && !(c.used ?? []).length ? "Enter the parts used" : "";
};

/** Was the unit repaired, and with which parts. Asked before a complaint can be closed. */
export function RepairParts({ c, edit, bomParts }: { c: any; edit: boolean; bomParts: { part_id: string; part_code: string; name: string }[] }) {
  const m = useComplaintMutations(), { data: parts = [] } = useStoreParts();
  const [pick, setPick] = useState({ part: "", qty: "1" }), used: any[] = c.used ?? [];
  const options = useMemo((): Option[] => {
    const own = new Set(bomParts.map((b) => b.part_id)), label = (code: string, name: string) => `${code} ${name}`;
    // The product's own parts first, then the whole part list.
    return [...bomParts.map((b): Option => [b.part_id, label(b.part_code, b.name)]), ...parts.filter((p) => !own.has(p.id)).map((p): Option => [p.id, label(p.part_code, p.name)])];
  }, [bomParts, parts]);
  const add = () => m.addUsedPart.mutate({ complaintId: c.id, part_id: pick.part, quantity: +pick.qty }, { onSuccess: () => setPick({ part: "", qty: "1" }) });
  const copy = async () => {
    const text = `Complaint ${c.complaint_number}\nProduct: ${c.product?.part_code} ${c.product?.name}${c.serial_number ? `, serial ${c.serial_number}` : ""}\nParts used in the repair:\n${used.length ? used.map((u) => `- ${u.part?.part_code} ${u.part?.name}: ${Number(u.quantity)}`).join("\n") : "- None"}`;
    try { await navigator.clipboard.writeText(text); toast.success("Copied"); } catch { toast.error("Could not copy"); }
  };
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold">Repair</h3>
      <div className="space-y-3 rounded-md border p-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm">Was this unit repaired?</span>
          {edit ? ([[true, "Yes"], [false, "No"]] as const).map(([v, label]) => (
            <Button key={label} type="button" size="sm" variant={c.repaired === v ? "default" : "outline"} aria-pressed={c.repaired === v} disabled={m.updateComplaint.isPending} onClick={() => m.updateComplaint.mutate({ id: c.id, repaired: v, ...(v ? {} : { no_parts_used: false }) })}>{label}</Button>
          )) : <b className="text-sm font-medium">{c.repaired === true ? "Yes" : c.repaired === false ? "No" : "Not recorded"}</b>}
        </div>
        {c.repaired && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-sm font-medium">Parts used in the repair</span>{used.length > 0 && <Button type="button" size="sm" variant="ghost" onClick={copy}><Copy className="h-4 w-4" /> Copy for the customer</Button>}</div>
            {used.length > 0 ? (
              <ul className="divide-y rounded-md border">{used.map((u) => (
                <li key={u.id} className="flex items-center gap-3 px-3 py-1.5 text-sm"><span className="min-w-0 flex-1"><PartCode code={u.part?.part_code} /> {u.part?.name}</span><b className="tabular-nums">{Number(u.quantity)}</b>
                  {edit && <Button type="button" size="icon" variant="ghost" className="h-8 w-8" aria-label={`Remove ${u.part?.part_code}`} disabled={m.removeUsedPart.isPending} onClick={() => m.removeUsedPart.mutate({ id: u.id, complaintId: c.id })}><Trash2 className="h-4 w-4" /></Button>}</li>))}</ul>
            ) : c.no_parts_used ? <p className="text-sm text-muted-foreground">No part was used.</p> : <p className="text-sm text-warning">Enter every part used before closing.</p>}
            {edit && !c.no_parts_used && (
              <form className="grid grid-cols-[minmax(0,1fr)_5rem] gap-2 sm:grid-cols-[minmax(0,1fr)_6rem_auto]" onSubmit={(e) => { e.preventDefault(); if (pick.part && +pick.qty > 0) add(); }}>
                <div className="col-span-2 sm:col-span-1"><SearchPick small label="Part used" value={pick.part} onChange={(part) => setPick({ ...pick, part })} options={options} placeholder="Choose a part by code or name" /></div>
                <Input type="number" min={0} step="any" aria-label="Quantity used" className="h-9" value={pick.qty} onChange={(e) => setPick({ ...pick, qty: e.target.value })} />
                <Button type="submit" size="sm" className="h-9" disabled={!pick.part || !(+pick.qty > 0) || m.addUsedPart.isPending}><Plus className="h-4 w-4" /> Add part</Button>
              </form>
            )}
            {edit && !used.length && <label className="flex items-center gap-2 text-sm"><Checkbox checked={!!c.no_parts_used} onCheckedChange={(v) => m.updateComplaint.mutate({ id: c.id, no_parts_used: v === true })} /> No part was used (cleaned, re-soldered, software)</label>}
          </div>
        )}
      </div>
    </section>
  );
}

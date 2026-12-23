import { useMemo, useState } from "react";
import { addMonths, format } from "date-fns";
import { TrendingUp } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Option, Pick, SearchPick } from "@/components/Plans/fields";
import { num } from "@/hooks/usePlans";
import { useCustomers } from "@/hooks/useCustomers";
import { useFinishedGoodParts } from "@/hooks/useProducts";
import { useCreateProjection, useProjections, useUpdateProjection } from "@/hooks/useProjections";

const monthOf = (d: Date) => format(d, "yyyy-MM");
const nameOf = (m: string) => format(new Date(`${m}-01T00:00:00`), "MMM yyyy");

/**
 * The running forecast of one product, three months at a time. Figures that exist already are filled
 * in, so the same product and month is never entered twice: a changed figure changes the projection.
 */
export function ForecastForm() {
  const { data: customers = [], isLoading: loadingCustomers } = useCustomers();
  const { data: products = [], isLoading: loadingProducts } = useFinishedGoodParts();
  const { data: projections = [] } = useProjections();
  const create = useCreateProjection(), update = useUpdateProjection();
  const [customer, setCustomer] = useState(""), [part, setPart] = useState(""), [from, setFrom] = useState(monthOf(new Date()));
  const [typed, setTyped] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false);

  const starts = useMemo(() => Array.from({ length: 12 }, (_, i): Option => { const m = monthOf(addMonths(new Date(), i)); return [m, nameOf(m)]; }), []);
  const months = [0, 1, 2].map((i) => monthOf(addMonths(new Date(`${from}-01T00:00:00`), i)));
  const now = (m: string) => (projections as any[]).filter((p) => p.customer_id === customer && p.part_id === part && String(p.month).startsWith(m) && p.status !== "CANCELLED");
  const value = (m: string) => typed[m] ?? (now(m).length ? String(now(m).reduce((n, p) => n + Number(p.quantity), 0)) : "");
  const chosen = !!customer && !!part;
  const changes = months.map((m) => ({ m, n: Math.round(+value(m)), old: now(m) })).filter((x) => typed[x.m] !== undefined && x.n > 0 && x.old.length < 2 && x.n !== Number(x.old[0]?.quantity ?? 0));

  const choose = (set: (id: string) => void) => (id: string) => { set(id); setTyped({}); };
  const save = async () => {
    setBusy(true);
    try {
      for (const { m, n, old } of changes) {
        if (old.length) await update.mutateAsync({ id: old[0].id, updates: { quantity: n } });
        else await create.mutateAsync({ customer_id: customer, part_id: part, quantity: n, month: `${m}-01` });
      }
      toast.success(changes.length === 1 ? `Projection for ${nameOf(changes[0].m)} saved` : `Projections for ${changes.length} months saved`);
      setTyped({}); setPart("");
    } catch (e: any) {
      toast.error(e?.message ?? "That could not be saved");
    } finally { setBusy(false); }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><TrendingUp size={18} className="text-primary" /> Add or change a projection</CardTitle>
      </CardHeader>
      <CardContent>
        <form className="grid grid-cols-2 items-start gap-3 md:grid-cols-6 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1.6fr)_9rem_repeat(3,minmax(0,8rem))_auto]"
          onSubmit={(e) => { e.preventDefault(); if (chosen && changes.length && !busy) save(); }}>
          <SearchPick className="col-span-2 md:col-span-3 xl:col-span-1" label="Customer" value={customer} onChange={choose(setCustomer)} disabled={loadingCustomers} placeholder={loadingCustomers ? "Loading…" : "Choose customer"} options={(customers as any[]).map((c): Option => [c.id, c.name])} />
          <SearchPick className="col-span-2 md:col-span-3 xl:col-span-1" label="Finished good" value={part} onChange={choose(setPart)} disabled={loadingProducts} placeholder={loadingProducts ? "Loading…" : "Choose finished good"} options={(products as any[]).map((p): Option => [p.id, `${p.part_code} ${p.name.trim()}`])} />
          <Pick className="col-span-2 md:col-span-1" label="First month" value={from} onChange={(m) => { setFrom(m); setTyped({}); }} options={starts} />
          {months.map((m) => { const old = now(m); return (
            <Field key={m} className="md:col-span-1" label={nameOf(m)} type="number" min={1} inputMode="numeric" disabled={!chosen || old.length > 1} value={value(m)} onChange={(e) => setTyped({ ...typed, [m]: e.target.value })} onFocus={(e) => e.target.select()}
              hint={old.length > 1 ? "Two projections. Change them in the grid." : typed[m] !== undefined && old.length === 1 && Math.round(+typed[m]) !== Number(old[0].quantity) ? `Was ${num(old[0].quantity)}` : undefined} />); })}
          <Button type="submit" className="col-span-2 mt-[28px] h-10 max-md:mt-0 md:col-span-2 xl:col-span-1" disabled={!chosen || !changes.length || busy}>{busy ? "Saving…" : "Save"}</Button>
        </form>
      </CardContent>
    </Card>
  );
}

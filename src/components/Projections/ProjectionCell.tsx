import { useState } from "react";
import { Link } from "react-router-dom";
import { ExternalLink, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Field, Option, Pick } from "@/components/Plans/fields";
import { useCreateProjection, useUpdateProjection } from "@/hooks/useProjections";
import { num } from "@/hooks/usePlans";
import { cn } from "@/lib/utils";

/** One projection of a customer inside a cell. */
export interface CellItem { id: string; quantity: number; scheduled: number; customer_id: string; customer: string }

interface Props {
  part: { id: string; code: string; name: string };
  /** "2027-01", and as words: "Jan 27". */
  month: string;
  monthName: string;
  items: CellItem[];
  /** Customers who have projections of this finished good, for a month that is still empty. */
  customers: Option[];
  /** Confirmed by customer POs for this month. */
  confirmed: number;
  /** The POs behind that figure. */
  pos?: { id: string; number: string }[];
  /** Ordered beside our models (a board): there is no projection to compare the PO with. */
  alone?: boolean;
  canEdit: boolean;
  canLogPo: boolean;
  canPlan: boolean;
  onLogPo: (customerId: string, quantity: number) => void;
  onPlan: (quantity: number) => void;
  onList: () => void;
}

const failed = (e: any) => { toast.error(e?.message ?? "That could not be saved"); };

/** Change one projection, or cancel it. */
function EditOne({ item, name, done }: { item: CellItem; name: string; done: () => void }) {
  const update = useUpdateProjection();
  const [v, setV] = useState(String(item.quantity)), n = Math.round(+v);
  const save = (updates: { quantity?: number; status?: string }, said: string, undo: { quantity?: number; status?: string }) =>
    update.mutate({ id: item.id, updates }, {
      onSuccess: () => { done(); toast.success(said, { action: { label: "Undo", onClick: () => update.mutate({ id: item.id, updates: undo }, { onError: failed }) } }); },
      onError: failed,
    });
  return (
    <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); if (n > 0 && n !== item.quantity && !update.isPending) save({ quantity: n }, "Projection changed", { quantity: item.quantity }); }}>
      <div className="flex items-end gap-2">
        <Field className="flex-1" label={item.customer} aria-label={`Projection of ${name} for ${item.customer}`} type="number" min={1} value={v} onChange={(e) => setV(e.target.value)} onFocus={(e) => e.target.select()} />
        <Button type="submit" className="h-10" disabled={update.isPending || !(n > 0) || n === item.quantity}>Save</Button>
      </div>
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>{item.scheduled > 0 && `${num(item.scheduled)} already scheduled`}</span>
        <button type="button" disabled={update.isPending} onClick={() => save({ status: "CANCELLED" }, "Projection cancelled", { status: "NEW" })}
          className="rounded-sm font-medium text-destructive underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Cancel this projection</button>
      </div>
    </form>
  );
}

/** A month without a projection: type the first figure. */
function AddOne({ part, month, customers, done }: { part: Props["part"]; month: string; customers: Option[]; done: () => void }) {
  const create = useCreateProjection();
  const [v, setV] = useState(""), [customer, setCustomer] = useState(customers.length === 1 ? customers[0][0] : ""), n = Math.round(+v);
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (n > 0 && customer && !create.isPending) create.mutate({ customer_id: customer, part_id: part.id, quantity: n, month: `${month}-01` }, { onSuccess: () => { done(); toast.success("Projection added"); }, onError: failed }); }}>
      {customers.length > 1 && <Pick label="Customer" value={customer} onChange={setCustomer} options={customers} placeholder="Choose customer" />}
      <div className="flex items-end gap-2">
        <Field className="flex-1" label={customers.length === 1 ? customers[0][1] : "Quantity"} aria-label={`New projection of ${part.name}`} type="number" min={1} value={v} onChange={(e) => setV(e.target.value)} />
        <Button type="submit" className="h-10" disabled={create.isPending || !(n > 0) || !customer}>Add</Button>
      </div>
    </form>
  );
}

/**
 * One month of one finished good in the grid. A click opens everything that can be done with it:
 * change or cancel the figure, log the customer's PO, make a production plan.
 */
export function ProjectionCell({ part, month, monthName, items, customers, confirmed, pos = [], alone, canEdit, canLogPo, canPlan, onLogPo, onPlan, onList }: Props) {
  const [open, setOpen] = useState(false);
  const qty = items.reduce((n, i) => n + i.quantity, 0), planned = items.reduce((n, i) => n + i.scheduled, 0);
  const face = (
    <>
      <span className="block font-medium">{qty ? num(qty) : <span className="text-muted-foreground/50">—</span>}</span>
      {planned > 0 && <span className="block text-xs text-muted-foreground">planned {num(planned)}</span>}
      {confirmed > 0 && <span className={cn("block whitespace-nowrap text-xs font-medium", confirmed > qty && !alone ? "text-warning" : "text-success")} title="Confirmed by customer POs">PO {num(confirmed)}</span>}
    </>
  );
  if (!canEdit && !items.length && !confirmed) return <div className="px-1">{face}</div>;

  const act = (what: () => void) => () => { setOpen(false); what(); };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" data-cell={`${part.code}|${month}`} aria-label={`${part.name}, ${monthName}: ${qty ? num(qty) : "no projection"}`}
          className="group/cell relative ml-auto block min-h-9 min-w-[3.5rem] rounded-[7px] px-2 py-1 text-right transition-colors hover:bg-accent data-[state=open]:bg-accent data-[state=open]:ring-2 data-[state=open]:ring-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {qty || confirmed ? face : (
            <>
              <span className="text-muted-foreground/50 group-hover/cell:opacity-0">—</span>
              <Plus className="absolute right-2 top-1/2 h-4 w-4 -translate-y-1/2 text-primary opacity-0 group-hover/cell:opacity-100" />
            </>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[19rem] space-y-3">
        <div>
          <p className="font-semibold leading-snug">{part.name}</p>
          <p className="text-xs text-muted-foreground">{part.code}, {monthName}{confirmed > 0 && `, ${num(confirmed)} confirmed by customer PO`}</p>
        </div>
        {canEdit ? (items.length ? items.map((i) => <EditOne key={`${i.id}|${i.quantity}`} item={i} name={part.name} done={() => setOpen(false)} />)
            : <AddOne part={part} month={month} customers={customers} done={() => setOpen(false)} />)
          : <ul className="text-sm">{items.map((i) => <li key={i.id} className="flex justify-between gap-3"><span>{i.customer}</span><b>{num(i.quantity)}</b></li>)}</ul>}
        {pos.length > 0 && <p className="text-sm">{pos.map((p) => <Link key={p.id} to={`/customer-pos?open=${p.id}`} className="mr-3 whitespace-nowrap font-mono underline underline-offset-2">{p.number}</Link>)}</p>}
        {(canLogPo || (canPlan && (qty || confirmed) > 0) || items.length > 0) && (
          <div className="grid gap-1.5 border-t pt-3">
            {canLogPo && <Button size="sm" variant="outline" className="justify-start" onClick={act(() => onLogPo(items[0]?.customer_id ?? customers[0]?.[0] ?? "", qty))}>Log the customer's PO</Button>}
            {canPlan && (qty || confirmed) > 0 && <Button size="sm" variant="outline" className="justify-start" onClick={act(() => onPlan(qty || confirmed))}>Make a production plan</Button>}
            {items.length > 0 && <Button size="sm" variant="ghost" className="justify-start text-muted-foreground" onClick={act(onList)}><ExternalLink className="h-3.5 w-3.5" /> Show in the list</Button>}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

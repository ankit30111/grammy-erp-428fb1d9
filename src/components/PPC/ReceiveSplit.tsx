import { Checkbox } from "@/components/ui/checkbox";
import { QtyInput } from "@/components/ui/qty-input";
import { dmy, num, plural } from "@/hooks/usePlans";
import { type SplitRow, useSameDelivery } from "@/hooks/useReceive";
import { cn } from "@/lib/utils";

/** "7,000 of 7,000, closed". "3,900 of 5,000, 78 %, 1,100 still to come". */
export const howFar = (r: SplitRow) => `${num(r.total_after)} of ${num(r.ordered)}, ${r.over ? `${num(r.over)} more than ordered (${r.over_percent}\u00a0%)` : r.still ? `${r.percent}\u00a0%, ${num(r.still)} still to come` : "closed"}`;
export const Sure = ({ checked, onChange, code }: { checked: boolean; onChange: (v: boolean) => void; code?: string }) => (
  <label data-sure className="flex cursor-pointer items-start gap-2.5 rounded-md border border-warning/40 bg-warning-wash px-3 py-2 text-sm"><Checkbox className="mt-0.5" checked={checked} onCheckedChange={(v) => onChange(!!v)} /> That is far more than ordered{code ? ` of ${code}` : ""}. The quantity is right</label>
);
const Link = (p: React.ButtonHTMLAttributes<HTMLButtonElement>) => <button type="button" className="rounded-sm text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" {...p} />;

interface Props {
  rows: SplitRow[];
  /** What the person decided, or nothing while the proposal stands. */
  split?: Record<string, number>; onSplit: (split: Record<string, number> | undefined) => void;
  editing: boolean; onEditing: (v: boolean) => void;
  closing: string[]; onClosing: (poItem: string, on: boolean) => void; canClose: boolean;
  onSeePo: (id: string) => void;
}

/** Under a line of the GRN: how far each PO is with what came in, and which POs it is spread over. */
export function ReceiveSplit({ rows, split, onSplit, editing, onEditing, closing, onClosing, canClose, onSeePo }: Props) {
  const own = rows.find((r) => r.chosen), others = rows.filter((r) => !r.chosen);
  if (!own) return null;
  const used = others.filter((r) => r.gets > 0), older = others.filter((r) => r.older && r.pending > 0), shown = editing ? rows : [own, ...used].filter((r) => r.gets !== 0 || rows.length === 1), several = shown.length > 1 || editing;
  const edit = () => { onSplit(Object.fromEntries(others.map((r) => [r.po_item, r.gets]))); onEditing(true); };
  return (
    <div data-split={own.item} className="space-y-1.5 rounded-md bg-muted/40 px-3 py-2 text-sm">
      {used.length > 0 && !editing && <p>{split ? "Split as you chose:" : `More than was pending, so it is put on ${plural(used.length + (own.gets > 0 ? 1 : 0), "PO")}:`}</p>}
      <ul className="space-y-1.5">
        {shown.map((r) => (
          <li key={r.po_item} data-split-po={r.po_number}>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              {several && <button type="button" title="See the PO" className="font-mono text-[13px] font-medium underline-offset-4 hover:underline" onClick={() => onSeePo(r.po_id)}>{r.po_number}</button>}
              {editing && (r.chosen ? <span className="min-w-20 text-right font-medium">{num(r.gets)}</span>
                : <QtyInput aria-label={`Put on ${r.po_number}`} className="h-9 w-28 text-right" value={split?.[r.po_item] ?? r.gets} onChange={(n) => onSplit({ ...Object.fromEntries(others.map((o) => [o.po_item, o.gets])), ...split, [r.po_item]: n })} />)}
              <span className={cn("min-w-0", r.over ? "text-warning" : several && !r.still ? "text-success" : "text-muted-foreground")}>{howFar(r)}</span>
              {r.other_price && r.gets > 0 && <span className="text-warning">Another price on this PO</span>}
            </div>
            {r.over > 0 && !several && <p className="text-muted-foreground">The PO line is complete. The extra goes to IQC and into the stock with the rest.</p>}
            {r.nearly && (canClose
              ? <label className="mt-1 flex cursor-pointer items-start gap-2.5"><Checkbox className="mt-0.5" checked={closing.includes(r.po_item)} onCheckedChange={(v) => onClosing(r.po_item, !!v)} /> Nothing more will come: close the rest ({num(r.still)}){several && ` of ${r.po_number}`}</label>
              : <p className="text-muted-foreground">If nothing more comes, Purchase can close the rest.</p>)}
          </li>
        ))}
      </ul>
      {editing && own.gets < 0 && <p role="alert" className="text-destructive">{num(-own.gets)} more than came in is put on the other POs.</p>}
      {older.length > 0 && !used.length && !editing && !split && own.gets > 0 && <p className="text-muted-foreground">{older.length === 1 ? <>{older[0].po_number} of {dmy(older[0].po_date)} is older and still open for {num(older[0].pending)}.</> : <>{plural(older.length, "older PO")} of this part are still open.</>}</p>}
      {others.length > 0 && (
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {editing ? <Link onClick={() => onEditing(false)}>Done</Link> : <Link onClick={edit}>{used.length ? "Change the split" : "Put some on another PO"}</Link>}
          {used.length > 0 && <Link onClick={() => { onSplit({}); onEditing(false); }}>Keep all on {own.po_number}</Link>}
          {split && own.over > 0 && <Link onClick={() => { onSplit(undefined); onEditing(false); }}>Split it over the open POs</Link>}
        </div>
      )}
    </div>
  );
}

/** A delivery that filled several POs has a GRN for each of them. */
export function SameDelivery({ grn, className }: { grn?: any; className?: string }) {
  const { data = [] } = useSameDelivery(grn);
  return data.length ? <p data-same-delivery className={cn("text-sm text-muted-foreground", className)}>From the same delivery: {data.map((g) => `${g.grn_number} (${g.purchase_orders?.po_number ?? "without a PO"})`).join(", ")}.</p> : null;
}

/** Where a GRN is changed or a container is received: how far the PO is with it, and that other POs of the part are open. Said only when more than ordered came. */
export function ReceiveNote({ rows }: { rows: SplitRow[] }) {
  const own = rows.find((r) => r.chosen), others = rows.filter((r) => !r.chosen && r.pending > 0);
  if (!own?.over) return null;
  return <span data-over className="mt-1 block text-xs text-warning">{howFar(own)}.{others.length > 0 && ` Still open for this part: ${others.slice(0, 3).map((r) => `${r.po_number} (${num(r.pending)})`).join(", ")}.`}</span>;
}

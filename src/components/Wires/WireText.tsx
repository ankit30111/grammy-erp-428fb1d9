import { TriangleAlert } from "lucide-react";
import { useNotices, usePoWires, type PoWire, type WireDetails } from "@/hooks/useWires";
import { dmy, num } from "@/hooks/usePlans";

/** "3 Pin 393 (1 x 2) Black, Red" or "TT 3 mm". What is not known is said, never left out. */
export const endText = (d: WireDetails, end: 1 | 2) => {
  const name = end === 1 ? d.end1 : d.end2, seq = end === 1 ? d.seq1 : d.seq2, colours = end === 1 ? d.colours1 : d.colours2, tt = end === 1 ? d.tt1 : d.tt2, bare = end === 1 ? d.bare1 : d.bare2;
  if (!name) return "connector not known";
  return [bare ? `TT ${tt != null ? `${num(tt)} mm` : "(TT length not known)"}${seq ? ` (${seq})` : ""}` : `${name} (${seq || "sequence not known"})`, colours?.join(", ")].filter(Boolean).join(" ");
};
export const gaugeText = (d: WireDetails) => (!d.gauge ? null : d.gauge.includes("/") ? d.gauge : `${d.gauge} strands`);
export const drawingText = (d: WireDetails) => `${d.drawing ? (d.drawing_pending ? "Drawing to be updated" : "Drawing attached") : "No drawing"}, revision ${d.revision ?? 1}`;
export const bodyText = (d: WireDetails) => [d.length != null ? `${num(d.length)} mm${d.length2 != null ? ` (End-2 ${num(d.length2)} mm)` : ""}` : "length not known", gaugeText(d) ?? "gauge not known", d.od != null && `OD ${num(d.od)} mm`, d.type, d.branched && "branched"].filter(Boolean).join(", ");

/** The two ends and the wire between them, in the order of the sheet. */
export const WireLine = ({ d }: { d: WireDetails }) => (
  <span className="block text-sm text-muted-foreground"><span className="text-foreground">{endText(d, 1)}</span> to <span className="text-foreground">{endText(d, 2)}</span>, {bodyText(d)}</span>
);

/** The yellow bar: a wire here was replaced or got longer. Give it a part, the parts of a BOM, a wire set or the lines of a PO. */
export function NoticeBar({ parts, className }: { parts: string[]; className?: string }) {
  const { data = [] } = useNotices(parts);
  if (!data.length) return null;
  return (
    <div role="status" data-wire-notice className={`space-y-1 rounded-md border border-warning/40 bg-warning-wash px-3 py-2 text-sm ${className ?? ""}`}>
      {data.map((n) => <p key={n.id} className="flex items-start gap-2"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" /><span><b className="font-medium">Updated:</b> {n.message}. From {dmy(n.from_date)}{n.old_stock > 0 ? `, ${num(n.old_stock)} old pieces left` : ""}.</span></p>)}
    </div>
  );
}

/** The wires inside every wire set of a purchase order. Information only: no price, no stock. */
export function PoWireLines({ lines, only }: { lines: PoWire[]; only?: string }) {
  const shown = lines.filter((l) => !only || l.item_id === only), sets = [...new Set(shown.map((l) => l.item_id))];
  return <>{sets.map((id) => { const l = shown.filter((x) => x.item_id === id); return (
    <section key={id} data-po-wires={l[0].set_code} className="rounded-lg border">
      <h3 className="border-b bg-surface-2 px-4 py-2 text-sm font-semibold">Inside {l[0].set_code} {l[0].set_name} <span className="font-normal text-muted-foreground">{l.length} wires, for {num(l[0].sets)} sets</span></h3>
      <ol className="divide-y">{l.map((w) => (
        <li key={w.line_no} className="grid grid-cols-[1.5rem_minmax(0,1fr)_auto] gap-x-3 px-4 py-2.5 text-sm">
          <span className="tabular-nums text-muted-foreground">{w.line_no}</span>
          <span className="min-w-0"><b className="font-medium">{w.usage ?? "Wire"}</b> <span className="font-mono">{w.wire_code}</span><WireLine d={w.details} /><span className="block text-xs text-muted-foreground">{drawingText(w.details)}</span></span>
          <span className="text-right tabular-nums"><b className="font-medium">{num(w.total)}</b><span className="block whitespace-nowrap text-xs text-muted-foreground">{num(w.quantity)} per set</span></span>
        </li>))}</ol>
    </section>); })}</>;
}
/** At receiving and at incoming inspection: what a wire set on the PO has to contain, as it was when the PO was approved. */
export function ReceivedWires({ po, part }: { po?: string | null; part?: string }) {
  const { data = [] } = usePoWires(po), lines = data.filter((l) => l.saved_at && (!part || l.set_code === part));
  return lines.length ? <div className="space-y-3"><PoWireLines lines={lines} /></div> : null;
}

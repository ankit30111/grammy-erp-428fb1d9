import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { ShoppingCart } from "lucide-react";
import { Button } from "@/components/ui/button";
import { num, plural } from "@/hooks/usePlans";
import { Draft, groupDrafts } from "./drafts";

/** What the shortage list comes to, and the step to the POs. The same for plans and for projections. */
export function PrepareBar({ lines, ticked, loading, note, children, excel, onPrepare }: {
  /** The parts to order: the ticked ones, or all that are shown. */
  lines: Draft[]; ticked: number; loading: boolean; note?: ReactNode; children?: ReactNode; excel?: ReactNode; onPrepare: (d: Draft[]) => void;
}) {
  const nav = useNavigate();
  const pos = groupDrafts(lines).filter(([k]) => k !== "none").length, noVendor = lines.filter((l) => !l.vendor_id).length;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border/80 bg-card px-4 py-3 shadow-sm">
      <p className="min-w-[14rem] flex-1 text-sm">
        {ticked > 0 && <><b>{plural(ticked, "part")}</b> ticked. </>}
        {lines.length ? <>{plural(lines.length, "part")} to order, which makes <b>{plural(pos, "PO")}</b>{noVendor > 0 && `, and ${num(noVendor)} still need a vendor`}.</> : loading ? "Working out the shortages…" : "Nothing to order here."}
        {note}
      </p>
      {children}{excel}
      <Button disabled={!lines.length} onClick={() => { onPrepare(lines); nav("/purchase?tab=create-po"); }}><ShoppingCart className="h-4 w-4" /> Prepare {pos ? plural(pos, "PO") : "POs"}</Button>
    </div>
  );
}

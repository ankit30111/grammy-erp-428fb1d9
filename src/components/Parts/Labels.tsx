import { useState } from "react";
import { Loader2, Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Segmented } from "@/components/ui/segmented";
import { Field } from "@/components/Plans/fields";
import { num, plural } from "@/hooks/usePlans";
import { LABEL_SIZES, type LabelPart, type LabelSize, labelsPdf } from "@/lib/labels";

/** Labels for the shelf or the box. Scanning one opens the part. */
export function LabelsDialog({ parts, onClose }: { parts: LabelPart[]; onClose: () => void }) {
  const [size, setSize] = useState<LabelSize>("a4"), [copies, setCopies] = useState("1"), [busy, setBusy] = useState(false), n = Math.min(200, Math.max(1, Math.round(+copies) || 1)), total = n * parts.length;
  const print = async () => {
    const tab = window.open("", "_blank"); setBusy(true); // opened by the click itself, so it is not blocked
    try { const url = URL.createObjectURL(await labelsPdf(parts, size, n)); if (tab) tab.location.href = url; else window.location.href = url; onClose(); } catch (e: any) { tab?.close(); toast.error(e?.message ?? "The labels could not be made"); } setBusy(false);
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent className="max-w-md">
      <DialogHeader><DialogTitle>Print labels</DialogTitle><DialogDescription>{parts.length === 1 ? `${parts[0].part_code} ${parts[0].name}` : `${num(parts.length)} parts`}. Scan a label with the ERP or any phone camera to open the part, its stock, drawing and IQC sheet.</DialogDescription></DialogHeader>
      <div className="space-y-4"><Segmented label="Label size" value={size} onChange={setSize} options={Object.entries(LABEL_SIZES) as [LabelSize, string][]} /><Field label="Copies of each" type="number" min={1} max={200} value={copies} onChange={(e) => setCopies(e.target.value)} /></div>
      <DialogFooter><Button disabled={busy || !parts.length || total > 5000} onClick={print}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />} {busy ? "Making them…" : `Open ${plural(total, "label")} to print`}</Button></DialogFooter>
    </DialogContent></Dialog>
  );
}

import { useEffect, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { cn } from "@/lib/utils";
import { PaperPicture, type usePaper } from "./Paper";

export interface SidePaper { id: string; label: string; what: string; file: File; paper: ReturnType<typeof usePaper> }
/** The papers a form is filled from, in front of the person: beside the form on a computer, above it and foldable on a phone. The one that was added last is shown. */
export function PaperSide({ papers }: { papers: SidePaper[] }) {
  const [at, setAt] = useState(""), [open, setOpen] = useState(true), last = papers.map((p) => `${p.id}${p.file.name}${p.file.size}`), key = last.join("|"), [seen, setSeen] = useState<string[]>([]);
  useEffect(() => { const fresh = papers.find((_, i) => !seen.includes(last[i])); setSeen(last); if (fresh) { setAt(fresh.id); setOpen(true); } }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const p = papers.find((x) => x.id === at) ?? papers[0]; if (!p) return null;
  return (
    <div data-paper-side className="min-w-0 space-y-2 lg:sticky lg:top-0 lg:self-start">
      <div className="flex items-center justify-between gap-2">{papers.length > 1 ? <Segmented label="Which paper" value={p.id} onChange={setAt} options={papers.map((x) => [x.id, x.label] as const)} /> : <b className="text-sm font-medium">{p.label}</b>}
        <Button type="button" size="sm" variant="ghost" className="lg:hidden" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? <><ChevronUp className="h-4 w-4" /> Fold up</> : <><ChevronDown className="h-4 w-4" /> Show the paper</>}</Button></div>
      <div className={cn(!open && "hidden lg:block")}><PaperPicture key={p.id} file={p.file} doc={p.paper.doc} busy={p.paper.busy} problem={p.paper.problem} what={p.what} /></div>
    </div>
  );
}

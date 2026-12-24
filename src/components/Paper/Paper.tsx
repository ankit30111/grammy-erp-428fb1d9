import { type ReactNode, useEffect, useState } from "react";
import { AlertTriangle, FileUp, Loader2, ZoomIn, ZoomOut } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { PoFile } from "@/lib/po/openFile";
import { DOC_ACCEPT, docFileProblem } from "@/lib/uploads";
import { cn } from "@/lib/utils";

/**
 * Filling a form from a printed sheet: a PDF or a photo is read here in the browser, its picture stays beside the form,
 * and the person compares and saves. Every form that is typed from paper uses this. Nothing is sent to a service.
 */
export function usePaper(file: File | undefined, onRead: (d: PoFile) => void) {
  const [busy, setBusy] = useState(""), [doc, setDoc] = useState<PoFile | null>(null), [problem, setProblem] = useState("");
  useEffect(() => {
    if (!file) { setDoc(null); setProblem(""); return; }
    let live = true, pictures: string[] = [];
    setDoc(null); setProblem(""); setBusy("Opening the file");
    (async () => {
      try {
        const { openPoFile } = await import("@/lib/po/openFile"), d = await openPoFile(file, (s) => live && setBusy(s));
        pictures = d.pages.map((p) => p.picture); if (!live) return pictures.forEach((u) => URL.revokeObjectURL(u));
        setDoc(d); setProblem(d.problem ?? ""); onRead(d);
      } catch (e: any) { if (live) setProblem(e?.message ?? "The file could not be read"); } finally { if (live) setBusy(""); }
    })();
    return () => { live = false; pictures.forEach((u) => URL.revokeObjectURL(u)); };
    // onRead is taken as it is when the file is chosen
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);
  return { busy, doc, problem };
}

export const Note = ({ children, className }: { children: ReactNode; className?: string }) => <p className={cn("flex gap-1.5 text-xs text-warning", className)}><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span className="min-w-0">{children}</span></p>;

/** The sheet as it is, to compare with. */
export function PaperPicture({ file, doc, busy, problem, what }: { file: File; doc: PoFile | null; busy: string; problem: string; what: string }) {
  const [big, setBig] = useState(false);
  return (
    <div className="min-w-0 space-y-2 lg:sticky lg:top-0 lg:self-start">
      <div className="flex items-center justify-between gap-2 text-sm"><span className="min-w-0 truncate text-muted-foreground" title={file.name}>{file.name}</span>
        {doc && <Button type="button" size="sm" variant="ghost" onClick={() => setBig(!big)}>{big ? <><ZoomOut className="h-4 w-4" /> Smaller</> : <><ZoomIn className="h-4 w-4" /> Larger</>}</Button>}</div>
      <div className="h-[34vh] overflow-auto rounded-md border bg-muted/40 lg:h-[58vh]" data-po-picture>
        {doc ? doc.pages.map((p, i) => <img key={p.picture} src={p.picture} alt={`Page ${i + 1} of the ${what}`} className={cn("block", big ? "w-[190%] max-w-none" : "w-full", i > 0 && "border-t")} />)
          : <p className="flex h-full items-center justify-center gap-2 p-6 text-center text-sm text-muted-foreground" role="status">{busy ? <><Loader2 className="h-4 w-4 animate-spin" /> {busy}</> : problem}</p>}
      </div>
    </div>
  );
}

/** Choose the sheet, or take its photo with the phone. */
export function PaperButton({ label, name, onFile, size = "sm", className }: { label: string; name: string; onFile: (f: File) => void; size?: "sm" | "default"; className?: string }) {
  return (
    <Button asChild size={size} variant="outline" className={cn("cursor-pointer", className)}><label><FileUp className="h-4 w-4" /> {label}
      <input type="file" className="sr-only" accept={DOC_ACCEPT} aria-label={name} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (!f) return; const p = docFileProblem(f); if (p) toast.error(p); else onFile(f); }} /></label></Button>
  );
}

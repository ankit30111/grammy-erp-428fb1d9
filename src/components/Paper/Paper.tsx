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

/** The files that are fit to be opened. What is wrong with the others is said. */
export const goodFiles = (list: Iterable<File> | null | undefined, extra: string[] = []) => [...(list ?? [])].filter((f) => { const p = docFileProblem(f, extra); if (p) toast.error(`${f.name}: ${p}`); return !p; });

/** Many papers for one form: the first is open, the others wait. After each save the next one opens by itself. */
export function usePaperStack(open: (f: File | undefined) => void) {
  const [waiting, setWaiting] = useState<File[]>([]), [total, setTotal] = useState(0);
  const next = () => { open(waiting[0]); setWaiting(waiting.slice(1)); if (!waiting.length) setTotal(0); };
  return { waiting, at: total - waiting.length, total, next, choose: (files: File[], busy: boolean) => { if (!files.length) return; if (busy) { setWaiting([...waiting, ...files]); setTotal(Math.max(total, 1) + files.length); } else { open(files[0]); setWaiting(files.slice(1)); setTotal(files.length); } }, stop: () => { setWaiting([]); setTotal(0); open(undefined); } };
}
export const StackBar = ({ stack, what }: { stack: ReturnType<typeof usePaperStack>; what: string }) => stack.total < 2 ? null : (
  <div data-paper-stack className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md bg-primary/10 px-3 py-2 text-sm"><b className="font-medium">{what} {stack.at} of {stack.total}</b><span className="min-w-0 flex-1 truncate text-muted-foreground">{stack.waiting.length ? `Next: ${stack.waiting[0].name}` : "The last one"}</span>
    <button type="button" className="underline underline-offset-2" onClick={stack.next}>{stack.waiting.length ? "Skip this one" : "Leave it out"}</button><button type="button" className="text-muted-foreground underline underline-offset-2" onClick={stack.stop}>Stop</button></div>);

/** Choose the sheets, one or many, or take a photo with the phone. */
export function PaperButton({ label, name, onFiles, size = "sm", className }: { label: string; name: string; onFiles: (f: File[]) => void; size?: "sm" | "default"; className?: string }) {
  return (
    <Button asChild size={size} variant="outline" className={cn("cursor-pointer", className)}><label><FileUp className="h-4 w-4" /> {label}
      <input type="file" multiple className="sr-only" accept={DOC_ACCEPT} aria-label={name} onChange={(e) => { const f = goodFiles(e.target.files); e.target.value = ""; if (f.length) onFiles(f); }} /></label></Button>
  );
}

import { type PointerEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { AlertTriangle, Crop, FileUp, Loader2, RotateCcw, RotateCw, ScanText, ZoomIn, ZoomOut } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { Again, PoFile } from "@/lib/po/openFile";
import { DOC_ACCEPT, docFileProblem } from "@/lib/uploads";
import { cn } from "@/lib/utils";

/**
 * Filling a form from a printed sheet: a PDF or a photo is read here in the browser, its picture stays beside the form,
 * and the person compares and saves. Every form that is typed from paper uses this. Nothing is sent to a service.
 */
export function usePaper(file: File | undefined, onRead: (d: PoFile) => void) {
  const [busy, setBusy] = useState(""), [doc, setDoc] = useState<PaperDoc | null>(null), [problem, setProblem] = useState(""), use = useRef(onRead); use.current = onRead;
  useEffect(() => {
    if (!file) { setDoc(null); setProblem(""); return; }
    let live = true, typed = false, pictures: string[] = []; const drop = () => { pictures.forEach((u) => URL.revokeObjectURL(u)); pictures = []; };
    // what the person has entered since the first reading is never replaced by a later one without asking
    const touch = (e: Event) => { if (e.type === "input" || (e.target as HTMLElement | null)?.closest?.('[role="option"]')) typed = true; }; document.addEventListener("input", touch, true); document.addEventListener("click", touch, true);
    setDoc(null); setProblem(""); setBusy("Opening the file");
    const read = async (again?: Again) => {
      const { openPoFile } = await import("@/lib/po/openFile"), said = (s: string) => { if (!live) return; if (again) setDoc((d) => d && { ...d, step: s }); else setBusy(s); }, d = await openPoFile(file, said, again), fresh = d.pages.map((p) => p.picture);
      if (!live) { fresh.forEach((u) => URL.revokeObjectURL(u)); return null; } drop(); pictures = fresh; setProblem(d.problem ?? ""); return d;
    };
    const closer = async (how: Again, asked: boolean) => {
      setDoc((d) => d && { ...d, step: "Reading more closely", better: undefined }); let d: PoFile | null = null; try { d = await read(how); } catch (e: any) { if (live) setProblem(e?.message ?? "The file could not be read"); }
      if (!live) return; if (!d) return setDoc((x) => x && { ...x, step: undefined }); const got = d, fill = () => { typed = false; use.current(got); setDoc((x) => x && { ...x, better: undefined }); };
      setDoc({ ...got, again: (h) => void closer(h, true), better: typed && !asked ? fill : undefined }); if (!typed || asked) fill();
    };
    (async () => {
      try { const d = await read(); if (!d) return; setDoc({ ...d, again: (h) => void closer(h, true) }); typed = false; use.current(d); if (d.more) { setBusy(""); await closer({}, false); } }
      catch (e: any) { if (live) setProblem(e?.message ?? "The file could not be read"); } finally { if (live) setBusy(""); }
    })();
    return () => { live = false; drop(); document.removeEventListener("input", touch, true); document.removeEventListener("click", touch, true); };
  }, [file]);
  return { busy, doc, problem };
}
/** again: reads the paper once more, closer. step: it is doing that now. better: a closer reading is ready, but the person has typed already. */
export interface PaperDoc extends PoFile { again?: (how: Again) => void; step?: string; better?: () => void }

export const Note = ({ children, className }: { children: ReactNode; className?: string }) => <p className={cn("flex gap-1.5 text-xs text-warning", className)}><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span className="min-w-0">{children}</span></p>;

/** The sheet as it is, to compare with. A photo can be read again, turned, or cut to the paper. */
export function PaperPicture({ file, doc, busy, problem, what }: { file: File; doc: PaperDoc | null; busy: string; problem: string; what: string }) {
  const [big, setBig] = useState(false), [cutting, setCutting] = useState(false), can = !!doc?.scan && !!doc.again && !doc.step;
  return (
    <div className="min-w-0 space-y-2 lg:sticky lg:top-0 lg:self-start">
      <div className="flex items-center justify-between gap-2 text-sm"><span className="min-w-0 truncate text-muted-foreground" title={file.name}>{file.name}</span>
        {doc && <Button type="button" size="sm" variant="ghost" onClick={() => setBig(!big)}>{big ? <><ZoomOut className="h-4 w-4" /> Smaller</> : <><ZoomIn className="h-4 w-4" /> Larger</>}</Button>}</div>
      <div className="h-[34vh] overflow-auto rounded-md border bg-muted/40 lg:h-[58vh]" data-po-picture>
        {doc ? doc.pages.map((p, i) => <Page key={i} src={p.picture} alt={`Page ${i + 1} of the ${what}`} className={cn(big ? "w-[190%] max-w-none" : "w-full", i > 0 && "border-t")} onFrame={cutting ? (frame) => { setCutting(false); doc.again?.({ frame }); } : undefined} />)
          : <p className="flex h-full items-center justify-center gap-2 p-6 text-center text-sm text-muted-foreground" role="status">{busy ? <><Loader2 className="h-4 w-4 animate-spin" /> {busy}</> : problem}</p>}
      </div>
      {doc?.step && <p role="status" className="flex items-center gap-2 text-sm text-primary"><Loader2 className="h-4 w-4 animate-spin" /> {doc.step}…</p>}
      {doc?.better && <p className="flex flex-wrap items-center gap-2 rounded-md bg-primary/10 px-3 py-2 text-sm">It was read more closely now. <Button type="button" size="sm" variant="outline" onClick={doc.better}>Fill it in</Button></p>}
      {can && <div data-read-again className="flex flex-wrap items-center gap-1.5"><Button type="button" size="sm" variant="outline" onClick={() => doc!.again!({})}><ScanText className="h-4 w-4" /> Read again</Button>
        <Button type="button" size="icon" variant="ghost" className="h-9 w-9" aria-label="Turn left and read" title="Turn left and read" onClick={() => doc!.again!({ turn: -90 })}><RotateCcw className="h-4 w-4" /></Button><Button type="button" size="icon" variant="ghost" className="h-9 w-9" aria-label="Turn right and read" title="Turn right and read" onClick={() => doc!.again!({ turn: 90 })}><RotateCw className="h-4 w-4" /></Button>
        {doc!.pages.length === 1 && <Button type="button" size="sm" variant="ghost" aria-pressed={cutting} onClick={() => setCutting(!cutting)}><Crop className="h-4 w-4" /> {cutting ? "Cancel" : "Only a part"}</Button>}
        {cutting && <p className="w-full text-sm text-muted-foreground">Draw a frame around the paper, from corner to corner.</p>}</div>}
    </div>
  );
}
/** One page. With onFrame a finger or the mouse draws a frame on it. */
function Page({ src, alt, className, onFrame }: { src: string; alt: string; className: string; onFrame?: (f: NonNullable<Again["frame"]>) => void }) {
  const [a, setA] = useState<number[] | null>(null), [b, setB] = useState([0, 0]), at = (e: PointerEvent) => { const r = e.currentTarget.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height].map((v) => Math.max(0, Math.min(1, v))); };
  const f = a && { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) }, pc = (n: number) => `${n * 100}%`;
  return (<div className={cn("relative", className)}><img src={src} alt={alt} draggable={false} className="block w-full" />
    {onFrame && <div data-frame className="absolute inset-0 cursor-crosshair touch-none bg-foreground/10" onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setA(at(e)); setB(at(e)); }} onPointerMove={(e) => { if (a) setB(at(e)); }} onPointerUp={() => { if (f && f.w > 0.08 && f.h > 0.05) onFrame(f); setA(null); }}>
      {f && <div className="absolute border-2 border-primary bg-primary/10" style={{ left: pc(f.x), top: pc(f.y), width: pc(f.w), height: pc(f.h) }} />}</div>}</div>);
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

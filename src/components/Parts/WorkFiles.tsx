import { useEffect, useState } from "react";
import { Download, Eye, FileText, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Loading } from "@/components/ui/meter";
import { Progress } from "@/components/ui/progress";
import { dmy } from "@/hooks/usePlans";
import { fmtSize } from "@/hooks/useSoftwareReleases";
import { getWorkFile, useUploadShare, useWorkFileMutations, useWorkFiles, WORK_ACCEPT, WORK_FORMATS, WORK_KINDS, type WorkFile, type WorkKind, workLabel, workType } from "@/hooks/useWorkFiles";
import { cn } from "@/lib/utils";
import { saveBlob } from "@/lib/zip";

/** The finished good, and its model when it has more brands: a file can be for all of them. */
export interface WorkPart { id: string; part_code: string; model_id?: string | null }
const modelCode = (p: WorkPart) => p.part_code.replace(/-[A-Z]{2}$/, "");

async function save(f: WorkFile) {
  const note = toast.loading(`Downloading ${f.file_name}`);
  try {
    saveBlob(await getWorkFile(f, (done) => { if (f.file_size > 5e6) toast.loading(`Downloading ${f.file_name}: ${Math.min(100, Math.round((done / f.file_size) * 100))}%`, { id: note }); }), f.file_name);
    toast.success(`${f.file_name} is in your downloads`, { id: note });
  } catch (e) { toast.error((e as Error).message, { id: note }); }
}

/** Work Instruction and Workflow Chart, beside the other documents of a finished good. */
export function WorkFileButtons({ part, canEdit }: { part: WorkPart; canEdit: boolean }) {
  const [open, setOpen] = useState<WorkKind | null>(null);
  return (
    <>
      {WORK_KINDS.map(({ kind, label }) => <WorkButton key={kind} part={part} kind={kind} label={label} canEdit={canEdit} onOpen={() => setOpen(kind)} />)}
      {open && <WorkFileWindow part={part} kind={open} canEdit={canEdit} onClose={() => setOpen(null)} />}
    </>
  );
}

function WorkButton({ part, kind, label, canEdit, onOpen }: { part: WorkPart; kind: WorkKind; label: string; canEdit: boolean; onOpen: () => void }) {
  const files = useWorkFiles(part.id, part.model_id), share = useUploadShare(part.id, kind), { current } = files.of(kind);
  if (share !== undefined) return <Button type="button" variant="outline" size="sm" onClick={onOpen}><Upload /> {label} {Math.round(share * 100)}%</Button>;
  if (current) return <Button type="button" variant="outline" size="sm" onClick={onOpen}><FileText /> {label}</Button>;
  const look = "inline-flex h-9 items-center gap-1.5 rounded-md border border-dashed px-3 text-sm text-muted-foreground";
  if (files.isLoading || !canEdit) return <span title={`${label} not uploaded`} className={look}><FileText className="h-4 w-4" /> {label} {!files.isLoading && <span className="text-destructive">missing</span>}</span>;
  return <button type="button" onClick={onOpen} className={cn(look, "transition-colors hover:border-primary hover:text-foreground")}><Upload className="h-4 w-4" /> {label} <span className="text-destructive">missing</span></button>;
}

/** The same two in the edit form's list of documents. They open the same window and are saved there at once. */
export function WorkFileRows({ part }: { part: WorkPart }) {
  const [open, setOpen] = useState<WorkKind | null>(null), files = useWorkFiles(part.id, part.model_id);
  return (
    <>
      {WORK_KINDS.map(({ kind, label }) => { const { current } = files.of(kind); return (
        <div key={kind} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
          <FileText className="h-5 w-5 shrink-0 text-muted-foreground" />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium">{label} <span className="font-normal text-muted-foreground">(any size, saved at once)</span></div>
            <div className="truncate text-xs">{current ? <span className="text-muted-foreground">{current.file_name}</span> : !files.isLoading && <span className="text-destructive">Missing</span>}</div>
          </div>
          <Button type="button" variant="outline" size="sm" className="h-8" onClick={() => setOpen(kind)}>{current ? "Open" : <><Upload className="h-4 w-4" /> Upload</>}</Button>
        </div>); })}
      {open && <WorkFileWindow part={part} kind={open} canEdit onClose={() => setOpen(null)} />}
    </>
  );
}

function WorkFileWindow({ part, kind, canEdit, onClose }: { part: WorkPart; kind: WorkKind; canEdit: boolean; onClose: () => void }) {
  const label = workLabel(kind), files = useWorkFiles(part.id, part.model_id), { current, older } = files.of(kind), share = useUploadShare(part.id, kind);
  const m = useWorkFileMutations(), model = part.model_id && part.model_id !== part.id ? part.model_id : null;
  const [all, setAll] = useState(false), [over, setOver] = useState(false), [sure, setSure] = useState("");
  const forAll = (f: WorkFile) => !!model && f.part_id === model;
  const pick = (file?: File | null) => { if (file) m.upload.mutate({ partId: part.id, forId: all && model ? model : part.id, code: all && model ? modelCode(part) : part.part_code, kind, file }); };
  const line = (f: WorkFile) => [fmtSize(f.file_size), `uploaded ${dmy(f.created_at)}`, forAll(f) && `for all brands of ${modelCode(part)}`].filter(Boolean).join(", ");
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[92vh] max-w-4xl flex-col gap-4 overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-x-3 gap-y-1 pr-6"><span className="font-mono">{part.part_code}</span> {label}</DialogTitle>
          <DialogDescription>{current ? "The newest file is the one in use." : files.isLoading ? "" : "Nothing uploaded yet."}</DialogDescription>
        </DialogHeader>
        {current && (
          <div className="flex flex-wrap items-center gap-3 rounded-lg border p-3">
            <FileText className="h-6 w-6 shrink-0 text-primary" />
            <div className="min-w-0 flex-1 basis-48"><p className="break-words text-sm font-medium">{current.file_name}</p><p className="text-sm text-muted-foreground">{line(current)}</p></div>
            <Button size="sm" onClick={() => save(current)}><Download /> Download</Button>
          </div>
        )}
        {current && workType(current.file_name) && <Preview key={current.id} f={current} />}
        {share !== undefined ? (
          <div className="space-y-2 rounded-lg border p-4"><p className="text-sm">Uploading, {Math.round(share * 100)}%. You can close this window, but keep the ERP open.</p><Progress value={share * 100} aria-label="Upload" /></div>
        ) : canEdit && (
          <div className="space-y-2">
            <label onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files[0]); }}
              className={cn("flex cursor-pointer flex-col items-center gap-1 rounded-lg border border-dashed px-4 text-center transition-colors focus-within:ring-2 focus-within:ring-ring hover:bg-accent/60", current ? "py-4" : "py-9", over && "border-primary bg-accent")}>
              <span className="flex items-center gap-2 font-medium"><Upload className="h-4 w-4" /> {current ? "Upload a new version" : `Upload the ${label.toLowerCase()}`}</span>
              <span className="text-sm text-muted-foreground">{WORK_FORMATS}. Big files are fine.</span>
              <input type="file" accept={WORK_ACCEPT} aria-label={`Choose the ${label.toLowerCase()}`} className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; pick(f); }} />
            </label>
            {model && <label className="flex w-fit cursor-pointer items-center gap-2 text-sm"><Checkbox checked={all} onCheckedChange={(v) => setAll(!!v)} /> For all brands of {modelCode(part)}</label>}
          </div>
        )}
        {older.length > 0 && (
          <div className="space-y-1">
            <p className="text-sm font-medium text-muted-foreground">Older versions</p>
            <ul className="divide-y rounded-lg border">
              {older.map((f) => (
                <li key={f.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                  <div className="min-w-0 flex-1 basis-48"><p className="break-words text-sm">{f.file_name}</p><p className="text-xs text-muted-foreground">{line(f)}</p></div>
                  <Button variant="ghost" size="sm" onClick={() => save(f)}><Download /> Download</Button>
                  {canEdit && <Button variant={sure === f.id ? "destructive" : "ghost"} size="sm" disabled={m.remove.isPending} onClick={() => (sure === f.id ? m.remove.mutate(f) : setSure(f.id))}><Trash2 /> {sure === f.id ? "Click again to delete" : "Delete"}</Button>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Shown right here when the browser can: at once when it is one piece, on a click when it is very big. */
function Preview({ f }: { f: WorkFile }) {
  const [show, setShow] = useState(f.paths.length === 1), [url, setUrl] = useState(""), [done, setDone] = useState(0), [failed, setFailed] = useState(""), type = workType(f.file_name)!;
  useEffect(() => {
    if (!show) return;
    let live = true, made = "";
    getWorkFile(f, (n) => live && setDone(n)).then((b) => { if (live) { made = URL.createObjectURL(b); setUrl(made); } }, (e) => live && setFailed((e as Error).message));
    return () => { live = false; if (made) URL.revokeObjectURL(made); };
  }, [show, f]);
  if (!show) return <Button variant="outline" className="w-fit" onClick={() => setShow(true)}><Eye /> Show it here</Button>;
  if (failed) return <p className="text-sm text-destructive">{failed}</p>;
  if (!url) return <Loading className="justify-center py-12">{f.file_size > 5e6 ? `Loading, ${Math.min(100, Math.round((done / f.file_size) * 100))}%` : undefined}</Loading>;
  if (type.startsWith("image")) return <img src={url} alt={f.file_name} className="mx-auto max-h-[58vh] rounded-lg object-contain" />;
  if (type.startsWith("video")) return <video src={url} controls className="mx-auto max-h-[58vh] w-full rounded-lg" />;
  return <iframe src={url} title={f.file_name} className="hidden h-[58vh] w-full shrink-0 rounded-lg border bg-white sm:block" />;
}

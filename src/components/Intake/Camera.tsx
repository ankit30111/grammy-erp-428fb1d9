import { useEffect, useMemo, useRef, useState } from "react";
import { Camera as CameraIcon, Check, FolderOpen, Loader2, ScanLine, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { onePaper } from "@/lib/intake/photos";
import { useTray } from "@/lib/intake/tray";
import { Scanner } from "./Scanner";

const touch = () => typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
const tell = (name: string, detail?: unknown) => window.dispatchEvent(new CustomEvent(name, { detail }));

/** In the top bar: opens the intake window, with the files that wait in it. The number says how many. What the window's buttons start (camera, scanner, choosing files) lives here. */
export function IntakeButton() {
  const files = useRef<HTMLInputElement>(null), camera = useRef<HTMLInputElement>(null), [photos, setPhotos] = useState<File[]>([]), [scan, setScan] = useState(false), [busy, setBusy] = useState(false), waiting = useTray().length;
  useEffect(() => { const u = new URL(location.href); if (u.searchParams.get("scan") !== "1") return; u.searchParams.delete("scan"); history.replaceState(history.state, "", u); setScan(true); }, []);
  useEffect(() => { const does: Record<string, () => void> = { "erp-scan": () => setScan(true), "erp-camera": () => camera.current?.click(), "erp-choose": () => files.current?.click() }; for (const [k, f] of Object.entries(does)) window.addEventListener(k, f); return () => { for (const [k, f] of Object.entries(does)) window.removeEventListener(k, f); }; }, []);
  const thumbs = useMemo(() => photos.map((f) => URL.createObjectURL(f)), [photos]); useEffect(() => () => thumbs.forEach((u) => URL.revokeObjectURL(u)), [thumbs]);
  const read = async () => { setBusy(true); try { const file = await onePaper(photos); setPhotos([]); tell("erp-files", [file]); tell("erp-photo"); } catch (e: any) { toast.error(e?.message ?? "The photo could not be used"); } setBusy(false); };
  return (<>
    <Button variant="outline" className="relative" title="Upload any file, or drop it anywhere" aria-label={waiting ? `Upload, ${waiting === 1 ? "1 file is" : `${waiting} files are`} waiting` : "Upload"} onClick={() => tell("erp-intake")}><Upload className="h-4 w-4" /> <span className="hidden sm:inline">Upload</span>
      {waiting > 0 && <span data-upload-count aria-hidden className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-xs font-semibold text-primary-foreground sm:static">{waiting}</span>}</Button>
    <input ref={files} type="file" multiple className="sr-only" tabIndex={-1} aria-label="Upload any file" onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; if (f.length) tell("erp-files", f); }} />
    <input ref={camera} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-label="Take a photo" onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; setPhotos((p) => [...p, ...f]); }} />
    {photos.length > 0 && <Dialog open onOpenChange={(o) => !o && setPhotos([])}><DialogContent className="max-w-md" data-photos>
      <DialogHeader><DialogTitle>{photos.length === 1 ? "1 page" : `${photos.length} pages of one paper`}</DialogTitle><DialogDescription>Has the paper more pages? Take them too, then read it.</DialogDescription></DialogHeader>
      <ul className="flex flex-wrap gap-2">{thumbs.map((u, i) => <li key={u} className="relative"><img src={u} alt={`Page ${i + 1}`} className="h-32 w-24 rounded-md border object-cover" /><button type="button" aria-label={`Remove page ${i + 1}`} className="absolute -right-2 -top-2 rounded-full border bg-card p-1 shadow" onClick={() => setPhotos(photos.filter((_, j) => j !== i))}><X className="h-3.5 w-3.5" /></button></li>)}</ul>
      <DialogFooter className="gap-2"><Button variant="outline" disabled={busy} onClick={() => camera.current?.click()}><CameraIcon className="h-4 w-4" /> Next page</Button><Button disabled={busy} onClick={read}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Read it</Button></DialogFooter>
    </DialogContent></Dialog>}
    {scan && <Scanner onClose={() => setScan(false)} />}
  </>);
}

/** Every way to bring a file in, in the intake window. */
export function IntakeWays({ first }: { first?: boolean }) {
  const phone = touch(), size = first ? "default" : "sm";
  return (<div className="flex flex-wrap gap-2">
    <Button size={size} variant={first && !phone ? "default" : "outline"} onClick={() => tell("erp-choose")}>{first ? <FolderOpen className="h-4 w-4" /> : <Upload className="h-4 w-4" />} {first ? "Choose files" : "Add more files"}</Button>
    {phone && <Button size={size} variant={first ? "default" : "outline"} onClick={() => tell("erp-camera")}><CameraIcon className="h-4 w-4" /> Take a photo of a paper</Button>}
    {phone && first && <Button variant="outline" onClick={() => { tell("erp-intake-close"); tell("erp-scan"); }}><ScanLine className="h-4 w-4" /> Scan a part label</Button>}
  </div>);
}

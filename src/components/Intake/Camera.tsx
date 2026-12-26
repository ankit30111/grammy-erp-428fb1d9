import { useEffect, useMemo, useRef, useState } from "react";
import { Camera as CameraIcon, Check, FolderOpen, Loader2, ScanLine, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { onePaper } from "@/lib/intake/photos";
import { Scanner } from "./Scanner";

const touch = () => typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
const tell = (name: string, detail?: unknown) => window.dispatchEvent(new CustomEvent(name, { detail }));

/** In the top bar. With a mouse: choose files. On a phone: take a photo, scan a label, or choose files. */
export function IntakeButton() {
  const files = useRef<HTMLInputElement>(null), camera = useRef<HTMLInputElement>(null), [photos, setPhotos] = useState<File[]>([]), [scan, setScan] = useState(false), [busy, setBusy] = useState(false);
  useEffect(() => { const u = new URL(location.href); if (u.searchParams.get("scan") !== "1") return; u.searchParams.delete("scan"); history.replaceState(history.state, "", u); setScan(true); }, []);
  useEffect(() => { const on = () => setScan(true); window.addEventListener("erp-scan", on); return () => window.removeEventListener("erp-scan", on); }, []);
  const thumbs = useMemo(() => photos.map((f) => URL.createObjectURL(f)), [photos]); useEffect(() => () => thumbs.forEach((u) => URL.revokeObjectURL(u)), [thumbs]);
  const read = async () => { setBusy(true); try { const file = await onePaper(photos); setPhotos([]); tell("erp-files", [file]); tell("erp-photo"); } catch (e: any) { toast.error(e?.message ?? "The photo could not be used"); } setBusy(false); };
  const face = <><Upload className="h-4 w-4" /> <span className="hidden sm:inline">Upload</span></>;
  return (<>
    {touch() ? <DropdownMenu><DropdownMenuTrigger asChild><Button variant="outline" aria-label="Photo, scan or upload">{face}</Button></DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60 [&_[role=menuitem]]:min-h-11 [&_[role=menuitem]]:gap-3"><DropdownMenuItem onSelect={() => camera.current?.click()}><CameraIcon className="h-4 w-4" /> Take a photo of a paper</DropdownMenuItem><DropdownMenuItem onSelect={() => setScan(true)}><ScanLine className="h-4 w-4" /> Scan a part label</DropdownMenuItem><DropdownMenuItem onSelect={() => files.current?.click()}><FolderOpen className="h-4 w-4" /> Choose files</DropdownMenuItem></DropdownMenuContent></DropdownMenu>
      : <Button variant="outline" title="Upload any file, or drop it anywhere" onClick={() => files.current?.click()}>{face}</Button>}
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

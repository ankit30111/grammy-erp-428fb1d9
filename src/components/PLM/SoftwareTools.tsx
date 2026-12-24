import { useState } from "react";
import { Download, FileCog, Pencil, Plus, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EmptyState, Loading } from "@/components/ui/meter";
import { Textarea } from "@/components/ui/textarea";
import { Chipset, ChipsetTool, getToolFile, TOOL_FILE_MAX_MB, ToolFile, toolLabel, useChipsetMutations, useChipsets } from "@/hooks/useChipsets";
import { useAsked } from "@/hooks/useAsked";
import { useSafeClose } from "@/hooks/useSafeClose";
import { fmtSize } from "@/hooks/useSoftwareReleases";
import { saveBlob } from "@/lib/zip";

const sel = "h-10 w-full min-w-0 rounded-md border border-input bg-card px-2 text-sm";
const WAYS = ["Serial port (UART)", "USB cable", "Pen drive", "SD card", "Over Bluetooth"];

/** The chipset family of an IC, with the possibility to add one that is not there yet. */
export function FamilySelect({ id, value, onChange, none = "No software goes into this IC" }: { id?: string; value: string | null; onChange: (id: string | null) => void; none?: string }) {
  const { data: families = [] } = useChipsets(), m = useChipsetMutations(), [name, setName] = useState<string | null>(null);
  const add = () => name?.trim() && m.addChipset.mutate(name, { onSuccess: (fresh) => { onChange(fresh); setName(null); } });
  return name === null ? (
    <select id={id} aria-label={id ? undefined : "Chipset"} className={sel} value={value ?? ""} onChange={(e) => (e.target.value === "__new" ? setName("") : onChange(e.target.value || null))}>
      <option value="">{none}</option>
      {families.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      <option value="__new">+ New chipset…</option>
    </select>
  ) : (
    <div className="flex gap-2">
      <Input autoFocus aria-label="Name of the new chipset" placeholder="e.g. Jieli" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} />
      <Button type="button" variant="outline" disabled={!name.trim() || m.addChipset.isPending} onClick={add}>Add</Button>
      <Button type="button" variant="ghost" onClick={() => setName(null)}>Cancel</Button>
    </div>
  );
}

/** Add or change one way of loading: the PC tool, its files and the steps. */
export function ToolForm({ tool, chipset, onClose }: { tool?: ChipsetTool; chipset?: string; onClose: () => void }) {
  const m = useChipsetMutations(), { data: families = [] } = useChipsets(), now = families.flatMap((c) => c.tools).find((t) => t.id === tool?.id);
  const [f, setF] = useState({ chipset_id: tool?.chipset_id ?? chipset ?? "", tool_name: tool?.tool_name ?? "", tool_version: tool?.tool_version ?? "", way: tool?.way ?? "", steps: tool?.steps ?? "" });
  const [files, setFiles] = useState<File[]>([]), [touched, setTouched] = useState(false), [busy, setBusy] = useState("");
  const set = (v: Partial<typeof f>) => { setTouched(true); setF((o) => ({ ...o, ...v })); }, close = useSafeClose(touched && !m.saveTool.isPending, onClose);
  const ok = !!f.chipset_id && !!(f.tool_name.trim() || f.way.trim());
  const pick = (list: FileList | null) => {
    const add = [...(list ?? [])], big = add.find((x) => x.size > TOOL_FILE_MAX_MB * 1048576);
    if (big) { toast.error(`${big.name} is ${fmtSize(big.size)}. One file can be up to ${TOOL_FILE_MAX_MB} MB.`); return; }
    if (add.length) { setTouched(true); setFiles((o) => [...o.filter((x) => !add.some((a) => a.name === x.name)), ...add]); }
  };
  const save = () => m.saveTool.mutate({ id: tool?.id, ...f, files, say: setBusy }, { onSuccess: () => { toast.success("Saved"); onClose(); }, onSettled: () => setBusy("") });
  return (
    <Dialog open onOpenChange={(o) => !o && !m.saveTool.isPending && close()}>
      <DialogContent className="max-h-[92vh] max-w-xl overflow-y-auto">
        <DialogHeader><DialogTitle>{tool ? `Change ${toolLabel(tool)}` : "Add a tool"}</DialogTitle><DialogDescription>It is offered only for ICs of this chipset.</DialogDescription></DialogHeader>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (ok && !m.saveTool.isPending) save(); }}>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="min-w-0"><Label htmlFor="tl-ch">Chipset</Label>{tool ? <p id="tl-ch" className="flex h-10 items-center font-medium">{families.find((c) => c.id === tool.chipset_id)?.name}</p> : <FamilySelect id="tl-ch" value={f.chipset_id} none="Choose the chipset" onChange={(v) => set({ chipset_id: v ?? "" })} />}</div>
            <div className="min-w-0"><Label htmlFor="tl-way">How it is loaded</Label><Input id="tl-way" list="tl-ways" value={f.way} placeholder="e.g. Serial port, pen drive" onChange={(e) => set({ way: e.target.value })} /><datalist id="tl-ways">{WAYS.map((w) => <option key={w} value={w} />)}</datalist></div>
            <div className="min-w-0"><Label htmlFor="tl-name">PC tool</Label><Input id="tl-name" value={f.tool_name} placeholder="e.g. MV Assistant" onChange={(e) => set({ tool_name: e.target.value })} /><p className="mt-1 text-xs text-muted-foreground">Leave empty when no PC tool is needed.</p></div>
            <div className="min-w-0"><Label htmlFor="tl-ver">Version of the tool</Label><Input id="tl-ver" value={f.tool_version} placeholder="e.g. 3.2" onChange={(e) => set({ tool_version: e.target.value })} /></div>
          </div>
          <div className="space-y-2">
            <Label>Files (EXE, driver, settings)</Label>
            {[...(now?.files ?? tool?.files ?? [])].map((x) => <FileRow key={x.id} f={x} onRemove={() => m.removeFile.mutate(x)} />)}
            {files.map((x) => <div key={x.name} className="flex items-center gap-2 rounded-md border border-dashed px-3 py-1.5 text-sm"><Upload className="h-4 w-4 shrink-0 text-muted-foreground" /><span className="min-w-0 flex-1 truncate">{x.name}</span><span className="text-xs text-muted-foreground">{fmtSize(x.size)}</span>
              <Button type="button" size="icon" variant="ghost" className="h-7 w-7" aria-label={`Leave out ${x.name}`} disabled={m.saveTool.isPending} onClick={() => setFiles(files.filter((y) => y !== x))}><Trash2 className="h-4 w-4" /></Button></div>)}
            <Button asChild type="button" variant="outline" className="w-full cursor-pointer"><label onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); pick(e.dataTransfer.files); }}><Upload className="h-4 w-4" /> Choose files, or drop them here<input type="file" multiple className="sr-only" aria-label="Tool files" onChange={(e) => { pick(e.target.files); e.target.value = ""; }} /></label></Button>
          </div>
          <div><Label htmlFor="tl-steps">Steps</Label><Textarea id="tl-steps" rows={4} value={f.steps} placeholder={"1. Connect the board\n2. Open the tool and choose the software file\n3. Press Start and wait for OK"} onChange={(e) => set({ steps: e.target.value })} /></div>
          <DialogFooter sticky className="items-center gap-2"><span className="mr-auto min-w-0 truncate text-sm text-muted-foreground" role="status">{busy && `Uploading ${busy}`}</span><Button type="button" variant="outline" disabled={m.saveTool.isPending} onClick={close}>Cancel</Button><Button type="submit" disabled={!ok || m.saveTool.isPending}>{m.saveTool.isPending ? "Saving…" : "Save"}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function FileRow({ f, onRemove }: { f: ToolFile; onRemove?: () => void }) {
  const [busy, setBusy] = useState(false), [sure, setSure] = useState(false);
  const get = async () => { setBusy(true); try { saveBlob(await getToolFile(f), f.file_name); } catch (e: any) { toast.error(e.message); } finally { setBusy(false); } };
  return (
    <div className="flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm">
      <FileCog className="h-4 w-4 shrink-0 text-muted-foreground" /><span className="min-w-0 flex-1 truncate" title={f.file_name}>{f.file_name}</span><span className="shrink-0 text-xs text-muted-foreground">{fmtSize(f.file_size)}</span>
      <Button type="button" size="icon" variant="ghost" className="h-7 w-7" aria-label={`Download ${f.file_name}`} disabled={busy} onClick={get}><Download className="h-4 w-4" /></Button>
      {onRemove && (sure ? <Button type="button" size="sm" variant="destructive" className="h-7 px-2" onClick={onRemove} onBlur={() => setSure(false)}>Remove</Button>
        : <Button type="button" size="icon" variant="ghost" className="h-7 w-7" aria-label={`Remove ${f.file_name}`} onClick={() => setSure(true)}><Trash2 className="h-4 w-4" /></Button>)}
    </div>
  );
}

/** Every chipset family with its ways of loading software. Everyone downloads; R&D, Management and Admin change. */
export function SoftwareTools({ canEdit }: { canEdit: boolean }) {
  const { data: families = [], isLoading } = useChipsets(), m = useChipsetMutations();
  const [form, setForm] = useState<{ tool?: ChipsetTool; chipset?: string } | null>(null), [rename, setRename] = useState<{ id: string; name: string } | null>(null), [sure, setSure] = useState("");
  useAsked("open", (id) => { const t = families.flatMap((c) => c.tools).find((x) => x.id === id); if (t && canEdit) setForm({ tool: t }); }, !isLoading);
  if (isLoading) return <Loading className="justify-center py-10" />;
  const card = (c: Chipset) => (
    <Card key={c.id} data-chipset={c.name}><CardContent className="space-y-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        {rename?.id === c.id ? (
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (rename.name.trim()) m.renameChipset.mutate(rename, { onSuccess: () => setRename(null) }); }}><Input autoFocus className="h-9" aria-label="Name of the chipset" value={rename.name} onChange={(e) => setRename({ ...rename, name: e.target.value })} /><Button type="submit" size="sm" className="h-9">Save</Button><Button type="button" size="sm" variant="ghost" className="h-9" onClick={() => setRename(null)}>Cancel</Button></form>
        ) : (
          <div className="min-w-0"><h2 className="flex items-center gap-1 text-lg font-semibold">{c.name}{canEdit && <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Rename ${c.name}`} onClick={() => setRename({ id: c.id, name: c.name })}><Pencil className="h-3.5 w-3.5" /></Button>}</h2>
            <p className="text-sm text-muted-foreground">{c.ics.length ? <>ICs: <span className="font-mono">{c.ics.map((i) => i.ic_number).sort().join(", ")}</span></> : "No IC of this chipset in the library yet"}</p></div>
        )}
        {canEdit && <div className="flex gap-2">{!c.tools.length && !c.ics.length && <Button size="sm" variant="ghost" onClick={() => m.removeChipset.mutate(c.id)}>Remove</Button>}<Button size="sm" variant="outline" onClick={() => setForm({ chipset: c.id })}><Plus className="h-4 w-4" /> Add a tool</Button></div>}
      </div>
      {c.tools.map((t) => (
        <div key={t.id} data-tool={toolLabel(t)} className="space-y-2 rounded-md border p-3">
          <div className="flex flex-wrap items-center gap-2"><span className="min-w-0 flex-1 font-medium">{toolLabel(t)}</span>
            {canEdit && <><Button size="sm" variant="outline" onClick={() => setForm({ tool: t })}>{t.files.length || !t.tool_name ? <><Pencil className="h-4 w-4" /> Change</> : <><Upload className="h-4 w-4" /> Upload files</>}</Button>
              {sure === t.id ? <Button size="sm" variant="destructive" onBlur={() => setSure("")} onClick={() => m.removeTool.mutate(t)}>Click again to delete</Button> : <Button size="icon" variant="ghost" className="h-9 w-9" aria-label={`Delete ${toolLabel(t)}`} onClick={() => setSure(t.id)}><Trash2 className="h-4 w-4" /></Button>}</>}
          </div>
          {t.files.map((f) => <FileRow key={f.id} f={f} />)}
          {!t.files.length && t.tool_name && <p className="text-sm text-destructive">The tool is not uploaded yet.</p>}
          {t.steps && <p className="whitespace-pre-wrap text-sm text-muted-foreground">{t.steps}</p>}
        </div>
      ))}
      {!c.tools.length && <p className="text-sm text-muted-foreground">No tool yet.</p>}
    </CardContent></Card>
  );
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><p className="max-w-2xl text-sm text-muted-foreground">The PC tools that put software into an IC. A product offers only the tools of its own chipset.</p>{canEdit && <Button onClick={() => setForm({})}><Plus className="h-4 w-4" /> Add a tool</Button>}</div>
      {families.length ? <div className="grid gap-4 lg:grid-cols-2">{families.map(card)}</div> : <EmptyState title="No tool yet" />}
      {form && <ToolForm {...form} onClose={() => setForm(null)} />}
    </div>
  );
}

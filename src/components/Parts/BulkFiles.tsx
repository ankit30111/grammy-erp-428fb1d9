import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Check, FileUp } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { goodFiles, Note } from "@/components/Paper/Paper";
import { Option, Pick, SearchPick } from "@/components/Plans/fields";
import { DOCS_FOR_TIER, PART_DOCS, usePartCategories, type PartDocKey } from "@/hooks/usePartCategories";
import { uploadDoc } from "@/hooks/useParts";
import { useWorkFileMutations, WORK_ACCEPT, WORK_KINDS, type WorkKind } from "@/hooks/useWorkFiles";
import { plural } from "@/hooks/usePlans";
import { useSafeClose } from "@/hooks/useSafeClose";
import { supabase } from "@/integrations/supabase/client";
import { DOC_ACCEPT } from "@/lib/uploads";

type Kind = PartDocKey | "image" | WorkKind;
const KINDS: [Kind, string, string, string][] = [["image", "Product image", "image_url", "images"], ...(Object.entries(PART_DOCS) as [PartDocKey, (typeof PART_DOCS)[PartDocKey]][]).map(([k, d]): [Kind, string, string, string] => [k, d.label, d.column, d.folder]), ...WORK_KINDS.map((w): [Kind, string, string, string] => [w.kind, w.label, "", ""])];
const isWork = (k: Kind): k is WorkKind => WORK_KINDS.some((w) => w.kind === k), WORK_TYPES = WORK_ACCEPT.split(",");
interface Part { id: string; part_code: string; name: string; category?: string | null; made_in_house?: boolean | null; [column: string]: any }
interface Line { id: number; file: File; part: string; state?: "saved" | string }
let lineNo = 0;
const plain = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]+/g, "-");

/** Drawings, images or checklists of many parts at once. The part is found by its code in the name of the file: "Y-185 mic wire.pdf". */
export function BulkFiles({ parts, first = [], as, onClose }: { parts: Part[]; first?: File[]; as?: string; onClose: () => void }) {
  const [kind, setKind] = useState<Kind>((as as Kind) ?? "spec"), work = useWorkFileMutations(), [replace, setReplace] = useState(false), [busy, setBusy] = useState(false), qc = useQueryClient(), { categories } = usePartCategories(), [, label, column, folder] = KINDS.find(([k]) => k === kind)!;
  const codes = [...parts].sort((a, b) => b.part_code.length - a.part_code.length), byId = new Map(parts.map((p) => [p.id, p]));
  const partOf = (name: string) => { const n = `-${plain(name.replace(/\.[a-z]+$/i, ""))}-`; return codes.find((p) => n.includes(`-${plain(p.part_code)}-`))?.id ?? ""; };
  const make = (files: File[]) => files.map((file): Line => ({ id: ++lineNo, file, part: partOf(file.name) })), [lines, setLines] = useState<Line[]>(() => make(first));
  const add = (list: Iterable<File> | null) => { const files = goodFiles(list, isWork(kind) ? WORK_TYPES : []); setLines((old) => [...old, ...make(files)]); };
  const tier = (p: Part) => (p.made_in_house ? "SUB_ASSEMBLED" : (categories.find((c) => c.prefix === p.category)?.tier ?? "PURCHASE")) as keyof typeof DOCS_FOR_TIER, finished = (p: Part) => tier(p) === "FINISHED" || p.source_type === "FINISHED_GOOD";
  const fits = (p?: Part) => !!p && (kind === "image" || (isWork(kind) ? finished(p) : DOCS_FOR_TIER[tier(p)].includes(kind as PartDocKey)));
  const twice = (l: Line) => !!l.part && lines.some((x) => x.part === l.part && x.id < l.id && x.state !== "out"), has = (l: Line) => !!column && !!byId.get(l.part)?.[column];
  const ready = lines.filter((l) => l.state !== "saved" && l.part && fits(byId.get(l.part)) && !twice(l) && (replace || !has(l))), close = useSafeClose(ready.length > 0 && !busy, onClose);
  const save = async () => {
    setBusy(true); let n = 0;
    for (const l of ready) try { if (isWork(kind)) { const p = byId.get(l.part)!; await work.upload.mutateAsync({ partId: p.id, forId: p.id, code: p.part_code, kind, file: l.file }); n++; setLines((all) => all.map((x) => (x.id === l.id ? { ...x, state: "saved" } : x))); continue; } const path = await uploadDoc(folder, l.file, l.part), { error } = await supabase.from("parts").update({ [column]: path } as any).eq("id", l.part).select("id").single(); if (error) throw error; n++; setLines((all) => all.map((x) => (x.id === l.id ? { ...x, state: "saved" } : x))); }
      catch (e: any) { setLines((all) => all.map((x) => (x.id === l.id ? { ...x, state: e?.message ?? "Not saved" } : x))); }
    setBusy(false); qc.invalidateQueries({ predicate: (q) => /^(parts|raw|files|wires)/.test(String(q.queryKey[0] ?? "")) }); if (n) toast.success(`${plural(n, "file")} saved`);
  };
  const options = parts.map((p): Option => [p.id, `${p.part_code} ${p.name}`]);
  return (
    <Dialog open onOpenChange={(o) => !o && close()}><DialogContent className="max-h-[94vh] max-w-3xl overflow-y-auto" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); add(e.dataTransfer.files); }}>
      <DialogHeader><DialogTitle>Upload files for many parts</DialogTitle><DialogDescription>The part is found by the code in the file name, for example "Y-185 mic wire.pdf".</DialogDescription></DialogHeader>
      <div className="flex flex-wrap items-end gap-3"><Pick className="w-56" label="What are these files" value={kind} onChange={(v) => setKind(v as Kind)} options={KINDS.map(([k, l]): Option => [k, l])} />
        <Button asChild variant="outline" className="h-10 cursor-pointer"><label><FileUp className="h-4 w-4" /> Choose files<input type="file" multiple className="sr-only" accept={isWork(kind) ? WORK_ACCEPT : DOC_ACCEPT} aria-label="Choose files for the parts" onChange={(e) => { add([...(e.target.files ?? [])]); e.target.value = ""; }} /></label></Button>
        {lines.some((l) => l.state !== "saved" && has(l)) && <label className="flex h-10 items-center gap-2 text-sm"><Checkbox checked={replace} onCheckedChange={(v) => setReplace(!!v)} /> Replace the ones on file</label>}</div>
      {!lines.length ? <p className="rounded-lg border border-dashed py-12 text-center text-sm text-muted-foreground">Choose the files, or drop them here. As many as you like.</p> : <ol className="divide-y rounded-lg border" data-bulk-files>{lines.map((l) => { const p = byId.get(l.part); return (
        <li key={l.id} className="grid items-center gap-x-4 gap-y-1.5 px-4 py-2.5 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"><span className="min-w-0 truncate" title={l.file.name}>{l.file.name}</span>
          {l.state === "saved" ? <span className="flex items-center gap-1.5 text-success"><Check className="h-4 w-4" /> Saved for {p?.part_code}</span> : <SearchPick small label={`Part of ${l.file.name}`} value={l.part} onChange={(part) => setLines((all) => all.map((x) => (x.id === l.id ? { ...x, part, state: undefined } : x)))} options={options} placeholder="Choose the part" />}
          {l.state !== "saved" && <span className="sm:col-span-2">{l.state ? <Note>{l.state}</Note> : !p ? <Note>No part code in the file name. Choose the part.</Note> : !fits(p) ? <Note>{p.part_code} has no {label}</Note> : twice(l) ? <Note>{p.part_code} is in this list twice. Only the first is saved.</Note> : has(l) && !replace ? <Note>{p.part_code} has a {label} already, so it is left as it is</Note> : null}</span>}</li>); })}</ol>}
      <DialogFooter sticky className="gap-2"><Button variant="outline" onClick={close}>Close</Button><Button disabled={!ready.length || busy} onClick={save}>{busy ? "Saving…" : `Save ${ready.length ? plural(ready.length, "file") : ""}`}</Button></DialogFooter>
    </DialogContent></Dialog>
  );
}

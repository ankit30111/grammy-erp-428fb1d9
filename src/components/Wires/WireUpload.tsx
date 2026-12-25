import { useMemo, useState } from "react";
import { Check, FileSpreadsheet, FileUp } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Loading } from "@/components/ui/meter";
import { goodFiles, Note, PaperPicture, usePaper } from "@/components/Paper/Paper";
import { Option, SearchPick } from "@/components/Plans/fields";
import { num, plural } from "@/hooks/usePlans";
import { useSafeClose } from "@/hooks/useSafeClose";
import { EMPTY_SPEC, saveDetails, useConnectors, useMatchMany, useSaveSet, useWireChange, useWireList, useWireSets, WireSpec } from "@/hooks/useWires";
import { DOC_ACCEPT } from "@/lib/uploads";
import { readWireSheet, sheetGrid, SheetWire, WireSheet } from "@/lib/wireSheet";
import { readSpreadsheetFile } from "@/lib/xlsxLite";
import { cn } from "@/lib/utils";
import { Differences } from "./WireDecide";
import { EditWire, NewWire } from "./WireWindow";

const EXCEL = [".xlsx", ".csv", ".xls"], isExcel = (f: File) => EXCEL.some((x) => f.name.toLowerCase().endsWith(x));

/** The specification sheet as Excel, PDF or photo. Everything is read here in the browser. */
export function SheetButton({ onFiles, label = "Upload spec sheets" }: { onFiles: (f: File[]) => void; label?: string }) {
  return <Button asChild variant="outline" className="cursor-pointer"><label><FileUp className="h-4 w-4" /> {label}
    <input type="file" multiple className="sr-only" accept={`${DOC_ACCEPT},.xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`} aria-label="Choose wire specification sheets" onChange={(e) => { const f = goodFiles(e.target.files, EXCEL); e.target.value = ""; if (f.length) onFiles(f); }} /></label></Button>;
}

/** Every wire of the sheet in a list. With a Y code its details are filled in, without one the closest wires are shown and a person decides. */
export function WireUpload({ files, onClose }: { files: File[]; onClose: () => void }) {
  const [at, setAt] = useState(0), [touched, setTouched] = useState(false), [ready, setReady] = useState<number[]>([]), close = useSafeClose(touched, onClose);
  const finished = (i: number) => { const done = [...ready, i], next = files.findIndex((_, n) => !done.includes(n)); setReady(done); if (next < 0) onClose(); else setAt(next); };
  return (
    <Dialog open onOpenChange={(o) => !o && close()}><DialogContent className={cn("max-h-[calc(100dvh-1.5rem)] overflow-y-auto", isExcel(files[at]) ? "max-w-4xl" : "max-w-7xl")}>
      <DialogHeader><DialogTitle>{files.length > 1 ? `${files.length} wire specification sheets` : "Wire specification sheet"}</DialogTitle><DialogDescription>Wires with a Y code are completed from the sheet. For the others you see the closest wires you have.</DialogDescription></DialogHeader>
      {files.length > 1 && <div role="tablist" aria-label="Sheets" className="flex gap-2 overflow-x-auto pb-1" data-sheets>{files.map((f, i) => <button key={i} type="button" role="tab" aria-selected={i === at} className={cn("flex max-w-[15rem] shrink-0 items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm", i === at && "border-primary bg-primary/10 font-medium")} onClick={() => setAt(i)}>{ready.includes(i) && <Check className="h-4 w-4 shrink-0 text-success" />}<span className="truncate">{f.name}</span></button>)}</div>}
      {files.map((f, i) => <div key={i} hidden={i !== at}><OneSheet file={f} last={files.length === 1 || ready.length + 1 >= files.length} onTouched={() => setTouched(true)} onFinished={() => finished(i)} /></div>)}
    </DialogContent></Dialog>
  );
}

function OneSheet({ file, last, onTouched, onFinished }: { file: File; last: boolean; onTouched: () => void; onFinished: () => void }) {
  const excel = isExcel(file), [sheet, setSheet] = useState<WireSheet | null>(null), [failed, setFailed] = useState("");
  const paper = usePaper(excel ? undefined : file, (d) => { const parts = d.pages.map((p) => readWireSheet(sheetGrid(p.words))), good = parts.filter((p) => p.wires.length); setSheet(good.length ? { ...good[0], partCodes: [...new Set(good.flatMap((p) => p.partCodes))], wires: good.flatMap((p) => p.wires) } : parts[0] ?? null); });
  useMemo(() => { if (excel) readSpreadsheetFile(file).then((rows) => setSheet(readWireSheet(rows))).catch((e) => setFailed(e.message)); }, [file, excel]);
  return (
    <div className="space-y-3">
      <p className="flex items-center gap-1.5 text-sm text-muted-foreground"><FileSpreadsheet className="h-4 w-4 shrink-0" /><span className="min-w-0 truncate">{sheet?.wires.length ? <b className="font-medium text-foreground">{plural(sheet.wires.length, "wire")}</b> : null} {file.name}{sheet?.model ? `, model ${sheet.model}` : ""}</span></p>
      <div className={cn(!excel && "grid gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]")}>
        {!excel && <PaperPicture file={file} doc={paper.doc} busy={paper.busy} problem={paper.problem} what="specification sheet" />}
        <div className="min-w-0">{failed || sheet?.problem ? <Note>{failed || sheet!.problem}</Note> : !sheet?.wires.length ? <Loading className="justify-center py-10" /> : <Lines sheet={sheet} scan={!excel && !!paper.doc?.scan} last={last} onTouched={onTouched} onFinished={onFinished} />}</div>
      </div>
    </div>
  );
}

const bring = (w: SheetWire, id: (name: string) => string): WireSpec => ({ ...EMPTY_SPEC, end1: id(w.end1), seq1: w.seq1, colours1: w.colours1, length: w.length, gauge: w.gauge, od: w.od, type: w.type, branched: w.branched, end2: id(w.end2), seq2: w.seq2, colours2: w.colours2, length2: w.length2 });

function Lines({ sheet, scan, last, onTouched, onFinished }: { sheet: WireSheet; scan: boolean; last: boolean; onTouched: () => void; onFinished: () => void }) {
  const { data: connectors = [] } = useConnectors(), { data: wires = [] } = useWireList(), { data: sets = [] } = useWireSets(), saveSet = useSaveSet();
  const specs = useMemo(() => (connectors.length ? sheet.wires.map((w) => bring(w, (n) => connectors.find((c) => c.name.toLowerCase() === n.toLowerCase())?.id ?? "")) : []), [sheet, connectors]), { data: found = [] } = useMatchMany(specs);
  const [done, setDone] = useState<Record<number, { id: string; code: string; text: string }>>({}), [open, setOpen] = useState<number | null>(null), mine = sheet.wires.map((w) => wires.find((x) => x.details.code === w.code));
  const finish = (i: number, o: { id: string; code: string; text: string }) => { onTouched(); setDone((d) => ({ ...d, [i]: o })); setOpen(null); };
  // Every line that names a Y code, saved in one go. One that corrects something known is left for a person.
  const w = (i: number) => sheet.wires[i].code, waiting = sheet.wires.map((_, i) => i).filter((i) => mine[i] && !done[i]), all = useWireChange(async () => { const ok: number[] = [], left: string[] = []; for (const i of waiting) { try {
    const has = mine[i]!.details.length, wants = +specs[i].length, other = has != null && wants > 0 && wants !== Number(has), x = await saveDetails({ part: mine[i]!.details.part_id, spec: other ? { ...specs[i], length: "", length2: "" } : specs[i], checked: true });
    if (other && wants > Number(has)) { left.push(w(i)); setWhy((o) => ({ ...o, [i]: `Saved, but the sheet says ${num(wants)} mm and ${w(i)} is ${num(has)} mm. Open it to decide.` })); continue; }
    ok.push(i); setDone((d) => ({ ...d, [i]: { id: mine[i]!.details.part_id, code: x.part_code, text: `${x.details.missing.length ? `Saved. Still missing: ${x.details.missing.join("; ")}` : "Saved, complete"}${other ? `. It stays ${num(has)} mm, the longer one` : ""}` } })); } catch (e: any) { left.push(e.message); setWhy((w) => ({ ...w, [i]: e.message })); } } return { ok, left }; });
  const [why, setWhy] = useState<Record<number, string>>({});
  const named = [...new Set([...sheet.wires.map((w) => w.code), ...sheet.partCodes].filter((c) => c.startsWith("C-")))], [setCode, setSetCode] = useState(named[0] ?? ""), set = sets.find((x) => x.part_code === setCode);
  const inSet = sheet.wires.map((w, i) => ({ w, i })).filter(({ w }) => (w.code.startsWith("C-") ? w.code === setCode || !named.includes(setCode) : false)), withCode = inSet.filter(({ i }) => done[i]);
  const one = open == null ? null : { w: sheet.wires[open], spec: specs[open], row: mine[open] };
  return (
    <div className="space-y-4">
      {scan && <Note>Read from a picture. Compare every line before you save it.</Note>}
      {waiting.length > 0 && <div className="flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3 text-sm"><span className="min-w-0 flex-1">{plural(waiting.length, "line")} {waiting.length === 1 ? "names" : "name"} a Y code. What is empty or not checked there is filled in from the sheet.</span><Button size="sm" disabled={all.isPending || !specs.length} onClick={() => { onTouched(); all.mutate(undefined as never, { onSuccess: (x) => { if (x.ok.length) toast.success(`${plural(x.ok.length, "wire")} updated from the sheet`); if (x.left.length) toast.info(`${plural(x.left.length, "line")} left for you to look at`); } }); }}>{all.isPending ? "Saving…" : `Update ${waiting.length === 1 ? "it" : `all ${waiting.length}`}`}</Button></div>}
      <ol className="divide-y rounded-lg border">{sheet.wires.map((w, i) => { const d = done[i], best = found[i]?.find((m) => m.differences.filter((x) => (x.field === "end1" || x.field === "end2") && x.state === "unknown").length < 2), unknown = [w.end1, w.end2].filter((n) => connectors.length && !connectors.some((c) => c.name.toLowerCase() === n.toLowerCase())); return (
        <li key={i} data-sheet-line={i + 1} className={cn("flex flex-wrap items-start gap-x-4 gap-y-2 px-4 py-3 text-sm", d && "bg-success-wash/50")}>
          <div className="min-w-0 flex-1 basis-72 space-y-1"><p><b className="font-medium">{w.usage || `Wire ${i + 1}`}</b> {mine[i] && !d && <span className="font-mono">{w.code}</span>}</p>
            <p className="text-muted-foreground"><span className="text-foreground">{w.end1} ({w.seq1})</span> to <span className="text-foreground">{w.end2} ({w.seq2})</span>, {w.length || "?"} mm, {w.gauge || "?"}{w.gauge && !w.gauge.includes("/") ? " strands" : ""}, OD {w.od || "?"}, {w.type || "type not read"}, {w.colours1.join(" ")}</p>
            {d ? <p className="flex items-center gap-1.5 text-success"><Check className="h-4 w-4 shrink-0" /><span><span className="font-mono font-medium">{d.code}</span> {d.text}</span></p> : why[i] ? <Note>{why[i]}</Note> : !mine[i] && best ? <div>Closest: <span className="font-mono font-medium">{best.part_code}</span> <span className="text-muted-foreground">{best.name}</span><Differences m={best} /></div> : !mine[i] && found.length ? <p className="text-muted-foreground">Nothing like it in the ERP</p> : null}
            {unknown.map((n) => <Note key={n}>Connector "{n}" is not on the list. Add it in the form.</Note>)}{w.warn.map((x) => <Note key={x}>{x}</Note>)}{/^[A-Z]-/.test(w.code) && w.code.startsWith("Y-") && !mine[i] && wires.length > 0 && <Note>{w.code} does not exist in the ERP</Note>}</div>
          {d ? <Badge variant="outline">Done</Badge> : !mine[i] && best?.identical && best.lifecycle === "ACTIVE" && best.details.state === "APPROVED" ? <Button size="sm" onClick={() => finish(i, { id: best.part_id, code: best.part_code, text: "is used. No new code was made." })}>Use {best.part_code}</Button> : <Button size="sm" variant="outline" disabled={!specs.length} onClick={() => setOpen(i)}>{mine[i] ? `Compare with ${w.code}` : "Choose or make a code"}</Button>}
        </li>); })}</ol>

      {inSet.length > 0 && <div className="flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3 text-sm" data-into-set><span className="min-w-0 flex-1">{withCode.length < inSet.length ? <>When all {inSet.length} wires of the set have a code, they can be saved as its contents. {withCode.length} have one.</> : <>All {inSet.length} wires have a code. One of each per set{set?.lines.length ? `, in place of the ${set.lines.length} that are in ${set.part_code} now` : ""}.</>}</span>
        <div className="w-60"><SearchPick small label="Wire set" value={setCode} onChange={setSetCode} options={sets.filter((x) => x.is_set || x.looks_like || named.includes(x.part_code)).map((x): Option => [x.part_code, `${x.part_code} ${x.name}`])} placeholder="Choose the wire set" /></div>
        <Button size="sm" disabled={!set || withCode.length < inSet.length || saveSet.isPending} onClick={() => saveSet.mutate({ id: set!.id, lines: inSet.map(({ w, i }) => ({ usage: w.usage, wire: done[i].id, quantity: 1 })) }, { onSuccess: () => { toast.success(`${set!.part_code} has ${plural(inSet.length, "wire")} now`); onFinished(); } })}>Save as contents</Button></div>}
      <DialogFooter><Button variant="outline" onClick={onFinished}>{!last ? "Next sheet" : Object.keys(done).length ? "Done" : "Close"}</Button></DialogFooter>

      {one?.row && <EditWire row={one.row} ids={[]} onGo={() => {}} fill={one.spec} onClose={() => setOpen(null)} onDone={(o) => finish(open!, o)} />}
      {one && !one.row && <NewWire start={one.spec} title={one.w.usage || "Wire of the sheet"} note="From the sheet. Choose a code that exists, or make a new one." onClose={() => setOpen(null)} onDone={(o) => finish(open!, o)} />}
    </div>
  );
}

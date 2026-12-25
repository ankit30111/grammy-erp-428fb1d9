import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileUp, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PasteHint } from "@/components/ui/paste-hint";
import { Segmented } from "@/components/ui/segmented";
import { Field, Option, SearchPick } from "@/components/Plans/fields";
import { asksTick, useEnterProduct, usePositions } from "@/hooks/useDispatch";
import { partsOf, tellPasted, usePasted } from "@/hooks/usePasted";
import { num, plural, today } from "@/hooks/usePlans";
import { useProducts } from "@/hooks/useProducts";
import { useSafeClose } from "@/hooks/useSafeClose";
import { supabase } from "@/integrations/supabase/client";
import { type PastedRow, readPasted } from "@/lib/intake/pasted";
import { rowsOfFile } from "@/lib/intake/rowsOfFile";

export type EntryKind = "MADE" | "COUNTED";
interface Row { key: number; part: string; qty: string }
interface Known { id: string; part_code: string; name: string }
let count = 0;
const blank = (part = "", qty = ""): Row => ({ key: ++count, part, qty });

/** Production of a day, or what is ready right now. Many products at once. */
export function EntryForm({ kind: first, file, onClose }: { kind: EntryKind; file?: File; onClose: () => void }) {
  const enter = useEnterProduct(), { data: goods = [] } = useProducts(), { data: positions = [] } = usePositions();
  const { data: boards = [] } = useQuery({ queryKey: ["parts", "made-here"], queryFn: async () => { const { data, error } = await supabase.from("parts").select("id, part_code, name").eq("source_type", "ASSEMBLED_STOCKED").eq("is_active", true).order("part_code").limit(1000); if (error) throw error; return data as Known[]; } });
  const [kind, setKind] = useState<EntryKind>(first), [day, setDay] = useState(today()), [note, setNote] = useState(""), [rows, setRows] = useState<Row[]>([blank()]), [use, setUse] = useState(false);
  const [more, setMore] = useState<Known[]>([]), [ask, setAsk] = useState(""), [again, setAgain] = useState(false), [busy, setBusy] = useState(false);

  const all = new Map<string, string>();
  for (const p of [...positions.map((x): Known => ({ id: x.part_id, part_code: x.part_code, name: x.name })), ...(goods as Known[]), ...boards, ...more]) if (!all.has(p.id)) all.set(p.id, `${p.part_code} ${p.name}`);
  const edit = (key: number, v: Partial<Row>) => { setAsk(""); setRows((r) => r.map((x) => (x.key === key ? { ...x, ...v } : x))); };
  const filled = rows.filter((r) => r.part || r.qty), ok = filled.length > 0 && filled.every((r) => r.part && r.qty !== "" && (kind === "COUNTED" ? +r.qty >= 0 : +r.qty > 0));
  const close = useSafeClose(filled.some((r) => r.qty) && !busy, onClose);

  const fill = async (list: PastedRow[]) => {
    try {
      const good = list.filter((r) => r.code && r.quantity !== null), known = await partsOf(good), found = good.filter((r) => known.has(r.code));
      setMore((m) => [...m, ...known.values()]); setRows((old) => { const next = [...old.filter((r) => r.qty), ...found.map((r) => blank(known.get(r.code)!.id, String(r.quantity)))]; return next.length ? next : old; });
      tellPasted(found.length, list.filter((r) => !found.includes(r)).map((r) => r.code || r.name), "product");
    } catch (e: any) { toast.error(e?.message ?? "The rows could not be read"); }
  };
  usePasted(fill);
  const read = async (x: File) => { try { await fill(readPasted(await rowsOfFile(x))); } catch (e: any) { toast.error(e?.message ?? "The file could not be read"); } }, once = useRef(false);
  useEffect(() => { if (file && !once.current) { once.current = true; read(file); } }, [file]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async () => {
    setBusy(true); let left = filled, n = 0; const missed = new Set<string>();
    for (const r of filled) {
      try { const d = await enter.mutateAsync({ part_id: r.part, kind, quantity: +r.qty, day, note, use_parts: kind === "MADE" && use, again }); d.missed.forEach((c) => missed.add(c)); n++; left = left.filter((x) => x !== r); }
      catch (e: any) { if (asksTick(e)) setAsk(e.message); break; }
    }
    setBusy(false);
    if (n) toast.success(`${plural(n, "product")} saved`, missed.size ? { description: `Not enough in the store, or not counted yet: ${[...missed].slice(0, 6).join(", ")}${missed.size > 6 ? ` and ${missed.size - 6} more` : ""}`, duration: 9000 } : undefined);
    if (left.length) setRows(left); else onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && close()}><DialogContent className="max-h-[94vh] max-w-2xl overflow-y-auto" data-entry-form>
      <DialogHeader><DialogTitle>{kind === "MADE" ? "Enter production" : "Enter ready stock"}</DialogTitle>
        <DialogDescription>{kind === "MADE" ? "What was finished on a day. It is added to the ready stock." : "How many finished pieces are here right now, all together. Do not count what is dispatched already."}</DialogDescription></DialogHeader>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (ok && !busy && (!ask || again)) submit(); }}>
        <Segmented label="What you enter" value={kind} onChange={(k) => { setKind(k); setAsk(""); }} options={[["MADE", "Production of a day"], ["COUNTED", "Ready right now"]]} />
        <div className="grid gap-3 sm:grid-cols-2"><Field label={kind === "MADE" ? "Finished on" : "Counted on"} type="date" max={today()} value={day} onChange={(e) => setDay(e.target.value)} /><Field label="Note" value={note} onChange={(e) => setNote(e.target.value)} /></div>
        <ul className="space-y-2">{rows.map((r) => { const p = positions.find((x) => x.part_id === r.part); return (
          <li key={r.key} data-entry-row className="grid grid-cols-[minmax(0,1fr)_7rem_2.5rem] items-end gap-2">
            <div className="min-w-0"><SearchPick label="Product" value={r.part} onChange={(v) => edit(r.key, { part: v })} options={[...all] as Option[]} placeholder="Choose a product" /></div>
            <Field label="Pieces" type="number" min={0} step="any" value={r.qty} onChange={(e) => edit(r.key, { qty: e.target.value })} />
            <Button type="button" variant="ghost" size="icon" aria-label="Remove this product" disabled={rows.length === 1} onClick={() => setRows(rows.filter((x) => x.key !== r.key))}><Trash2 className="h-4 w-4" /></Button>
            {p && <p className="col-span-full text-xs text-muted-foreground">Now {num(p.ready)} ready{Number(p.to_send) ? `, ${num(p.to_send)} to dispatch` : ""}</p>}
          </li>); })}</ul>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => setRows([...rows, blank()])}><Plus className="h-4 w-4" /> Add product</Button>
          <Button asChild size="sm" variant="outline" className="cursor-pointer"><label><FileUp className="h-4 w-4" /> Fill from a file<input type="file" className="sr-only" aria-label="File with products and pieces" accept=".pdf,.jpg,.jpeg,.png,.xlsx,.csv" onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ""; if (x) read(x); }} /></label></Button>
          <PasteHint of="part code and pieces" />
        </div>
        {kind === "MADE" && <label className="flex w-fit cursor-pointer items-start gap-2.5 text-sm"><Checkbox className="mt-0.5" checked={use} onCheckedChange={(v) => setUse(v === true)} /><span>Take the used parts out of the store, by the parts list<span className="block text-xs text-muted-foreground">Only parts that were counted in the ERP. Leave it off for material that never went through the store here.</span></span></label>}
        {ask && <div role="alert" className="space-y-2 rounded-md border border-warning/40 bg-warning-wash px-3 py-2 text-sm"><p>{ask}.</p><label className="flex cursor-pointer items-center gap-2.5"><Checkbox checked={again} onCheckedChange={(v) => setAgain(v === true)} /> Yes, these are more</label></div>}
        <DialogFooter className="gap-2"><Button type="button" variant="outline" onClick={close}>Cancel</Button><Button type="submit" disabled={!ok || busy || (!!ask && !again)}>{busy ? "Saving…" : "Save"}</Button></DialogFooter>
      </form>
    </DialogContent></Dialog>
  );
}

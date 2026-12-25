import { NEXT, offerNext } from "@/lib/next";
import { useState } from "react";
import { Check, CircleAlert, FileUp, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { goodFiles } from "@/components/Paper/Paper";
import { useSafeClose } from "@/hooks/useSafeClose";
import { docKey } from "@/hooks/useTwins";
import { plural } from "@/hooks/usePlans";
import { DOC_ACCEPT } from "@/lib/uploads";
import { cn } from "@/lib/utils";
import { CustomerPoForm, StackState } from "./CustomerPoForm";

interface Item { id: number; file: File; state?: StackState; done?: "saved" | "out" }
let count = 0;
const wrap = (files: File[]): Item[] => files.map((file) => ({ id: ++count, file }));

/**
 * Many customer POs at once. Every file is read here in the browser, three at a time. What was read without a doubt is
 * saved with one click; the others are opened next to their picture. A PO that is logged, or is in the pile twice, is never saved again.
 */
export function CustomerPoStack({ files, onClose }: { files: File[]; onClose: () => void }) {
  const [items, setItems] = useState(() => wrap(files)), [at, setAt] = useState(() => 0), [saving, setSaving] = useState(false), change = (id: number, v: Partial<Item>) => setItems((all) => all.map((x) => (x.id === id ? { ...x, ...v } : x)));
  const same = (x: Item) => items.slice(0, items.indexOf(x)).find((o) => o.done !== "out" && x.state?.number && o.state?.customer === x.state.customer && docKey(o.state?.number) === docKey(x.state.number));
  const open = items.filter((x) => !x.done), clear = open.filter((x) => x.state?.clear && !same(x)), read = items.filter((x) => x.state && !x.state.reading).length, saved = items.filter((x) => x.done === "saved").length, shown = items[at] ?? items[0];
  const close = useSafeClose(open.length > 0 && !saving, onClose);
  const onward = (id: number, done: "saved" | "out") => { change(id, { done }); const i = items.findIndex((x) => x.id === id), n = [...items.slice(i + 1), ...items.slice(0, i)].find((x) => !x.done); if (n) setAt(items.indexOf(n)); else { const all = saved + (done === "saved" ? 1 : 0); if (all) offerNext(NEXT.customerPos(all)); onClose(); } };
  const saveClear = async () => {
    setSaving(true); let n = 0; const done = new Set<number>();
    for (const x of clear) { try { await x.state!.submit(); n++; done.add(x.id); change(x.id, { done: "saved" }); } catch { /* said by the form itself; it stays in the list */ } }
    setSaving(false); const left = items.filter((x) => !x.done && !done.has(x.id)); if (left.length) { toast.success(`${plural(n, "PO")} logged, ${left.length} left to look at`); setAt(items.indexOf(left[0])); } else { offerNext(NEXT.customerPos(saved + n)); onClose(); }
  };
  const word = (x: Item) => x.done === "saved" ? "Saved" : x.done === "out" ? "Left out" : !x.state || x.state.reading ? "Reading" : x.state.twin ? "Logged already" : same(x) ? `Same PO as ${same(x)!.file.name}` : x.state.clear ? "Ready" : x.state.ok ? "Compare it, then save" : "Something is missing";
  return (
    <Dialog open onOpenChange={(o) => !o && close()}><DialogContent className="max-h-[94vh] max-w-7xl overflow-y-auto">
      <DialogHeader><DialogTitle>{plural(items.length, "customer PO")}</DialogTitle><DialogDescription>{read < items.length ? `Reading, ${read} of ${items.length} done` : saved ? `${saved} saved, ${open.length} open` : "Every file is read. Save the clear ones together and look at the others."}</DialogDescription></DialogHeader>
      <div className="grid gap-5 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <div className="min-w-0 space-y-3">
          <Button className="w-full" disabled={!clear.length || saving} onClick={saveClear}>{saving ? "Saving…" : clear.length ? `Save ${clear.length === open.length ? "all " : ""}${clear.length} that are clear` : "None is clear enough yet"}</Button>
          <ol className="max-h-52 divide-y overflow-y-auto rounded-md border lg:max-h-[62vh]" data-po-stack>{items.map((x, i) => { const w = word(x), good = x.done === "saved" || w === "Ready", bad = !x.done && !good && w !== "Reading"; return (
            <li key={x.id}><button type="button" aria-current={i === at} data-stack-file={x.file.name} className={cn("flex w-full items-start gap-2 px-3 py-2 text-left text-sm hover:bg-muted/50", i === at && "bg-primary/10", x.done && "opacity-60")} onClick={() => !x.done && setAt(i)}>
              {good ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-success" /> : bad ? <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" /> : x.done ? <span className="w-4" /> : <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-muted-foreground" />}
              <span className="min-w-0 flex-1"><span className="block truncate font-medium">{x.state?.number || x.file.name}</span><span className="block truncate text-xs text-muted-foreground">{[x.state?.customerName, x.state && !x.state.reading && x.state.about].filter(Boolean).join(", ") || x.file.name}</span><span className={cn("block text-xs", bad ? "text-warning" : good ? "text-success" : "text-muted-foreground")}>{w}</span></span></button></li>); })}</ol>
          <Button asChild size="sm" variant="outline" className="w-full cursor-pointer"><label><FileUp className="h-4 w-4" /> Add more files<input type="file" multiple className="sr-only" accept={DOC_ACCEPT} aria-label="Add more PO files" onChange={(e) => { const f = goodFiles(e.target.files); e.target.value = ""; setItems((all) => [...all, ...wrap(f)]); }} /></label></Button>
        </div>
        <div className="min-w-0">{items.map((x, i) => !x.done && i < read + saved + 3 && <CustomerPoForm key={x.id} file={x.file} onClose={close} stack={{ shown: x === shown, say: (state) => change(x.id, { state }), onSaved: () => onward(x.id, "saved"), onSkip: () => onward(x.id, "out") }} />)}</div>
      </div>
    </DialogContent></Dialog>
  );
}

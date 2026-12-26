import { type ClipboardEvent, type Dispatch as Set, type DragEvent, type ReactNode, type SetStateAction, useMemo, useRef, useState } from "react";
import { Camera, Download, Eye, FileText, Loader2, Trash2, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { goodFiles, Note, PaperButton, PaperPicture, usePaper } from "@/components/Paper/Paper";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { SignedStorageLink } from "@/components/ui/signed-storage-link";
import { useCustomerPos } from "@/hooks/useCustomerPos";
import { useCustomers } from "@/hooks/useCustomers";
import { type Dispatch, downloadInvoice, INVOICE_BUCKET, useDispatchInvoiceTwins } from "@/hooks/useDispatch";
import { dmy, today } from "@/hooks/usePlans";
import { docKey } from "@/hooks/useTwins";
import { differences, type InvoiceItem, productsOn, readVehicle } from "@/lib/intake/ourInvoice";
import { isTable } from "@/lib/intake/pasted";
import { onePaper } from "@/lib/intake/photos";
import { type KnownPart, matchCustomer, plain, type ReadPo, readPo } from "@/lib/po/readPo";
import { cn } from "@/lib/utils";

/** The fields of a dispatch that its invoice can fill. */
export interface InvoiceFields { invoice: string; invoice_date: string; vehicle: string }
const FIELDS = ["invoice", "invoice_date", "vehicle"] as const, NAMES = { invoice: "invoice number", invoice_date: "invoice date", vehicle: "vehicle" };
const listed = (a: string[]) => a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`;
const touch = () => typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

/** Several photos are the pages of one invoice. */
async function oneInvoice(files: File[]): Promise<File | undefined> {
  const good = goodFiles(files), photos = good.filter((f) => !/pdf$/i.test(f.type || f.name)); if (good.length < 2) return good[0];
  if (photos.length === good.length) return onePaper(photos);
  toast.warning(`Only ${good[0].name} was taken`, { description: "A dispatch has one invoice file. Several photos become one file, several PDFs do not." }); return good[0];
}

/** Dropping or pasting a file on a window that takes the invoice. Rows copied from Excel go on to the list. */
export const dropAndPaste = (take: (f: File[]) => void) => ({
  onDragOver: (e: DragEvent) => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); },
  onDrop: (e: DragEvent) => { if (!e.dataTransfer.files.length || e.defaultPrevented) return; e.preventDefault(); take([...e.dataTransfer.files]); },
  onPaste: (e: ClipboardEvent) => { if (!e.clipboardData.files.length || e.defaultPrevented || isTable(e.clipboardData.getData("text/plain"))) return; e.preventDefault(); take([...e.clipboardData.files]); },
});

/**
 * The invoice file of a dispatch while its form is open. The file is read here in the browser; what it says goes into the fields
 * that are empty. What a wrong file filled in goes again with that file. Nothing is stored before the form is saved.
 */
export function useInvoiceFile<F extends InvoiceFields>(f: F, setF: Set<SetStateAction<F>>, first?: File, onTouched: () => void = () => undefined) {
  const [file, setFile] = useState(first), [gone, setGone] = useState(false), [read, setRead] = useState<ReadPo | null>(null), [undo, setUndo] = useState<File | null>(null), [busy, setBusy] = useState(false);
  const filled = useRef<Partial<InvoiceFields>>({}), pages = useRef<File[]>([]);
  const clear = () => { const was = filled.current; filled.current = {}; setRead(null); setF((o) => { const n = { ...o }; for (const k of FIELDS) if (was[k] && o[k] === was[k]) n[k] = "" as F[typeof k]; return n; }); };
  const paper = usePaper(file, (d) => {
    const r = readPo(d.pages.map((p) => p.words), d.scan, "invoice"), says: InvoiceFields = { invoice: r.number, invoice_date: r.date && r.date <= today() ? r.date : "", vehicle: readVehicle(r.words) };
    filled.current = says; setRead(r); setF((o) => { const n = { ...o }; for (const k of FIELDS) if (says[k] && !o[k].trim()) n[k] = says[k] as F[typeof k]; return n; });
  });
  const put = (x: File) => { onTouched(); clear(); setUndo(null); setGone(false); setFile(x); };
  const take = async (files: File[]) => { setBusy(true); try { const x = await oneInvoice(files); if (x) { pages.current = []; put(x); } } catch (e: any) { toast.error(e?.message ?? "The file could not be used"); } setBusy(false); };
  /** From the camera: the next photo is the next page of the same invoice. */
  const photo = async (x: File, next: boolean) => { setBusy(true); try { const all = next ? [...pages.current, x] : [x], one = await onePaper(all); pages.current = all; put(one); } catch (e: any) { toast.error(e?.message ?? "The photo could not be used"); } setBusy(false); };
  const remove = () => { onTouched(); if (file) { setUndo(file); clear(); setFile(undefined); } else setGone(true); };
  const back = () => { if (undo) { setFile(undo); setUndo(null); } else setGone(false); };
  const says = read ? { invoice: read.number, invoice_date: read.date, vehicle: readVehicle(read.words) } : null;
  // typed or saved before, and the paper says something else
  const other = says ? FIELDS.filter((k) => says[k] && f[k].trim() && (k === "invoice_date" ? says[k] !== f[k] : docKey(says[k]) !== docKey(f[k]))) : [];
  const correct = () => { onTouched(); setF((o) => { const n = { ...o }; for (const k of other) n[k] = says![k] as F[typeof k]; return n; }); };
  return { file, gone, undo, read, says, other, correct, take, photo, manyPages: pages.current.length, remove, back, paper, reading: busy || !!paper.busy };
}
export type InvoicePaper = ReturnType<typeof useInvoiceFile>;

/** What the invoice says against what is dispatched, and to whom it is. */
export function useInvoiceCheck(read: ReadPo | null, customer: string, items: InvoiceItem[], more: KnownPart[] = []) {
  const { data: customers = [] } = useCustomers(), { data: pos = [] } = useCustomerPos();
  const learned = useMemo(() => { const m = new Map<string, string>(); for (const p of pos) if (p.customer_id === customer) for (const l of p.lines) if (l.customer_item && !m.has(plain(l.customer_item))) m.set(plain(l.customer_item), l.part_id); return m; }, [pos, customer]);
  // everything this customer ordered can be on the invoice
  const ordered = read ? pos.filter((p) => p.customer_id === customer).flatMap((p) => p.lines).flatMap((l): KnownPart[] => (l.parts ? [{ id: l.part_id, part_code: l.parts.part_code, name: l.parts.name }] : [])) : [];
  const products = [...new Map([...ordered, ...more, ...items.map((i): KnownPart => ({ id: i.part_id, part_code: i.code, name: [...more, ...ordered].find((p) => p.id === i.part_id)?.name ?? "" }))].map((p) => [p.id, p])).values()], key = products.map((p) => p.id).join(), mine = items.map((i) => i.part_id).join();
  const on = useMemo(() => (read ? productsOn(read, products, learned, new Set(mine.split(","))) : null), [read, learned, key, mine]); // eslint-disable-line react-hooks/exhaustive-deps
  const to = useMemo(() => (read ? matchCustomer(read, customers as any[], new Map()) : ""), [read, customers]);
  return { on, products, differ: on ? differences(on, items, products) : [], to, toName: (customers as any[]).find((c) => c.id === to)?.name as string | undefined };
}

const PhotoButton = ({ label, onPhoto }: { label: string; onPhoto: (f: File) => void }) => (
  <Button asChild size="sm" variant="outline" className="cursor-pointer"><label><Camera className="h-4 w-4" /> {label}<input type="file" accept="image/*" capture="environment" className="sr-only" aria-label={label} onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ""; if (x) onPhoto(x); }} /></label></Button>);

/** The place of the invoice in a dispatch: add it, look at it, download, replace, take it off. saved = the dispatch, when its file is stored already. */
export function InvoiceBox({ inv, saved, off, children }: { inv: InvoicePaper; saved?: Dispatch; off?: boolean; children?: ReactNode }) {
  const [look, setLook] = useState(false), { file, paper, read } = inv, kept = !file && !inv.gone && !!saved?.invoice_path, picture = paper.doc?.pages[0]?.picture;
  if (off && !kept) return null;
  const nothing = !!read && !read.number && !read.date && !read.lines.length, got = read && inv.says ? FIELDS.filter((k) => inv.says![k]).map((k) => NAMES[k]) : [];
  const state = inv.reading ? paper.busy || "Preparing the photo" : paper.problem && !paper.doc ? `${paper.problem}. It is attached all the same.` : nothing ? "Nothing could be read in it. It is attached all the same." : got.length ? `${listed(got).replace(/^./, (c) => c.toUpperCase())} read from it. Compare ${got.length > 1 ? "them" : "it"} with the paper.` : read ? "No invoice number could be read in it. Type it in." : "";
  const more = !off && <>
    <PaperButton label={file || kept ? "Replace" : "Add the invoice"} name="Invoice file" onFiles={inv.take} />
    {touch() && <PhotoButton label={inv.manyPages && file ? "Next page" : "Take a photo"} onPhoto={(x) => inv.photo(x, !!inv.manyPages && !!file)} />}</>;
  return (
    <div data-invoice-box className={cn("space-y-2 rounded-md border px-3 py-2.5 text-sm", !file && !kept && "border-dashed")} {...(off ? {} : dropAndPaste(inv.take))}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {file ? <>
          {picture ? <button type="button" className="shrink-0" aria-label="Look at the invoice" onClick={() => setLook(!look)}><img src={picture} alt="" className="h-14 w-11 rounded border object-cover object-top" /></button> : <span className="flex h-14 w-11 shrink-0 items-center justify-center rounded border bg-muted/50">{inv.reading ? <Loader2 className="h-4 w-4 animate-spin text-primary" /> : <FileText className="h-4 w-4 text-muted-foreground" />}</span>}
          <div className="min-w-0 flex-1 basis-40"><p className="truncate font-medium" title={file.name}>{file.name}</p><p className="text-xs text-muted-foreground" role="status">{state}</p></div>
        </> : kept ? <span className="flex min-w-0 flex-1 basis-40 items-center gap-2 font-medium"><FileText className="h-4 w-4 shrink-0 text-primary" /> The invoice is attached</span>
          : <p className="min-w-0 flex-1 basis-40 text-muted-foreground">{inv.undo ? "The invoice is taken off" : inv.gone ? "The invoice is taken off when you save" : <>PDF, photo or scan of the invoice, if you have it<span className="hidden sm:inline">. Drop or paste it here too.</span></>}</p>}
        <div className="flex flex-wrap items-center gap-1.5">
          {(inv.undo || inv.gone) && <Button type="button" size="sm" variant="ghost" onClick={inv.back}><Undo2 className="h-4 w-4" /> Undo</Button>}
          {file && paper.doc && <Button type="button" size="sm" variant="ghost" onClick={() => setLook(!look)}><Eye className="h-4 w-4" /> {look ? "Hide it" : "Look at it"}</Button>}
          {kept && <><SignedStorageLink bucket={INVOICE_BUCKET} path={saved!.invoice_path} size="sm" variant="outline"><Eye className="h-4 w-4" /> Open</SignedStorageLink><Button type="button" size="sm" variant="outline" onClick={() => downloadInvoice(saved!)}><Download className="h-4 w-4" /> Download</Button></>}
          {more}
          {!off && (file || kept) && <Button type="button" size="icon" variant="ghost" className="h-9 w-9" aria-label="Take the invoice off" title="Take it off" onClick={() => { setLook(false); inv.remove(); }}><Trash2 className="h-4 w-4" /></Button>}
        </div>
      </div>
      {file && look && <PaperPicture file={file} doc={paper.doc} busy={paper.busy} problem={paper.problem} what="invoice" />}
      {paper.doc?.scan && got.length > 0 && <Note>This is a scan or photo. Compare every number with the paper before you save.</Note>}
      {inv.other.length > 0 && inv.says && <Note>The invoice has another {listed(inv.other.map((k) => NAMES[k]))}: {inv.other.map((k) => (k === "invoice_date" ? dmy(inv.says![k]) : inv.says![k])).join(", ")}. <button type="button" className="font-medium text-primary underline underline-offset-2" onClick={inv.correct}>Use what the invoice says</button></Note>}
      {children}
    </div>
  );
}

/** What differs, said without stopping anybody. */
export const Differ = ({ list }: { list: string[] }) => !list.length ? null : <div data-invoice-differs><Note><b className="font-medium">The invoice is not the same as this dispatch.</b> {list.slice(0, 4).join(". ")}{list.length > 4 ? `, and ${list.length - 4} more` : ""}. Check which one is right.</Note></div>;

/** The number is on another dispatch of this customer: said at once, and saved only with a tick. */
export function useSameInvoice(customer: string, invoice: string, except?: string, before?: string | null) {
  const { data = [] } = useDispatchInvoiceTwins(customer, docKey(invoice) === docKey(before) ? "" : invoice, except), key = docKey(invoice), [ticked, setTicked] = useState("");
  const again = !!key && ticked === key;
  return { stops: data.length > 0 && !again, again, note: data.length === 0 ? null : (
    <div role="alert" data-same-invoice className="space-y-2 rounded-md border border-warning/40 bg-warning-wash px-3 py-2 text-sm">
      <p><b className="font-medium">Invoice {invoice.trim()} is on another dispatch already:</b> {data.slice(0, 3).map((d) => `${d.dispatch_number} of ${dmy(d.dispatch_date)}`).join(", ")}{data.length > 3 ? ` and ${data.length - 3} more` : ""}.</p>
      <label className="flex cursor-pointer items-start gap-2.5"><Checkbox className="mt-0.5" checked={again} onCheckedChange={(v) => setTicked(v === true ? key : "")} /> This invoice is for both dispatches</label>
    </div>) };
}

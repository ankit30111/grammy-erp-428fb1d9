import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Boxes, ClipboardCheck, FileInput, FileQuestion, FileText, ImageIcon, ListChecks, Loader2, PackageCheck, Plug, ReceiptText, RotateCcw, RotateCw, ScrollText, type Upload, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Option, Pick } from "@/components/Plans/fields";
import { useAuth } from "@/contexts/AuthContext";
import { useCustomers } from "@/hooks/useCustomers";
import { useCustomerPos } from "@/hooks/useCustomerPos";
import { usePermissions } from "@/hooks/usePermissions";
import { useDispatchInvoiceTwins } from "@/hooks/useDispatch";
import { dmy, plural } from "@/hooks/usePlans";
import { docKey, useInvoiceTwins } from "@/hooks/useTwins";
import { supabase } from "@/integrations/supabase/client";
import { addToTray, changeInTray as change, type Item, openTray, takeFromTray as drop, trayItem, useTray } from "@/lib/intake/tray";
import { IntakeWays } from "./Camera";
import { type Handed, handOver } from "@/lib/intake/hand";
import { type Content, type Kind, recognise } from "@/lib/intake/what";
import { cellsOf, isTable } from "@/lib/intake/pasted";
import { takeShared } from "@/lib/phoneApp";
import { pastedToList } from "@/hooks/usePasted";
import { STORAGE_MAX_MB } from "@/lib/uploads";

interface Work { label: string; many: string; icon: ReactNode; /** What happens when it is opened. */ does: string; button: (n: number) => string; to: string; hand?: Handed; detail?: string; /** A second thing that can be done with the same file. */ also?: { label: string; to: string; hand: Handed }[]; who: "sales" | "store" | "quality" | "masters" | "customers" | "buying" | "sending" }
const icon = (I: typeof Upload) => <I className="h-5 w-5" />;
/** Everything a dropped file can become. A new kind of file needs a line here, a rule in what.ts and useHanded() on its page. */
const WORK: Record<Exclude<Kind, "unknown" | "our-po">, Work> = {
  "customer-po": { label: "Customer PO", many: "Customer POs", icon: icon(ScrollText), does: "Read the products, quantities and dates, and log it as a confirmed order", button: (n) => (n > 1 ? `Log these ${n} POs` : "Log this PO"), to: "/customer-pos", hand: "customer-po", who: "sales" },
  invoice: { label: "Vendor invoice or challan", many: "Vendor invoices", icon: icon(PackageCheck), does: "Find the purchase order and receive the material", button: (n) => (n > 1 ? `Receive these ${n}` : "Receive the material"), to: "/grn?tab=create", hand: "invoice", also: [{ label: "It has no PO", to: "/grn?tab=create&mode=none", hand: "invoice-no-po" }], who: "store" },
  "our-invoice": { label: "Our invoice to a customer", many: "Invoices to customers", icon: icon(ReceiptText), does: "Attach it to its dispatch. Its number and date are filled in", button: (n) => (n > 1 ? `Attach these ${n}` : "Attach it to the dispatch"), to: "/sales?tab=dispatch", hand: "dispatch-invoice", who: "sending" },
  challan: { label: "Customer's return challan", many: "Return challans", icon: icon(RotateCcw), does: "Receive the complaint pieces with it", button: () => "Receive the complaint", to: "/customer-complaints?tab=receive", hand: "challan", who: "quality" },
  "wire-sheet": { label: "Wire specification sheet", many: "Wire specification sheets", icon: icon(Plug), does: "Complete the wires that have a Y code, and find or make codes for the others", button: (n) => (n > 1 ? `Open these ${n} sheets` : "Open the wires"), to: "/rnd?tab=wires", hand: "wire-sheet", who: "masters" },
  drawing: { label: "Drawing or specification sheet", many: "Drawings", icon: icon(FileText), does: "Keep it with its part", button: () => "Save with the part", to: "/management/parts", hand: "part-files", detail: "spec", who: "masters" },
  image: { label: "Product image", many: "Product images", icon: icon(ImageIcon), does: "Show it as the picture of its part", button: () => "Save with the part", to: "/management/parts", hand: "part-files", detail: "image", who: "masters" },
  iqc: { label: "IQC checklist", many: "IQC checklists", icon: icon(ClipboardCheck), does: "Keep it with its part for incoming inspection", button: () => "Save with the part", to: "/management/parts", hand: "part-files", detail: "iqc", who: "masters" },
  pqc: { label: "PQC checklist", many: "PQC checklists", icon: icon(ClipboardCheck), does: "Keep it with the product", button: () => "Save with the product", to: "/management/parts", hand: "part-files", detail: "pqc", who: "masters" },
  oqc: { label: "OQC checklist", many: "OQC checklists", icon: icon(ClipboardCheck), does: "Keep it with the product", button: () => "Save with the product", to: "/management/parts", hand: "part-files", detail: "oqc", who: "masters" },
  cir: { label: "CIR sheet", many: "CIR sheets", icon: icon(ClipboardCheck), does: "Keep it with its sub-assembly", button: () => "Save with the part", to: "/management/parts", hand: "part-files", detail: "cir", who: "masters" },
  instruction: { label: "Work instruction", many: "Work instructions", icon: icon(ListChecks), does: "Keep it with the finished good, for the line", button: () => "Save with the product", to: "/management/parts", hand: "part-files", detail: "WORK_INSTRUCTION", who: "masters" },
  chart: { label: "Workflow chart", many: "Workflow charts", icon: icon(ListChecks), does: "Keep it with the finished good", button: () => "Save with the product", to: "/management/parts", hand: "part-files", detail: "WORKFLOW_CHART", who: "masters" },
  "parts-list": { label: "List of parts", many: "Lists of parts", icon: icon(Boxes), does: "Compare it with the ERP, then save what is new or changed", button: () => "Check the list", to: "/management/import-export", hand: "import-list", detail: "parts", who: "masters" },
  "customers-list": { label: "List of customers", many: "Lists of customers", icon: icon(Boxes), does: "Compare it with the ERP, then save what is new or changed", button: () => "Check the list", to: "/management/import-export", hand: "import-list", detail: "customers", who: "customers" },
  "part-rows": { label: "Part codes with quantities", many: "Lists of part codes", icon: icon(ListChecks), does: "Order them, count them, or enter them as dispatched or ready", button: () => "Put them on POs", to: "/purchase?tab=create-po", hand: "part-rows", also: [{ label: "They were dispatched", to: "/sales?tab=dispatch", hand: "dispatch" }, { label: "Ready stock", to: "/finished-goods", hand: "ready-stock" }, { label: "Use as stock count", to: "/store?tab=stock-reconciliation", hand: "stock-count" }], who: "buying" },
  "dispatch-rows": { label: "Packing list of a dispatch", many: "Packing lists", icon: icon(PackageCheck), does: "Enter what went to the customer. The quantities go to the open POs", button: () => "Enter the dispatch", to: "/sales?tab=dispatch", hand: "dispatch", also: [{ label: "It is ready stock", to: "/finished-goods", hand: "ready-stock" }], who: "sending" },
  "stock-count": { label: "Stock count", many: "Stock counts", icon: icon(ListChecks), does: "Fill the counted quantities into Stock Reconciliation", button: () => "Fill in the counts", to: "/store?tab=stock-reconciliation", hand: "stock-count", who: "store" },
};
const ONE_AT_A_TIME: Kind[] = ["part-rows", "dispatch-rows", "parts-list", "customers-list", "stock-count"];

/** A small copy for the list. It stays with the file when the page is loaded again. */
async function small(url: string): Promise<string | undefined> { try { const i = new Image(); i.src = url; await i.decode(); const c = document.createElement("canvas"), k = 176 / i.width; c.width = 176; c.height = Math.min(320, Math.round(i.height * k)); c.getContext("2d")!.drawImage(i, 0, 0, 176, i.height * k); return c.toDataURL("image/jpeg", 0.75); } catch { return undefined; } }
/** Reads a file far enough to know what it is. Pictures of scans are read once: the page that opens the file uses the same words. */
async function look(file: File, say: (s: string) => void, again?: boolean): Promise<Content & { picture?: string; more?: boolean }> {
  const n = file.name.toLowerCase();
  if (/\.(xlsx|csv)$/.test(n)) return { pages: [], scan: false, rows: await (await import("@/lib/xlsxLite")).readSpreadsheetFile(file) };
  if (/\.(pdf|jpe?g|png)$/.test(n) || /^image\/(png|jpeg)$|pdf$/.test(file.type)) { const d = await (await import("@/lib/po/openFile")).openPoFile(file, say, again ? {} : undefined), picture = d.pages[0] && (await small(d.pages[0].picture)); d.pages.forEach((p) => URL.revokeObjectURL(p.picture)); if (d.problem && d.scan && !d.pages.some((p) => p.words.length)) say(d.problem); return { pages: d.pages.map((p) => p.words), scan: d.scan, picture, more: d.more }; }
  return { pages: [], scan: false };
}

/**
 * Drop any file anywhere on the ERP, or choose it with the button in the top bar, or paste a picture. It is read here in the
 * browser, and the window says what it is and what can be done with it. What is still open waits in the corner while a page works on the rest.
 */
export function Intake() {
  const [over, setOver] = useState(false), items = useTray(), [open, setOpen] = useState(false), nav = useNavigate(), deep = useRef(0);
  const { canAccessModule, user } = useAuth() as any, { canEditMasters, canEditCustomers } = usePermissions();
  const may: Record<Work["who"], boolean> = { sales: canAccessModule("planning") || canAccessModule("sales"), store: canAccessModule("store"), quality: canAccessModule("quality"), masters: canEditMasters, customers: canEditCustomers, buying: canAccessModule("purchase"), sending: ["sales", "store", "planning"].some((m) => canAccessModule(m)) };
  useEffect(() => { void openTray(user?.id ?? ""); }, [user?.id]);
  const { data: customers = [], isSuccess: c1 } = useCustomers(), { data: vendors = [], isSuccess: c2 } = useQuery({ queryKey: ["vendors", "names"], enabled: items.length > 0, staleTime: 60_000, queryFn: async () => { const { data, error } = await supabase.from("vendors").select("id, name, gst_number"); if (error) throw error; return data as { id: string; name: string; gst_number: string | null }[]; } });

  const take = useCallback((list: File[]) => {
    const files = list.filter((f) => { if (f.size > STORAGE_MAX_MB * 1048576) toast.error(`${f.name} is larger than ${STORAGE_MAX_MB} MB`); return f.size > 0 && f.size <= STORAGE_MAX_MB * 1048576; }); if (!files.length) return;
    addToTray(files); setOpen(true);
  }, []);

  // read them one after the other: first a quick look at every file, then closer where that gave little, or where the person asks for it
  const next = items.find((x) => !x.guess), job = next ?? items.find((x) => x.again) ?? items.find((x) => x.more), busy = useRef(""), [round, setRound] = useState(0);
  useEffect(() => {
    if (!job || busy.current || !c1 || !c2) return; const { id, file, guess: before } = job, closer = !!before; busy.current = id; change(id, { step: undefined, again: closer });
    const known = { customers: customers as any[], vendors }, now = () => trayItem(id), done = (v: Partial<Item>) => { busy.current = ""; change(id, { ...v, step: undefined, again: false, more: closer ? false : v.more }); setRound((n) => n + 1); };
    look(file, (step) => change(id, { step }), closer).then((d) => { const guess = recognise(file.name, d, known); done({ guess, kind: now()?.said ? now()!.kind : guess.kind, picture: d.picture, pages: d.pages.some((p) => p.length) ? d.pages : undefined, more: d.more }); },
      (e) => { if (closer) return done({}); const said = recognise(file.name, { pages: [], scan: false }, { customers: [], vendors: [] }), why = e?.message ?? "The file could not be opened"; done({ guess: { ...said, sure: false, why: said.kind === "unknown" ? why : `${why}. ${said.why}` }, kind: said.kind }); });
  }, [job, round, c1, c2, customers, vendors]);

  // anywhere in the window. A place on the page that takes files itself comes first.
  useEffect(() => {
    const files = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files"), own = (e: Event) => e.defaultPrevented || !!(e.target as HTMLElement | null)?.closest?.('input[type="file"]');
    const enter = (e: DragEvent) => { if (files(e)) { deep.current++; setOver(true); } }, leave = (e: DragEvent) => { if (files(e) && --deep.current <= 0) { deep.current = 0; setOver(false); } };
    const move = (e: DragEvent) => { if (!files(e)) return; const theirs = own(e); setOver(!theirs); if (!theirs) { e.preventDefault(); e.dataTransfer!.dropEffect = "copy"; } };
    const down = (e: DragEvent) => { deep.current = 0; setOver(false); if (!files(e) || own(e)) return; e.preventDefault(); take([...e.dataTransfer!.files]); };
    const rows = (e: ClipboardEvent) => {
      const el = e.target as HTMLElement | null, text = e.clipboardData?.getData("text/plain") ?? ""; if (!text || !isTable(text) || el?.closest?.("textarea, [contenteditable=true]")) return;
      const cells = cellsOf(text); if (pastedToList(cells)) return e.preventDefault(); if (el?.closest?.("input") || cells.length < 2) return;
      e.preventDefault(); take([new File([cells.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(",")).join("\n")], `Pasted rows ${new Date().toTimeString().slice(0, 5).replace(":", ".")}.csv`, { type: "text/csv" })]);
    };
    // Excel puts a picture of the cells beside their text: the text is what counts
    const paste = (e: ClipboardEvent) => { if (e.defaultPrevented) return; if (isTable(e.clipboardData?.getData("text/plain") ?? "")) return rows(e); if (!e.clipboardData?.files.length) return; e.preventDefault(); take([...e.clipboardData.files].map((f) => (f.name === "image.png" ? new File([f], `Pasted picture ${new Date().toTimeString().slice(0, 5).replace(":", ".")}.png`, { type: f.type }) : f))); };
    const ask = (e: Event) => take((e as CustomEvent<File[]>).detail);
    window.addEventListener("dragenter", enter); window.addEventListener("dragleave", leave); window.addEventListener("dragover", move); window.addEventListener("drop", down); window.addEventListener("paste", paste); window.addEventListener("erp-files", ask);
    return () => { window.removeEventListener("dragenter", enter); window.removeEventListener("dragleave", leave); window.removeEventListener("dragover", move); window.removeEventListener("drop", down); window.removeEventListener("paste", paste); window.removeEventListener("erp-files", ask); };
  }, [take]);

  // the Upload button
  useEffect(() => { const show = () => setOpen(true), hide = () => setOpen(false); window.addEventListener("erp-intake", show); window.addEventListener("erp-intake-close", hide); return () => { window.removeEventListener("erp-intake", show); window.removeEventListener("erp-intake-close", hide); }; }, []);

  // shared from WhatsApp or another app on the phone
  useEffect(() => { const look = () => { if (document.visibilityState === "visible") void takeShared().then((f) => { if (f.length) take(f); }, () => undefined); }; look(); document.addEventListener("visibilitychange", look); return () => document.removeEventListener("visibilitychange", look); }, [take]);

  const ready = items.filter((x) => x.guess), groups = useMemo(() => { const m = new Map<Kind, Item[]>(); for (const x of ready) m.set(x.kind!, [...(m.get(x.kind!) ?? []), x]); return [...m].sort((a, b) => +(a[0] === "unknown") - +(b[0] === "unknown")); }, [items]); // eslint-disable-line react-hooks/exhaustive-deps
  const go = (kind: Kind, list: Item[], second?: { to: string; hand: Handed }) => { const w = WORK[kind as keyof typeof WORK]; if (!w) return; const way = second ?? w; handOver({ to: way.hand!, files: list.map((x) => x.file), detail: w.detail }); nav(way.to); drop(list.map((x) => x.id)); setOpen(false); };
  // A paper photographed with the phone goes straight on when there is no doubt what it is.
  const [photo, setPhoto] = useState(false); useEffect(() => { const on = () => setPhoto(true); window.addEventListener("erp-photo", on); return () => window.removeEventListener("erp-photo", on); }, []);
  useEffect(() => { if (!photo || job || !items.length) return; setPhoto(false); const [x] = items, g = x.guess!; if (items.length === 1 && g.sure && ["invoice", "our-invoice", "challan", "customer-po"].includes(g.kind) && may[WORK[g.kind as keyof typeof WORK].who]) go(g.kind, [x]); }, [photo, job, items]); // eslint-disable-line react-hooks/exhaustive-deps
  const doubtful = items.filter((x) => x.guess && isPicture(x.file) && (!x.guess.sure || x.kind === "unknown"));
  const options: Option[] = [["unknown", "Choose what it is"], ...Object.entries(WORK).filter(([, w]) => may[w.who]).map(([k, w]): Option => [k, w.label])];
  return (<>
    {over && <div aria-hidden data-drop-over className="pointer-events-none fixed inset-0 z-[100] flex items-center justify-center bg-background/70 p-6 backdrop-blur-[2px] duration-150 animate-in fade-in-0"><div className="flex h-full w-full flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-primary bg-primary/5 text-center"><FileInput className="h-12 w-12 text-primary" /><p className="text-2xl font-semibold">Drop it anywhere</p><p className="max-w-md text-muted-foreground">POs, invoices, challans, wire sheets, drawings, checklists, lists. One or many. The ERP reads each one and shows what can be done with it.</p></div></div>}
    {items.length > 0 && !open && <button type="button" data-drop-waiting className="fixed bottom-4 right-4 z-40 flex items-center gap-2 rounded-full border border-primary/40 bg-card px-4 py-2.5 text-sm font-medium shadow-lg hover:bg-muted" onClick={() => setOpen(true)}>{job ? <Loader2 className="h-4 w-4 animate-spin text-primary" /> : <FileInput className="h-4 w-4 text-primary" />} {plural(items.length, "file")} waiting <span className="text-primary underline underline-offset-2">Open</span></button>}
    <Dialog open={open} onOpenChange={setOpen}><DialogContent className="max-h-[calc(100dvh-1.5rem)] max-w-3xl overflow-y-auto" data-intake>
      <DialogHeader><DialogTitle>{!items.length ? "Upload" : next ? `Reading ${plural(items.length, "file")}` : plural(items.length, "file")}</DialogTitle><DialogDescription>{items.length ? "Read here in your browser and not sent anywhere. You can close this window: the files wait under Upload until you use them or leave them out." : "POs, invoices, challans, wire sheets, drawings, checklists, lists. One or many. The ERP reads each one and shows what can be done with it."}</DialogDescription></DialogHeader>
      {!items.length && <div className="flex flex-col items-center gap-4 rounded-xl border-2 border-dashed px-4 py-10 text-center"><FileInput className="h-10 w-10 text-primary" /><p className="font-medium"><span className="[@media(pointer:coarse)]:hidden">Drop files here, or paste a picture with Ctrl V</span><span className="hidden [@media(pointer:coarse)]:inline">Take a photo, or choose files</span></p><IntakeWays first /></div>}
      {items.length > 0 &&
      <div className="space-y-4">
        {groups.map(([kind, list]) => { const w = WORK[kind as keyof typeof WORK], allowed = !w || may[w.who], waiting = kind === "unknown" ? [] : ONE_AT_A_TIME.includes(kind) ? list.slice(0, 1) : list; return (
          <section key={kind} data-kind={kind} className="overflow-hidden rounded-lg border">
            <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b bg-surface-2 px-4 py-3"><span className="text-primary">{w?.icon ?? (kind === "our-po" ? <ScrollText className="h-5 w-5" /> : <FileQuestion className="h-5 w-5" />)}</span>
              <div className="min-w-0 flex-1 basis-56"><h3 className="font-semibold">{w ? (list.length > 1 ? `${list.length} ${w.many[0].toLowerCase() === w.many[0] ? w.many : w.many.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())}` : w.label) : kind === "our-po" ? "Our own purchase order" : "Not recognised"}</h3><p className="text-sm text-muted-foreground">{w ? (allowed ? w.does : "Another department does this. You can say what else it is.") : kind === "our-po" ? "It is in the ERP already" : "Say what it is, and it goes to the right place"}</p></div>
              {allowed && w?.also?.map((x) => <Button key={x.label} variant="ghost" onClick={() => go(kind, waiting, x)}>{x.label}</Button>)}{w && allowed && <Button onClick={() => go(kind, waiting)}>{w.button(waiting.length)} <ArrowRight className="h-4 w-4" /></Button>}</header>
            <ul className="divide-y">{list.map((x) => <Line key={x.id} x={x} vendors={vendors} customers={customers as any[]} options={options} onKind={(k, own) => change(x.id, { kind: k, said: !own })} onAway={() => drop([x.id])} onGo={() => setOpen(false)} />)}</ul>
          </section>); })}
        {items.filter((x) => !x.guess).map((x) => <p key={x.id} role="status" className="flex items-center gap-2.5 rounded-lg border px-4 py-3 text-sm"><Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" /><span className="min-w-0 flex-1 truncate">{x.file.name}</span><span className="text-muted-foreground">{x.step ?? "Waiting"}</span></p>)}
        <div className="flex flex-wrap items-center justify-between gap-2"><IntakeWays /><div className="flex flex-wrap gap-2">{doubtful.length > 1 && <Button size="sm" variant="outline" disabled={doubtful.every((x) => x.again)} onClick={() => doubtful.forEach((x) => change(x.id, { again: true }))}><RotateCw className="h-4 w-4" /> Read all again</Button>}<Button size="sm" variant="ghost" onClick={() => { drop(items.map((x) => x.id)); setOpen(false); }}>Leave out all</Button></div></div>
      </div>}
    </DialogContent></Dialog>
  </>);
}

/** Read as a picture: here a second, closer reading can find more. */
const isPicture = (f: File) => /\.(pdf|jpe?g|png)$/i.test(f.name) || /^image\/(png|jpeg)$|pdf$/.test(f.type);
/** One file: what was found in it, what is known about it already, and "something else". */
function Line({ x, vendors, customers, options, onKind, onAway, onGo }: { x: Item; vendors: { id: string; name: string }[]; customers: { id: string; name: string }[]; options: Option[]; onKind: (k: Kind, own?: boolean) => void; onAway: () => void; onGo: () => void }) {
  const g = x.guess!, r = g.read, isPo = x.kind === "customer-po", { data: logged = [] } = useCustomerPos();
  const { data: ours = [] } = useQuery({ queryKey: ["purchase_orders", "dropped", g.orders], enabled: g.orders.length > 0, queryFn: async () => { const { data, error } = await supabase.from("purchase_orders").select("id, po_number, status, vendors:vendor_id ( name )").in("po_number", g.orders); if (error) throw error; return data as any[]; } });
  const { data: parts = [] } = useQuery({ queryKey: ["parts", "dropped", g.codes], enabled: g.codes.length > 0 && !["customer-po", "invoice", "our-invoice", "challan"].includes(x.kind!), queryFn: async () => { const { data, error } = await supabase.from("parts").select("id, part_code, name").in("part_code", g.codes); if (error) throw error; return data as { id: string; part_code: string; name: string }[]; } });
  const twin = isPo && r?.number ? logged.find((p) => docKey(p.po_number) === docKey(r.number) && (!g.customer || p.customer_id === g.customer)) : undefined, { data: got = [] } = useInvoiceTwins(x.kind === "invoice" ? g.vendor ?? "" : "", r?.number ?? ""), { data: on = [] } = useDispatchInvoiceTwins(x.kind === "our-invoice" ? g.customer ?? "" : "", r?.number ?? "");
  // a purchase order that we sent ourselves
  useEffect(() => { if (isPo && ours.length && !g.customer && r && docKey(r.number) === docKey(ours[0].po_number)) onKind("our-po", true); }, [ours.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const from = (g.vendor ? vendors : customers).find((v) => v.id === (g.vendor ?? g.customer))?.name, found = [r?.number, from, r?.lines.length ? plural(r.lines.length, "line") : "", r?.date ? dmy(r.date) : "", x.kind === "invoice" && ours[0] ? `for ${ours[0].po_number}` : "", g.wires ? plural(g.wires, "wire") : "", ...parts.slice(0, 3).map((p) => `${p.part_code} ${p.name}`)].filter(Boolean).join(", ");
  return (
    <li data-dropped={x.file.name} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm">
      {x.picture ? <img src={x.picture} alt="" className="h-14 w-11 shrink-0 rounded border object-cover object-top" /> : <span className="flex h-14 w-11 shrink-0 items-center justify-center rounded border bg-muted/50 text-xs uppercase text-muted-foreground">{x.file.name.split(".").pop()?.slice(0, 4)}</span>}
      <div className="min-w-0 flex-1 basis-56"><p className="line-clamp-2 font-medium" title={x.file.name}>{found || x.file.name}</p>{found && <p className="truncate text-xs text-muted-foreground">{x.file.name}</p>}<p className="text-xs text-muted-foreground">{x.kind === g.kind || x.kind === "our-po" ? g.why : "You said what it is"}{!g.sure && x.kind === g.kind && x.kind !== "unknown" ? ". Not certain, check it" : ""}</p>
        {(x.again || x.more) && <p role="status" className="mt-0.5 flex items-center gap-1.5 text-xs text-primary"><Loader2 className="h-3.5 w-3.5 animate-spin" /> {x.step ?? "Reading more closely…"}</p>}
        {twin && <p className="mt-1 text-warning">{twin.po_number} is logged already, on {dmy(twin.po_date)}. <Link className="font-medium underline underline-offset-2" to={`/customer-pos?open=${twin.id}`} onClick={() => { onAway(); onGo(); }}>Open it</Link></p>}
        {got.length > 0 && <p className="mt-1 text-warning">This invoice was received on {dmy(got[0].received_date)} with {got[0].grn_number}. <Link className="font-medium underline underline-offset-2" to={`/grn?tab=tracking&open=${got[0].grn_id}`} onClick={() => { onAway(); onGo(); }}>Open it</Link></p>}
        {on.length > 0 && <p className="mt-1 text-warning">This number is on {on[0].dispatch_number} of {dmy(on[0].dispatch_date)}. <Link className="font-medium underline underline-offset-2" to={`/sales?tab=dispatch&open=${on[0].id}`} onClick={() => { onAway(); onGo(); }}>Open it</Link></p>}
        {(x.kind === "our-po" || (x.kind !== "invoice" && isPo && !g.customer)) && ours.map((o) => <p key={o.id} className="mt-1">{o.po_number}{o.vendors?.name ? ` to ${o.vendors.name}` : ""}. <Link className="font-medium underline underline-offset-2" to={`/purchase?tab=purchase-orders&open=${o.id}`} onClick={() => { onAway(); onGo(); }}>Open it</Link></p>)}
        <div className="flex flex-wrap gap-x-4">{!x.again && !x.more && isPicture(x.file) && (!g.sure || x.kind === "unknown" || !r?.lines.length) && <button type="button" className="mt-1 text-xs font-medium text-primary underline underline-offset-2" onClick={() => change(x.id, { again: true })}>Read again</button>}
        {x.pages && <button type="button" className="mt-1 text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground" onClick={() => import("@/lib/intake/toExcel").then((m) => m.saveAsExcel(x.file.name, x.pages!)).catch((e) => toast.error(e.message))}>Save as Excel</button>}</div></div>
      <div className="flex w-full items-center gap-1 sm:w-64"><Pick small label={`What is ${x.file.name}`} value={x.kind === "our-po" ? "unknown" : options.some(([k]) => k === x.kind) ? x.kind! : "unknown"} onChange={(k) => onKind(k as Kind)} options={options} /><Button size="icon" variant="ghost" className="h-9 w-9 shrink-0" aria-label={`Leave out ${x.file.name}`} onClick={onAway}><X className="h-4 w-4" /></Button></div>
    </li>
  );
}

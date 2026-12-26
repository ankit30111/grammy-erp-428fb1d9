import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { saveBlob } from "@/lib/zip";
import { extOf } from "@/lib/uploads";
import { docKey } from "./useTwins";
import { usePlantId } from "./usePlantId";

const db = supabase as any;
const call = async (fn: string, args: object) => { const { data, error } = await db.rpc(fn, args); if (error) throw error; return data; };
/** The database asks for a tick: "Tick that ... if it is meant". The form then shows one. */
export const asksTick = (e: unknown) => /\bTick that\b/.test((e as any)?.message ?? "");

export interface DispatchLine { id: string; part_id: string; customer_po_id: string | null; quantity: number; packing: string | null; from_stock: number; parts: { part_code: string; name: string; uom: string | null } | null; po: { po_number: string } | null }
export interface Dispatch { id: string; dispatch_number: string; dispatch_date: string; customer_id: string; invoice_number: string | null; invoice_date: string | null; /** Its file, in the bucket dispatch-invoices. */ invoice_path: string | null; delivery_note_number: string | null; /** In the bucket dispatch-notes. */ delivery_note_path: string | null; updated_at: string; vehicle_number: string | null; note: string | null; status: string; customers: { name: string } | null; lines: DispatchLine[]; lots: { quantity: number; lot: { parts: { part_code: string; name: string } | null } | null }[] }
export const useDispatches = () => useQuery({ queryKey: ["dispatches"], refetchOnWindowFocus: true, queryFn: async (): Promise<Dispatch[]> => {
  const { data, error } = await db.from("dispatch_orders").select("id, dispatch_number, dispatch_date, customer_id, invoice_number, invoice_date, invoice_path, delivery_note_number, delivery_note_path, updated_at, vehicle_number, note, status, customers ( name ), lines:dispatch_lines ( id, part_id, customer_po_id, quantity, packing, from_stock, parts ( part_code, name, uom ), po:customer_pos ( po_number ) ), lots:dispatch_order_items ( quantity, lot:finished_goods_inventory ( parts ( part_code, name ) ) )").order("dispatch_date", { ascending: false }).order("created_at", { ascending: false }).limit(1000);
  if (error) throw error; return data ?? [];
} });
/** One line per product that is ordered, planned or ready. */
export interface Position { part_id: string; part_code: string; name: string; uom: string; ready: number; counted: boolean; to_send: number; building: number; to_build: number; to_plan: number; first_due: string | null }
export const usePositions = () => { const plant = usePlantId(); return useQuery({ queryKey: ["product-position", plant], enabled: !!plant, refetchOnWindowFocus: true, queryFn: async () => (await call("product_position", { p_plant: plant })) as Position[] }); };
export interface Entry { id: string; part_id: string; kind: "COUNTED" | "MADE"; quantity: number; before: number | null; made_on: string; note: string | null; parts_used: { part_code: string; quantity: number }[]; cancelled_at: string | null; parts: { part_code: string; name: string } | null }
export const useEntries = () => { const plant = usePlantId(); return useQuery({ queryKey: ["product-entries", plant], enabled: !!plant, queryFn: async (): Promise<Entry[]> => { const { data, error } = await db.from("product_entries").select("id, part_id, kind, quantity, before, made_on, note, parts_used, cancelled_at, parts ( part_code, name )").eq("plant_id", plant).is("cancelled_at", null).order("made_on", { ascending: false }).order("created_at", { ascending: false }).limit(300); if (error) throw error; return data ?? []; } }); };

function useChange<I, O>(run: (x: I, plant: string) => Promise<O>, quiet = false) {
  const qc = useQueryClient(), plant = usePlantId();
  return useMutation({ mutationFn: (x: I) => { if (!plant) throw new Error("No plant is selected"); return run(x, plant); },
    onSettled: () => { qc.invalidateQueries({ predicate: (q) => /^(dispatch|product-|customer-pos|plan|stock|inventory|finished|today-board|my-tasks|subassembly|voucher-materials|shortages|erp-files)/.test(String(q.queryKey[0] ?? "")) }); },
    onError: (e: any) => { if (!quiet || !asksTick(e)) toast.error(e?.message ?? "That could not be saved"); } });
}
/* The papers of a dispatch as files: the invoice and the delivery note. They are stored first; when saving fails they are taken out again. */
export const INVOICE_BUCKET = "dispatch-invoices", NOTE_BUCKET = "dispatch-notes";
async function withPapers<T>(papers: [bucket: string, file: File | undefined][], run: (...paths: (string | undefined)[]) => Promise<T>): Promise<T> {
  const done: [string, string][] = [], paths: (string | undefined)[] = [];
  try {
    for (const [bucket, file] of papers) {
      if (!file) { paths.push(undefined); continue; }
      const path = `${crypto.randomUUID()}${extOf(file.name)}`, { error } = await supabase.storage.from(bucket).upload(path, file, { contentType: file.type || undefined });
      if (error) throw new Error(`${file.name} could not be stored, so nothing is saved yet. Try again, or save without the file. (${error.message})`);
      done.push([bucket, path]); paths.push(path);
    }
    return await run(...paths);
  } catch (e) { for (const [bucket, path] of done) await supabase.storage.from(bucket).remove([path]).catch(() => undefined); throw e; }
}
const paperName = (what: string, number: string | null, path: string, d: Dispatch) => `${what} ${(number ?? `for ${d.dispatch_number}`).replace(/[\\/:*?"<>|]+/g, "-")}${extOf(path)}`;
export async function downloadPaper(d: Dispatch, which: "invoice" | "note") {
  const inv = which === "invoice", path = (inv ? d.invoice_path : d.delivery_note_path)!, { data, error } = await supabase.storage.from(inv ? INVOICE_BUCKET : NOTE_BUCKET).download(path);
  if (error || !data) toast.error("The file could not be downloaded"); else saveBlob(data, paperName(inv ? "Invoice" : "Delivery note", inv ? d.invoice_number : d.delivery_note_number, path, d));
}
/** Other dispatches to this customer with the same invoice or delivery note number. */
export const useDispatchInvoiceTwins = (customer: string, invoice: string, except?: string, paper: "invoice" | "note" = "invoice") =>
  useQuery({ queryKey: ["dispatch", `${paper}-twins`, customer, docKey(invoice), except], enabled: !!customer && docKey(invoice).length > 0, queryFn: () => (paper === "note" ? call("dispatch_note_twins", { p_customer: customer, p_number: invoice, p_except: except ?? null }) : call("dispatch_invoice_twins", { p_customer: customer, p_invoice: invoice, p_except: except ?? null })) as Promise<{ id: string; dispatch_number: string; dispatch_date: string }[]> });
export interface NewDispatch { customer: string; date: string; lines: { part_id: string; customer_po_id: string | null; quantity: number; packing?: string }[]; invoice: string; invoice_date: string; vehicle: string; note: string; delivery: string; again?: boolean; file?: File; note_file?: File }
export const useSaveDispatch = () => useChange((d: NewDispatch, p) => withPapers([[INVOICE_BUCKET, d.file], [NOTE_BUCKET, d.note_file]], (path, note) => call("dispatch_save", { p_plant: p, p_customer: d.customer, p_date: d.date, p_lines: d.lines, p_invoice: d.invoice || null, p_invoice_date: d.invoice_date || null, p_vehicle: d.vehicle || null, p_note: d.note || null, p_again: !!d.again, ...(path ? { p_file: path } : {}), ...(d.delivery.trim() ? { p_delivery_note: d.delivery } : {}), ...(note ? { p_note_file: note } : {}) }) as Promise<{ id: string; number: string; quantity: number; not_in_stock: number; complete: string[] }>), true);
export const useDispatchDetails = () => useChange((d: { id: string; invoice: string; invoice_date: string; vehicle: string; note: string; /** A new file. */ file?: File; /** A file that is stored already, or "" to take it off. */ path?: string; delivery?: string; note_file?: File; note_path?: string }) => withPapers([[INVOICE_BUCKET, d.file], [NOTE_BUCKET, d.note_file]], (path = d.path, note = d.note_path) => call("dispatch_details", { p_id: d.id, p_invoice: d.invoice, p_invoice_date: d.invoice_date || null, p_vehicle: d.vehicle, p_note: d.note, ...(path === undefined ? {} : { p_file: path }), ...(d.delivery === undefined ? {} : { p_delivery_note: d.delivery }), ...(note === undefined ? {} : { p_note_file: note }) })));
export const useCancelDispatch = () => useChange((id: string) => call("dispatch_cancel", { p_id: id }));
export interface NewEntry { part_id: string; kind: "COUNTED" | "MADE"; quantity: number; day: string; note: string; use_parts: boolean; again?: boolean }
export const useEnterProduct = () => useChange((e: NewEntry, p) => call("product_enter", { p_plant: p, p_part: e.part_id, p_kind: e.kind, p_quantity: e.quantity, p_day: e.day || null, p_note: e.note || null, p_use_parts: e.use_parts, p_again: !!e.again }) as Promise<{ id: string; before: number; parts_used: number; missed: string[] }>, true);
export const useCancelEntry = () => useChange((id: string) => call("product_entry_cancel", { p_id: id }));

/** "16 x 18 + 1 x 33" is 321. Nothing when it is not written that way. */
export const packed = (s: string): number | null => { const t = s.replace(/\s+/g, "").replace(/[×*X]/g, "x").replace(/\+$/, ""); if (!/^\d+x\d+(\+\d+(x\d+)?)*$/.test(t)) return null; return t.split("+").reduce((n, x) => { const [a, b = "1"] = x.split("x"); return n + Number(a) * Number(b); }, 0); };

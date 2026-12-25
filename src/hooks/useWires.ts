import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

/**
 * Wires (Y codes) and wire sets (C codes). The database compares, checks and decides what is allowed
 * (supabase/migrations/20261225170000_wires.sql); a person picks one of the three choices.
 */
const db = supabase as any;
const call = async (fn: string, args: Record<string, unknown> = {}) => { const { data, error } = await db.rpc(fn, args); if (error) throw error; return data; };

export interface Connector { id: string; name: string; pins: number | null; family: string; is_bare: boolean; is_listed: boolean }
/** One wire as on the specification sheet. */
export interface WireDetails {
  part_id: string; code: string; name: string; state: string; end1: string | null; seq1: string | null; colours1: string[] | null; tt1: number | null; bare1: boolean | null; end1_id: string | null;
  end2: string | null; seq2: string | null; colours2: string[] | null; tt2: number | null; bare2: boolean | null; end2_id: string | null;
  length: number | null; length2: number | null; wires: number | null; gauge: string | null; od: number | null; type: string | null; branched: boolean | null;
  revision: number | null; drawing: boolean; drawing_pending: boolean; unverified: string[]; missing: string[];
}
/** What is typed in the Wire Maker. */
export interface WireSpec { end1: string; seq1: string; colours1: string[]; tt1: string; length: string; gauge: string; od: string; type: string; branched: string; end2: string; seq2: string; colours2: string[]; tt2: string; length2: string }
export const EMPTY_SPEC: WireSpec = { end1: "", seq1: "", colours1: [], tt1: "", length: "", gauge: "", od: "", type: "", branched: "", end2: "", seq2: "", colours2: [], tt2: "", length2: "" };
/** Something was typed that a wire can be compared with. */
export const hasDetail = (s: WireSpec) => !!(s.end1 || s.end2 || positions(s.seq1).length || positions(s.seq2).length || s.length || s.gauge || s.od || s.type || s.colours1.some(Boolean) || s.colours2.some(Boolean));
const text = (v: unknown) => (v == null ? "" : String(v));
/** A stored wire as the form shows it. */
export const specOf = (d: WireDetails): WireSpec => ({ end1: text(d.end1_id), seq1: text(d.seq1), colours1: d.colours1 ?? [], tt1: text(d.tt1), length: text(d.length), gauge: text(d.gauge), od: text(d.od), type: text(d.type), branched: text(d.branched),
  end2: text(d.end2_id), seq2: text(d.seq2), colours2: d.colours2 ?? [], tt2: text(d.tt2), length2: d.length2 != null && d.length2 !== d.length ? text(d.length2) : "" });
export interface Match {
  part_id: string; part_code: string; name: string; details: WireDetails; turned: boolean; differences: { field: string; state: string; text: string | null }[]; length_diff: number | null; very_close: boolean;
  blocked: boolean; needs_check: boolean; identical: boolean; used_in: string | null; used_count: number; stock: number; lifecycle: string; place: number;
}
export interface WireRow { details: WireDetails; old_text: string | null; lifecycle: string; replaced_by: string | null; issues: { field: string; name: string | null; text: string | null }[]; used_count: number }
export interface SetLine { usage: string | null; wire: string; quantity: number; details: WireDetails }
export interface WireSet { id: string; part_code: string; name: string; is_set: boolean; looks_like: boolean; lines: SetLine[]; open_pos: number }
export interface PoWire { item_id: string; set_code: string; set_name: string; sets: number; line_no: number; usage: string | null; wire_code: string; quantity: number; total: number; details: WireDetails; saved_at: string | null }
export interface Notice { id: string; part_code: string; new_code: string | null; kind: "REPLACED" | "LENGTH"; message: string; from_date: string; old_stock: number }

/** "1 2 x" or "1-2" as single positions. */
export const positions = (seq: string) => (seq.toLowerCase().match(/x+|\d+/g) ?? []).map((v) => (v.startsWith("x") ? "x" : v));
export const wiresIn = (seq: string) => positions(seq).filter((v) => v !== "x");

const list = <T,>(key: unknown[], fn: () => Promise<T>, more: object = {}) => ({ queryKey: ["wires", ...key], queryFn: fn, ...more });
export const useConnectors = () => useQuery(list(["connectors"], async () => { const { data, error } = await db.from("wire_connectors").select("*").order("family").order("pins"); if (error) throw error; return data as Connector[]; }, { staleTime: 5 * 60_000 }));
export const useCloseMm = () => useQuery(list(["close"], async () => { const { data, error } = await db.from("wire_settings").select("close_mm").single(); if (error) throw error; return Number(data.close_mm); }));
export const useMatches = (spec: WireSpec, wide: boolean) => useQuery(list(["match", spec, wide], () => call("wire_match", { p_spec: spec, p_wide: wide }) as Promise<Match[]>, { enabled: hasDetail(spec), placeholderData: (old: any) => old }));
export const useMissing = (spec: WireSpec) => useQuery(list(["missing", spec], async () => (await call("wire_missing", { p_spec: spec }))[0] as { missing: string[]; new_name: string | null }, { placeholderData: (old: any) => old }));
export const useWireList = () => useQuery(list(["list"], () => call("wire_list") as Promise<WireRow[]>));
export const useWireSets = (enabled = true) => useQuery(list(["sets"], () => call("wire_set_list") as Promise<WireSet[]>, { enabled }));
export const useWire = (id?: string) => useQuery(list(["one", id], () => call("wire_details", { p_part: id }) as Promise<WireDetails>, { enabled: !!id }));
export const usePoWires = (po?: string | null) => useQuery(list(["po", po], () => call("po_wire_lines", { p_po: po }) as Promise<PoWire[]>, { enabled: !!po }));
export const useWireWarnings = (parts: string[]) => useQuery(list(["warnings", [...parts].sort()], () => call("po_wire_warnings", { p_parts: parts }) as Promise<{ kind: string; message: string }[]>, { enabled: parts.length > 0 }));
export const useNotices = (parts: string[]) => useQuery(list(["notices", [...parts].sort()], () => call("part_notices_for", { p_parts: parts }) as Promise<Notice[]>, { enabled: parts.length > 0, staleTime: 60_000 }));
export const useOpenNotices = () => useQuery(list(["open-notices"], () => call("part_notices_open") as Promise<(Notice & { is_read: boolean })[]>));
export const loadPoWires = (po: string) => call("po_wire_lines", { p_po: po }) as Promise<PoWire[]>;

export function useWireChange<A, R = any>(fn: (a: A) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onError: (e: any) => { toast.error(e?.message ?? "Could not save"); },
    onSuccess: () => { qc.invalidateQueries({ predicate: (q) => /^(wires|ecns|ecn-|parts|bom|raw|my-tasks|stock|buyable|inventory)/.test(String(q.queryKey[0] ?? "")) }); } });
}
/** The closest three for every wire of a specification sheet. */
export const useMatchMany = (specs: WireSpec[]) => useQuery(list(["many", specs], async () => { const rows = (await call("wire_match_many", { p_specs: specs })) as { line: number; matches: Match[] }[]; return specs.map((_, i) => rows.find((x) => x.line === i)?.matches ?? []); }, { enabled: specs.length > 0, placeholderData: (old: any) => old }));
export interface SavedDetails { part_code: string; filled: string[]; corrected: string[]; details: WireDetails }
export const saveDetails = (a: { part: string; spec: WireSpec; checked: boolean; reason?: string }) => call("wire_save_details", { p_part: a.part, p_spec: a.spec, p_checked: a.checked, p_reason: a.reason || null }) as Promise<SavedDetails>;
export const useSaveDetails = () => useWireChange(saveDetails);
export const useMakeWire = () => useWireChange((a: { spec: WireSpec; reason: string; shown: string[] }) => call("wire_make", { p_spec: a.spec, p_reason: a.reason || null, p_shown: a.shown }) as Promise<{ id: string; part_code: string; approval_status: string }>);
export const useUseWire = () => useWireChange((a: { part: string; spec: WireSpec; checked: boolean; shown: string[] }) => call("wire_use", { p_part: a.part, p_spec: a.spec, p_checked: a.checked, p_shown: a.shown }) as Promise<{ id: string; part_code: string; ecn_no: string | null }>);
export const useReplaceWire = () => useWireChange((a: { old: string; spec: WireSpec; reason: string; items: string[]; production: string[]; sets: string[]; shown: string[] }) =>
  call("wire_replace", { p_old: a.old, p_spec: a.spec, p_reason: a.reason, p_items: a.items, p_production: a.production, p_sets: a.sets, p_shown: a.shown }) as Promise<{ id: string; part_code: string; ecn_no: string }>);
export const useAddConnector = () => useWireChange((a: { pins: number; family: string }) => call("wire_connector_add", { p_pins: a.pins, p_family: a.family }) as Promise<string>);
export const useSetCloseMm = () => useWireChange((mm: number) => call("wire_set_close_mm", { p: mm }));
export const useSaveSet = () => useWireChange((a: { id: string; lines: { usage: string; wire: string; quantity: number }[] }) => call("wire_set_save", { p_set: a.id, p_lines: a.lines }));
export const useUnmarkSet = () => useWireChange((id: string) => call("wire_set_unmark", { p_set: id }));
export const useAddPoWires = () => useWireChange((po: string) => call("po_wires_add", { p_po: po }) as Promise<number>);
export const useReadNotices = () => useWireChange((ids: string[]) => call("part_notices_read", { p_ids: ids }));
export const useOldStock = () => useWireChange((a: { old: string; location: string; quantity: number }) => call("wire_use_old_stock", { p_old: a.old, p_location: a.location, p_quantity: a.quantity, p_fits: true }));
export const useVendorSource = () => useWireChange(async (a: { id: string; source: string | null }) => { const { error } = await db.from("part_vendors").update({ source: a.source }).eq("id", a.id); if (error) throw error; });

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { PLAN_KEYS } from "@/hooks/usePlans";

const db = supabase as any;

/** LOCAL = India, IMPORTED = China, null = nobody has chosen yet (or it is made here). */
export type PartSource = "LOCAL" | "IMPORTED" | null;
export interface Marks { ccl: boolean; source: PartSource }
export const NO_MARKS: Marks = { ccl: false, source: null };
export const countryOf = (s: PartSource) => (s === "LOCAL" ? "India" : s === "IMPORTED" ? "China" : "");
export const marksOfPart = (p?: { is_ccl?: boolean | null; sourcing_type?: string | null; source_type?: string | null } | null): Marks => ({
  ccl: !!p?.is_ccl, source: p?.source_type && p.source_type !== "PURCHASED" ? null : p?.sourcing_type === "LOCAL" || p?.sourcing_type === "IMPORTED" ? p.sourcing_type : null,
});

const read = (m?: string): Marks => (m ? { ccl: m.includes("c"), source: m.includes("l") ? "LOCAL" : m.includes("i") ? "IMPORTED" : null } : NO_MARKS);
async function load() {
  const { data, error } = await db.rpc("part_marks");
  if (error) throw error;
  return (data ?? {}) as Record<string, string>;
}
/** The marks of one part by its code, for work outside a screen (a download). */
export const marksOfCode = async (code: string) => read((await load())[code]);

/** The marks of every part code. Read once and shared, so any list can colour its codes. */
export function usePartMarks() {
  const { data } = useQuery({ queryKey: ["part-marks"], queryFn: load, staleTime: 5 * 60_000 });
  return (code?: string | null) => read(code ? data?.[code] : undefined);
}

export interface MarkChange { parts: { id: string; marks: Marks }[]; ccl?: boolean; source?: "LOCAL" | "IMPORTED" }

/** Marks one part or many, and offers to undo it. */
export function useMarkParts() {
  const qc = useQueryClient();
  const call = async (fn: string, args: Record<string, unknown>) => { const { error } = await db.rpc(fn, args); if (error) throw error; };
  const setCcl = (ids: string[], ccl: boolean) => (ids.length ? call("parts_set_ccl", { p_parts: ids, p_ccl: ccl }) : undefined);
  const setSource = (ids: string[], source: PartSource) => (ids.length ? call("parts_set_supply", { p_parts: ids, p_source: source ?? "NONE", p_vendor: null }) : undefined);
  const refresh = () => { for (const k of ["part-marks", "parts", "raw-materials", ...PLAN_KEYS]) qc.invalidateQueries({ queryKey: [k] }); };
  return useMutation({
    mutationFn: async ({ parts, ccl, source }: MarkChange) => {
      const changed = parts.filter((p) => (ccl !== undefined && p.marks.ccl !== ccl) || (source && p.marks.source !== source));
      if (ccl !== undefined) await setCcl(changed.map((p) => p.id), ccl);
      if (source) await setSource(changed.map((p) => p.id), source);
      return changed;
    },
    onSuccess: (changed, { ccl, source }) => {
      refresh();
      if (!changed.length) { toast.info("They were marked like that already"); return; }
      const n = `${changed.length} part${changed.length === 1 ? "" : "s"}`;
      toast.success(ccl === undefined ? `${n} from ${countryOf(source!)}` : ccl ? `${n} marked as CCL` : `${n} no longer CCL`, {
        duration: 8000,
        action: { label: "Undo", onClick: async () => {
          try {
            if (ccl !== undefined) await setCcl(changed.map((p) => p.id), !ccl);
            else for (const s of ["LOCAL", "IMPORTED", null] as PartSource[]) await setSource(changed.filter((p) => p.marks.source === s).map((p) => p.id), s);
            refresh(); toast.success("Undone");
          } catch (e) { toast.error((e as Error).message); }
        } },
      });
    },
    onError: (e: any) => { toast.error(e?.message ?? "That could not be saved"); },
  });
}

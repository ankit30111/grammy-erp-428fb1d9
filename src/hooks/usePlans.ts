import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { usePlantId } from "@/hooks/usePlantId";

const db = supabase as any;

/** What we are building next: a product, a quantity and a date. A container is optional. */
export interface Plan {
  id: string; plan_number: string; plant_id: string; part_id: string; quantity: number; needed_on: string;
  /** False: only the month is decided, the day follows later. */
  day_known?: boolean;
  with_container: boolean; container_number: string | null; import_container_id: string | null; received_on: string | null;
  parts_days: number; iqc_days: number; status: "OPEN" | "CLOSED" | "CANCELLED"; notes: string | null; created_at: string;
  /** What was really made, once the plan is closed. May differ from the planned quantity. */
  closed_quantity?: number | null; closed_at?: string | null;
  parts: { part_code: string; name: string; source_type: string } | null;
  /** False: the product has no parts list yet, so its shortages cannot be worked out. */
  has_parts_list?: boolean;
}
export interface PlanLine {
  plan_id: string; part_id: string; part_code: string; name: string; category: string | null; uom: string;
  /** LOCAL: India. IMPORTED: China. MADE: built here. Empty: nobody has chosen yet. */
  source: "LOCAL" | "IMPORTED" | "MADE" | "";
  need: number; in_store: number; at_iqc: number; on_order: number; in_kit: number; to_make: number; to_order: number;
  vendor_id: string | null; vendor_name: string | null; unit_price: number | null;
  /** False while the stock figure is the one from the December file. */
  counted: boolean;
  /** Short on paper only: count it before ordering it. */
  count_first: boolean;
  needed_on: string;
}
export interface PlanProgress {
  plan_id: string; parts: number; ready: number; waiting_iqc: number; ordered: number; in_kit: number; to_make: number;
  to_order: number; count_first: number; no_source: number; no_vendor: number; not_counted: number;
  pos_to_approve: number; po_lines_open: number; po_lines_late: number; iqc_lines: number; count_lines: number;
  vouchered: number; built: number; passed: number; fg_ready: number;
  /** Dispatched for it, taken from ready stock, and what is left to build after both. */
  sent: number; from_ready: number; to_build: number | null;
}
export interface OldStock { part_id: string; quantity: number; known: boolean; note: string | null; parts: { part_code: string; name: string; category: string | null; uom: string | null } }

/* ---- small helpers shared by the plan screens ---- */
export const num = (n: number | null | undefined) => Number(Number(n ?? 0).toFixed(3)).toLocaleString("en-IN");
export const dmy = (s?: string | null) => (s ? s.slice(0, 10).split("-").reverse().join("-") : "—");
export const monthText = (s: string) => new Date(`${s.slice(0, 7)}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
/** When a plan is built: its date, or only its month while the day is open. */
export const whenOf = (p: Pick<Plan, "needed_on" | "day_known">) => (p.day_known === false ? monthText(p.needed_on) : dmy(p.needed_on));
/** The day to count from while only the month is known: its first, or its last if the month is running. */
export const dayIn = (month: string) => (month > today().slice(0, 7) ? `${month}-01` : new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).toISOString().slice(0, 10));
export const plural = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
export const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
export const shiftDate = (iso: string, days: number) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
export const partsBy = (p: Pick<Plan, "needed_on" | "parts_days">) => shiftDate(p.needed_on, -p.parts_days);
export const iqcBy = (p: Pick<Plan, "needed_on" | "iqc_days">) => shiftDate(p.needed_on, -p.iqc_days);
/** What a plan builds, and its name in lists: the number first, as on a PO. */
/** A plan may exist before the parts list of its product. */
export const noPartsList = (p?: Plan | null) => p?.has_parts_list === false;
export const partsListLink = (part: string) => `/management/parts?bom=${part}`;
export const planWork = (p: Plan) => `${(p.parts?.name ?? "").trim()}, ${num(p.quantity)} pcs`;
export const planName = (p?: Plan | null) => (p ? `${p.plan_number}, ${planWork(p)}` : "No plan");

export const PLAN_KEYS = ["plans", "plan-lines", "loose-lines", "loose-needs", "plan-progress", "old-stock", "shortages", "purchase_orders", "my-tasks", "stock-count-balances", "inventory", "part-supply"];
export const useRefreshPlans = () => {
  const qc = useQueryClient();
  return (more: string[] = []) => { for (const k of [...PLAN_KEYS, ...more]) qc.invalidateQueries({ queryKey: [k] }); };
};

/** Which products have a parts list. One that has it is not asked for again. */
const listed = new Set<string>();
const checkLists = (parts: string[]) => Promise.all([...new Set(parts)].filter((p) => !listed.has(p)).map(async (p) => {
  const { count, error } = await db.from("bom").select("id", { count: "exact", head: true }).eq("parent_part_id", p).eq("is_active", true);
  if (error) throw error;
  if (count) listed.add(p);
}));
const live = { refetchInterval: 30_000, refetchOnWindowFocus: true } as const;
export const usePlans = () => {
  const plantId = usePlantId();
  return useQuery({
    queryKey: ["plans", plantId], enabled: !!plantId, ...live,
    queryFn: async (): Promise<Plan[]> => {
      const { data, error } = await db.from("production_plans").select("*, parts ( part_code, name, source_type )").eq("plant_id", plantId).neq("status", "CANCELLED").order("needed_on").order("created_at");
      if (error) throw error;
      const plans: Plan[] = data ?? [];
      await checkLists(plans.filter((p) => p.status === "OPEN").map((p) => p.part_id));
      return plans.map((p) => (p.status === "OPEN" ? { ...p, has_parts_list: listed.has(p.part_id) } : p));
    },
  });
};
const rpcQuery = <T,>(key: string, fn: string) => () => {
  const plantId = usePlantId();
  return useQuery({
    queryKey: [key, plantId], enabled: !!plantId, ...live,
    queryFn: async (): Promise<T[]> => { const { data, error } = await db.rpc(fn, { p_plant: plantId }); if (error) throw error; return data ?? []; },
  });
};
/** Worked out in the database each time it is read, so everybody sees the same figures. */
export const usePlanLines = rpcQuery<PlanLine>("plan-lines", "plan_lines");
/** What is needed and in no plan. plan_id of its lines is the id of the need. */
export interface LooseNeed { id: string; kind: "PO" | "BOUGHT" | "SPARE" | "VOUCHER"; part_id: string | null; label: string; detail: string; quantity: number; due: string; parts_by: string; has_list: boolean }
export const useLooseNeeds = rpcQuery<LooseNeed>("loose-needs", "loose_needs");
export const useLooseLines = rpcQuery<PlanLine>("loose-lines", "loose_lines");
export const usePlanProgress = () => {
  const plantId = usePlantId();
  return useQuery({
    queryKey: ["plan-progress", plantId], enabled: !!plantId,
    queryFn: async (): Promise<PlanProgress[]> => {
      const [a, b] = await Promise.all([db.rpc("plan_progress", { p_plant: plantId }), db.rpc("plan_cover", { p_plant: plantId })]);
      if (a.error ?? b.error) throw a.error ?? b.error;
      const cover = new Map<string, any>((b.data ?? []).map((c: any) => [c.plan_id, c]));
      return (a.data ?? []).map((g: any) => { const c = cover.get(g.plan_id); return { ...g, sent: Number(c?.sent ?? 0), from_ready: Number(c?.from_ready ?? 0), to_build: c ? Number(c.to_build) : null }; });
    },
  });
};

export const useOldStock = () => {
  const plantId = usePlantId();
  return useQuery({
    queryKey: ["old-stock", plantId], enabled: !!plantId,
    queryFn: async (): Promise<OldStock[]> => {
      const { data, error } = await db.from("stock_to_confirm").select("part_id, quantity, known, note, parts ( part_code, name, category, uom )").eq("plant_id", plantId).is("confirmed_at", null).limit(5000);
      if (error) throw error;
      return (data ?? []).sort((a: OldStock, b: OldStock) => a.parts.part_code.localeCompare(b.parts.part_code));
    },
  });
};
export const useVendorList = () => useQuery({
  queryKey: ["vendor-list"], staleTime: 60_000,
  queryFn: async (): Promise<{ id: string; name: string }[]> => {
    const { data, error } = await db.from("vendors").select("id, name").eq("is_active", true).eq("approval_status", "APPROVED").order("name");
    if (error) throw error;
    return data ?? [];
  },
});
/** Products and packs that can be planned. Parts printed per brand are planned as their brand version. */
export const usePlannable = () => useQuery({
  queryKey: ["plannable-parts"], staleTime: 60_000,
  queryFn: async (): Promise<{ id: string; part_code: string; name: string; source_type: string }[]> => {
    const { data, error } = await db.from("parts").select("id, part_code, name, source_type, brand_relevant, branded_from").in("source_type", ["FINISHED_GOOD", "ASSEMBLED_STOCKED"]).eq("is_active", true).eq("approval_status", "APPROVED").order("part_code").limit(2000);
    if (error) throw error;
    return (data ?? []).filter((p: any) => !(p.brand_relevant && !p.branded_from)).sort((a: any, b: any) => (a.source_type === b.source_type ? a.part_code.localeCompare(b.part_code) : a.source_type === "FINISHED_GOOD" ? -1 : 1));
  },
});

/** Everything kept in the store: bought parts and packs built here. */
export const useStoreParts = () => useQuery({
  queryKey: ["store-parts"], staleTime: 60_000,
  queryFn: async (): Promise<{ id: string; part_code: string; name: string; uom: string | null }[]> => {
    const out: any[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await db.from("parts").select("id, part_code, name, uom").in("source_type", ["PURCHASED", "ASSEMBLED_STOCKED"]).eq("is_active", true).order("part_code").range(from, from + 999);
      if (error) throw error;
      out.push(...(data ?? []));
      if (!data || data.length < 1000) return out;
    }
  },
});

/** One place for every change: run it, say what happened, re-read the lists. */
function useChange<I, O>(run: (input: I, plantId: string) => Promise<O>, more: string[] = []) {
  const plantId = usePlantId(), refresh = useRefreshPlans();
  return useMutation({
    mutationFn: async (input: I) => { if (!plantId) throw new Error("No plant is selected"); return run(input, plantId); },
    onSuccess: () => refresh(more),
    onError: (e: any) => { toast.error(e?.message ?? "That could not be saved"); },
  });
}
const call = async (fn: string, args: Record<string, unknown>) => { const { data, error } = await db.rpc(fn, args); if (error) throw error; return data; };

export type PlanInput = Partial<Plan> & { id?: string };
export const useSavePlan = () => useChange<PlanInput, string>(async ({ id, ...v }, plantId) => {
  const q = id ? db.from("production_plans").update(v).eq("id", id) : db.from("production_plans").insert({ ...v, plant_id: plantId });
  const { data, error } = await q.select("id").single();
  if (error) throw error;
  return data.id;
});
/** Close a plan at what was really made, with the customer POs that are finished with it. */
export const useClosePlan = () => useChange<{ id: string; made: number; pos: string[] }, void>((x) => call("plan_close", { p_plan: x.id, p_quantity: x.made, p_pos: x.pos }), ["customer-pos"]);
export const useReopenPlan = () => useChange<string, void>((id) => call("plan_reopen", { p_plan: id }), ["customer-pos"]);
/** Which plan builds a product of a customer's PO. No quantity: what no other plan builds yet. 0: take the link away. */
export const useLinkPo = () => useChange<{ po: string; part: string; plan: string; quantity?: number }, void>((x) => call("customer_po_plan_set", { p_po: x.po, p_part: x.part, p_plan: x.plan, p_quantity: x.quantity ?? null }), ["customer-pos"]);
export interface NewPo { vendor_id: string; plan_id: string | null; delivery_date: string | null; notes: string | null; is_import: boolean; currency: string; origin_country: string | null; loading_date: string | null; again?: boolean; items: { part_id: string; quantity: number; unit_price: number }[] }
export const useCreatePlanPos = () => useChange<NewPo[], string[]>((orders, plantId) => call("plan_create_pos", { p_plant: plantId, p_orders: orders }));
export const useSetPoLine = () => useChange<{ id: string; plan_id?: string | null; close?: boolean }, void>((x) => call("po_line_set", { p_item: x.id, p_plan: x.plan_id ?? null, p_link: x.plan_id !== undefined, p_close: !!x.close }));
export type EntryKind = "REJECTED" | "CONSUMED" | "SPARE_IN" | "SPARE_OUT";
export const useStockEntry = () => useChange<{ part_id: string; kind: EntryKind; quantity: number; note: string }, number>((x, plantId) => call("stock_entry", { p_plant: plantId, p_part: x.part_id, p_kind: x.kind, p_quantity: x.quantity, p_note: x.note || null }), ["stock-ledger", "logbook"]);

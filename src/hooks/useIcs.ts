import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

const db = supabase as any;
export const IC_BUCKET = "ic-datasheets";

export interface Ic {
  id: string; ic_number: string; manufacturer: string | null; category: string; description: string | null;
  value_rating: string | null; datasheet_path: string | null; datasheet_name: string | null;
  /** Chipset family; set when software is loaded into this IC. */
  chipset_id: string | null;
}
export interface IcWithUse extends Ic {
  uses: { id: string; alternate_of: string | null; model: { id: string; part_code: string; name: string } | null }[];
  pcbs: { id: string; alternate_of: string | null; pcb: { id: string; part_code: string; name: string } | null }[];
}
export interface PcbComponent {
  id: string; pcb_part_id: string; component_id: string; alternate_of: string | null; quantity: number | null; positions: string | null; notes: string | null;
  ic: Ic;
}
export interface ModelIc {
  id: string; model_id: string; ic_id: string; alternate_of: string | null; function: string | null; quantity: number | null; notes: string | null;
  ic: Ic;
  /** The ways of loading chosen for this product; none = every way of the IC's family. */
  tools: { tool_id: string }[];
}

/** Component types (BT, DSP, amplifier… capacitor, resistor…), in their set order. is_ic marks IC types. */
export function useIcCategoryRows() {
  return useQuery({
    queryKey: ["ic-categories"],
    queryFn: async () => {
      const { data, error } = await db.from("ic_categories").select("name, sort, is_ic").order("sort").order("name");
      if (error) throw error;
      return (data ?? []) as { name: string; sort: number; is_ic: boolean }[];
    },
  });
}
export function useIcCategories(onlyIc?: boolean) {
  const q = useIcCategoryRows();
  return { ...q, data: (q.data ?? []).filter((c) => !onlyIc || c.is_ic).map((c) => c.name) };
}

/** Every IC in the library, with the models it is used in. */
export function useIcLibrary() {
  return useQuery({
    queryKey: ["ic-library"],
    queryFn: async () => {
      const { data, error } = await db.from("ics")
        .select("*, uses:model_ics ( id, alternate_of, model:parts!model_ics_model_id_fkey ( id, part_code, name ) ), pcbs:pcb_components ( id, alternate_of, pcb:parts!pcb_components_pcb_part_id_fkey ( id, part_code, name ) )")
        .order("ic_number");
      if (error) throw error;
      return (data ?? []) as IcWithUse[];
    },
  });
}

/** The ICs of one model (JA-006), shared by all its brand codes. */
export function useModelIcs(modelId?: string | null) {
  return useQuery({
    queryKey: ["model-ics", modelId],
    enabled: !!modelId,
    queryFn: async () => {
      const { data, error } = await db.from("model_ics").select("*, ic:ics ( * ), tools:model_ic_tools ( tool_id )").eq("model_id", modelId).order("created_at");
      if (error) throw error;
      return (data ?? []) as ModelIc[];
    },
  });
}

/** The components on one PCB (E-, EE- codes). */
export function usePcbComponents(partId?: string | null) {
  return useQuery({
    queryKey: ["pcb-components", partId],
    enabled: !!partId,
    queryFn: async () => {
      const { data, error } = await db.from("pcb_components").select("*, ic:ics ( * )").eq("pcb_part_id", partId).order("created_at");
      if (error) throw error;
      return (data ?? []) as PcbComponent[];
    },
  });
}

const clean = (s: string) => s.replace(/[^\w.-]+/g, "_");
async function uploadDatasheet(icNumber: string, file: File) {
  const path = `${clean(icNumber)}/${Date.now()}_${clean(file.name)}`;
  const { error } = await supabase.storage.from(IC_BUCKET).upload(path, file);
  if (error) throw error;
  return { datasheet_path: path, datasheet_name: file.name };
}

export async function openDatasheet(path: string) {
  const { data, error } = await supabase.storage.from(IC_BUCKET).createSignedUrl(path, 600);
  if (error || !data) return toast.error("Could not open the datasheet");
  window.open(data.signedUrl, "_blank", "noopener");
}

export function useIcMutations() {
  const qc = useQueryClient();
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["ic-library"] });
    qc.invalidateQueries({ queryKey: ["model-ics"] });
    qc.invalidateQueries({ queryKey: ["ic-categories"] });
    qc.invalidateQueries({ queryKey: ["pcb-components"] });
    qc.invalidateQueries({ queryKey: ["chipsets"] });
  };
  const fail = (e: any) => toast.error(/ics_number_maker_uq|duplicate key/.test(e?.message ?? "") ? "That IC from that manufacturer is already in the library" : e?.message ?? "Could not save");

  /** Create an IC (with its datasheet) and return it. */
  const saveIc = useMutation({
    mutationFn: async ({ id, file, ...ic }: Partial<Ic> & { file?: File | null }) => {
      const row: Record<string, any> = {
        ic_number: ic.ic_number?.trim(), manufacturer: ic.manufacturer?.trim() || null, category: ic.category,
        description: ic.description?.trim() || null, value_rating: ic.value_rating?.trim() || null,
        ...(ic.chipset_id !== undefined ? { chipset_id: ic.chipset_id || null } : {}),
      };
      if (file) Object.assign(row, await uploadDatasheet(row.ic_number, file));
      const q = id ? db.from("ics").update(row).eq("id", id) : db.from("ics").insert(row);
      const { data, error } = await q.select("*").single();
      if (error) throw error;
      return data as Ic;
    },
    onSuccess: () => refresh(),
    onError: fail,
  });

  const addCategory = useMutation({
    mutationFn: async ({ name, isIc }: { name: string; isIc: boolean }) => {
      const { error } = await db.from("ic_categories").insert({ name: name.trim(), is_ic: isIc });
      if (error) throw error;
    },
    onSuccess: () => refresh(),
    onError: fail,
  });

  const addToModel = useMutation({
    mutationFn: async (row: { model_id: string; ic_id: string; alternate_of?: string | null; function?: string | null; quantity?: number | null }) => {
      const { error } = await db.from("model_ics").insert(row);
      if (error) throw error;
    },
    onSuccess: () => { refresh(); toast.success("IC added"); },
    onError: (e: any) => toast.error(/model_ics_model_id_ic_id_key|duplicate key/.test(e?.message ?? "") ? "That IC is already on this product" : e?.message ?? "Could not add"),
  });

  const updateLine = useMutation({
    mutationFn: async ({ id, ...patch }: { id: string; function?: string | null; quantity?: number | null; notes?: string | null }) => {
      const { error } = await db.from("model_ics").update(patch).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => refresh(),
    onError: fail,
  });

  const removeLine = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from("model_ics").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => refresh(),
    onError: fail,
  });

  const addToPcb = useMutation({
    mutationFn: async (row: { pcb_part_id: string; component_id: string; alternate_of?: string | null; quantity?: number | null; positions?: string | null }) => {
      const { error } = await db.from("pcb_components").insert(row);
      if (error) throw error;
    },
    onSuccess: () => { refresh(); toast.success("Component added"); },
    onError: (e: any) => toast.error(/pcb_components_pcb_part_id_component_id_key|duplicate key/.test(e?.message ?? "") ? "That component is already on this PCB" : e?.message ?? "Could not add"),
  });

  const removePcbLine = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from("pcb_components").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => refresh(),
    onError: fail,
  });

  return { saveIc, addCategory, addToModel, updateLine, removeLine, addToPcb, removePcbLine };
}

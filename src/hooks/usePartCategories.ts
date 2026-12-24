import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import type { PartSourceType } from "@/hooks/useParts";

/**
 * What the floor calls a kind of part. Semi-finished and sub-assembled goods are
 * one tier, "Sub-assembly": both are built here, stocked, issued and used inside
 * other parts (Grammy's decision, 23 Sep 2026).
 */
export type PartTier = "PURCHASE" | "SUB_ASSEMBLED" | "FINISHED";

export const PART_TIERS: { value: PartTier; label: string; blurb: string }[] = [
  { value: "PURCHASE", label: "Purchase Part", blurb: "Bought from a vendor as it is" },
  { value: "SUB_ASSEMBLED", label: "Sub-assembly", blurb: "Built here, stocked, used inside other parts" },
  { value: "FINISHED", label: "Finished Good", blurb: "What gets packed and dispatched" },
];

export const tierLabel = (tier?: string | null) =>
  PART_TIERS.find((t) => t.value === tier)?.label ?? tier ?? "";

export interface PartCategory {
  prefix: string;
  name: string;
  tier: PartTier;
  /** Derived from tier by the database; never set directly. */
  kind: PartSourceType;
  next_sequence: number;
  is_active: boolean;
  /** Which new parts start as critical components: ["*"] = all, else those with one of these words in the name. */
  ccl_words?: string[] | null;
}

/** Samarth's rule (PCBs, wires, amplifier boards, power supplies), as the category keeps it. Same as starts_as_ccl() in the database. */
export const startsAsCcl = (c: PartCategory | undefined, name: string) =>
  !!c?.ccl_words?.some((w) => w === "*" || new RegExp(`\\b${w}s?\\b`, "i").test(name));

/**
 * The part-code prefixes, read from the registry rather than a list in the code.
 *
 * The list used to be a const array in PartsManagement.tsx. An array in one
 * screen cannot keep a promise about every screen: it cannot stop an import, a
 * second form, or next month from giving a finished good the letter F while
 * F-001 is a gasket. The table can, and the database refuses a part whose letter
 * is not in it.
 */
export const usePartCategories = () => {
  const queryClient = useQueryClient();

  const { data: categories = [], isLoading } = useQuery({
    queryKey: ["part-categories"],
    queryFn: async (): Promise<PartCategory[]> => {
      const { data, error } = await supabase
        .from("part_categories")
        .select("prefix, name, tier, kind, next_sequence, is_active, ccl_words")
        .eq("is_active", true)
        .order("prefix");
      if (error) throw error;
      return (data ?? []) as unknown as PartCategory[];
    },
  });

  const { data: freePrefixes = [] } = useQuery({
    queryKey: ["free-part-prefixes"],
    queryFn: async (): Promise<string[]> => {
      const { data, error } = await supabase.from("free_part_prefixes").select("prefix");
      if (error) throw error;
      return (data ?? []).map((r: any) => r.prefix);
    },
  });

  const addCategory = useMutation({
    mutationFn: async (input: { prefix: string; name: string; tier: PartTier }) => {
      // tier only. `kind` is a generated column - sending it is an error, and
      // that is the point: the ledger type cannot be set to disagree with the
      // tier because there is no way to set it at all.
      const { error } = await supabase.from("part_categories").insert({
        prefix: input.prefix.toUpperCase(),
        name: input.name.trim(),
        tier: input.tier,
      });
      if (error) throw error;
    },
    onSuccess: (_d, input) => {
      queryClient.invalidateQueries({ queryKey: ["part-categories"] });
      queryClient.invalidateQueries({ queryKey: ["free-part-prefixes"] });
      toast.success(`${input.prefix.toUpperCase()} is now reserved for ${input.name}`);
    },
    onError: (error: any) => {
      // 23505 on the primary key means the letter is taken, which is the one
      // outcome this whole table exists to produce. Say which thing has it.
      toast.error(
        error?.code === "23505"
          ? "That letter, or that category name, is already in use. Pick another letter."
          : error?.message || "Could not add the category",
      );
    },
  });

  return { categories, freePrefixes, isLoading, addCategory };
};

/**
 * Ask the database for the next code under a prefix.
 *
 * Deliberately not computed in the browser from max()+1: two people pressing
 * Create in the same second would both read the same maximum and both be handed
 * P-472. The function takes a row lock, so the second one waits and gets P-473.
 */
export const issuePartCode = async (prefix: string, brand?: string): Promise<string> => {
  const { data, error } = await supabase.rpc("next_part_code", {
    p_prefix: prefix,
    p_brand: brand ?? null,
  } as any);
  if (error) throw error;
  return data as string;
};

/**
 * The two-letter brand code that closes every finished-good code: JP-001PH is built for
 * the brand registered as PH. Kept in the database so a code means one brand
 * everywhere, the same way a category prefix means one kind of part.
 */
export const useBrands = () => {
  const queryClient = useQueryClient();
  const { data: brands = [] } = useQuery({
    queryKey: ["brands"],
    queryFn: async (): Promise<{ letter: string; name: string }[]> => {
      const { data, error } = await (supabase as any)
        .from("brands").select("letter, name").eq("is_active", true).order("letter");
      if (error) throw error;
      return data ?? [];
    },
  });
  const addBrand = useMutation({
    mutationFn: async (input: { letter: string; name: string }) => {
      const { error } = await (supabase as any)
        .from("brands").insert({ letter: input.letter.toUpperCase(), name: input.name.trim() });
      if (error) throw error;
    },
    onSuccess: (_d, i) => {
      queryClient.invalidateQueries({ queryKey: ["brands"] });
      toast.success(`${i.letter.toUpperCase()} is now ${i.name}`);
    },
    onError: (e: any) =>
      toast.error(e?.code === "23505" ? "That letter or brand name is already in use" : e?.message),
  });
  return { brands, addBrand };
};

/**
 * The documents each kind of part carries. One list, read by the create form,
 * the edit form and the view, so a new requirement is added in one place.
 *
 *   Purchase part  - checked on arrival:      specification sheet, IQC checklist
 *   Sub-assembly   - checked as it is made:   CIR sheet, PQC checklist
 *   Finished good  - checked as it is made and before it ships:
 *                                             specification sheet, PQC and OQC checklists
 */
export type PartDocKey = "spec" | "iqc" | "cir" | "pqc" | "oqc";

export const PART_DOCS: Record<PartDocKey, { label: string; column: string; folder: string }> = {
  spec: { label: "Specification Sheet", column: "specification_sheet_url", folder: "specifications" },
  iqc: { label: "IQC Checklist", column: "iqc_checklist_url", folder: "iqc_checklists" },
  cir: { label: "CIR Sheet", column: "cir_sheet_url", folder: "cir_sheets" },
  pqc: { label: "PQC Checklist", column: "pqc_checklist_url", folder: "pqc_checklists" },
  oqc: { label: "OQC Checklist", column: "oqc_checklist_url", folder: "oqc_checklists" },
};

export const DOCS_FOR_TIER: Record<PartTier, PartDocKey[]> = {
  PURCHASE: ["spec", "iqc"],
  SUB_ASSEMBLED: ["cir", "pqc", "oqc"],
  FINISHED: ["spec", "pqc", "oqc"],
};

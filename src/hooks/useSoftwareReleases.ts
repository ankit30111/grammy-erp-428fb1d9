import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { sha256 } from "@/hooks/useChipsets";

/**
 * Software, run from R&D (Versions & brands):
 *   Base software  on the model, no brand, internal:   B0.1, B0.2 … B1.0
 *   Brand software on each brand code, what is flashed: 1.0, 1.1 … 2.0 — built on a
 *                  base, made for a BOM version, with its EQ / BT name / voice prompt.
 * Steps: file · version · testing report · issue list · R&D check · Management approval.
 * No locks yet: files can be replaced at any step; documents are reminders.
 * The approved brand version activated last is in production; Management can
 * put an older one back. Files: R&D, Management and Admin only.
 */

const db = supabase as any;
export const SOFTWARE_BUCKET = "software-releases";

export type ReleaseStatus = "TESTING" | "RD_CHECKED" | "APPROVED" | "REJECTED" | "WITHDRAWN";
export interface SoftwareRelease {
  id: string; kind: "BASE" | "BRAND"; part_id: string | null; part_code: string | null; brand: string | null; model_id: string; version: string;
  ic_id: string | null; ic_number: string | null; chipset: string | null;
  base_release_id: string | null; base_version: string | null; bom_version_id: string | null; bom_version: string | null;
  brand_bom_version: string | null; eq_profile: string | null; bt_name: string | null; voice_prompt: string | null;
  file_path: string; file_name: string; file_size: number | null; sha256: string | null;
  test_report_path: string | null; test_report_name: string | null;
  issue_list_path: string | null; issue_list_name: string | null;
  details: string | null; status: ReleaseStatus; decision_note: string | null;
  rd_checked_at: string | null; rd_checked_by_name: string | null;
  approved_at: string | null; approved_by_name: string | null; activated_at: string | null;
  created_by: string | null; created_by_name: string | null; created_at: string; updated_at: string;
  in_production: boolean | null;
}
export interface BrandCode { id: string; part_code: string; name: string; brand: string | null; model_version?: string | null }

export const fmtDay = (iso?: string | null) => (iso ? iso.slice(0, 10).split("-").reverse().join("-") : "");
export const shortSum = (s?: string | null) => (s ? `${s.slice(0, 8)}…${s.slice(-4)}` : "");
export const fmtSize = (n?: number | null) =>
  n == null ? "" : n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(2)} MB`;
const byNewest = (a: SoftwareRelease, b: SoftwareRelease) =>
  b.created_at.localeCompare(a.created_at) || b.version.localeCompare(a.version, "en", { numeric: true });

/** R&D: the model's brand codes and every release of each. */
export function useModelSoftware(modelId?: string | null) {
  return useQuery({
    queryKey: ["software-releases", modelId],
    enabled: !!modelId,
    queryFn: async () => {
      const [codes, rel] = await Promise.all([
        db.from("parts").select("id, part_code, name, brand, model_version").eq("model_id", modelId).eq("is_active", true).order("part_code"),
        db.from("software_release_history").select("*").eq("model_id", modelId),
      ]);
      if (codes.error) throw codes.error;
      if (rel.error) throw rel.error;
      return { codes: (codes.data ?? []) as BrandCode[], releases: ((rel.data ?? []) as SoftwareRelease[]).sort(byNewest) };
    },
  });
}

export interface SoftwareInProduction {
  part_id: string; ic_id: string | null; version: string; activated_at: string; sha256: string | null; file_size: number | null;
  bom_version: string | null; file_path: string | null; file_name: string | null;
}
/** Everyone: the version in production of these brand codes, one for each IC. */
export function useSoftwareInProduction(partIds: string[]) {
  return useQuery({
    queryKey: ["software-in-production", [...partIds].sort().join(",")],
    enabled: partIds.length > 0,
    queryFn: async () => {
      const { data, error } = await db.from("software_in_production").select("*").in("part_id", partIds);
      if (error) throw error;
      return (data ?? []) as SoftwareInProduction[];
    },
  });
}

const clean = (s: string) => s.replace(/[^\w.-]+/g, "_");
async function upload(folder: string, version: string, kind: string, file: File) {
  const path = `${folder.split("/").map(clean).join("/")}/${clean(version)}/${kind}_${Date.now()}_${clean(file.name)}`;
  const { error } = await supabase.storage.from(SOFTWARE_BUCKET).upload(path, file);
  if (error) throw error;
  return path;
}

/** The software file itself, proven to be the one that was approved. */
export async function getSoftwareFile(path: string, sum?: string | null) {
  const { data, error } = await supabase.storage.from(SOFTWARE_BUCKET).download(path);
  if (error || !data) throw new Error("The software file could not be downloaded");
  if (sum && (await sha256(data)) !== sum) throw new Error("The software file arrived damaged. Download it again.");
  return data;
}

export async function downloadSoftwareFile(path: string, name: string) {
  const { data, error } = await supabase.storage.from(SOFTWARE_BUCKET).download(path);
  if (error || !data) return toast.error("Could not download the file");
  const url = URL.createObjectURL(data);
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export type DocKind = "test_report" | "issue_list";

export function useSoftwareMutations(modelId: string) {
  const qc = useQueryClient();
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["software-releases", modelId] });
    qc.invalidateQueries({ predicate: (q) => String(q.queryKey[0] ?? "").startsWith("software-in-production") || String(q.queryKey[0] ?? "").startsWith("plm") });
  };
  const fail = (e: any) => toast.error(e?.code === "23505" ? "That version is already there" : e?.message ?? "Could not save");

  const create = useMutation({
    mutationFn: async (f: {
      kind: "BASE" | "BRAND"; modelCode: string; code?: BrandCode | null; version: string; file: File; ic_id?: string | null;
      testReport?: File | null; issueList?: File | null; details: string;
      base_release_id?: string | null; bom_version_id?: string | null; eq_profile?: string; bt_name?: string; voice_prompt?: string;
    }) => {
      const version = f.version.trim().replace(/^[vVbB]\s*(?=\d)/, "");
      const folder = f.kind === "BASE" ? `${f.modelCode}/BASE` : f.code!.part_code;
      const sum = await sha256(f.file);
      const file_path = await upload(folder, version, "software", f.file);
      const test_report_path = f.testReport ? await upload(folder, version, "test-report", f.testReport) : null;
      const issue_list_path = f.issueList ? await upload(folder, version, "issue-list", f.issueList) : null;
      const { error } = await db.from("software_releases").insert({
        kind: f.kind, model_id: modelId, part_id: f.kind === "BRAND" ? f.code!.id : null,
        version, file_path, file_name: f.file.name, file_size: f.file.size, sha256: sum,
        test_report_path, test_report_name: f.testReport?.name ?? null,
        issue_list_path, issue_list_name: f.issueList?.name ?? null,
        details: f.details.trim() || null, ic_id: f.ic_id || null,
        ...(f.kind === "BRAND" ? {
          base_release_id: f.base_release_id || null, bom_version_id: f.bom_version_id || null,
          eq_profile: f.eq_profile?.trim() || null, bt_name: f.bt_name?.trim() || null, voice_prompt: f.voice_prompt?.trim() || null,
        } : {}),
      });
      if (error) throw error;
    },
    onSuccess: () => { refresh(); toast.success("Uploaded for testing"); },
    onError: fail,
  });

  const replaceFile = useMutation({
    mutationFn: async ({ r, file, modelCode }: { r: SoftwareRelease; file: File; modelCode: string }) => {
      const folder = r.kind === "BASE" ? `${modelCode}/BASE` : r.part_code!;
      const sum = await sha256(file);
      const path = await upload(folder, r.version, "software", file);
      const { error } = await db.from("software_releases").update({ file_path: path, file_name: file.name, file_size: file.size, sha256: sum }).eq("id", r.id);
      if (error) throw error;
    },
    onSuccess: () => { refresh(); toast.success("Software file replaced"); },
    onError: fail,
  });

  const attach = useMutation({
    mutationFn: async ({ r, kind, file, modelCode }: { r: SoftwareRelease; kind: DocKind; file: File; modelCode: string }) => {
      const path = await upload(r.kind === "BASE" ? `${modelCode}/BASE` : r.part_code!, r.version, kind.replace("_", "-"), file);
      const { error } = await db.from("software_releases").update({ [`${kind}_path`]: path, [`${kind}_name`]: file.name }).eq("id", r.id);
      if (error) throw error;
    },
    onSuccess: refresh,
    onError: fail,
  });

  const update = useMutation({
    mutationFn: async ({ id, ...patch }: { id: string } & Record<string, any>) => {
      const { error } = await db.from("software_releases").update(patch).eq("id", id);
      if (error) throw error;
    },
    onSuccess: (_d, v) => {
      refresh();
      const msg: Record<string, string> = { RD_CHECKED: "R&D check done", APPROVED: "Approved for production", REJECTED: "Rejected", TESTING: "Back to testing" };
      if (v.status && msg[v.status]) toast.success(msg[v.status]);
    },
    onError: fail,
  });

  const reactivate = useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason: string }) => {
      const { error } = await db.rpc("software_release_reactivate", { p_release: id, p_reason: reason });
      if (error) throw error;
    },
    onSuccess: () => { refresh(); toast.success("Back in production"); },
    onError: fail,
  });

  const remove = useMutation({
    mutationFn: async (r: SoftwareRelease) => {
      const { error } = await db.from("software_releases").delete().eq("id", r.id);
      if (error) throw error;
      await supabase.storage.from(SOFTWARE_BUCKET).remove([r.file_path, r.test_report_path, r.issue_list_path].filter(Boolean) as string[]);
    },
    onSuccess: refresh,
    onError: fail,
  });

  return { create, replaceFile, attach, update, reactivate, remove };
}

/** Next number: base starts at 0.1, a brand at 1.0; then the minor goes up. */
export function nextVersion(existing: string[], kind: "BASE" | "BRAND") {
  const nums = existing.map((v) => v.match(/^(\d+)\.(\d+)/)).filter(Boolean).map((m) => [Number(m![1]), Number(m![2])] as const);
  if (!nums.length) return kind === "BASE" ? "0.1" : "1.0";
  const [maj, min] = nums.sort((a, b) => b[0] - a[0] || b[1] - a[1])[0];
  return `${maj}.${min + 1}`;
}
export const showVersion = (r: { kind: string; version: string }) => (r.kind === "BASE" ? `B${r.version}` : `v${r.version}`);

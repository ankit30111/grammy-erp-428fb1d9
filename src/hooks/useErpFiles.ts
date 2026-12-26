import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { getToolFile } from "@/hooks/useChipsets";
import { getSoftwareFile } from "@/hooks/useSoftwareReleases";
import { loadPartDoc } from "@/components/Parts/PartDocuments";
import { getWorkFile, WORK_BUCKET } from "@/hooks/useWorkFiles";
import { saveBlob } from "@/lib/zip";

const db = supabase as any;

/** One uploaded file, as public.erp_files lists it. The file itself stays in its store (bucket, paths). */
export interface ErpFile {
  id: string; folder: string; what: string; file_name: string; code: string | null; title: string | null; rec_kind: string | null; rec_id: string | null;
  /** Empty = in use. Otherwise what is special about it: "Older copy", "In testing", "In production". */
  state: string | null;
  bucket: string; paths: string[]; sha256: string | null; size: number | null; created_at: string;
}

const PAGE = 1000;

/** Every file this person may read, newest first. */
export function useErpFiles() {
  return useQuery({
    queryKey: ["erp-files"], staleTime: 60_000,
    queryFn: async () => {
      const all: ErpFile[] = [];
      for (let at = 0; ; at += PAGE) {
        const { data, error } = await db.from("erp_files").select("*").order("created_at", { ascending: false }).order("id").range(at, at + PAGE - 1);
        if (error) throw error;
        all.push(...data);
        if (data.length < PAGE) return all;
      }
    },
  });
}

/** Everything a file can be found by. */
export const fileText = (f: ErpFile) => [f.file_name, f.what, f.folder, f.code, f.title, f.state].filter(Boolean).join(" ");

/** What people call the end of the name: "PDF", "RAR". */
export const fileType = (f: ErpFile) => f.file_name.match(/\.([A-Za-z0-9]{1,5})$/)?.[1].toUpperCase() ?? "";
/** What the browser can show by itself. */
export const canShow = (f: ErpFile) => /\.(jpe?g|png|webp|gif)$/i.test(f.file_name) ? "image" : /\.pdf$/i.test(f.file_name) ? "pdf" : /\.(mp4|webm|mov)$/i.test(f.file_name) ? "video" : null;

/** The page of the record a file belongs to. */
export function recordOf(f: Pick<ErpFile, "rec_kind" | "rec_id" | "code">): string | null {
  const id = f.rec_id ?? "";
  switch (f.rec_kind) {
    case "part": return `/management/parts?open=${id}`;
    case "model": return `/models/${encodeURIComponent(f.code ?? "")}`;
    case "vendor": return `/vendors?open=${id}`;
    case "customer": return `/management/customers?open=${id}`;
    case "customer_po": return `/customer-pos?open=${id}`;
    case "dispatch": return `/sales?tab=dispatch&open=${id}`;
    case "complaint": return `/customer-complaints?tab=complaints&open=${id}`;
    case "grn": return `/grn?tab=tracking&open=${id}`;
    case "employee": return `/management/hr?tab=employees&open=${id}`;
    case "tool": return `/rnd/ics?tab=tools&open=${id}`;
    case "ic": return "/rnd/ics";
    case "rnd": return `/rnd/products/${encodeURIComponent(f.code ?? "")}`;
    case "training": return "/management/hr?tab=training";
    default: return null;
  }
}

/** The file itself. Software, tools and work instructions are proven to be the file that was uploaded; an IQC checklist gets its CCL band. */
export async function loadErpFile(f: ErpFile): Promise<Blob> {
  const big = { file_name: f.file_name, file_size: f.size ?? 0, sha256: f.sha256 ?? "", paths: f.paths };
  if (f.bucket === "software-tools") return getToolFile({ ...big, id: f.id, created_at: f.created_at });
  if (f.bucket === WORK_BUCKET) return getWorkFile(big);
  if (f.bucket === "software-releases") return getSoftwareFile(f.paths[0], f.sha256);
  if (isIqcSheet(f)) return loadPartDoc(f.paths[0], { part_code: f.code!, name: f.title }, true);
  const { data, error } = await supabase.storage.from(f.bucket).download(f.paths[0]);
  if (error || !data) throw new Error(`${f.file_name} could not be downloaded`);
  return data;
}
export const isIqcSheet = (f: ErpFile) => f.what === "IQC checklist" && !!f.code;

/** Saves the file under its readable name. */
export async function downloadErpFile(f: ErpFile) {
  const note = toast.loading(`Downloading ${f.file_name}`);
  try {
    saveBlob(await loadErpFile(f), f.file_name);
    toast.success(`${f.file_name} is in your downloads`, { id: note });
  } catch (e) { toast.error((e as Error).message, { id: note }); }
}

/** From the search box, where only the id is known. */
export async function downloadErpFileById(id: string) {
  const { data, error } = await db.from("erp_files").select("*").eq("id", id).maybeSingle();
  if (error || !data) { toast.error("The file could not be found"); return; }
  await downloadErpFile(data as ErpFile);
}

/* ---- deleting: first to "Deleted", from there back or gone for good ---- */
export interface BinnedFile extends ErpFile { deleted_at: string; deleted_by_name: string | null }
/** The software of a version stays: speakers already made with it can come back for repair. */
export const canDelete = (f: ErpFile) => !(f.bucket === "software-releases" && f.state);
/** Shown on a record right now, so deleting takes it off there too. */
export const inUse = (f: ErpFile) => !f.state && !!f.rec_id;
const files = (n: number) => `${n} file${n === 1 ? "" : "s"}`;

export function useFileBin(on: boolean) {
  return useQuery({
    queryKey: ["file-bin"], enabled: on, staleTime: 60_000,
    queryFn: async () => { const { data, error } = await db.from("file_bin").select("*").order("deleted_at", { ascending: false }); if (error) throw error; return (data ?? []).map((f: any) => ({ ...f, id: f.file_id })) as BinnedFile[]; },
  });
}

export function useDeleteFiles() {
  const qc = useQueryClient(), wrong = (e: unknown) => { toast.error((e as Error)?.message ?? "That did not work"); };
  const again = () => qc.invalidateQueries(); // the part, vendor or PO that showed the file changes too
  const putBack = useMutation({
    mutationFn: async (list: ErpFile[]) => { const { data, error } = await db.rpc("files_put_back", { p_ids: list.map((f) => f.id) }); if (error) throw error; return data as { back: string[]; beside: string[] }; },
    onSuccess: (r) => { again(); toast.success(`${files(r.back.length)} put back${r.beside.length ? `. ${r.beside.join(", ")} is back as an older copy, because a newer file is in its place.` : ""}`); }, onError: wrong,
  });
  const remove = useMutation({
    mutationFn: async (list: ErpFile[]) => { const { data, error } = await db.rpc("files_delete", { p_ids: list.map((f) => f.id) }); if (error) throw error; return data as { deleted: string[]; kept: { name: string; why: string }[] }; },
    onSuccess: (r, list) => { again(); const gone = list.filter((f) => r.deleted.includes(f.id)); if (gone.length) toast.success(`${gone.length === 1 ? gone[0].file_name : files(gone.length)} moved to Deleted`, { action: { label: "Undo", onClick: () => putBack.mutate(gone) } }); if (r.kept.length) toast.error(`${r.kept.map((k) => k.name).join(", ")}: ${r.kept[0].why}`); }, onError: wrong,
  });
  const forGood = useMutation({
    mutationFn: async (list: BinnedFile[]) => {
      const by = new Map<string, string[]>(); for (const f of list) by.set(f.bucket, [...(by.get(f.bucket) ?? []), ...f.paths]);
      for (const [bucket, paths] of by) for (let i = 0; i < paths.length; i += 100) { const { error } = await supabase.storage.from(bucket).remove(paths.slice(i, i + 100)); if (error) throw error; }
      const { data, error } = await db.rpc("files_forget", { p_ids: list.map((f) => f.id) }); if (error) throw error; return Number(data);
    },
    onSuccess: (n, list) => { again(); if (n) toast.success(`${files(n)} deleted for good`); if (n < list.length) toast.error(`${files(list.length - n)} could not be removed. Try again.`); }, onError: (e) => { again(); wrong(e); },
  });
  return { remove, putBack, forGood };
}

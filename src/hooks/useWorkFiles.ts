import { useSyncExternalStore } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { type BigFile, getBigFile, putBigFile } from "@/lib/bigFile";

const db = supabase as any;
export const WORK_BUCKET = "work-files";
/** One piece up to here, so that a normal PDF is one file in the store. */
const PART_MB = 45;
export const WORK_ACCEPT = ".pdf,.jpg,.jpeg,.png,.ppt,.pptx,.xls,.xlsx,.doc,.docx,.mp4,.zip";
export const WORK_FORMATS = "PDF, PowerPoint, Excel, Word, picture, MP4 or ZIP";

export type WorkKind = "WORK_INSTRUCTION" | "WORKFLOW_CHART";
export const WORK_KINDS: { kind: WorkKind; label: string }[] = [{ kind: "WORK_INSTRUCTION", label: "Work Instruction" }, { kind: "WORKFLOW_CHART", label: "Workflow Chart" }];
export const workLabel = (k: WorkKind) => WORK_KINDS.find((w) => w.kind === k)!.label;

export interface WorkFile extends BigFile { id: string; part_id: string; kind: WorkKind; created_at: string }
/** `current` is what holds for this code: the newest one, its own or the one for all brands of its model. */
export interface WorkFiles { of: (k: WorkKind) => { current?: WorkFile; older: WorkFile[] }; isLoading: boolean }

const TYPES: Record<string, string> = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", mp4: "video/mp4" };
export const workType = (name: string) => TYPES[name.split(".").pop()?.toLowerCase() ?? ""];
export const getWorkFile = (f: BigFile, say?: (done: number) => void) => getBigFile(WORK_BUCKET, f, say, workType(f.file_name));

export function useWorkFiles(partId: string, modelId?: string | null): WorkFiles {
  const { data = [], isLoading } = useQuery({
    queryKey: ["work-files", partId, modelId ?? ""],
    queryFn: async () => {
      const { data, error } = await db.from("part_work_files").select("*").in("part_id", [partId, modelId].filter(Boolean)).order("created_at", { ascending: false });
      if (error) throw error;
      return data as WorkFile[];
    },
  });
  return { isLoading, of: (k) => { const [current, ...older] = data.filter((f) => f.kind === k); return { current, older }; } };
}

// An upload goes on when its window is closed, and shows again when it is opened.
const running = new Map<string, number>(), listeners = new Set<() => void>();
const leaving = (e: BeforeUnloadEvent) => e.preventDefault();
const note = (key: string, share: number | null) => {
  if (share === null) running.delete(key); else running.set(key, share);
  if (running.size) window.addEventListener("beforeunload", leaving); else window.removeEventListener("beforeunload", leaving);
  listeners.forEach((l) => l());
};
/** How much of the upload is done (0 to 1), or undefined when nothing is being uploaded. */
export const useUploadShare = (partId: string, kind: WorkKind) =>
  useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => running.get(`${partId}|${kind}`));

const mb = (n: number) => `${Math.max(1, Math.round(n / 1048576)).toLocaleString("en-IN")} MB`;

export function useWorkFileMutations() {
  const qc = useQueryClient();
  const refresh = () => { for (const k of ["work-files", "erp-files"]) qc.invalidateQueries({ queryKey: [k] }); };
  /** `partId` is the page it is uploaded from, `forId` the code it is kept on (the model, when it is for all brands). */
  const upload = useMutation({
    mutationFn: async ({ partId, forId, kind, file }: { partId: string; forId: string; code: string; kind: WorkKind; file: File }) => {
      const key = `${partId}|${kind}`;
      note(key, 0);
      try {
        const { data: room, error: e1 } = await db.rpc("storage_space");
        if (e1) throw e1;
        const left = Number(room.limit) - Number(room.used);
        if (file.size > left) throw new Error(`${file.name} is ${mb(file.size)}, but the ERP's storage has only ${mb(Math.max(0, left))} left`);
        const up = await putBigFile(WORK_BUCKET, forId, file, { part: PART_MB, say: (share) => note(key, share) });
        const { error } = await db.from("part_work_files").insert({ part_id: forId, kind, ...up });
        if (error) { await supabase.storage.from(WORK_BUCKET).remove(up.paths); throw error; }
      } finally { note(key, null); }
    },
    onSuccess: (_d, v) => { refresh(); toast.success(`${workLabel(v.kind)} of ${v.code} is uploaded`); },
    onError: (e: any) => { toast.error(e?.message ?? "The file could not be uploaded"); },
  });
  const remove = useMutation({
    mutationFn: async (f: WorkFile) => {
      const { error } = await db.from("part_work_files").delete().eq("id", f.id); if (error) throw error;
      await supabase.storage.from(WORK_BUCKET).remove(f.paths);
    },
    onSuccess: (_d, f) => { refresh(); toast.success(`${f.file_name} is deleted`); },
    onError: (e: any) => { toast.error(e?.message ?? "The file could not be deleted"); },
  });
  return { upload, remove };
}

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

const db = supabase as any;
const BUCKET = "software-tools";
/** The storage takes 50 MB at a time: bigger files go up in parts and are joined again when they are downloaded. */
const PART = 20 * 1048576;
export const TOOL_FILE_MAX_MB = 300;

export interface ToolFile { id: string; file_name: string; file_size: number; sha256: string; paths: string[]; created_at: string }
/** One way to get software into the ICs of a family. tool_name is empty for a way without a PC (pen drive). */
export interface ChipsetTool { id: string; chipset_id: string; tool_name: string | null; tool_version: string | null; way: string | null; steps: string | null; files: ToolFile[] }
export interface Chipset { id: string; name: string; tools: ChipsetTool[]; ics: { id: string; ic_number: string }[] }

export const toolLabel = (t: ChipsetTool) => [[t.tool_name, t.tool_version].filter(Boolean).join(" "), t.way].filter(Boolean).join(", ");

export function useChipsets() {
  return useQuery({
    queryKey: ["chipsets"],
    queryFn: async () => {
      const { data, error } = await db.from("chipsets").select("id, name, tools:chipset_tools ( *, files:chipset_tool_files ( * ) ), ics ( id, ic_number )").order("name");
      if (error) throw error;
      return ((data ?? []) as Chipset[]).map((c) => ({ ...c, tools: c.tools.map((t) => ({ ...t, files: [...t.files].sort((a, b) => a.created_at.localeCompare(b.created_at)) })).sort((a, b) => toolLabel(a).localeCompare(toolLabel(b))) }));
    },
  });
}

export async function sha256(blob: Blob) {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const clean = (s: string) => s.replace(/[^\w.-]+/g, "_").slice(-80);

async function uploadFile(toolId: string, file: File, say: (s: string) => void) {
  const sum = await sha256(file), store = supabase.storage.from(BUCKET), paths: string[] = [], n = Math.max(1, Math.ceil(file.size / PART)), stamp = Date.now();
  try {
    for (let i = 0; i < n; i++) {
      say(`${file.name}: ${Math.round((i / n) * 100)}%`);
      const path = `${toolId}/${stamp}_${clean(file.name)}${n > 1 ? `.${String(i).padStart(3, "0")}` : ""}`, part = file.slice(i * PART, (i + 1) * PART), send = () => store.upload(path, part, { contentType: "application/octet-stream", upsert: true });
      let { error } = await send(); if (error) ({ error } = await send()); // a dropped line: once more
      if (error) throw error;
      paths.push(path);
    }
    const { error } = await db.from("chipset_tool_files").insert({ tool_id: toolId, file_name: file.name, file_size: file.size, sha256: sum, paths });
    if (error) throw error;
  } catch (e) { if (paths.length) await store.remove(paths); throw e; }
}

/** A tool file in one piece, proven to be the file that was uploaded. Kept in the browser, so the next product does not load it again. */
export async function getToolFile(f: ToolFile, say?: (done: number) => void): Promise<Blob> {
  const cache = await globalThis.caches?.open("software-tools").catch(() => null), parts: Blob[] = []; let done = 0;
  for (const path of f.paths) {
    const key = `/software-tools/${path}`, hit = await cache?.match(key).catch(() => undefined);
    let part = hit ? await hit.blob() : null;
    if (!part) {
      const { data, error } = await supabase.storage.from(BUCKET).download(path);
      if (error || !data) throw new Error(`${f.file_name} could not be downloaded`);
      part = data; await cache?.put(key, new Response(part)).catch(() => undefined);
    }
    parts.push(part); done += part.size; say?.(done);
  }
  const whole = new Blob(parts, { type: "application/octet-stream" });
  if ((await sha256(whole)) !== f.sha256) { for (const p of f.paths) await cache?.delete(`/software-tools/${p}`); throw new Error(`${f.file_name} arrived damaged. Download it again.`); }
  return whole;
}

export interface ToolDraft { id?: string; chipset_id: string; tool_name: string; tool_version: string; way: string; steps: string; files: File[] }

export function useChipsetMutations() {
  const qc = useQueryClient();
  const refresh = () => { for (const k of ["chipsets", "ic-library", "model-ics", "software-releases", "software-in-production", "software-release-notes"]) qc.invalidateQueries({ queryKey: [k] }); };
  const fail = (e: any) => toast.error(e?.code === "23505" ? "That is already there" : e?.code === "23503" ? "It is still used" : e?.message ?? "Could not save");

  const addChipset = useMutation({
    mutationFn: async (name: string) => { const { data, error } = await db.from("chipsets").insert({ name: name.trim() }).select("id").single(); if (error) throw error; return data.id as string; },
    onSuccess: refresh, onError: fail,
  });
  const renameChipset = useMutation({
    mutationFn: async ({ id, name }: { id: string; name: string }) => { const { error } = await db.from("chipsets").update({ name: name.trim() }).eq("id", id); if (error) throw error; },
    onSuccess: refresh, onError: fail,
  });
  const removeChipset = useMutation({
    mutationFn: async (id: string) => { const { error } = await db.from("chipsets").delete().eq("id", id); if (error) throw error; },
    onSuccess: refresh, onError: fail,
  });
  /** Saves the tool, then its new files one after the other. */
  const saveTool = useMutation({
    mutationFn: async ({ id, files, say, ...d }: ToolDraft & { say: (s: string) => void }) => {
      const row = { chipset_id: d.chipset_id, tool_name: d.tool_name.trim() || null, tool_version: d.tool_version.trim() || null, way: d.way.trim() || null, steps: d.steps.trim() || null };
      const { data, error } = await (id ? db.from("chipset_tools").update(row).eq("id", id) : db.from("chipset_tools").insert(row)).select("id").single();
      if (error) throw error;
      for (const f of files) await uploadFile(data.id, f, say);
      return data.id as string;
    },
    onSettled: refresh, onError: fail,
  });
  const removeFile = useMutation({
    mutationFn: async (f: ToolFile) => { const { error } = await db.from("chipset_tool_files").delete().eq("id", f.id); if (error) throw error; await supabase.storage.from(BUCKET).remove(f.paths); },
    onSuccess: refresh, onError: fail,
  });
  const removeTool = useMutation({
    mutationFn: async (t: ChipsetTool) => {
      const { error } = await db.from("chipset_tools").delete().eq("id", t.id); if (error) throw error;
      const paths = t.files.flatMap((f) => f.paths); if (paths.length) await supabase.storage.from(BUCKET).remove(paths);
    },
    onSuccess: refresh, onError: fail,
  });
  /** The family of an IC, for every product that uses it. */
  const setFamily = useMutation({
    mutationFn: async ({ ic, chipset }: { ic: string; chipset: string | null }) => { const { error } = await db.from("ics").update({ chipset_id: chipset }).eq("id", ic); if (error) throw error; },
    onSuccess: refresh, onError: fail,
  });
  /** The ways used for one IC of one product. All of them = none written down, so a tool added later is offered too. */
  const setWays = useMutation({
    mutationFn: async ({ line, tools }: { line: string; tools: string[] }) => {
      const gone = await db.from("model_ic_tools").delete().eq("model_ic_id", line); if (gone.error) throw gone.error;
      if (tools.length) { const { error } = await db.from("model_ic_tools").insert(tools.map((tool_id) => ({ model_ic_id: line, tool_id }))); if (error) throw error; }
    },
    onSettled: refresh, onError: fail,
  });
  /** This product's software without an IC is for this one. */
  const linkSoftware = useMutation({
    mutationFn: async ({ model, ic }: { model: string; ic: string }) => { const { data, error } = await db.rpc("software_set_ic", { p_model: model, p_ic: ic }); if (error) throw error; return data as number; },
    onSuccess: refresh, onError: fail,
  });
  return { addChipset, renameChipset, removeChipset, saveTool, removeFile, removeTool, setFamily, setWays, linkSoftware };
}

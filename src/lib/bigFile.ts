import { supabase } from "@/integrations/supabase/client";

/**
 * Files of any size in a store that takes 50 MB at a time: a bigger one goes up in parts and is joined again when
 * it is opened. Used for the PC tools and for work instructions.
 */
export interface BigFile { file_name: string; file_size: number; sha256: string; paths: string[] }

export async function sha256(blob: Blob) {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const clean = (s: string) => s.replace(/[^\w.-]+/g, "_").slice(-80);

/** Uploads the file and gives back what has to be noted. `say` gets the share that is up (0 to 1). */
export async function putBigFile(bucket: string, folder: string, file: File, { part = 20, say }: { part?: number; say?: (share: number) => void } = {}): Promise<BigFile> {
  const size = part * 1048576, sum = await sha256(file), store = supabase.storage.from(bucket), paths: string[] = [], n = Math.max(1, Math.ceil(file.size / size)), stamp = Date.now();
  try {
    for (let i = 0; i < n; i++) {
      say?.(i / n);
      const path = `${folder}/${stamp}_${clean(file.name)}${n > 1 ? `.${String(i).padStart(3, "0")}` : ""}`, piece = file.slice(i * size, (i + 1) * size), send = () => store.upload(path, piece, { contentType: "application/octet-stream", upsert: true });
      let { error } = await send(); if (error) ({ error } = await send()); // a dropped line: once more
      if (error) throw error;
      paths.push(path);
    }
  } catch (e) { if (paths.length) await store.remove(paths); throw e; }
  return { file_name: file.name, file_size: file.size, sha256: sum, paths };
}

/** The file in one piece, proven to be the one that was uploaded. Kept in the browser, so the next time it does not load again. */
export async function getBigFile(bucket: string, f: BigFile, say?: (done: number) => void, type = "application/octet-stream"): Promise<Blob> {
  const cache = await globalThis.caches?.open(bucket).catch(() => null), parts: Blob[] = []; let done = 0;
  for (const path of f.paths) {
    const key = `/${bucket}/${path}`, hit = await cache?.match(key).catch(() => undefined);
    let piece = hit ? await hit.blob() : null;
    if (!piece) {
      const { data, error } = await supabase.storage.from(bucket).download(path);
      if (error || !data) throw new Error(`${f.file_name} could not be downloaded`);
      piece = data; await cache?.put(key, new Response(piece)).catch(() => undefined);
    }
    parts.push(piece); done += piece.size; say?.(done);
  }
  const whole = new Blob(parts, { type });
  if ((await sha256(whole)) !== f.sha256) { for (const p of f.paths) await cache?.delete(`/${bucket}/${p}`); throw new Error(`${f.file_name} arrived damaged. Download it again.`); }
  return whole;
}

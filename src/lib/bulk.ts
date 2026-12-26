import { toast } from "sonner";
import { makeZip, saveBlob } from "@/lib/zip";
import { type Cell, downloadBytes, writeWorkbook } from "@/lib/xlsxLite";
import { today } from "@/hooks/usePlans";

export interface ToSave { name: string; folder?: string; size?: number | null; load: () => Promise<Blob> }
const PART = 500 * 1048576; // bigger than this and a phone or an old PC runs out of memory: a second zip is started
const safe = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-").replace(/^\.+/, "").trim() || "file";

/** Many files as one .zip. One file comes as it is. A file that cannot be read is named, and the others are saved all the same. */
export async function saveMany(files: ToSave[], zip: string): Promise<void> {
  if (!files.length) return;
  const id = toast.loading(files.length === 1 ? `Downloading ${files[0].name}` : `Downloading 1 of ${files.length}`), used = new Set<string>(), missed: string[] = [];
  let got: { name: string; blob: Blob }[] = [], bytes = 0, part = 0, done = 0, saved = 0;
  const out = async (last: boolean) => { if (!got.length) return; part++; saveBlob(await makeZip(got), `${zip} ${today()}${last && part === 1 ? "" : ` part ${part}`}.zip`); got = []; bytes = 0; };
  try {
    if (files.length === 1) { saveBlob(await files[0].load(), files[0].name); toast.success(`${files[0].name} is in your downloads`, { id }); return; }
    const one = async (f: ToSave) => { try { return { f, blob: await f.load() }; } catch { missed.push(f.name); return null; } finally { done++; toast.loading(`Downloading ${Math.min(done + 1, files.length)} of ${files.length}`, { id }); } };
    // three at a time: quick, and never more than three waiting in memory
    for (let at = 0; at < files.length; at += 3) for (const r of await Promise.all(files.slice(at, at + 3).map(one))) if (r) {
      if (bytes && bytes + r.blob.size > PART) await out(false);
      const full = `${r.f.folder ? `${safe(r.f.folder)}/` : ""}${safe(r.f.name)}`, dot = full.lastIndexOf(".") > full.lastIndexOf("/") ? full.lastIndexOf(".") : full.length;
      let name = full; for (let n = 2; used.has(name.toLowerCase()); n++) name = `${full.slice(0, dot)} (${n})${full.slice(dot)}`;
      used.add(name.toLowerCase()); got.push({ name, blob: r.blob }); bytes += r.blob.size; saved++;
    }
    await out(true);
    const note = missed.length ? { id, description: `Not downloaded: ${missed.slice(0, 5).join(", ")}${missed.length > 5 ? ` and ${missed.length - 5} more` : ""}`, duration: 10_000 } : { id };
    if (saved) toast.success(`${saved} files are in your downloads, in ${part === 1 ? "one zip" : `${part} zips`}`, note); else toast.error("None of the files could be downloaded", note);
  } catch (e) { toast.error((e as Error)?.message ?? "The files could not be downloaded", { id }); }
}

/** A list as an Excel file, just as it is filtered on the screen. */
export function saveList(name: string, header: string[], rows: Cell[][]) {
  const widths = header.map((h, i) => Math.min(Math.max(h.length + 2, ...rows.slice(0, 400).map((r) => String(r[i] ?? "").length + 2), 8), 50));
  downloadBytes(writeWorkbook([{ name: safe(name).slice(0, 31), header, rows, widths }]), `${safe(name)} ${today()}.xlsx`);
  toast.success(`${rows.length} ${rows.length === 1 ? "row" : "rows"} in ${safe(name)} ${today()}.xlsx`);
}

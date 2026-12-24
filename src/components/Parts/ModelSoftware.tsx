import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Cpu, Download, History } from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AddIcDialog } from "@/components/PLM/ModelIcs";
import { supabase } from "@/integrations/supabase/client";
import { ChipsetTool, getToolFile, toolLabel, useChipsets } from "@/hooks/useChipsets";
import { type Ic, type ModelIc, useIcLibrary, useModelIcs } from "@/hooks/useIcs";
import { downloadSoftwareFile, fmtDay, fmtSize, getSoftwareFile, shortSum, type SoftwareInProduction, useSoftwareInProduction } from "@/hooks/useSoftwareReleases";
import { Loading } from "@/components/ui/meter";
import { makeZip, saveBlob } from "@/lib/zip";

const db = supabase as any;
interface Code { id: string; part_code: string; name: string; model_id: string | null }

/** One IC of a product with its software and the tool that puts it in. */
interface Load { key: string; ic?: Ic; line?: ModelIc; alternateTo?: string; sw?: SoftwareInProduction; family?: string; tools: ChipsetTool[] }

/** What goes into each IC of a brand code. Software from before ICs were recorded has no IC yet. */
function useLoads(codes: Code[]) {
  const modelId = codes[0]?.model_id;
  const { data: lines = [], isLoading: a } = useModelIcs(modelId), { data: sw = [], isLoading: b } = useSoftwareInProduction(codes.map((c) => c.id)), { data: families = [], isLoading: c } = useChipsets(), { data: library = [] } = useIcLibrary();
  const loads = (code: string): Load[] => {
    const mine = sw.filter((s) => s.part_id === code), numbers = new Map(lines.map((l) => [l.id, l.ic.ic_number]));
    const family = (id?: string | null) => families.find((f) => f.id === id);
    const known = lines.filter((l) => l.ic.chipset_id).sort((x, y) => Number(!!x.alternate_of) - Number(!!y.alternate_of) || x.ic.ic_number.localeCompare(y.ic.ic_number)).map((l): Load => {
      const f = family(l.ic.chipset_id), chosen = new Set(l.tools.map((t) => t.tool_id));
      return { key: l.id, ic: l.ic, line: l, alternateTo: l.alternate_of ? numbers.get(l.alternate_of) : undefined, sw: mine.find((s) => s.ic_id === l.ic_id), family: f?.name, tools: (f?.tools ?? []).filter((t) => !chosen.size || chosen.has(t.id)) };
    });
    // software of an IC that is no longer on the product, or without an IC
    const rest = mine.filter((s) => !known.some((k) => k.ic?.id === s.ic_id)).map((s): Load => { const ic = library.find((i) => i.id === s.ic_id), f = family(ic?.chipset_id); return { key: s.version + (s.ic_id ?? ""), ic, sw: s, family: f?.name, tools: f?.tools ?? [] }; });
    return [...known, ...rest];
  };
  return { loads, lines, modelId, isLoading: a || b || c };
}

const safe = (s: string) => s.replace(/[^\p{L}\p{N}._ -]+/gu, "-").trim();
/** Software, the right tool and the steps in one .zip. */
async function downloadPack(code: Code, l: Load, tool: ChipsetTool | undefined, what: "all" | "tool") {
  const id = toast.loading("Collecting the files…"), total = (tool?.files ?? []).reduce((n, f) => n + f.file_size, 0) || 1; let before = 0;
  try {
    const files: { name: string; blob: Blob }[] = [];
    if (what === "all") files.push({ name: `Software/${l.sw!.file_name ?? "software"}`, blob: await getSoftwareFile(l.sw!.file_path!, l.sw!.sha256) });
    for (const f of tool?.files ?? []) { files.push({ name: `Tool/${f.file_name}`, blob: await getToolFile(f, (n) => toast.loading(`Collecting the files… ${Math.round(((before + n) / total) * 100)}%`, { id })) }); before += f.file_size; }
    const text = [
      `Product:  ${code.part_code} ${code.name.trim()}`, l.ic && `IC:       ${l.ic.ic_number}${l.family ? ` (${l.family})` : ""}`, l.sw && `Software: v${l.sw.version}, ${l.sw.file_name}`, tool && `Load with: ${toolLabel(tool)}`,
      "", l.ic && `Only for the IC ${l.ic.ic_number}. Check the number on the IC before you start.`, tool?.steps && `\nSteps\n${tool.steps}`,
    ].filter((x): x is string => typeof x === "string").join("\n").replace(/\r?\n/g, "\r\n");
    files.push({ name: "How to load.txt", blob: new Blob(["\ufeff", text], { type: "text/plain" }) });
    saveBlob(await makeZip(files), `${safe([what === "all" ? code.part_code : "", l.ic?.ic_number ?? "", what === "all" ? `v${l.sw!.version}` : "", tool?.tool_name ?? ""].filter(Boolean).join(" "))}.zip`);
    toast.success("Downloaded", { id });
  } catch (e: any) { toast.error(e?.message ?? "Could not download", { id }); }
}

/** One IC: which software, loaded how, and one button that brings everything needed. */
function LoadRow({ code, l, showCode, canEdit, onChooseIc }: { code: Code; l: Load; showCode?: boolean; canEdit?: boolean; onChooseIc?: () => void }) {
  const [picked, setPicked] = useState(""), [busy, setBusy] = useState(false), [steps, setSteps] = useState(false), tool = l.tools.find((t) => t.id === picked) ?? l.tools[0];
  const get = async (what: "all" | "tool") => { setBusy(true); await downloadPack(code, l, tool, what); setBusy(false); };
  const small = "h-auto p-0 text-xs", missing = !!tool?.tool_name && !tool.files.length;
  return (
    <div data-load={`${code.part_code} ${l.ic?.ic_number ?? ""}`} className="space-y-2 rounded-md border px-3 py-2.5 text-sm">
      <div className="flex items-start gap-2">
        <Cpu className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          {showCode && <span className="block font-mono text-xs text-muted-foreground">{code.part_code}</span>}
          {l.ic ? <><span className="font-mono font-semibold">{l.ic.ic_number}</span>{l.family && <span className="text-muted-foreground"> {l.family}</span>}
            <span className="block text-xs text-muted-foreground">{l.alternateTo ? `if ${l.alternateTo} is not available` : l.line?.function}</span></> : <span className="text-warning">IC not chosen yet</span>}
        </div>
        {l.sw ? <span className="shrink-0 text-right"><span className="font-mono font-semibold">v{l.sw.version}</span><span className="block text-xs text-muted-foreground" title={l.sw.sha256 ?? ""}>approved {fmtDay(l.sw.activated_at)}</span></span>
          : <span className="shrink-0 text-right text-destructive">No approved software</span>}
      </div>
      {!l.ic && l.sw && canEdit && onChooseIc && <Button type="button" size="sm" variant="outline" className="h-auto min-h-9 w-full whitespace-normal" onClick={onChooseIc}>Choose the IC, to get its tool here</Button>}
      {l.sw && l.tools.length > 1 && (
        <div role="radiogroup" aria-label="Load with" className="space-y-1">{l.tools.map((t) => (
          <label key={t.id} className="flex cursor-pointer items-center gap-2 text-sm"><input type="radio" className="accent-primary" name={`${code.id}${l.key}`} checked={t.id === tool?.id} onChange={() => setPicked(t.id)} />{toolLabel(t)}</label>))}</div>
      )}
      {l.sw?.file_path && (
        <div className="space-y-1.5">
          <Button type="button" className="h-auto min-h-10 w-full whitespace-normal" disabled={busy} onClick={() => (tool ? get("all") : downloadSoftwareFile(l.sw!.file_path!, l.sw!.file_name ?? "software"))}>
            <Download className="h-4 w-4" /> {!tool || missing ? "Download software" : tool.tool_name ? `Download software and ${tool.tool_name}` : "Download software and steps"}
          </Button>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {tool && l.tools.length === 1 && <span>Load with {toolLabel(tool)}</span>}
            {tool && !missing && <Button type="button" variant="link" className={small} disabled={busy} title={`${l.sw.file_name}, ${fmtSize(l.sw.file_size)}`} onClick={() => downloadSoftwareFile(l.sw!.file_path!, l.sw!.file_name ?? "software")}>Only the software</Button>}
            {!!tool?.files.length && <Button type="button" variant="link" className={small} disabled={busy} onClick={() => get("tool")}>Only the tool</Button>}
            {tool?.steps && <Button type="button" variant="link" className={small} aria-expanded={steps} onClick={() => setSteps(!steps)}>{steps ? "Hide the steps" : "Steps"}</Button>}
          </div>
          {steps && tool?.steps && <p className="whitespace-pre-wrap rounded-md bg-muted/50 p-2.5 text-sm">{tool.steps}</p>}
          {missing && <p className="text-xs text-warning">{tool!.tool_name} is not uploaded yet.{canEdit && <> <Link className="font-medium underline" to={`/rnd/ics?tab=tools&open=${tool!.id}`}>Upload it</Link></>}</p>}
          {l.ic && !l.tools.length && <p className="text-xs text-warning">No tool for {l.family ?? "this IC"} yet.{canEdit && <> <Link className="font-medium underline" to="/rnd/ics?tab=tools">Add it</Link></>}</p>}
        </div>
      )}
      {l.sw?.bom_version && <p className="text-xs text-muted-foreground">Made for BOM v{l.sw.bom_version}{l.sw.sha256 ? `, checksum ${shortSum(l.sw.sha256)}` : ""}</p>}
    </div>
  );
}

/**
 * The software in production of a brand code, for each of its ICs, with the PC tool of that IC's
 * chipset. Everyone downloads; testing and release are done in R&D.
 */
export function ModelSoftwarePanel({ partId, isModel, canEdit }: { partId?: string | null; isModel?: boolean; canEdit?: boolean }) {
  // A model (JA-006) shows each of its brand codes; a brand code shows its own.
  const { data: codes = [] } = useQuery({
    queryKey: ["brand-codes-of", partId, isModel, "software"],
    enabled: !!partId,
    queryFn: async () => {
      const q = db.from("parts").select("id, part_code, name, model_id");
      const { data, error } = isModel ? await q.eq("model_id", partId).eq("is_active", true).order("part_code") : await q.eq("id", partId);
      if (error) throw error;
      return (data ?? []) as Code[];
    },
  });
  const { loads, lines, modelId, isLoading } = useLoads(codes);
  const [historyOpen, setHistoryOpen] = useState(false), [choose, setChoose] = useState(false);
  if (!partId) return null;
  return (
    <div className="min-w-0 space-y-1.5">
      <span className="text-sm font-medium text-muted-foreground">Software</span>
      {!codes.length ? <p className="text-sm text-muted-foreground">{isModel ? "No brand codes yet." : "—"}</p>
        : isLoading ? <Loading />
        : codes.map((c) => {
          const rows = loads(c.id);
          return rows.length ? rows.map((l) => <LoadRow key={c.id + l.key} code={c} l={l} showCode={isModel} canEdit={canEdit} onChooseIc={() => setChoose(true)} />)
            : <p key={c.id} className="rounded-md border px-3 py-2 text-sm text-destructive">{isModel && <span className="mr-2 font-mono text-xs text-muted-foreground">{c.part_code}</span>}No approved software</p>;
        })}
      {codes.length > 0 && (
        <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-primary" onClick={() => setHistoryOpen(true)}>
          <History className="mr-1 h-3.5 w-3.5" /> Release History
        </Button>
      )}
      <p className="text-xs text-muted-foreground">Downloads the version in production. Older versions and testing are in R&D.</p>
      {historyOpen && <ReleaseHistoryDialog codes={codes} onClose={() => setHistoryOpen(false)} />}
      {choose && modelId && <AddIcDialog forSoftware modelId={modelId} existingIds={new Set(lines.map((x) => x.ic_id))} onClose={() => setChoose(false)} />}
    </div>
  );
}

/**
 * Every approved software version of these brand codes, newest first, with what changed in each.
 * Reading only: files of older versions are downloaded in R&D, where they are uploaded and tested.
 */
function ReleaseHistoryDialog({ codes, onClose }: { codes: { id: string; part_code: string }[]; onClose: () => void }) {
  const ids = codes.map((c) => c.id);
  const { data: rows = [], isLoading, error } = useQuery({
    queryKey: ["software-release-notes", [...ids].sort().join(",")],
    enabled: ids.length > 0,
    queryFn: async () => {
      const { data, error } = await db.from("software_release_notes")
        .select("id, part_id, version, approved_at, activated_at, details, decision_note, status, bom_version, approved_by_name, in_production, ic_number")
        .in("part_id", ids);
      if (error) throw error;
      return (data ?? []) as any[];
    },
  });
  const newest = (a: any, b: any) => String(b.activated_at ?? b.approved_at).localeCompare(String(a.activated_at ?? a.approved_at))
    || String(b.version).localeCompare(String(a.version), "en", { numeric: true });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Release History</DialogTitle>
          <DialogDescription>Approved software versions and what changed in each. Older files are downloaded in R&amp;D.</DialogDescription>
        </DialogHeader>
        {isLoading ? <Loading />
          : error ? <p className="text-sm text-destructive">{(error as any).message}</p>
          : codes.map((c) => {
            const list = rows.filter((r) => r.part_id === c.id).sort(newest);
            return (
              <section key={c.id} className="space-y-2">
                {codes.length > 1 && <h3 className="font-mono text-sm font-semibold">{c.part_code}</h3>}
                {!list.length ? <p className="text-sm text-muted-foreground">No approved software yet.</p> : (
                  <ol className="space-y-2">
                    {list.map((r) => (
                      <li key={r.id} className="rounded-md border px-3 py-2 text-sm">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-semibold">v{r.version}</span>
                          {r.ic_number && <span className="font-mono text-xs text-muted-foreground">{r.ic_number}</span>}
                          {r.in_production ? <Badge>In production</Badge>
                            : r.status === "WITHDRAWN" ? <Badge variant="destructive">Withdrawn</Badge>
                            : <Badge variant="secondary">Earlier version</Badge>}
                          <span className="text-xs text-muted-foreground">
                            Approved {fmtDay(r.approved_at)}{r.approved_by_name ? ` by ${r.approved_by_name}` : ""}{r.bom_version ? ` · BOM v${r.bom_version}` : ""}
                          </span>
                        </div>
                        <p className="mt-1 whitespace-pre-wrap break-words">{r.details || <span className="text-muted-foreground">No change description given.</span>}</p>
                        {r.decision_note && <p className="mt-1 whitespace-pre-wrap break-words text-xs text-muted-foreground">Approval note: {r.decision_note}</p>}
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            );
          })}
      </DialogContent>
    </Dialog>
  );
}

/** On a production voucher: the software of each IC with its tool, or a warning. */
export function VoucherSoftware({ partId }: { partId?: string | null }) {
  const { data: codes = [], isLoading: finding } = useQuery({
    queryKey: ["brand-codes-of", partId, false, "software"], enabled: !!partId,
    queryFn: async () => { const { data, error } = await db.from("parts").select("id, part_code, name, model_id").eq("id", partId); if (error) throw error; return (data ?? []) as Code[]; },
  });
  const { loads, isLoading } = useLoads(codes);
  if (!partId || finding || isLoading) return null;
  const rows = codes.flatMap((c) => loads(c.id).map((l) => ({ c, l })));
  return rows.length ? <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{rows.map(({ c, l }) => <LoadRow key={l.key} code={c} l={l} />)}</div>
    : <p className="font-medium text-destructive">No approved software. Check with R&amp;D before loading.</p>;
}

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Cpu, Download, History } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { downloadSoftwareFile, fmtDay, fmtSize, shortSum, useSoftwareInProduction } from "@/hooks/useSoftwareReleases";

const db = supabase as any;

/**
 * The software version in production of a brand code: version, approval date
 * and checksum. R&D, Management and Admin can also download the file (the
 * storage only gives it to them); testing and release are done in R&D.
 */
export function ModelSoftwarePanel({ partId, isModel }: { partId?: string | null; isModel?: boolean }) {
  // A model (JA-006) shows each of its brand codes; a brand code shows its own.
  const { data: codes = [] } = useQuery({
    queryKey: ["brand-codes-of", partId, isModel],
    enabled: !!partId,
    queryFn: async () => {
      if (!isModel) {
        const { data } = await db.from("parts").select("id, part_code").eq("id", partId).maybeSingle();
        return data ? [data] : [];
      }
      const { data, error } = await db.from("parts").select("id, part_code").eq("model_id", partId).eq("is_active", true).order("part_code");
      if (error) throw error;
      return data ?? [];
    },
  });
  const { data: sw, isLoading } = useSoftwareInProduction(codes.map((c: any) => c.id));
  const [historyOpen, setHistoryOpen] = useState(false);
  if (!partId) return null;
  return (
    <div className="space-y-1.5">
      <span className="text-sm font-medium text-muted-foreground">Software</span>
      {!codes.length ? <p className="text-sm text-muted-foreground">{isModel ? "No brand codes yet." : "—"}</p>
        : isLoading ? <p className="text-sm text-muted-foreground">Loading…</p>
        : codes.map((c: any) => {
          const s = sw?.get(c.id);
          return (
            <div key={c.id} className="space-y-1 rounded-md border px-3 py-2 text-sm">
              <div className="flex items-center gap-2">
                <Cpu className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">
                  {isModel && <span className="mr-2 font-mono text-xs text-muted-foreground">{c.part_code}</span>}
                  {s ? <span className="font-mono font-medium">v{s.version}</span> : <span className="text-destructive">No approved software</span>}
                </span>
                {s?.file_path && (
                  <Button type="button" size="sm" variant="outline" className="h-7 shrink-0 px-2" title={`${s.file_name} · ${fmtSize(s.file_size)}`}
                          onClick={() => downloadSoftwareFile(s.file_path!, s.file_name ?? "software")}>
                    <Download className="h-3.5 w-3.5 mr-1" /> Download
                  </Button>
                )}
              </div>
              {s && (
                <div className="pl-6 text-xs text-muted-foreground" title={s.sha256 ?? ""}>
                  Approved {fmtDay(s.activated_at)}{s.bom_version ? ` · BOM v${s.bom_version}` : ""}{s.sha256 ? ` · ${shortSum(s.sha256)}` : ""}
                </div>
              )}
            </div>
          );
        })}
      {codes.length > 0 && (
        <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-primary" onClick={() => setHistoryOpen(true)}>
          <History className="mr-1 h-3.5 w-3.5" /> Release History
        </Button>
      )}
      <p className="text-xs text-muted-foreground">Downloads the version in production. Older versions and testing are in R&D.</p>
      {historyOpen && <ReleaseHistoryDialog codes={codes} onClose={() => setHistoryOpen(false)} />}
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
        .select("id, part_id, version, approved_at, activated_at, details, decision_note, status, bom_version, approved_by_name, in_production")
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
        {isLoading ? <p className="text-sm text-muted-foreground">Loading…</p>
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

/** One line for a production voucher: the version to load, or a warning. */
export function VoucherSoftware({ partId }: { partId?: string | null }) {
  const { data: sw, isLoading } = useSoftwareInProduction(partId ? [partId] : []);
  if (!partId || isLoading) return null;
  const s = sw?.get(partId);
  return s ? (
    <p className="font-medium">
      <span className="font-mono">v{s.version}</span>
      <span className="ml-1 text-xs font-normal text-muted-foreground" title={s.sha256 ?? ""}>approved {fmtDay(s.activated_at)}{s.bom_version ? ` · made for BOM v${s.bom_version}` : ""}{s.sha256 ? ` · ${shortSum(s.sha256)}` : ""}</span>
    </p>
  ) : <p className="font-medium text-destructive">No approved software. Check with R&amp;D before loading.</p>;
}

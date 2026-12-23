import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ClipboardCheck, FileCheck2, MessageSquare, ScanSearch } from "lucide-react";
import { DashboardLayout } from "@/components/Layout/DashboardLayout";
import { PageHeader } from "@/components/shell/PageHeader";
import { TabBar } from "@/components/shell/TabBar";
import { qualityRouteTabs } from "@/components/shell/moduleTabs";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { num, plural, today } from "@/hooks/usePlans";
import { supabase } from "@/integrations/supabase/client";

const db = supabase as any;
const DAYS = 90;

/** All figures come from the inspection records themselves. */
const useQualityFigures = () => useQuery({
  queryKey: ["quality-overview"], refetchInterval: 60_000,
  queryFn: async () => {
    const since = new Date(Date.now() - DAYS * 86_400_000).toISOString();
    const count = async (q: any) => { const { count: n, error } = await q; if (error) throw error; return n ?? 0; };
    const rows = async (q: any) => { const { data, error } = await q; if (error) throw error; return (data ?? []) as any[]; };
    const head = (t: string) => db.from(t).select("id", { count: "exact", head: true });
    const [iqc, line, oqc, capa, capaLate, complaints, lots, checks, passed, failed] = await Promise.all([
      count(head("grn_items").eq("iqc_outcome", "PENDING")),
      count(head("production_orders").eq("status", "IN_PRODUCTION")),
      count(head("production_orders").eq("status", "COMPLETED")),
      count(head("capa").in("status", ["OPEN", "SUBMITTED"])),
      count(head("capa").eq("status", "OPEN").lt("due_date", today())),
      count(head("customer_complaints").neq("status", "CLOSED")),
      rows(db.from("grn_items").select("iqc_accepted_quantity, iqc_rejected_quantity").neq("iqc_outcome", "PENDING").gte("iqc_at", since)),
      rows(db.from("pqc_reports").select("inspected_quantity, failed_quantity").gte("inspected_at", since)),
      count(head("production_orders").eq("status", "OQC_PASSED").gte("completed_at", since)),
      count(head("production_orders").eq("status", "OQC_FAILED").gte("completed_at", since)),
    ]);
    const sum = (list: any[], key: string) => list.reduce((n, r) => n + (Number(r[key]) || 0), 0);
    const rejected = sum(lots, "iqc_rejected_quantity"), bad = sum(checks, "failed_quantity");
    return {
      iqc, line, oqc, capa, capaLate, complaints,
      rates: [
        { label: "Rejected at incoming inspection", bad: rejected, of: rejected + sum(lots, "iqc_accepted_quantity"), unit: "pcs" },
        { label: "Failed at the checks on the line", bad, of: sum(checks, "inspected_quantity"), unit: "pcs" },
        { label: "Vouchers failed at final inspection", bad: failed, of: passed + failed, unit: "vouchers" },
      ],
    };
  },
});

const Tile = ({ to, icon, title, note, value }: { to: string; icon: ReactNode; title: string; note: string; value?: number }) => (
  <Link to={to} className="card-hover group flex h-full items-center gap-3 rounded-lg border border-border/80 bg-card px-3.5 py-3 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-accent text-accent-foreground transition-colors duration-200 group-hover:bg-primary group-hover:text-primary-foreground">{icon}</span>
    <span className="min-w-0 flex-1"><span className="block text-[14.5px] font-semibold leading-snug">{title}</span><span className="block text-[13px] leading-snug text-muted-foreground">{note}</span></span>
    <span className="shrink-0 text-[22px] font-bold leading-none tracking-[-0.02em] text-primary">{value === undefined ? "–" : num(value)}</span>
  </Link>
);

const Quality = () => {
  const { data: q, error } = useQualityFigures();
  return (
    <DashboardLayout>
      <PageHeader title="Quality" />
      <TabBar tabs={qualityRouteTabs} />
      <div className="space-y-6 pt-4">
        {error && <p className="text-sm text-destructive">{(error as any).message}</p>}
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <Tile to="/quality/iqc" icon={<ClipboardCheck size={18} />} title="Incoming inspection" note="Received lines waiting" value={q?.iqc} />
          <Tile to="/quality/pqc" icon={<ScanSearch size={18} />} title="Checks on the line" note="Vouchers in production" value={q?.line} />
          <Tile to="/quality/oqc" icon={<FileCheck2 size={18} />} title="Final inspection" note="Finished vouchers waiting" value={q?.oqc} />
          <Tile to="/quality/capa" icon={<AlertTriangle size={18} />} title="Corrective actions" note={q?.capaLate ? `Open, ${num(q.capaLate)} past the due date` : "Open"} value={q?.capa} />
          <Tile to="/customer-complaints?tab=complaints" icon={<MessageSquare size={18} />} title="Customer complaints" note="Not closed yet" value={q?.complaints} />
        </div>
        <Card>
          <CardHeader><CardTitle>The last {DAYS} days</CardTitle></CardHeader>
          <CardContent className="grid gap-6 md:grid-cols-3">
            {(q?.rates ?? []).map((r) => { const pct = r.of ? (r.bad / r.of) * 100 : 0; return (
              <div key={r.label}>
                <p className="text-sm text-muted-foreground">{r.label}</p>
                <p className="mt-1 text-[26px] font-bold leading-tight tracking-[-0.02em]">{r.of ? `${pct.toFixed(pct < 10 ? 1 : 0)}%` : "—"}</p>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true"><div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, pct)}%` }} /></div>
                <p className="mt-1.5 text-xs text-muted-foreground">{r.of ? `${num(r.bad)} of ${r.unit === "pcs" ? `${num(r.of)} pcs` : plural(r.of, "voucher")}` : "No inspection recorded yet"}</p>
              </div>); })}
          </CardContent>
        </Card>
      </div>
    </DashboardLayout>
  );
};

export default Quality;

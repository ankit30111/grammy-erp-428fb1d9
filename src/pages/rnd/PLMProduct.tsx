import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, FileText, Lock, Paperclip, Plus, Trash2, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { DashboardLayout } from "@/components/Layout/DashboardLayout";
import { PageHeader } from "@/components/shell/PageHeader";
import { TabBar } from "@/components/shell/TabBar";
import { RecordNav } from "@/components/shell/RecordNav";
import { useEcnMutations } from "@/hooks/useEcns";
import { useListNav } from "@/hooks/useListNav";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TableEmpty } from "@/components/ui/table-state";
import {
  BIS_STEPS, DELIVERABLE_STATES, STAGES, openPlmFile, uploadPlmFile, usePlmMutations, usePlmProduct, usePlmProducts,
} from "@/hooks/usePLM";
import { usePermissions } from "@/hooks/usePermissions";
import { usePlantId } from "@/hooks/usePlantId";
import { PLM_CATEGORIES, useClientNames } from "@/components/PLM/NewProductDialog";
import { priorityVariant, stageLabel } from "./PLMDashboard";
import { cn } from "@/lib/utils";
import { BaseBomPicker } from "@/components/PLM/ProductBom";
import { VersionTree } from "@/components/Engineering/VersionTree";
import { type IVersion, useEcnVersions, useEngineeringMutations } from "@/hooks/useEngineering";
import { useBrands } from "@/hooks/usePartCategories";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ModelWorkspace } from "@/pages/models/ModelDetail";
import { CrsTab } from "@/components/PLM/CrsTab";
import { Loading } from "@/components/ui/meter";

const sel = "h-9 rounded-md border border-input bg-card px-2 text-sm";
const HOW: Record<string, string> = {
  AUTO: "passed by itself", RECORDED: "recorded", MANAGEMENT: "released by Management",
  OVERRIDE: "released by Management without the gate", IMPORTED: "from the PLM tracker",
};
const fmtDate = (s?: string | null) => (s ? new Date(s).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "");

/** Upload control: shows the file when there is one, otherwise a picker. */
function FileCell({ path, disabled, onUpload }: { path?: string | null; disabled?: boolean; onUpload: (f: File) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex items-center gap-1">
      {path && (
        <Button type="button" variant="ghost" size="sm" className="h-8 px-2" onClick={() => openPlmFile(path)} title={path.split("/").pop()}>
          <FileText className="h-4 w-4" /> Open
        </Button>
      )}
      {!disabled && (
        <label className={cn("inline-flex h-8 cursor-pointer items-center gap-1 rounded-md px-2 text-sm text-muted-foreground hover:bg-muted", busy && "opacity-50")}>
          <Paperclip className="h-4 w-4" /> {path ? "Replace" : "Attach"}
          <input type="file" className="sr-only" disabled={busy} onChange={async (e) => {
            const file = e.target.files?.[0]; e.target.value = "";
            if (!file) return;
            setBusy(true);
            try { await onUpload(file); } catch (err: any) { toast.error(err.message); } finally { setBusy(false); }
          }} />
        </label>
      )}
    </div>
  );
}

const Metric = ({ label, value, hint, bad }: { label: string; value: string; hint?: string; bad?: boolean }) => (
  <div className="rounded-md border p-3 min-w-[140px]">
    <div className="text-xs text-muted-foreground">{label}</div>
    <div className={cn("text-xl font-semibold tabular-nums", bad && "text-destructive")}>{value}</div>
    {hint && <div className="text-xs text-muted-foreground">{hint}</div>}
  </div>
);

/** A page of its own for every product: what was typed for one product never stays on the next one. */
const PLMProduct = () => { const { code } = useParams(); return <ProductPage key={code} code={code} />; };

function ProductPage({ code }: { code?: string }) {
  const [params, setParams] = useSearchParams();
  const { data, isLoading } = usePlmProduct(code);
  const { data: all } = usePlmProducts();
  const { canEditMasters, canApprove } = usePermissions();
  const canEdit = canEditMasters || canApprove;
  const m = usePlmMutations();
  const plantId = usePlantId();
  // Software now lives under Versions & brands (old links: ?tab=software)
  const tab = params.get("tab") === "software" ? "versions" : params.get("tab") ?? "stages";
  const [viewStage, setViewStage] = useState<number | null>(null);
  const [typed, setTyped] = useState(false);

  const { ids, go } = useListNav((c) => `/rnd/products/${encodeURIComponent(c)}${tab === "stages" ? "" : `?tab=${tab}`}`, (all?.products ?? []).map((x) => x.product_code), code);
  const nav = code && <RecordNav ids={ids} current={code} onGo={go} noun="product" unsaved={typed && tab === "details"} />;

  // The header stays while the next product loads, so the arrows can be pressed again at once.
  if (isLoading) return <DashboardLayout><PageHeader title={code ?? "Product"} breadcrumb={[{ label: "R&D", to: "/rnd" }, { label: code ?? "" }]} actions={<>{nav}</>} /><Loading /></DashboardLayout>;
  if (!data) return <DashboardLayout><p>Product {code} not found. <Link className="underline" to="/rnd">Back to R&amp;D</Link></p></DashboardLayout>;

  const { product: p, metrics: mx } = data;
  const stage = viewStage ?? Math.min(p.stage, 6);
  const gateOf = (g: number) => data.gates.find((x: any) => x.gate === g);
  const products = all?.products ?? [];

  const upload = async (key: string, file: File) => uploadPlmFile(p.product_code, key, file);

  return (
    <DashboardLayout>
      <PageHeader
        title={`${p.product_code} ${p.name}`}
        breadcrumb={[{ label: "R&D", to: "/rnd" }, { label: p.product_code }]}
        meta={<span>{p.client ?? "Grammy"}{p.category ? ` · ${p.category}` : ""}{p.business_model ? ` · ${p.business_model}` : ""}</span>}
        actions={<>{nav}{canApprove && p.stage < 6 && <OverrideButton onRelease={(reason) => m.releaseOverride.mutate({ product: p.id, reason })} />}</>}
      />
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Badge variant={priorityVariant(p.priority)}>{p.priority.toLowerCase()} priority</Badge>
          {p.status !== "ACTIVE" && <Badge variant="secondary">{p.status === "ON_HOLD" ? "on hold" : "dropped"}</Badge>}
          {p.kind === "VARIATION" && (
            <span className="text-muted-foreground">
              Variation of {data.base ? (
                <Link className="font-mono underline-offset-2 hover:underline"
                      to={data.base.erp
                        ? `/models/${encodeURIComponent(data.base.source_type === "MODEL" ? data.base.product_code : data.base.product_code.replace(/-[A-Z]{2}$/, ""))}`
                        : `/rnd/products/${encodeURIComponent(data.base.product_code)}`}>
                  {data.base.product_code}
                </Link>
              ) : "— (set the base product under Details)"}
            </span>
          )}
          {data.variations.length > 0 && (
            <span className="text-muted-foreground">
              Variations: {data.variations.map((v: any, i: number) => (
                <span key={v.id}>{i > 0 && ", "}<Link className="font-mono underline-offset-2 hover:underline" to={`/rnd/products/${encodeURIComponent(v.product_code)}`}>{v.product_code}</Link>{v.client ? ` (${v.client})` : ""}</span>
              ))}
            </span>
          )}
          {data.model && (
            <span className="text-muted-foreground">
              Model <Link className="font-mono underline-offset-2 hover:underline" to={`/models/${encodeURIComponent(data.model.part_code)}`}>{data.model.part_code}</Link>
            </span>
          )}
          {data.fgs.length > 0 && <span className="text-muted-foreground">Codes: <span className="font-mono">{data.fgs.map((f: any) => f.part_code).join(", ")}</span></span>}
        </div>

        {data.catchUp && (
          <p className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
            Already in production ({data.catchUp.vouchers}) while R&amp;D is at stage {p.stage}. Production is not held up;
            please complete this product's checklists, tests and gates.
          </p>
        )}

        {/* Stage stepper */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          {STAGES.map((s) => {
            const passed = s.n < p.stage;
            const current = s.n === p.stage;
            const g = gateOf(s.n);
            return (
              <button key={s.n} type="button" onClick={() => { setViewStage(s.n); setParams((x) => { x.set("tab", "stages"); return x; }); }}
                className={cn("rounded-lg border p-3 text-left transition-colors hover:border-primary bg-card",
                  stage === s.n && tab === "stages" && "ring-1 ring-primary border-primary",
                  current && "bg-primary/5")}>
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  {passed ? <Check className="h-3.5 w-3.5 text-success" /> : current ? <span className="h-2 w-2 rounded-full bg-primary" /> : <span className="h-2 w-2 rounded-full bg-muted-foreground/30" />}
                  Stage {s.n}
                </div>
                <div className="font-medium text-sm leading-tight">{s.name}</div>
                <div className="text-xs text-muted-foreground mt-1">
                  {passed && g ? `${fmtDate(g.passed_at)}` : current ? `${mx.deliverables[s.n] ? `${mx.deliverables[s.n].done}/${mx.deliverables[s.n].total} done` : ""}` : ""}
                </div>
              </button>
            );
          })}
        </div>

        <TabBar
          tabs={[
            { id: "stages", label: "Stages" },
            { id: "bom", label: `BOM ${mx.dev_bom?.pct ?? 0}%` },
            ...(data.model ? [{ id: "versions", label: "Versions & brands" }] : []),
            { id: "tests", label: "Tests", count: data.tests.length },
            { id: "issues", label: "Issues", count: data.issues.filter((i: any) => i.status === "OPEN").length },
            { id: "crs", label: "CRS" },
            { id: "details", label: "Details" },
          ]}
          value={tab} onChange={(t) => setParams((x) => { x.set("tab", t); return x; })} syncToUrl={false}
        />

        {tab === "stages" && (
          <StageView key={stage} stage={stage} data={data} canEdit={canEdit} canApprove={canApprove} upload={upload}
                     plantId={plantId} m={m} />
        )}
        {tab === "bom" && <BomTab data={data} canEdit={canEdit} m={m} />}
        {tab === "versions" && data.model && <ModelWorkspace code={data.model.part_code} fromRnd />}
        {tab === "tests" && <TestsView data={data} canEdit={canEdit} upload={upload} m={m} products={products} />}
        {tab === "issues" && <IssuesView data={data} canEdit={canEdit} m={m} />}
        {tab === "crs" && <CrsTab data={data} canEdit={canEdit} />}
        {tab === "details" && <div onInput={() => setTyped(true)}><DetailsView data={data} canEdit={canEdit} m={m} products={products} onSaved={() => setTyped(false)} /></div>}
      </div>
    </DashboardLayout>
  );
}

function OverrideButton({ onRelease }: { onRelease: (reason: string) => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  if (!open) return <Button variant="outline" onClick={() => setOpen(true)}>Release to mass production…</Button>;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input className="w-72" placeholder="Reason (e.g. already in production)" value={reason} onChange={(e) => setReason(e.target.value)} />
      <Button disabled={!reason.trim()} onClick={() => { onRelease(reason.trim()); setOpen(false); }}>Release</Button>
      <Button variant="ghost" size="icon" onClick={() => setOpen(false)} aria-label="Cancel"><X /></Button>
    </div>
  );
}

/* ---------------------------------------------------------------- stage view */

function StageView({ stage, data, canEdit, canApprove, upload, plantId, m }: any) {
  const { product: p, metrics: mx } = data;
  const rows = data.deliverables.filter((d: any) => d.plm_deliverable_template.stage === stage);
  const gate = data.gates.find((g: any) => g.gate === stage);
  const blockers: string[] | undefined = data.blockers[stage];
  const evt = data.tests.filter((t: any) => t.phase === "EVT");
  const svt = data.tests.filter((t: any) => t.phase === "SVT");
  const cost = mx.cost as any[];

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-2"><CardTitle>{stageLabel(stage)}</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          {/* What the ERP measures for this stage */}
          <div className="flex flex-wrap gap-2">
            {stage === 1 && (
              <Metric label="Material cost (BOM)" value={`₹${Number(mx.dev_bom?.cost ?? 0).toLocaleString("en-IN")}`}
                      hint={[p.target_cost != null && `target ₹${Number(p.target_cost).toLocaleString("en-IN")}`, mx.dev_bom?.unpriced > 0 && `${mx.dev_bom.unpriced} without price`].filter(Boolean).join(" · ")}
                      bad={p.target_cost != null && (mx.dev_bom?.cost ?? 0) > p.target_cost} />
            )}
            {(stage === 5 || stage === 6) && cost.map((c) => (
              <Metric key={c.part_id} label={`Material cost ${c.part_code}`} value={`₹${Number(c.cost).toLocaleString("en-IN")}`}
                      hint={[p.target_cost != null && `target ₹${Number(p.target_cost).toLocaleString("en-IN")}`, c.unpriced > 0 && `${c.unpriced} line(s) without price`, c.foreign > 0 && `${c.foreign} in foreign currency, not added`].filter(Boolean).join(" · ")}
                      bad={p.target_cost != null && c.cost > p.target_cost} />
            ))}
            {(stage === 2 || stage === 4) && (
              <Metric label="BOM progress" value={`${mx.bom_pct}%`} hint={`${mx.dev_bom?.release ?? 0} of ${mx.dev_bom?.lines ?? 0} parts released`} bad={mx.bom_pct <= (stage === 2 ? 70 : 95)} />
            )}
            {stage === 4 && <Metric label="Part data in Parts" value={`${mx.master_pct}%`} hint="code approved, vendor, price, spec" />}
            {stage === 4 && <Metric label="Spec sheets" value={`${mx.spec_pct}%`} hint="of purchased lines" />}
            {stage === 5 && <Metric label="BOM published" value={p.bom_published_at && (!p.bom_changed_at || p.bom_published_at >= p.bom_changed_at) ? "Yes" : "No"}
                                    hint={p.bom_published_at ? `last ${fmtDate(p.bom_published_at)}` : "not yet"} bad={!p.bom_published_at || (p.bom_changed_at && p.bom_published_at < p.bom_changed_at)} />}
            {stage === 3 && <Metric label="EVT tests passed" value={`${mx.evt_pass}/${mx.evt_total}`} bad={mx.evt_pass < mx.evt_total} />}
            {stage === 4 && <Metric label="SVT tests passed" value={`${mx.svt_pass}/${mx.svt_total}`} bad={mx.svt_not_passed > 0} />}
            {(stage === 3 || stage === 4 || stage === 5) && <Metric label="Open issues" value={String(mx.open_issues)} bad={mx.open_issues > 0} />}
            {(stage === 3 || stage === 5) && <Metric label="BIS" value={BIS_STEPS.find(([k]) => k === p.bis_status)?.[1] ?? p.bis_status}
                                                     bad={stage === 5 && !["LETTER_RECEIVED", "NOT_REQUIRED"].includes(p.bis_status)} />}
          </div>

          {(stage === 1 || stage === 2) && <FinishedGoods data={data} canEdit={canEdit} m={m} />}
          {stage === 3 && <BisPanel data={data} canEdit={canEdit} upload={upload} m={m} />}
          {stage === 4 && (
            <p className="text-sm">
              <span className="text-muted-foreground">Software in production: </span>
              {p.firmware_version ? <span className="font-mono font-medium">{p.firmware_version}</span> : <span className="text-muted-foreground">none approved yet</span>}
              <Link className="ml-2 text-sm underline-offset-2 hover:underline" to={`?tab=versions`}>Software in Versions &amp; brands</Link>
            </p>
          )}
          {stage === 5 && <PilotPanel data={data} canEdit={canEdit} plantId={plantId} m={m} />}
          {(stage === 3 || stage === 4) && (stage === 3 ? evt : svt).length === 0 && (
            <p className="text-sm text-muted-foreground">No {stage === 3 ? "EVT" : "SVT"} tests yet. Add them on the Tests tab.</p>
          )}

          {stage < 6 && data.bom.length > 0 && data.working && (
            <div className="rounded-md border p-3 space-y-2">
              <div className="font-medium">BOM at this stage: parts not released yet</div>
              <VersionTree rootId={data.working.id} canEdit={canEdit} onlyOpen tests={data.tests} testM={m} productId={p.id} />
            </div>
          )}
          {stage < 6 && data.bom.length === 0 && (
            <p className="text-sm text-muted-foreground">No BOM yet. Start it on the BOM tab.</p>
          )}

          {/* Checklist */}
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Deliverable</TableHead><TableHead className="w-28">Status</TableHead>
                  <TableHead>File</TableHead><TableHead>Owner</TableHead><TableHead>Due</TableHead><TableHead>Note</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.length === 0 ? <TableEmpty columns={6} message="No checklist items in this stage" /> : rows.map((d: any) => (
                  <TableRow key={d.id}>
                    <TableCell className="font-medium whitespace-nowrap">{d.plm_deliverable_template.label}</TableCell>
                    <TableCell>
                      <select aria-label={`Status of ${d.plm_deliverable_template.label}`} className={cn(sel, "w-24",
                        d.status === "CLOSED" && "text-success", d.status === "WIP" && "text-warning")}
                        value={d.status} disabled={!canEdit} onChange={(e) => m.updateDeliverable.mutate({ id: d.id, status: e.target.value })}>
                        {DELIVERABLE_STATES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                      </select>
                    </TableCell>
                    <TableCell>
                      <FileCell path={d.file_url} disabled={!canEdit} onUpload={async (f) => {
                        const path = await upload(d.key, f);
                        await m.updateDeliverable.mutateAsync({ id: d.id, file_url: path });
                      }} />
                    </TableCell>
                    <TableCell><Input className="h-8 w-32" defaultValue={d.owner ?? ""} disabled={!canEdit}
                      onBlur={(e) => e.target.value !== (d.owner ?? "") && m.updateDeliverable.mutate({ id: d.id, owner: e.target.value || null })} /></TableCell>
                    <TableCell><Input type="date" className="h-8 w-36" defaultValue={d.due_date ?? ""} disabled={!canEdit}
                      onBlur={(e) => e.target.value !== (d.due_date ?? "") && m.updateDeliverable.mutate({ id: d.id, due_date: e.target.value || null })} /></TableCell>
                    <TableCell><Input className="h-8 min-w-[180px]" defaultValue={d.note ?? ""} disabled={!canEdit}
                      onBlur={(e) => e.target.value !== (d.note ?? "") && m.updateDeliverable.mutate({ id: d.id, note: e.target.value || null })} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {stage < 6 && <GateCard stage={stage} p={p} gate={gate} blockers={blockers} canEdit={canEdit} canApprove={canApprove} upload={upload} m={m} />}
    </div>
  );
}

function GateCard({ stage, p, gate, blockers, canEdit, canApprove, upload, m }: any) {
  const [by, setBy] = useState(p.client ? `${p.client}` : "Harish");
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const isCurrent = p.stage === stage;
  const rule = STAGES[stage - 1].gate;
  const pass = async () => {
    const fileUrl = file ? await upload(`gate${stage}`, file) : undefined;
    m.passGate.mutate({ product: p.id, gate: stage, approvedBy: stage === 1 ? by : undefined, fileUrl, note });
  };
  return (
    <Card className={cn(gate ? "border-success/40" : isCurrent ? "border-warning/50" : "")}>
      <CardContent className="pt-5 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Lock className="h-4 w-4 text-muted-foreground" />
          <span className="font-medium">Gate {stage}:</span> <span>{rule}</span>
          {gate && <Badge variant="secondary" className="ml-auto">Passed {fmtDate(gate.passed_at)} · {HOW[gate.how]}</Badge>}
        </div>
        {gate && (gate.approved_by_name || gate.note || gate.file_url) && (
          <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
            {gate.approved_by_name && <span>Approved by {gate.approved_by_name}</span>}
            {gate.note && <span>{gate.note}</span>}
            {gate.file_url && <Button variant="ghost" size="sm" onClick={() => openPlmFile(gate.file_url)}><FileText className="h-4 w-4" /> Approval</Button>}
          </div>
        )}
        {!gate && !isCurrent && <p className="text-sm text-muted-foreground">Comes after stage {p.stage} is through.</p>}
        {!gate && isCurrent && (
          <>
            {blockers && blockers.length > 0 ? (
              <ul className="text-sm list-disc pl-5 space-y-0.5">{blockers.map((b) => <li key={b}>{b}</li>)}</ul>
            ) : (
              <p className="text-sm text-success">Everything this gate needs is done.</p>
            )}
            {[2, 4].includes(stage) && <p className="text-xs text-muted-foreground">This gate passes by itself as soon as the list above is empty.</p>}
            {stage === 1 && canEdit && (
              <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto_auto] items-end">
                <div className="space-y-1"><Label htmlFor="g1-by">Sample &amp; cost approved by</Label>
                  <Input id="g1-by" value={by} onChange={(e) => setBy(e.target.value)} /></div>
                <div className="space-y-1"><Label htmlFor="g1-note">Note</Label>
                  <Input id="g1-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. mail of 12 Sep, cost ₹1,450" /></div>
                <label className="inline-flex h-10 cursor-pointer items-center gap-1 rounded-md border px-3 text-sm">
                  <Paperclip className="h-4 w-4" /> {file ? file.name.slice(0, 18) : "Approval file"}
                  <input type="file" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                </label>
                <Button disabled={!by.trim() || (blockers?.length ?? 0) > 0} onClick={pass}>Record approval</Button>
              </div>
            )}
            {stage === 3 && canEdit && (
              <Button disabled={(blockers?.length ?? 0) > 0} onClick={pass}>Sign off EVT</Button>
            )}
            {stage === 5 && (canApprove ? (
              <div className="flex flex-wrap gap-2 items-end">
                <Input className="w-80" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (customer PP exit reference)" />
                <Button disabled={(blockers?.length ?? 0) > 0} onClick={pass}>Release to mass production</Button>
              </div>
            ) : <p className="text-xs text-muted-foreground">Management releases the product once the list is empty.</p>)}
          </>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * R&D is linked to the live ERP by one reference only: this product points at
 * its model (JA-006). Brand codes, their BOMs and vouchers belong to the ERP and
 * are only read here - nothing on this page changes them.
 */
function FinishedGoods({ data, canEdit, m }: any) {
  const { product: p } = data;
  const [pick, setPick] = useState("");
  const { data: models = [] } = useQuery({
    queryKey: ["plm-model-candidates"],
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("parts")
        .select("id, part_code, name, plm_product_id, plm:plm_products!parts_plm_product_id_fkey ( product_code )")
        .eq("source_type", "MODEL").eq("is_active", true).order("part_code");
      if (error) throw error;
      return data as any[];
    },
  });

  return (
    <div className="space-y-2 rounded-md border p-3">
      <div className="font-medium text-sm">Model and brand codes</div>
      <p className="text-xs text-muted-foreground">
        Every model has its R&amp;D product, made together whichever side creates it. Versions (ECNs) and brand codes are run
        from the Versions &amp; brands tab; production BOMs change only when Management releases a version and moves a brand onto it.
      </p>
      {data.model ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>Model</span>
          <Link className="font-mono font-medium underline-offset-2 hover:underline" to={`/models/${encodeURIComponent(data.model.part_code)}`}>{data.model.part_code}</Link>
          <span className="text-muted-foreground">{data.model.name}</span>
        </div>
      ) : <p className="text-sm text-muted-foreground">No model linked yet.</p>}
      {data.fgs.length > 0 && (
        <div className="text-sm">
          <span className="text-muted-foreground">Brand codes on it: </span>
          <span className="font-mono">{data.fgs.map((f: any) => `${f.part_code}${f.model_version ? ` (v${f.model_version})` : ""}`).join(", ")}</span>
        </div>
      )}
      {canEdit && !data.model && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <select aria-label="Model to link" className={cn(sel, "min-w-[300px]")} value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">Link a model…</option>
            {models.map((x) => (
              <option key={x.id} value={x.id} disabled={!!x.plm_product_id && x.plm_product_id !== p.id}>
                {x.part_code} — {x.name}{x.plm && x.plm_product_id !== p.id ? ` (linked to ${x.plm.product_code})` : ""}
              </option>
            ))}
          </select>
          <Button variant="outline" size="sm" disabled={!pick} onClick={() => { m.linkPart.mutate({ product: p.id, part: pick, link: true }); setPick(""); }}>Link</Button>
          <Link className="text-sm underline-offset-2 hover:underline text-muted-foreground" to="/models">Open Models</Link>
        </div>
      )}
    </div>
  );
}

function BisPanel({ data, canEdit, upload, m }: any) {
  const { product: p } = data;
  return (
    <div className="flex flex-wrap items-end gap-3 rounded-md border p-3">
      <div className="space-y-1">
        <Label htmlFor="plm-bis">BIS certification</Label>
        <select id="plm-bis" className={cn(sel, "w-48")} value={p.bis_status} disabled={!canEdit}
                onChange={(e) => m.updateProduct.mutate({ id: p.id, bis_status: e.target.value })}>
          {BIS_STEPS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </div>
      <div className="space-y-1">
        <div className="text-sm font-medium">BIS letter</div>
        <FileCell path={p.bis_letter_url} disabled={!canEdit} onUpload={async (f) => {
          const path = await upload("bis_letter", f);
          await m.updateProduct.mutateAsync({ id: p.id, bis_letter_url: path });
        }} />
      </div>
      <p className="text-xs text-muted-foreground basis-full">Carries through to Pilot Production: the product cannot be released until the letter is received.</p>
    </div>
  );
}

function PilotPanel({ data, canEdit, plantId, m }: any) {
  const { product: p, metrics: mx } = data;
  const [part, setPart] = useState(data.fgs[0]?.id ?? "");
  const [qty, setQty] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  return (
    <div className="space-y-2 rounded-md border p-3">
      <div className="font-medium text-sm">Pilot build (PP voucher)</div>
      {mx.pilot_vouchers.length > 0 && (
        <Table>
          <TableHeader><TableRow><TableHead>Voucher</TableHead><TableHead>Code</TableHead><TableHead className="text-right">Qty</TableHead>
            <TableHead className="text-right">Made</TableHead><TableHead>Date</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
          <TableBody>
            {mx.pilot_vouchers.map((v: any) => (
              <TableRow key={v.id}>
                <TableCell className="font-mono">{v.voucher_number}</TableCell><TableCell className="font-mono">{v.part_code}</TableCell>
                <TableCell className="text-right tabular-nums">{v.quantity}</TableCell><TableCell className="text-right tabular-nums">{v.produced ?? 0}</TableCell>
                <TableCell>{v.planned_date}</TableCell><TableCell>{String(v.status).replace(/_/g, " ").toLowerCase()}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <p className="text-sm text-muted-foreground">
        Pilot vouchers from R&amp;D are switched off while R&amp;D is a trial. Schedule a pilot from Planning as a normal voucher.
      </p>
    </div>
  );
}

/* ---------------------------------------------------------------- tests */

function TestsView({ data, canEdit, upload, m, products }: any) {
  const { product: p } = data;
  const [names, setNames] = useState<Record<string, string>>({ EVT: "", SVT: "" });
  const [copyFrom, setCopyFrom] = useState(p.based_on_id ?? "");
  return (
    <div className="space-y-4">
      {canEdit && data.tests.length === 0 && (
        <Card><CardContent className="pt-5 flex flex-wrap items-center gap-2">
          <span className="text-sm">Start from another product's test list:</span>
          <select aria-label="Copy tests from" className={sel} value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)}>
            <option value="">Choose a product…</option>
            {products.filter((x: any) => x.id !== p.id).map((x: any) => <option key={x.id} value={x.id}>{x.product_code} — {x.name}</option>)}
          </select>
          <Button variant="outline" size="sm" disabled={!copyFrom} onClick={() => m.copyTests.mutate({ from: copyFrom, to: p.id })}>Copy tests</Button>
        </CardContent></Card>
      )}
      {(["EVT", "SVT"] as const).map((phase) => {
        const list = data.tests.filter((t: any) => t.phase === phase);
        return (
          <Card key={phase}>
            <CardHeader className="pb-2">
              <CardTitle>{phase === "EVT" ? "EVT · Engineering Validation (stage 3)" : "SVT · System Verification (stage 4)"}</CardTitle>
              <p className="text-sm text-muted-foreground">A test set to Fail opens an issue on this product by itself.</p>
            </CardHeader>
            <CardContent className="space-y-3 overflow-x-auto">
              <Table>
                <TableHeader><TableRow><TableHead>Test</TableHead><TableHead className="w-28">Result</TableHead><TableHead>Report</TableHead>
                  <TableHead>Note</TableHead><TableHead>Tested</TableHead><TableHead /></TableRow></TableHeader>
                <TableBody>
                  {list.length === 0 ? <TableEmpty columns={6} message={`No ${phase} tests yet`} /> : list.map((t: any) => (
                    <TableRow key={t.id}>
                      <TableCell className="font-medium">{t.name}</TableCell>
                      <TableCell>
                        <select aria-label={`Result of ${t.name}`} disabled={!canEdit} value={t.result}
                          className={cn(sel, "w-24", t.result === "PASS" && "text-success", t.result === "FAIL" && "text-destructive")}
                          onChange={(e) => m.updateTest.mutate({ id: t.id, result: e.target.value })}>
                          <option value="PENDING">Pending</option><option value="PASS">Pass</option><option value="FAIL">Fail</option>
                        </select>
                      </TableCell>
                      <TableCell><FileCell path={t.report_url} disabled={!canEdit} onUpload={async (f) => {
                        const path = await upload(`test_${phase}`, f); await m.updateTest.mutateAsync({ id: t.id, report_url: path });
                      }} /></TableCell>
                      <TableCell><Input className="h-8 min-w-[180px]" defaultValue={t.note ?? ""} disabled={!canEdit}
                        onBlur={(e) => e.target.value !== (t.note ?? "") && m.updateTest.mutate({ id: t.id, note: e.target.value || null })} /></TableCell>
                      <TableCell className="whitespace-nowrap text-sm text-muted-foreground">{fmtDate(t.tested_at)}</TableCell>
                      <TableCell>{canEdit && <Button variant="ghost" size="icon" aria-label={`Remove ${t.name}`} onClick={() => m.deleteTest.mutate(t.id)}><Trash2 className="h-4 w-4" /></Button>}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {canEdit && (
                <form className="flex gap-2" onSubmit={(e) => {
                  e.preventDefault();
                  if (!names[phase].trim()) return;
                  m.addTest.mutate({ product_id: p.id, phase, name: names[phase].trim(), sort: list.length + 1 });
                  setNames((n) => ({ ...n, [phase]: "" }));
                }}>
                  <Input placeholder={`Add an ${phase} test, e.g. ${phase === "EVT" ? "Max output power at 10% THD" : "Drop test 1 m"}`}
                         value={names[phase]} onChange={(e) => setNames((n) => ({ ...n, [phase]: e.target.value }))} />
                  <Button type="submit" variant="outline"><Plus /> Add</Button>
                </form>
              )}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}

/* ---------------------------------------------------------------- issues */

function IssuesView({ data, canEdit, m }: any) {
  const { product: p } = data;
  const [f, setF] = useState({ description: "", severity: "MEDIUM", owner: "", action: "", target_date: "", stage: String(Math.min(p.stage, 6)) });
  return (
    <Card>
      <CardContent className="pt-5 space-y-3 overflow-x-auto">
        <Table>
          <TableHeader><TableRow><TableHead>Issue</TableHead><TableHead>Stage</TableHead><TableHead>Description</TableHead><TableHead>Severity</TableHead>
            <TableHead>Owner</TableHead><TableHead>Action</TableHead><TableHead>Target</TableHead><TableHead>Status</TableHead></TableRow></TableHeader>
          <TableBody>
            {data.issues.length === 0 ? <TableEmpty columns={8} message="No issues" /> : data.issues.map((i: any) => (
              <TableRow key={i.id} className={i.status === "CLOSED" ? "opacity-60" : ""}>
                <TableCell className="font-mono whitespace-nowrap">{i.issue_no}
                  <div className="text-xs text-muted-foreground">{i.source === "TEST" ? "failed test" : i.source === "COMPLAINT" ? "complaint" : ""}</div></TableCell>
                <TableCell>{i.stage}</TableCell>
                <TableCell className="min-w-[240px]">{i.description}</TableCell>
                <TableCell><Badge variant={priorityVariant(i.severity)}>{i.severity.toLowerCase()}</Badge></TableCell>
                <TableCell><Input className="h-8 w-28" defaultValue={i.owner ?? ""} disabled={!canEdit}
                  onBlur={(e) => e.target.value !== (i.owner ?? "") && m.updateIssue.mutate({ id: i.id, owner: e.target.value || null })} /></TableCell>
                <TableCell><Input className="h-8 min-w-[160px]" defaultValue={i.action ?? ""} disabled={!canEdit}
                  onBlur={(e) => e.target.value !== (i.action ?? "") && m.updateIssue.mutate({ id: i.id, action: e.target.value || null })} /></TableCell>
                <TableCell><Input type="date" className="h-8 w-36" defaultValue={i.target_date ?? ""} disabled={!canEdit}
                  onBlur={(e) => e.target.value !== (i.target_date ?? "") && m.updateIssue.mutate({ id: i.id, target_date: e.target.value || null })} /></TableCell>
                <TableCell>
                  <select aria-label={`Status of ${i.issue_no}`} className={sel} value={i.status} disabled={!canEdit}
                          onChange={(e) => m.updateIssue.mutate({ id: i.id, status: e.target.value })}>
                    <option value="OPEN">Open</option><option value="CLOSED">Closed</option>
                  </select>
                  {i.closed_on && <div className="text-xs text-muted-foreground">{fmtDate(i.closed_on)}</div>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {canEdit && (
          <form className="grid gap-2 md:grid-cols-[2fr_auto_auto_1fr_1fr_auto_auto] items-end" onSubmit={(e) => {
            e.preventDefault();
            if (!f.description.trim()) return;
            m.addIssue.mutate({ product_id: p.id, stage: Number(f.stage), description: f.description.trim(), severity: f.severity,
              owner: f.owner || null, action: f.action || null, target_date: f.target_date || null });
            setF({ ...f, description: "", owner: "", action: "", target_date: "" });
          }}>
            <Input placeholder="Raise an issue: what is wrong" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
            <select aria-label="Stage" className={sel} value={f.stage} onChange={(e) => setF({ ...f, stage: e.target.value })}>
              {STAGES.map((s) => <option key={s.n} value={s.n}>Stage {s.n}</option>)}
            </select>
            <select aria-label="Severity" className={sel} value={f.severity} onChange={(e) => setF({ ...f, severity: e.target.value })}>
              <option value="HIGH">High</option><option value="MEDIUM">Medium</option><option value="LOW">Low</option>
            </select>
            <Input placeholder="Owner" value={f.owner} onChange={(e) => setF({ ...f, owner: e.target.value })} />
            <Input placeholder="Action" value={f.action} onChange={(e) => setF({ ...f, action: e.target.value })} />
            <Input type="date" aria-label="Target date" value={f.target_date} onChange={(e) => setF({ ...f, target_date: e.target.value })} />
            <Button type="submit"><Plus /> Raise</Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

/* ---------------------------------------------------------------- details */

function DetailsView({ data, canEdit, m, products, onSaved }: any) {
  const { product: p } = data;
  const [f, setF] = useState({ ...p, target_cost: p.target_cost ?? "" });
  const { names, customers } = useClientNames(products);
  const set = (patch: any) => setF((x: any) => ({ ...x, ...patch }));
  const save = () => {
    if (f.kind === "VARIATION" && !f.based_on_id) return toast.error("Choose the product this variation is based on");
    const client = (f.client ?? "").trim();
    m.updateProduct.mutate({
      id: p.id, product_code: f.product_code, name: f.name, category: f.category || null, kind: f.kind,
      based_on_id: f.kind === "VARIATION" ? f.based_on_id : null, client: client || null,
      customer_id: customers.find((c) => c.name === client)?.id ?? null, ownership: f.ownership,
      business_model: f.business_model || null, priority: f.priority, status: f.status,
      start_date: f.start_date || null, target_launch: f.target_launch || null,
      target_cost: f.target_cost === "" ? null : Number(f.target_cost), notes: f.notes || null,
    }, { onSuccess: onSaved });
  };
  const field = (id: string, label: string, el: JSX.Element) => (
    <div className="space-y-1"><Label htmlFor={id}>{label}</Label>{el}</div>
  );
  const full = "h-10 w-full rounded-md border border-input bg-card px-2 text-sm";
  return (
    <Card>
      <CardContent className="pt-5 space-y-4">
        <fieldset disabled={!canEdit} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {field("d-code", "Product ID", <Input id="d-code" value={f.product_code} onChange={(e) => set({ product_code: e.target.value.toUpperCase() })} />)}
          {field("d-name", "Product name", <Input id="d-name" value={f.name} onChange={(e) => set({ name: e.target.value })} />)}
          {field("d-kind", "Type", (
            <select id="d-kind" className={full} value={f.kind} onChange={(e) => set({ kind: e.target.value })}>
              <option value="NEW_MODEL">New model</option><option value="VARIATION">Variation of an existing product</option>
            </select>))}
          {f.kind === "VARIATION" && field("d-base", "Based on", (
            <select id="d-base" className={full} value={f.based_on_id ?? ""} onChange={(e) => set({ based_on_id: e.target.value })}>
              <option value="">Choose…</option>
              {products.filter((x: any) => x.id !== p.id).map((x: any) => <option key={x.id} value={x.id}>{x.product_code} — {x.name}</option>)}
            </select>))}
          {field("d-client", "Client (blank = Grammy)", <>
            <Input id="d-client" list="d-client-list" value={f.client ?? ""} onChange={(e) => set({ client: e.target.value })} />
            <datalist id="d-client-list">{names.map((n) => <option key={n} value={n} />)}</datalist></>)}
          {field("d-cat", "Category", <>
            <Input id="d-cat" list="d-cat-list" value={f.category ?? ""} onChange={(e) => set({ category: e.target.value })} />
            <datalist id="d-cat-list">{PLM_CATEGORIES.map((n) => <option key={n} value={n} />)}</datalist></>)}
          {field("d-own", "Design owned by", (
            <select id="d-own" className={full} value={f.ownership} onChange={(e) => set({ ownership: e.target.value })}>
              <option value="GRAMMY">Grammy</option><option value="CLIENT">Client</option></select>))}
          {field("d-bm", "Business model", (
            <select id="d-bm" className={full} value={f.business_model ?? ""} onChange={(e) => set({ business_model: e.target.value })}>
              <option value="">—</option><option value="ODM">ODM</option><option value="OEM">OEM</option></select>))}
          {field("d-pri", "Priority", (
            <select id="d-pri" className={full} value={f.priority} onChange={(e) => set({ priority: e.target.value })}>
              <option value="HIGH">High</option><option value="MEDIUM">Medium</option><option value="LOW">Low</option></select>))}
          {field("d-status", "Status", (
            <select id="d-status" className={full} value={f.status} onChange={(e) => set({ status: e.target.value })}>
              <option value="ACTIVE">Active</option><option value="ON_HOLD">On hold</option><option value="DROPPED">Dropped</option></select>))}
          {field("d-start", "Start date", <Input id="d-start" type="date" value={f.start_date ?? ""} onChange={(e) => set({ start_date: e.target.value })} />)}
          {field("d-launch", "Target launch", <Input id="d-launch" type="date" value={f.target_launch ?? ""} onChange={(e) => set({ target_launch: e.target.value })} />)}
          {field("d-cost", "Target cost (₹ per unit)", <Input id="d-cost" type="number" min="0" step="any" value={f.target_cost} onChange={(e) => set({ target_cost: e.target.value })} />)}
          <div className="sm:col-span-2 lg:col-span-3">
            {field("d-notes", "Remarks", <Textarea id="d-notes" rows={2} value={f.notes ?? ""} onChange={(e) => set({ notes: e.target.value })} />)}
          </div>
        </fieldset>
        {canEdit && <div className="flex justify-end"><Button onClick={save}>Save details</Button></div>}
        <div className="text-sm text-muted-foreground space-y-1">
          <div className="font-medium text-foreground">Gate history</div>
          {data.gates.length === 0 ? <div>No gate passed yet.</div> : data.gates.map((g: any) => (
            <div key={g.id}>Gate {g.gate} → stage {g.gate + 1}: {fmtDate(g.passed_at)}, {HOW[g.how]}{g.approved_by_name ? `, approved by ${g.approved_by_name}` : ""}{g.note ? ` — ${g.note}` : ""}</div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

/* ---------------------------------------------------------------- BOM */

/**
 * R&D's BOM: the model's working version as a tree (the open draft, else the
 * released version). A first version is built here and released by Management;
 * after that every change is an ECN, raised here, edited here, released by
 * Management, who also chooses which brand codes move to it.
 */
function BomTab({ data, canEdit, m }: any) {
  const { product: p, metrics: mx } = data;
  const dev = mx.dev_bom ?? {};
  const ecnM = useEcnMutations();
  const wv: IVersion | null = data.working;
  const { canApprove } = usePermissions();
  const em = useEngineeringMutations();
  const { brands } = useBrands();
  const [raising, setRaising] = useState(false);
  const [releasing, setReleasing] = useState(false);
  const [editEcn, setEditEcn] = useState(false);
  const brandOptions = brands.map((b) => ({ letter: b.letter, name: b.name }));
  const { data: baseLines = [] } = useQuery({
    queryKey: ["plm-base-bom", p.based_on_id, p.based_on_part_id],
    enabled: !!(p.based_on_id || p.based_on_part_id) && data.bom.length === 0 && wv?.status === "DRAFT",
    queryFn: async () => {
      const db = supabase as any;
      if (p.based_on_part_id) {
        // An ERP model's BOM, or a brand code's production BOM - read only.
        const { data: lines, error: le } = await db.rpc("plm_part_base_lines", { p_part: p.based_on_part_id });
        if (le) throw le;
        const ids = (lines ?? []).map((l: any) => l.part_id);
        const { data: ps, error: pe } = ids.length ? await db.from("parts").select("id, part_code, name").in("id", ids) : { data: [], error: null };
        if (pe) throw pe;
        const byId = new Map((ps ?? []).map((x: any) => [x.id, x]));
        return (lines ?? []).map((l: any) => ({ id: l.part_id, part_id: l.part_id, quantity: l.quantity, bulk: l.bulk,
            description: null, part: byId.get(l.part_id) ?? null }))
          .sort((a: any, b: any) => String(a.part?.part_code).localeCompare(String(b.part?.part_code)));
      }
      // Another R&D product: the top level of its working version.
      const { data: vid } = await db.rpc("plm_working_version", { p_product: p.based_on_id });
      if (!vid) return [];
      const { data: rows, error } = await db.from("version_lines")
        .select("id, part_id, description, quantity, bulk, part:parts!version_lines_part_id_fkey ( part_code, name )")
        .eq("version_id", vid).order("sort");
      if (error) throw error;
      return rows ?? [];
    },
  });

  if (!data.model || !wv) {
    return <Card><CardContent className="pt-5 text-sm text-muted-foreground">This product has no model version yet.</CardContent></Card>;
  }
  const isDraft = wv.status === "DRAFT";
  const empty = isDraft && data.bom.length === 0;

  return (
    <Card>
      <CardContent className="pt-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 rounded-md border bg-muted/40 p-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono font-semibold">{data.model.part_code} v{wv.version}</span>
              {isDraft ? <Badge variant="warning">draft</Badge> : <Badge variant="secondary">released</Badge>}
              {wv.ecn && <span className="font-mono text-sm">{wv.ecn.ecn_no}</span>}
              {(wv.ecn as any)?.status === "SUBMITTED" && <Badge variant="warning">waiting for Management</Badge>}
            </div>
            <p className="text-sm">
              {wv.ecn ? <>{wv.ecn.title}{wv.ecn.reason ? <span className="text-muted-foreground"> · {wv.ecn.reason}</span> : null}</>
                : isDraft ? "First version: build the BOM here. Management releases it (gate 5, or Release below)."
                : `Released ${fmtDate(wv.released_at)}. To change it, raise an ECN.`}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {!isDraft && canEdit && <Button size="sm" onClick={() => setRaising(true)}>Raise ECN</Button>}
            {wv.ecn && isDraft && canEdit && <Button size="sm" variant="outline" onClick={() => setEditEcn(true)}>Edit ECN</Button>}
            {wv.ecn && isDraft && canEdit && !canApprove && (wv.ecn as any).status === "DRAFT" && (
              <Button size="sm" disabled={ecnM.submit.isPending} onClick={() => ecnM.submit.mutate(wv.ecn!.id)}>Send to Management</Button>
            )}
            {wv.ecn && isDraft && canEdit && (
              <Button size="sm" variant="ghost" disabled={em.cancelEcn.isPending}
                      onClick={() => window.confirm(`Cancel ${wv.ecn!.ecn_no}? Its drafts are discarded.`) && em.cancelEcn.mutate(wv.ecn!.id)}>Cancel ECN</Button>
            )}
            {isDraft && canApprove && !empty && <Button size="sm" onClick={() => setReleasing(true)}>{wv.ecn ? `Approve & release ${wv.ecn.ecn_no}` : `Release v${wv.version}`}…</Button>}
          </div>
        </div>

        {(wv.ecn as any)?.status === "DRAFT" && (wv.ecn as any)?.returned_note && (
          <div className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">
            <span className="font-medium">Sent back by Management:</span> {(wv.ecn as any).returned_note}
          </div>
        )}
        <div className="flex flex-wrap items-start gap-4">
          <Metric label="BOM progress" value={`${dev.pct ?? 0}%`} hint="Design, Sample, Approval, Release: 25% each when Closed" />
          <Metric label="Material cost" value={`₹${Number(dev.cost ?? 0).toLocaleString("en-IN")}`}
                  hint={[p.target_cost != null && `target ₹${Number(p.target_cost).toLocaleString("en-IN")}`, dev.unpriced > 0 && `${dev.unpriced} without price`].filter(Boolean).join(" · ")}
                  bad={p.target_cost != null && dev.cost > p.target_cost} />
          {dev.no_code > 0 && <Metric label="Lines without a part code" value={String(dev.no_code)} bad />}
        </div>

        {empty && p.kind === "VARIATION" && data.base && baseLines.length > 0 && canEdit && (
          <div className="rounded-md border p-3">
            <BaseBomPicker baseLines={baseLines} baseCode={data.base.product_code} busy={m.bomFromBase.isPending}
                           onSubmit={(actions) => m.bomFromBase.mutate({ product: p.id, actions })} />
            <p className="mt-2 text-xs text-muted-foreground">Or add the parts one by one below.</p>
          </div>
        )}

        <VersionTree rootId={wv.id} canEdit={canEdit} tests={data.tests} testM={m} productId={p.id} brandOptions={brandOptions} />
      </CardContent>
      {raising && <RaiseEcnDialog itemId={data.model.id} code={data.model.part_code} version={wv.version} onClose={() => setRaising(false)} em={em} />}
      {editEcn && wv.ecn && <EditEcnDialog ecn={wv.ecn} onClose={() => setEditEcn(false)} em={em} />}
      {releasing && <ReleaseDialog version={wv} modelId={data.model.id} onClose={() => setReleasing(false)} em={em} />}
    </Card>
  );
}

function RaiseEcnDialog({ itemId, code, version, onClose, em }: any) {
  const [title, setTitle] = useState("");
  const [reason, setReason] = useState("");
  const [major, setMajor] = useState(false);
  const [maj, min] = String(version).split(".").map(Number);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>Raise an ECN on {code}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Opens {major ? `v${maj + 1}.0` : `v${maj}.${min + 1}`} as a draft copy of v{version}. Change it on this tab, including
            inside any sub-assembly; Management releases it and chooses which brand codes move.
          </p>
          <div className="space-y-1"><Label htmlFor="ecn-t">What changes</Label>
            <Input id="ecn-t" placeholder="e.g. Tweeter screw 5x9.5 to 5x12" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor="ecn-r">Why</Label>
            <Textarea id="ecn-r" rows={2} placeholder="e.g. Service reports loose tweeter" value={reason} onChange={(e) => setReason(e.target.value)} /></div>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <Checkbox checked={major} onCheckedChange={(c) => setMajor(Boolean(c))} /> Major redesign (v{maj + 1}.0)
          </label>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>Cancel</Button>
            <Button disabled={!title.trim() || em.raiseEcn.isPending}
                    onClick={async () => { await em.raiseEcn.mutateAsync({ item: itemId, title: title.trim(), reason: reason.trim(), major }); onClose(); }}>
              Raise ECN
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function EditEcnDialog({ ecn, onClose, em }: any) {
  const [title, setTitle] = useState(ecn.title);
  const [reason, setReason] = useState(ecn.reason ?? "");
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>{ecn.ecn_no}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1"><Label htmlFor="ecn-et">What changes</Label><Input id="ecn-et" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
          <div className="space-y-1"><Label htmlFor="ecn-er">Why</Label><Textarea id="ecn-er" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>Cancel</Button>
            <Button disabled={!title.trim()} onClick={async () => { await em.updateEcn.mutateAsync({ ecn: ecn.id, title, reason }); onClose(); }}>Save</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Management releases: every draft of the ECN at once, and ticks the brand codes that move to it. */
function ReleaseDialog({ version, modelId, onClose, em }: { version: IVersion; modelId: string; onClose: () => void; em: any }) {
  const { data: ecnVersions = [] } = useEcnVersions(version.ecn_id);
  const set: IVersion[] = version.ecn_id ? ecnVersions : [version];
  const modelIds = [...new Set([modelId, ...set.filter((v) => v.item?.source_type === "MODEL").map((v) => v.item_id)])];
  const { data: brandCodes = [] } = useQuery({
    queryKey: ["eng-release-brands", modelIds.join(",")],
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("parts").select("id, part_code, model_id, model_version").in("model_id", modelIds).eq("is_active", true).order("part_code");
      if (error) throw error;
      return (data ?? []) as { id: string; part_code: string; model_id: string; model_version: string | null }[];
    },
  });
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  useEffect(() => { setTicked(Object.fromEntries(brandCodes.map((b) => [b.id, true]))); }, [brandCodes.length]);
  const subs = set.filter((v) => v.item?.source_type !== "MODEL");
  const go = async () => {
    const brands = brandCodes.filter((b) => ticked[b.id]).map((b) => b.id);
    if (version.ecn_id) await em.releaseEcn.mutateAsync({ ecn: version.ecn_id, brands });
    else await em.releaseVersion.mutateAsync({ version: version.id, brands });
    onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader><DialogTitle>Release {version.ecn ? version.ecn.ecn_no : `${version.item?.part_code} v${version.version}`}</DialogTitle></DialogHeader>
        <div className="space-y-3 text-sm">
          <div>
            <div className="font-medium">Released together</div>
            <ul className="mt-1 list-disc pl-5">
              {set.map((v) => <li key={v.id}><span className="font-mono">{v.item?.part_code} v{v.version}</span> <span className="text-muted-foreground">{v.note}</span></li>)}
            </ul>
          </div>
          {subs.length > 0 && (
            <p className="rounded-md border border-warning/40 bg-warning/10 p-2">
              {subs.map((v) => v.item?.part_code).join(", ")} {subs.length === 1 ? "changes" : "change"} in production at once, for every product that uses {subs.length === 1 ? "it" : "them"}.
            </p>
          )}
          <div>
            <div className="font-medium">Brand codes built on the new version from now</div>
            {brandCodes.length === 0 && <p className="text-muted-foreground">No brand codes yet.</p>}
            {brandCodes.map((b) => (
              <label key={b.id} className="flex items-center gap-2 py-0.5 cursor-pointer">
                <Checkbox checked={!!ticked[b.id]} onCheckedChange={(c) => setTicked((t) => ({ ...t, [b.id]: Boolean(c) }))} />
                <span className="font-mono">{b.part_code}</span>
                <span className="text-muted-foreground">now on v{b.model_version ?? "?"}</span>
              </label>
            ))}
            <p className="mt-1 text-xs text-muted-foreground">An unticked brand stays on its version; it can be moved later from Versions &amp; brands.</p>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={onClose}>Cancel</Button>
            <Button disabled={em.releaseEcn.isPending || em.releaseVersion.isPending} onClick={go}>Release</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default PLMProduct;


import { ExcelButton } from "@/components/ui/list-tools";
import { SortHead } from "@/components/ui/sort-head";
import { sortRows } from "@/lib/sortRows";
import { PartCode } from "@/components/Parts/PartMarks";
import { find, textOf } from "@/lib/find";
import { CloseNote } from "@/components/ui/close-note";
import { Fragment, useMemo, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TableEmpty, TableSkeleton } from "@/components/ui/table-state";
import { COMPLAINT_STATUS, VERDICTS, RECEIVED_AT, ageDays, causeLabel, fmtDate, useComplaints, useComplaintReceipts, receiptTypeLabel, useCanHandleComplaints, useComplaintMutations } from "@/hooks/useComplaints";
import { usePermissions } from "@/hooks/usePermissions";
import { useCustomers } from "@/hooks/useCustomers";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Download, Pencil, Trash2 } from "lucide-react";
import { ddmmyyyy, downloadBytes, writeWorkbook } from "@/lib/xlsxLite";
import { cn } from "@/lib/utils";
import { useAsked } from "@/hooks/useAsked";
import { showRow } from "@/lib/showRow";
import { ComplaintDialog } from "./ComplaintDialog";
import { partsUsedText } from "./RepairParts";

const sel = "h-10 rounded-md border border-input bg-card px-2.5 text-sm transition-colors hover:border-primary/35 focus-visible:border-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/15";

/**
 * Every complaint, one row per unit. Open ones first; a row opens the
 * complaint, where OQC analyses it, sends parts to IQC and closes it.
 */
export function ComplaintsList({ receiptId }: { receiptId?: string }) {
  const { data = [], isLoading } = useComplaints();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<string>(receiptId ? "" : "OPEN_ALL");
  const [customer, setCustomer] = useState("");
  const [product, setProduct] = useState("");
  const [part, setPart] = useState("");
  const [at, setAt] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  useAsked("open", setOpenId, !receiptId);

  const byCode = (a: any, b: any) => String(a.part_code).localeCompare(String(b.part_code), "en", { numeric: true });
  const customers = useMemo(() => [...new Map(data.map((c: any) => [c.customer?.id, c.customer])).values()].filter(Boolean)
    .sort((a: any, b: any) => a.customer_code.localeCompare(b.customer_code, "en", { numeric: true })), [data]);
  const products = useMemo(() => [...new Map(data.map((c: any) => [c.product?.id, c.product])).values()].filter(Boolean).sort(byCode), [data]);
  // A part is the faulty part received, or any part OQC sent on to IQC.
  const partsOf = (c: any) => [c.faulty, ...(c.parts ?? []).map((p: any) => p.part)].filter(Boolean);
  const parts = useMemo(() => [...new Map(data.flatMap((c: any) => partsOf(c).map((p: any) => [p.id, p]))).values()].sort(byCode), [data]);

  const [sort, setSort] = useState("");
  const { rows: found, close } = find(data.filter((c: any) => {
    if (receiptId && c.receipt_id !== receiptId) return false;
    if (status === "OPEN_ALL" ? c.status === "CLOSED" : status && c.status !== status) return false;
    if (at && c.receipt?.received_at !== at) return false;
    if (customer && c.customer?.id !== customer) return false;
    if (product && c.product?.id !== product) return false;
    if (part && !partsOf(c).some((p: any) => p.id === part)) return false;
    return true;
  }), q, (c: any) => textOf(c.complaint_number, c.serial_number, c.product?.part_code, c.product?.name, c.customer?.name, c.receipt?.receipt_number, c.receipt?.customer_reference, c.complaint_details,
    c.analysis, ...partsOf(c).flatMap((p: any) => [p.part_code, p.name])));
  const rows = sortRows(found, sort, (c: any, key) => (key === "customer" ? c.customer?.name : key === "product" ? c.product?.part_code : key === "serial" ? c.serial_number : key === "status" ? COMPLAINT_STATUS[c.status]?.label ?? c.status : key === "days" ? (c.status === "CLOSED" ? null : ageDays(c.received_date)) : c.complaint_number));
  const counts = data.reduce((m: Record<string, number>, c: any) => ({ ...m, [c.status]: (m[c.status] ?? 0) + 1 }), {});
  const filtered = !!(q.trim() || at || customer || product || part || (status && status !== "OPEN_ALL"));

  return (
    <Card>
      <CardContent className="space-y-3 pt-6">
        <div className="flex flex-wrap items-center gap-2">
          <Input className="w-full sm:w-64" placeholder="Search no., serial, product, part, customer…" value={q} onChange={(e) => setQ(e.target.value)} />
          <select className={sel} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
            <option value="OPEN_ALL">All open</option>
            {Object.entries(COMPLAINT_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label} ({counts[k] ?? 0})</option>)}
            <option value="">Everything</option>
          </select>
          <select className={sel} value={at} onChange={(e) => setAt(e.target.value)} aria-label="Received at">
            <option value="">GE and GA</option>
            {RECEIVED_AT.map((p) => <option key={p.value} value={p.value}>Received at {p.label}</option>)}
          </select>
          <select className={cn(sel, "max-w-[14rem]")} value={customer} onChange={(e) => setCustomer(e.target.value)} aria-label="Customer">
            <option value="">All customers</option>
            {customers.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select className={cn(sel, "max-w-[14rem]")} value={product} onChange={(e) => setProduct(e.target.value)} aria-label="Product">
            <option value="">All products</option>
            {products.map((p: any) => <option key={p.id} value={p.id}>{p.part_code} · {p.name}</option>)}
          </select>
          <select className={cn(sel, "max-w-[14rem]")} value={part} onChange={(e) => setPart(e.target.value)} aria-label="Part">
            <option value="">All parts</option>
            {parts.map((p: any) => <option key={p.id} value={p.id}>{p.part_code} · {p.name}</option>)}
          </select>
          {filtered && <Button variant="ghost" size="sm" onClick={() => { setQ(""); setAt(""); setCustomer(""); setProduct(""); setPart(""); setStatus(receiptId ? "" : "OPEN_ALL"); }}>Clear</Button>}
          <span className="ml-auto text-sm text-muted-foreground tabular-nums">{rows.length} complaint{rows.length === 1 ? "" : "s"}</span>
          <Button variant="outline" size="sm" disabled={!rows.length} onClick={() => downloadComplaintSheet(rows)}><Download className="h-4 w-4" /> Download sheet</Button>
        </div>
        <CloseNote show={close} q={q} />
        <div className="overflow-x-auto rounded-md border">
          {/* Fixed column shares: the table fits the page, so Status is never pushed off the right edge. */}
          <Table className="min-w-[60rem] table-fixed">
            <colgroup>
              <col className="w-[16%]" /><col className="w-[13%]" /><col className="w-[11%]" /><col className="w-[15%]" />
              <col /><col className="w-[12%]" /><col className="w-[4.5rem]" />
            </colgroup>
            <TableHeader>
              <TableRow>
                <SortHead name="number" down sort={sort} onSort={setSort}>Complaint</SortHead>
                <SortHead name="customer" sort={sort} onSort={setSort}>Customer</SortHead>
                <SortHead name="product" sort={sort} onSort={setSort}>Product</SortHead>
                <SortHead name="serial" sort={sort} onSort={setSort}>Serial</SortHead>
                <TableHead>Complaint / analysis</TableHead>
                <SortHead name="status" sort={sort} onSort={setSort}>Status</SortHead>
                <SortHead name="days" down sort={sort} onSort={setSort} className="text-right">Days</SortHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? <TableSkeleton columns={7} rows={4} />
                : !rows.length ? <TableEmpty columns={7} message="No complaints here" hint={filtered ? "Clear the filters to see more." : "Receive one on the Receive tab."} />
                : rows.map((c: any) => {
                  const st = COMPLAINT_STATUS[c.status] ?? { label: c.status, tone: "outline" as const };
                  const atIqc = (c.parts ?? []).filter((p: any) => p.status !== "CLOSED").length;
                  const iqc = iqcSummary(c);
                  return (
                    <TableRow key={c.id} data-row={c.id} className="cursor-pointer align-top" onClick={() => setOpenId(c.id)}>
                      <TableCell>
                        <div className="whitespace-nowrap font-mono text-sm">{c.complaint_number}</div>
                        <div className="text-xs text-muted-foreground">{[c.receipt?.receipt_number, fmtDate(c.received_date), c.receipt?.received_at].filter(Boolean).map((x, i, a) => <Fragment key={i}><span className="whitespace-nowrap">{x}{i < a.length - 1 && ","}</span>{" "}</Fragment>)}</div>
                      </TableCell>
                      <TableCell className="text-sm">{c.customer?.name}</TableCell>
                      <TableCell className="text-sm">
                        <PartCode code={c.product?.part_code} />
                        {c.faulty && <div className="whitespace-nowrap text-xs text-muted-foreground">part {c.faulty.part_code}</div>}
                      </TableCell>
                      <TableCell className={cn("break-all font-mono text-sm", !c.serial_number && "text-muted-foreground")}>{c.serial_number ?? "—"}</TableCell>
                      <TableCell className="text-sm">
                        <div className="line-clamp-2">{c.complaint_details}</div>
                        {c.cause && <div className="line-clamp-2 text-xs text-muted-foreground">OQC: {causeLabel(c.cause)}{c.analysis ? ` · ${c.analysis}` : ""}</div>}
                        {iqc && <div className="line-clamp-2 text-xs text-muted-foreground">IQC: {iqc}</div>}
                        {c.repaired && <div className="line-clamp-2 text-xs text-muted-foreground">Parts used: {partsUsedText(c) || (c.no_parts_used ? "none" : "not entered")}</div>}
                      </TableCell>
                      <TableCell>
                        <Badge variant={st.tone} className="whitespace-normal">{st.label}</Badge>
                        {atIqc > 0 && c.status !== "PARTS_SENT" && <div className="text-xs text-muted-foreground">{atIqc} part(s) at IQC</div>}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{c.status === "CLOSED" ? "" : ageDays(c.received_date)}</TableCell>
                    </TableRow>
                  );
                })}
            </TableBody>
          </Table>
        </div>
      </CardContent>
      {openId && <ComplaintDialog id={openId} ids={rows.map((c: any) => c.id)} onGo={setOpenId} onClose={() => { showRow(openId); setOpenId(null); }} />}
    </Card>
  );
}

const verdictLabel = (v?: string | null) => VERDICTS.find((x) => x.value === v)?.label ?? "";

/** IQC's findings on a complaint's parts, in one line: verdict and root cause per part. */
function iqcSummary(c: any) {
  return (c.parts ?? []).filter((p: any) => p.verdict || p.root_cause)
    .map((p: any) => [p.part?.part_code, verdictLabel(p.verdict), p.root_cause].filter(Boolean).join(" · ")).join("; ");
}

/**
 * The complaint sheet: one row per complaint as filtered on screen, with what was received,
 * OQC's analysis, every part sent to IQC with IQC's findings, and the resolution.
 */
function downloadComplaintSheet(rows: any[]) {
  const parts = (c: any, f: (p: any) => any) => (c.parts ?? []).map((p: any) => `${p.part?.part_code ?? ""}: ${f(p) ?? "—"}`).join(" | ");
  const header = ["Complaint no.", "Status", "Received at", "Received on", "Receipt no.", "Customer", "Customer ref. (bill / DC)", "Product code", "Product", "Serial number",
    "Purchase date", "Customer's complaint", "Faulty part received", "OQC cause", "OQC findings", "OQC analysed on",
    "Parts sent to IQC", "Problem (OQC)", "IQC verdict", "Vendor", "Root cause", "Analysis / tests done", "RCA", "CAPA",
    "Repaired", "Parts used in the repair", "Resolution to the customer", "Closed on", "Days open"];
  const out = rows.map((c: any) => [
    c.complaint_number, COMPLAINT_STATUS[c.status]?.label ?? c.status, c.receipt?.received_at ?? "", fmtDate(c.received_date), c.receipt?.receipt_number, c.customer?.name,
    c.receipt?.customer_reference, c.product?.part_code, c.product?.name, c.serial_number, fmtDate(c.purchase_date), c.complaint_details,
    c.faulty ? `${c.faulty.part_code} ${c.faulty.name}` : "", causeLabel(c.cause), c.analysis, fmtDate(c.analysed_at),
    (c.parts ?? []).map((p: any) => `${p.part?.part_code ?? ""} ${p.part?.name ?? ""} × ${p.quantity ?? 1}`).join(" | "),
    parts(c, (p) => p.problem), parts(c, (p) => verdictLabel(p.verdict)), parts(c, (p) => p.vendor?.name),
    parts(c, (p) => p.root_cause), parts(c, (p) => p.analysis),
    parts(c, (p) => (p.rca_path ? "Attached" : "None")), parts(c, (p) => (p.capa_path ? "Attached" : "None")),
    c.repaired === true ? "Yes" : c.repaired === false ? "No" : "", partsUsedText(c) || (c.no_parts_used ? "None" : ""), c.resolution, fmtDate(c.resolved_at), c.status === "CLOSED" ? "" : ageDays(c.received_date),
  ]);
  const bytes = writeWorkbook([{ name: "Complaints", header, rows: out,
    widths: [17, 14, 10, 12, 17, 26, 18, 13, 30, 30, 12, 34, 30, 22, 40, 14, 34, 30, 16, 22, 34, 40, 10, 10, 10, 44, 36, 12, 9] }]);
  downloadBytes(bytes, `Customer complaints ${ddmmyyyy()}.xlsx`);
}

/** The receipts: what came in together, and how far its complaints are. */
export function ComplaintReceiptsList() {
  const { data = [], isLoading } = useComplaintReceipts();
  const [q, setQ] = useState(""), [sort, setSort] = useState("");
  const { rows: found, close } = find(data as any[], q, (r) => textOf(r.receipt_number, r.customer?.name, r.customer_reference, r.received_at, ...(r.items ?? []).map((i: any) => i.part?.part_code)));
  const rows = sortRows(found, sort, (r, key) => (key === "customer" ? r.customer?.name : key === "date" ? r.receipt_date : r.receipt_number));
  const codes = (r: any) => (r.items ?? []).map((i: any) => `${i.part?.part_code} × ${i.quantity}`).join(", "), closed = (r: any) => (r.complaints ?? []).filter((c: any) => c.status === "CLOSED").length;
  const [openReceipt, setOpenReceipt] = useState<string | null>(null);
  const canEdit = useCanHandleComplaints();
  const { canApprove } = usePermissions();
  const [editing, setEditing] = useState<any>(null);
  const [deleting, setDeleting] = useState<any>(null);
  return (
    <Card>
      <CardContent className="space-y-3 pt-6">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="mr-auto w-full text-sm font-semibold sm:w-auto">Recent receipts</h3>
          <Input aria-label="Search receipts" className="min-w-0 flex-1 sm:w-64 sm:flex-none" placeholder="Receipt, customer, bill or product" value={q} onChange={(e) => setQ(e.target.value)} />
          {rows.length > 0 && <ExcelButton name="Complaint receipts" header={["Receipt", "Received at", "Kind", "Customer ref.", "Customer", "Received on", "Products", "Complaints", "Closed"]}
            rows={() => rows.map((r) => [r.receipt_number, r.received_at, receiptTypeLabel(r.receipt_type), r.customer_reference, r.customer?.name, fmtDate(r.receipt_date), codes(r), r.complaints?.length ?? 0, closed(r)])} />}
        </div>
        <CloseNote show={close} q={q} />
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <SortHead name="number" down sort={sort} onSort={setSort}>Receipt</SortHead>
                <SortHead name="customer" sort={sort} onSort={setSort}>Customer</SortHead>
                <SortHead name="date" down sort={sort} onSort={setSort}>Received</SortHead>
                <TableHead>Products</TableHead>
                <TableHead className="text-right">Complaints</TableHead>
                <TableHead className="text-right">Closed</TableHead>
                {(canEdit || canApprove) && <TableHead className="w-20" />}
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? <TableSkeleton columns={6} rows={3} />
                : !rows.length ? <TableEmpty columns={6} message={data.length ? "No receipt matches" : "No receipts yet"} />
                : rows.map((r) => {
                  const n = r.complaints?.length ?? 0;
                  return (
                    <TableRow key={r.id} className={cn("cursor-pointer", openReceipt === r.id && "bg-muted/60")}
                              onClick={() => setOpenReceipt(openReceipt === r.id ? null : r.id)}>
                      <TableCell className="whitespace-nowrap">
                        <div className="font-mono text-sm">{r.receipt_number}</div>
                        <div className="text-xs text-muted-foreground">{r.received_at ? `${r.received_at} · ` : ""}{receiptTypeLabel(r.receipt_type)}{r.customer_reference ? ` · ${r.customer_reference}` : ""}</div>
                      </TableCell>
                      <TableCell className="text-sm">{r.customer?.name}</TableCell>
                      <TableCell className="whitespace-nowrap text-sm">{fmtDate(r.receipt_date)}</TableCell>
                      <TableCell className="max-w-[20rem] truncate font-mono text-sm">{codes(r)}</TableCell>
                      <TableCell className="text-right tabular-nums">{n}</TableCell>
                      <TableCell className="text-right tabular-nums">{closed(r)}/{n}</TableCell>
                      {(canEdit || canApprove) && (
                        <TableCell className="whitespace-nowrap text-right" onClick={(e) => e.stopPropagation()}>
                          {canEdit && <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={`Edit ${r.receipt_number}`} onClick={() => setEditing(r)}><Pencil className="h-4 w-4" /></Button>}
                          {canApprove && <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive" aria-label={`Delete ${r.receipt_number}`} onClick={() => setDeleting(r)}><Trash2 className="h-4 w-4" /></Button>}
                        </TableCell>
                      )}
                    </TableRow>
                  );
                })}
            </TableBody>
          </Table>
        </div>
        {openReceipt && rows.some((r) => r.id === openReceipt) && <ComplaintsList receiptId={openReceipt} />}
      </CardContent>
      {editing && <ReceiptEditDialog receipt={editing} onClose={() => setEditing(null)} />}
      {deleting && <ReceiptDeleteDialog receipt={deleting} onClose={() => { if (openReceipt === deleting.id) setOpenReceipt(null); setDeleting(null); }} />}
    </Card>
  );
}

const field = "h-9 w-full rounded-md border border-input bg-card px-2 text-sm";

/** Correct a receipt: customer, bill / DC reference, dates, notes. Its complaints follow. */
function ReceiptEditDialog({ receipt, onClose }: { receipt: any; onClose: () => void }) {
  const { data: customers = [] } = useCustomers();
  const m = useComplaintMutations();
  const [f, setF] = useState({
    customer_id: receipt.customer_id ?? "", customer_reference: receipt.customer_reference ?? "",
    receipt_date: receipt.receipt_date ?? "", purchase_date: receipt.purchase_date ?? "", notes: receipt.notes ?? "", received_at: receipt.received_at ?? "",
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit {receipt.receipt_number}</DialogTitle>
          <DialogDescription>{receiptTypeLabel(receipt.receipt_type)} · products and quantities can't be changed here; delete the receipt and receive it again for that.</DialogDescription>
        </DialogHeader>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); m.updateReceipt.mutate({ id: receipt.id, ...f }, { onSuccess: onClose }); }}>
          <div><Label htmlFor="r-cust">Customer</Label>
            <select id="r-cust" className={field} required value={f.customer_id} onChange={(e) => setF({ ...f, customer_id: e.target.value })}>
              <option value="">Choose customer…</option>
              {(customers as any[]).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select></div>
          <div><Label htmlFor="r-at">Received at</Label>
            <select id="r-at" className={field} value={f.received_at} onChange={(e) => setF({ ...f, received_at: e.target.value })}>
              {!receipt.received_at && <option value="">Not recorded</option>}
              {RECEIVED_AT.map((p) => <option key={p.value} value={p.value}>{p.label}, {p.hint}</option>)}
            </select></div>
          <div><Label htmlFor="r-ref">Bill / DC / reference</Label><Input id="r-ref" value={f.customer_reference} onChange={(e) => setF({ ...f, customer_reference: e.target.value })} /></div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div><Label htmlFor="r-date">Received on</Label><Input id="r-date" type="date" required value={f.receipt_date} onChange={(e) => setF({ ...f, receipt_date: e.target.value })} /></div>
            <div><Label htmlFor="r-pdate">Purchase date</Label><Input id="r-pdate" type="date" value={f.purchase_date} onChange={(e) => setF({ ...f, purchase_date: e.target.value })} /></div>
          </div>
          <div><Label htmlFor="r-notes">Notes</Label><Textarea id="r-notes" rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={!f.customer_id || !f.receipt_date || m.updateReceipt.isPending}>{m.updateReceipt.isPending ? "Saving…" : "Save"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Admin / Management: delete a receipt and every complaint made from it, with a reason. */
function ReceiptDeleteDialog({ receipt, onClose }: { receipt: any; onClose: () => void }) {
  const m = useComplaintMutations();
  const [reason, setReason] = useState("");
  const n = receipt.complaints?.length ?? 0;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Delete {receipt.receipt_number}?</DialogTitle>
          <DialogDescription>
            The receipt and its {n} complaint{n === 1 ? "" : "s"} (with any parts sent to IQC) are removed for good. The audit log keeps a copy with your name and reason.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1">
          <Label htmlFor="r-reason">Reason</Label>
          <Textarea id="r-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Entered twice, wrong customer, test entry…" />
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button variant="destructive" disabled={!reason.trim() || m.deleteReceipt.isPending}
                  onClick={() => m.deleteReceipt.mutate({ id: receipt.id, reason: reason.trim() }, { onSuccess: onClose })}>
            {m.deleteReceipt.isPending ? "Deleting…" : "Delete receipt"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

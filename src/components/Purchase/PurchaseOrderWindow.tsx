import { NEXT, offerNext } from "@/lib/next";
import { usePriceRises } from "@/hooks/usePrices";
import { PriceRise } from "./PriceRise";
import { VendorMessage } from "./VendorMessage";
import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { BellRing, Check, Download, MessageCircle, Eye, Loader2, PackagePlus, Pencil, X, FileSpreadsheet } from "lucide-react";
import { toast } from "sonner";
import { RecordNav } from "@/components/shell/RecordNav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Loading } from "@/components/ui/meter";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Field, Option, PartText, Pick, SearchPick } from "@/components/Plans/fields";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { dmy, num, partsBy, planName, today, usePlans, useSetPoLine, useVendorList } from "@/hooks/usePlans";
import { usePoReceived } from "@/hooks/useReceive";
import { pendingOf, useApprovePos, usePurchaseOrder, useRejectPo, useSavePo } from "@/hooks/usePurchaseOrder";
import { useSafeClose } from "@/hooks/useSafeClose";
import { downloadPurchaseOrder, purchaseOrderExcel, viewPurchaseOrder } from "@/lib/purchaseOrderPdf";
import { NoticeBar, PoWireLines } from "@/components/Wires/WireText";
import { PoTwins } from "@/components/Purchase/CreatePo";
import { usePoTwins } from "@/hooks/useTwins";
import { useAddPoWires, usePoWires, useWireWarnings } from "@/hooks/useWires";
import { cn } from "@/lib/utils";

const APPROVED = ["APPROVED", "PARTIALLY_RECEIVED"];
const money = (n: number, currency = "INR") => new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 2, minimumFractionDigits: 0 }).format(n || 0);
/** "INR" always works; a currency typed wrong must not break the window. */
const cash = (n: number, currency?: string | null) => { try { return money(n, currency || "INR"); } catch { return `${currency} ${num(n)}`; } };
const When = ({ d }: { d: string }) => (d ? <span className={cn("whitespace-nowrap", d < today() && "font-medium text-destructive")}>{dmy(d)}</span> : <>—</>);

interface Props {
  id: string; ids: string[]; onGo: (id: string) => void; onClose: () => void;
  /** Opened from the approvals: after a decision the next one opens. */
  queue?: boolean;
}

/**
 * Everything about one purchase order: approve or reject it, change it, its PDF, what is still
 * pending. Approvals and the list of purchase orders open the same window.
 */
export function PurchaseOrderWindow({ id, ids, onGo, onClose, queue }: Props) {
  const [typed, setTyped] = useState(false);
  const close = useSafeClose(typed, onClose), go = (next: string) => { setTyped(false); onGo(next); };
  return (
    <Dialog open onOpenChange={(o) => !o && close()}>
      <DialogContent nav={<RecordNav ids={ids} current={id} onGo={go} noun="PO" unsaved={typed} />} className="max-h-[92vh] min-h-[min(28rem,80vh)] max-w-5xl">
        <View key={id} id={id} queue={queue} next={ids[ids.indexOf(id) + 1]} onGo={go} onClose={onClose} onTyped={setTyped} />
      </DialogContent>
    </Dialog>
  );
}

function View({ id, queue, next, onGo, onClose, onTyped }: { id: string; queue?: boolean; next?: string; onGo: (id: string) => void; onClose: () => void; onTyped: (typed: boolean) => void }) {
  const nav = useNavigate(), atGrn = useLocation().pathname === "/grn", { canAccessModule } = useAuth() as any, { canApprove } = usePermissions(), canBuy = canAccessModule("purchase");
  const { data: po, isLoading, error } = usePurchaseOrder(id), { data: plans = [] } = usePlans(), { data: vendors = [] } = useVendorList();
  const approve = useApprovePos(), reject = useRejectPo(), save = useSavePo(), setLine = useSetPoLine();
  const [form, setForm] = useState<{ vendor_id: string; date: string; notes: string; lines: Record<string, { quantity: string; unit_price: string }> } | null>(null);
  const [reason, setReason] = useState<string | null>(null), [sure, setSure] = useState(""), [tell, setTell] = useState<{ title: string; text: string; withPdf?: boolean } | null>(null), [busy, setBusy] = useState("");

  const { data: got } = usePoReceived([id]), nearly = got?.get(id)?.nearly ?? [];
  const { data: wires = [] } = usePoWires(id), { data: warnings = [] } = useWireWarnings((po?.purchase_order_items ?? []).map((i: any) => i.part_id)), addWires = useAddPoWires();
  const [twins] = usePoTwins([{ vendor: po?.status === "PENDING_APPROVAL" ? po.vendor_id : "", plan: (po?.purchase_order_items as any[])?.[0]?.production_plan_id ?? null, items: ((po?.purchase_order_items ?? []) as any[]).map((i) => ({ part_id: i.part_id, quantity: Number(i.quantity) })), except: id }]);
  // a price above the last one: while it waits for approval, and while it is being changed
  const { data: rises = [] } = usePriceRises(po && (form || po.status === "PENDING_APPROVAL") ? ((po.purchase_order_items ?? []) as any[]).map((i) => ({ part_id: i.part_id, price: form ? +form.lines[i.id]?.unit_price || 0 : Number(i.unit_price ?? 0), currency: po.currency })) : [], id);

  if (!po) return <><DialogHeader><DialogTitle className="sr-only">Purchase order</DialogTitle></DialogHeader>{isLoading ? <Loading className="justify-center py-24" /> : <p className="py-16 text-center text-sm">{(error as any)?.message ?? "This purchase order is not here any more."}</p>}</>;

  const items: any[] = [...(po.purchase_order_items ?? [])].sort((a: any, b: any) => String(a.parts?.part_code).localeCompare(String(b.parts?.part_code), "en", { numeric: true }));
  /** Still expected on a line; nothing comes any more on a cancelled PO. */
  const left = (i: any) => (po.status === "CANCELLED" ? 0 : pendingOf(i));
  const waiting = po.status === "PENDING_APPROVAL", running = APPROVED.includes(po.status), planOf = (i: any) => plans.find((p) => p.id === i.production_plan_id);
  const needed = (i: any): string => po.promised_delivery_date ?? (planOf(i) ? partsBy(planOf(i)!) : ""), open = items.filter((i) => running && left(i) > 0), late = (i: any) => running && left(i) > 0 && !!needed(i) && needed(i) < today();
  const planNames = [...new Set(items.map((i) => planOf(i)).filter(Boolean).map((p) => planName(p)))];
  const canEdit = canBuy && po.status !== "CANCELLED", unsaved = running && wires.some((w) => !w.saved_at);
  const planOptions: Option[] = [["", "Not for a plan"], ...plans.filter((p) => p.status === "OPEN").map((p): Option => [p.id, planName(p)])];

  // ── changing it ──
  const edit = () => setForm({ vendor_id: po.vendor_id, date: po.promised_delivery_date ?? "", notes: po.notes ?? "", lines: Object.fromEntries(items.map((i) => [i.id, { quantity: String(Number(i.quantity)), unit_price: String(Number(i.unit_price ?? 0)) }])) });
  const change = (v: Partial<NonNullable<typeof form>>) => { onTyped(true); setForm({ ...form!, ...v }); };
  const line = (i: any, v: Partial<{ quantity: string; unit_price: string }>) => change({ lines: { ...form!.lines, [i.id]: { ...form!.lines[i.id], ...v } } });
  const other = (i: any) => !!form?.lines[i.id] && (+form.lines[i.id].quantity !== Number(i.quantity) || +form.lines[i.id].unit_price !== Number(i.unit_price ?? 0));
  const bad = !form?.vendor_id || items.some((i) => form.lines[i.id] && (!(+form.lines[i.id].quantity > 0) || (+form.lines[i.id].quantity !== Number(i.quantity) && +form.lines[i.id].quantity < Number(i.received_quantity || 0)) || form.lines[i.id].unit_price === "" || !(+form.lines[i.id].unit_price >= 0)));
  // The database sends an approved PO back to Approvals for everything but the note.
  const again = !!form && !waiting && (form.vendor_id !== po.vendor_id || form.date !== (po.promised_delivery_date ?? "") || items.some(other));
  const store = () => save.mutate({
    id, vendor_id: form!.vendor_id, delivery: form!.date || null, notes: form!.notes,
    lines: items.filter(other).map((i) => ({ id: i.id, quantity: +form!.lines[i.id].quantity, unit_price: +form!.lines[i.id].unit_price })),
  }, { onSuccess: (now) => { onTyped(false); setForm(null); toast.success(!waiting && now === "PENDING_APPROVAL" ? `${po.po_number} changed. It waits for approval again.` : `${po.po_number} changed`); } });

  // ── deciding ──
  const after = () => { if (queue) { if (next) onGo(next); else onClose(); } };
  const yes = (andNext: boolean) => approve.mutate([id], { onSuccess: () => { if (!(andNext && next)) offerNext(NEXT.poApproved(id, po.po_number)); else toast.success(`${po.po_number} approved`); if (andNext && next) onGo(next); else if (queue) onClose(); } });
  const no = () => reject.mutate({ id, reason: reason!.trim() }, { onSuccess: () => { toast.success(`${po.po_number} rejected`); onTyped(false); setReason(null); after(); } });

  const pdf = async (kind: "view" | "save" | "excel") => { setBusy(kind); try { await (kind === "view" ? viewPurchaseOrder(id) : kind === "excel" ? purchaseOrderExcel(id) : downloadPurchaseOrder(id)); } catch (e: any) { toast.error(`The file could not be made: ${e?.message ?? e}`); } setBusy(""); };
  const names = (list: any[], q: (i: any) => number) => list.map((i) => `- ${i.parts?.part_code} ${i.parts?.name ?? ""}: ${num(q(i))} ${(i.parts?.uom ?? "pcs").toLowerCase()}`).join("\n");
  const sendPo = () => setTell({ title: "Send the PO to the vendor", withPdf: true, text: `Hello ${po.vendors?.name},\nPlease find our purchase order ${po.po_number} of ${dmy(po.po_date)}:\n${names(items, (i) => Number(i.quantity))}${po.promised_delivery_date ? `\nDelivery by ${dmy(po.promised_delivery_date)}.` : ""}\nPlease confirm the order and the dispatch date.\nGrammy Acoustics` });
  const remind = () => {
    const msg = `Hello ${po.vendors?.name},\nThese parts are pending on ${po.po_number}:\n${open.map((i) => { const d = needed(i); return `- ${i.parts?.part_code} ${i.parts?.name ?? ""}: ${num(left(i))} of ${num(i.quantity)}${d ? (d < today() ? ", needed urgently" : `, needed by ${dmy(d)}`) : ""}`; }).join("\n")}\nPlease confirm the dispatch date.\nGrammy Acoustics`;
    setTell({ title: "Remind the vendor", text: msg });
  };
  const closeShort = (i: any) => { if (sure !== i.id) { setSure(i.id); return; } setLine.mutate({ id: i.id, close: true }, { onSuccess: () => toast.success("Closed. The pending quantity is back in the shortage list.") }); setSure(""); };

  const status = waiting ? <Badge variant="warning">To approve</Badge> : po.status === "CANCELLED" ? <Badge variant="outline">Cancelled</Badge> : items.some(late) ? <Badge variant="destructive">Late</Badge> : open.length ? <Badge>Open</Badge> : <Badge variant="secondary">Closed</Badge>;
  const lineStatus = (i: any) => (po.status === "CANCELLED" ? null : i.closed_at ? <Badge variant="secondary">Closed short</Badge> : !left(i) ? <Badge variant="outline">Received</Badge> : late(i) ? <Badge variant="destructive">Late</Badge> : <Badge variant="secondary">{i.received_quantity > 0 ? "Part received" : "Open"}</Badge>);
  /** How far a line is received, as the database says it. */
  const far = (i: any) => Number(i.received_quantity) > 0 && i.received_percent !== undefined && (left(i) > 0 || i.closed_at || Number(i.over_quantity) > 0) && <span data-far className={cn("mt-1 block text-xs", Number(i.over_quantity) ? "text-warning" : "text-muted-foreground")}>{Number(i.over_quantity) ? <>{num(i.over_quantity)} more than ordered <span className="whitespace-nowrap">({num(i.over_percent)} %)</span></> : `${num(i.received_percent)} % received`}</span>;
  const lineState = (i: any) => <>{lineStatus(i)}{far(i)}{canBuy && running && left(i) > 0 && <button type="button" title="The rest will not come. It goes back to the shortage list." disabled={setLine.isPending} onClick={() => closeShort(i)} className={cn("mt-1 block rounded-sm text-xs underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-sm:ml-2 max-sm:mt-0 max-sm:inline-block", sure === i.id ? "font-medium text-destructive" : "text-muted-foreground")}>{sure === i.id ? "Click again" : nearly.includes(i.id) ? "Nothing more comes: close" : "Close short"}</button>}</>;
  const fact = (label: string, value: React.ReactNode) => <div className="min-w-0 bg-card px-4 py-3"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="break-words font-medium">{value}</dd></div>;
  const total = form ? items.reduce((n, i) => n + (+form.lines[i.id]?.quantity || 0) * (+form.lines[i.id]?.unit_price || 0), 0) : Number(po.total_amount ?? 0);
  // Following the material is not part of approving or changing, so those two views stay short.
  const follow = !waiting && !form, wide = "hidden lg:table-cell", small = "hidden sm:table-cell";
  const riseOf = (i: any) => { const p = form ? +form.lines[i.id]?.unit_price : Number(i.unit_price ?? 0); return rises.find((r) => r.part_id === i.part_id && Number(r.price) === p); };
  const priced = !follow || items.some((i) => Number(i.unit_price) > 0);

  return (
    <>
      <DialogHeader>
        <div className="flex flex-wrap items-center gap-3"><DialogTitle className="font-mono text-xl">{po.po_number}</DialogTitle>{status}{po.is_import && <Badge variant="outline">Import{po.origin_country ? `, ${po.origin_country}` : ""}</Badge>}</div>
        <DialogDescription>{po.vendors?.name}, {dmy(po.po_date)}</DialogDescription>
      </DialogHeader>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={!!busy} onClick={() => pdf("view")}>{busy === "view" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Eye className="h-4 w-4" />} View PDF</Button>
        <Button size="sm" variant="outline" disabled={!!busy} onClick={() => pdf("save")}>{busy === "save" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Download PDF</Button>
        <Button size="sm" variant="outline" disabled={!!busy} onClick={() => pdf("excel")}>{busy === "excel" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" />} Excel</Button>
        {open.length > 0 && <>{canBuy && <><Button size="sm" variant="outline" onClick={sendPo}><MessageCircle className="h-4 w-4" /> Send to vendor</Button><Button size="sm" variant={items.some(late) ? "default" : "outline"} onClick={remind}><BellRing className="h-4 w-4" /> Remind vendor</Button></>}{canAccessModule("store") && !atGrn && <Button size="sm" variant="outline" onClick={() => nav(`/grn?tab=create&po=${id}`)}><PackagePlus className="h-4 w-4" /> Receive material</Button>}</>}
        {canEdit && !form && <Button size="sm" variant="outline" onClick={edit}><Pencil className="h-4 w-4" /> Change</Button>}
      </div>

      {form ? (
        <div className="grid gap-3 rounded-lg border bg-surface-2 p-4 sm:grid-cols-3">
          <SearchPick label="Vendor" value={form.vendor_id} onChange={(vendor_id) => change({ vendor_id })} options={vendors.map((v): Option => [v.id, v.name])} />
          <Field label="Delivery by" type="date" value={form.date} onChange={(e) => change({ date: e.target.value })} />
          <Field label="Note on the PO" value={form.notes} onChange={(e) => change({ notes: e.target.value })} />
          {!waiting && <p className={cn("text-sm sm:col-span-3", again ? "text-warning" : "text-muted-foreground")}>{again ? "This has to be approved again before more material can come in." : "A new vendor, date, quantity or price has to be approved again. A note does not."}</p>}
        </div>
      ) : (
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border text-sm lg:grid-cols-4">
          {fact("Value", total ? cash(total, po.currency) : "No prices yet")}
          {fact("Delivery by", po.promised_delivery_date ? dmy(po.promised_delivery_date) : "Not set")}
          {fact("For", planNames.join(", ") || "Not for a plan")}
          {fact("Lines", `${open.length ? `${open.length} of ${items.length} pending` : num(items.length)}${running && got?.get(id)?.percent ? `, ${got.get(id)!.percent} % received` : ""}`)}
        </dl>
      )}
      {!form && po.notes && <p className="text-sm text-muted-foreground">{po.notes}</p>}
      {po.status === "CANCELLED" && po.decision?.rejection_reason && <p className="rounded-lg bg-destructive-wash px-4 py-3 text-sm">Rejected on {dmy(po.decision.reviewed_at)}: {po.decision.rejection_reason}</p>}

      <div className="overflow-x-auto rounded-lg border">
        <Table className="[&_td]:px-2.5 [&_th]:px-2.5 sm:[&_td]:px-3 sm:[&_th]:px-3">
          <TableHeader><TableRow>
            <TableHead>Part</TableHead>{follow && <TableHead className={wide}>Plan</TableHead>}<TableHead className="text-right">Ordered</TableHead>
            {!waiting && <TableHead className={cn("text-right", follow ? wide : small)}>Received</TableHead>}{follow && <><TableHead className="text-right">Pending</TableHead><TableHead className={wide}>Needed on</TableHead></>}
            {priced && <><TableHead className={cn("text-right", follow ? wide : !form && small)}>Price</TableHead><TableHead className={cn("text-right", follow ? wide : form && small)}>Total</TableHead></>}{follow && <TableHead className={small}>Status</TableHead>}
          </TableRow></TableHeader>
          <TableBody>
            {items.map((i) => { const f = form?.lines[i.id], code = i.parts?.part_code, unit = (i.parts?.uom ?? "").toLowerCase(); return (
              <TableRow key={i.id}>
                <TableCell className="min-w-[9rem] text-sm lg:min-w-[11rem]"><PartText code={code} name={i.parts?.name} />{!follow && <PriceRise rise={riseOf(i)} />}{follow && needed(i) && left(i) > 0 && <span className="block text-xs text-muted-foreground lg:hidden">Needed on <When d={needed(i)} /></span>}{follow && <span className="mt-1.5 block sm:hidden">{lineState(i)}</span>}</TableCell>
                {follow && <TableCell className={cn("w-[14rem]", wide)}>{canBuy ? <Pick small label={`Plan for ${code}`} value={planOf(i)?.status === "OPEN" ? i.production_plan_id : ""} onChange={(v) => setLine.mutate({ id: i.id, plan_id: v || null }, { onSuccess: () => toast.success("Saved") })} options={planOptions} /> : <span className="text-sm">{planOf(i) ? planName(planOf(i)) : "Not for a plan"}</span>}</TableCell>}
                <TableCell className="whitespace-nowrap text-right">{f ? <Input type="number" min={Math.min(Number(i.quantity), Number(i.received_quantity || 0))} step="any" aria-label={`Quantity of ${code}`} className="ml-auto h-9 w-20 px-2 text-right sm:w-28 sm:px-3" value={f.quantity} onChange={(e) => line(i, { quantity: e.target.value })} /> : <>{num(i.quantity)} <span className="text-xs text-muted-foreground">{unit}</span></>}</TableCell>
                {!waiting && <TableCell className={cn("text-right", follow ? wide : small)}>{Number(i.received_quantity) ? num(i.received_quantity) : "—"}</TableCell>}
                {follow && <><TableCell className="text-right font-medium">{left(i) ? num(left(i)) : "—"}</TableCell><TableCell className={cn("text-sm", wide)}>{left(i) > 0 ? <When d={needed(i)} /> : "—"}</TableCell></>}
                {priced && <><TableCell className={cn("whitespace-nowrap text-right", follow ? wide : !form && small)}>{f ? <Input type="number" min={0} step="any" aria-label={`Price of ${code}`} className="ml-auto h-9 w-20 px-2 text-right sm:w-28 sm:px-3" value={f.unit_price} onChange={(e) => line(i, { unit_price: e.target.value })} /> : Number(i.unit_price) ? cash(Number(i.unit_price), po.currency) : "—"}</TableCell>
                <TableCell className={cn("whitespace-nowrap text-right", follow ? wide : form && small)}>{f ? cash((+f.quantity || 0) * (+f.unit_price || 0), po.currency) : Number(i.line_total) ? cash(Number(i.line_total), po.currency) : "—"}</TableCell></>}
                {follow && <TableCell className={cn("w-36", small)}>{lineState(i)}</TableCell>}
              </TableRow>); })}
          </TableBody>
        </Table>
      </div>

      {!form && po.status !== "CANCELLED" && <>
        {(waiting || unsaved) && <NoticeBar parts={items.map((i) => i.part_id)} />}
        {waiting && twins.length > 0 && <div className="overflow-hidden rounded-md [&>*]:border-0"><PoTwins twins={twins} /></div>}
        {waiting && warnings.length > 0 && <ul data-wire-warnings className="space-y-1 rounded-md bg-warning-wash px-4 py-3 text-sm">{warnings.map((w) => <li key={w.message}>{w.message}.</li>)}</ul>}
        {unsaved && canEdit && <div className="flex flex-wrap items-center gap-3 rounded-md border px-4 py-3 text-sm"><span className="min-w-0 flex-1">This PO was approved before its wire set had contents. Add them once, so the vendor sees every wire. Price, quantity and approval stay.</span><Button size="sm" variant="outline" disabled={addWires.isPending} onClick={() => addWires.mutate(id, { onSuccess: () => { toast.success("The wire details are on this PO now"); } })}>Add the wire details</Button></div>}
        <PoWireLines lines={waiting ? wires : wires.filter((w) => w.saved_at)} />
      </>}

      {(form || (waiting && canApprove)) && (
        <DialogFooter sticky>
          {form ? (
            <>
              <span className="mr-auto text-sm">New total <b>{cash(total, po.currency)}</b></span>
              <Button variant="ghost" onClick={() => { setForm(null); onTyped(false); }}>Cancel</Button>
              <Button disabled={bad || save.isPending} onClick={store}>{save.isPending ? "Saving…" : "Save"}</Button>
            </>
          ) : reason !== null ? (
            <form className="flex w-full flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (reason.trim() && !reject.isPending) no(); }}>
              <Input autoFocus aria-label="Why it is rejected" placeholder="Why is it rejected? Purchase sees this." className="min-w-[14rem] flex-1" value={reason} onChange={(e) => { onTyped(true); setReason(e.target.value); }} />
              <Button type="button" variant="ghost" onClick={() => { setReason(null); onTyped(false); }}>Back</Button>
              <Button type="submit" variant="destructive" disabled={!reason.trim() || reject.isPending}>{reject.isPending ? "Saving…" : "Reject this PO"}</Button>
            </form>
          ) : (
            <>
              <Button variant="ghost" className="text-destructive hover:bg-destructive-wash hover:text-destructive sm:mr-auto" onClick={() => setReason("")}><X className="h-4 w-4" /> Reject</Button>
              {queue && next && <Button variant="outline" disabled={approve.isPending} onClick={() => yes(false)}>Approve</Button>}
              <Button disabled={approve.isPending} onClick={() => yes(true)}><Check className="h-4 w-4" /> {approve.isPending ? "Approving…" : queue && next ? "Approve and next" : "Approve"}</Button>
            </>
          )}
        </DialogFooter>
      )}

      {tell && <VendorMessage po={id} vendorId={po.vendor_id} vendor={po.vendors?.name ?? "the vendor"} {...tell} onClose={() => setTell(null)} />}
    </>
  );
}

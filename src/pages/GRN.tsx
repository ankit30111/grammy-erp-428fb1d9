import { ExcelButton } from "@/components/ui/list-tools";
import { SortHead } from "@/components/ui/sort-head";
import { sortRows } from "@/lib/sortRows";
import { useOnItsWay } from "@/lib/intake/hand";

import { PartCode } from "@/components/Parts/PartMarks";
import { find, textOf } from "@/lib/find";
import { CloseNote } from "@/components/ui/close-note";
import { DashboardLayout } from "@/components/Layout/DashboardLayout";
import { PageHeader } from "@/components/shell/PageHeader";
import { TabBar } from "@/components/shell/TabBar";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Edit, Search, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { useGRN, useDeleteGRN } from "@/hooks/useGRN";
import GRNForm from "@/components/PPC/GRNForm";
import { SameDelivery } from "@/components/PPC/ReceiveSplit";
import { PurchaseOrderWindow } from "@/components/Purchase/PurchaseOrderWindow";
import { NonPOGRNForm } from "@/components/PPC/NonPOGRNForm";
import { ContainerGRNForm } from "@/components/PPC/ContainerGRNForm";
import { Input } from "@/components/ui/input";
import { GRNEditDialog } from "@/components/Store/GRNEditDialog";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { EmptyState, Loading } from "@/components/ui/meter";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Segmented } from "@/components/ui/segmented";
import { RecordNav } from "@/components/shell/RecordNav";
import { useAsked } from "@/hooks/useAsked";
import { dmy, num } from "@/hooks/usePlans";
import { showRow } from "@/lib/showRow";

const grnTabs = [
  { id: "create", label: "Create GRN" },
  { id: "tracking", label: "GRN Tracking" },
];

const STATUS: Record<string, string> = { IQC_PENDING: "Waiting for IQC", IQC_DONE: "IQC done, to count", STORE_CONFIRMED: "In the store" };
const HEAD = ["GRN", "Received", "Vendor", "PO", "Invoice", "Invoice date", "Part code", "Part", "On the PO", "Received quantity", "IQC", "Note", "Status"];

const GRN = () => {
  const [activeTab, setActiveTab] = useState("create");

  const [selectedGRN, setSelectedGRN] = useState<string | null>(null);
  const [editingGRN, setEditingGRN] = useState<any>(null);
  const [seePo, setSeePo] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  // A link can open the right way to receive: /grn?mode=container
  const [params] = useSearchParams();
  const [grnMode, setGrnMode] = useState<"po" | "container" | "none">(() => { const m = params.get("mode"); return m === "container" || m === "none" ? m : "po"; });
  const coming = useOnItsWay(); useEffect(() => { if (coming === "invoice" || coming === "invoice-no-po") { setActiveTab("create"); setGrnMode(coming === "invoice" ? "po" : "none"); } }, [coming]);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [grnToDelete, setGrnToDelete] = useState<any>(null);
  
  const { data: existingGRNs, isLoading: grnLoading, refetch } = useGRN();
  const deleteGRNMutation = useDeleteGRN();

  const { canAccessModule } = useAuth() as any;
  const { canApprove } = usePermissions();
  const canEdit = canAccessModule("store") || canApprove;

  const handleDeleteGRN = (grn: any) => {
    setGrnToDelete(grn);
    setDeleteDialogOpen(true);
  };

  const confirmDeleteGRN = async () => {
    if (!grnToDelete) return;

    try {
      await deleteGRNMutation.mutateAsync(grnToDelete.id);
      setDeleteDialogOpen(false);
      setGrnToDelete(null);
      refetch();
    } catch (error) {
      console.error('Error deleting GRN:', error);
    }
  };

  // Check if GRN can be deleted (all items must have PENDING IQC status)
  const canDeleteGRN = (grn: any) => {
    return grn.grn_items?.every((item: any) => 
      !item.iqc_outcome || item.iqc_outcome === 'PENDING'
    ) || false;
  };

  // Filter GRNs based on search query
  const [sort, setSort] = useState("");
  const { rows: found, close } = find(existingGRNs ?? [], searchQuery, (g) => textOf(g.grn_number, g.vendors?.name, g.purchase_orders?.po_number));
  const filteredGRNs = sortRows(found, sort, (g, key) => (key === "date" ? g.received_date : key === "vendor" ? g.vendors?.name : key === "po" ? g.purchase_orders?.po_number : key === "lines" ? g.grn_items?.length ?? 0 : key === "status" ? STATUS[g.status] ?? g.status : g.grn_number));
  // one row for each part that came in
  const sheet = () => filteredGRNs.flatMap((g: any) => (g.grn_items?.length ? g.grn_items : [null]).map((i: any) => [g.grn_number, dmy(g.received_date), g.vendors?.name, g.purchase_orders?.po_number ?? "Without a PO", g.invoice_number, g.invoice_date ? dmy(g.invoice_date) : "",
    i?.parts?.part_code, i?.parts?.name, i?.po_line ? Number(i.po_line.quantity) : "", i ? Number(i.received_quantity) : "", i ? String(i.iqc_outcome || "PENDING").toLowerCase() : "", g.notes, STATUS[g.status] ?? g.status]));

  const opened = existingGRNs?.find((g) => g.id === selectedGRN) as any;
  useAsked("open", setSelectedGRN, !grnLoading);

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'IQC_PENDING':
        return <Badge variant="warning">{STATUS[status]}</Badge>;
      case 'IQC_DONE':
        return <Badge variant="secondary">{STATUS[status]}</Badge>;
      case 'STORE_CONFIRMED':
        return <Badge>{STATUS[status]}</Badge>;
      default:
        return <Badge variant="secondary">{status}</Badge>;
    }
  };

  return (
    <DashboardLayout>
      <PageHeader title="GRN" />
      <TabBar tabs={grnTabs} value={activeTab} onChange={setActiveTab} />
      <div className="grid gap-4 pt-4 md:gap-6">
          {activeTab === "create" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-muted-foreground">
                  {grnMode === "po" ? "Receive against an approved purchase order."
                    : grnMode === "container" ? "Receive an import container from its packing list."
                    : "Receive material that has no purchase order."}
                </p>
                <Segmented label="How to receive" value={grnMode} onChange={setGrnMode} options={[["po", "Against a PO"], ["container", "From a packing list"], ["none", "Without a PO"]]} />
              </div>

              {grnMode === "po" ? <GRNForm /> : grnMode === "container" ? <ContainerGRNForm /> : <NonPOGRNForm />}
            </div>

          )}

          {activeTab === "tracking" && (

            <Card>
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0 pb-4">
                <CardTitle>Received material</CardTitle>
                <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                  <div className="relative flex-1">
                    <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                      placeholder="Search GRN, PO, or vendor..."
                      aria-label="Search GRNs"
                      className="pl-8 sm:w-64"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                    />
                  </div>
                  {filteredGRNs.length > 0 && <ExcelButton name="GRNs" header={HEAD} rows={sheet} />}
                </div>
              </CardHeader>
              <CardContent>
                <CloseNote show={close} q={searchQuery} className="pb-3" />
                {grnLoading ? (
                  <Loading className="justify-center py-8">Loading GRNs…</Loading>
                ) : filteredGRNs && filteredGRNs.length > 0 ? (
                  <>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <SortHead name="grn" down sort={sort} onSort={setSort}>GRN</SortHead>
                          <SortHead name="date" down sort={sort} onSort={setSort}>Date</SortHead>
                          <SortHead name="vendor" sort={sort} onSort={setSort}>Vendor</SortHead>
                          <SortHead name="po" sort={sort} onSort={setSort}>PO</SortHead>
                          <SortHead name="lines" down sort={sort} onSort={setSort} className="text-right">Lines</SortHead>
                          <SortHead name="status" sort={sort} onSort={setSort}>Status</SortHead>
                          <TableHead><span className="sr-only">Actions</span></TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredGRNs.map((grn) => (
                          <TableRow key={grn.id} data-row={grn.id} className="cursor-pointer" onClick={() => setSelectedGRN(grn.id)}>
                            <TableCell className="whitespace-nowrap font-mono font-medium">{grn.grn_number}</TableCell>
                            <TableCell className="whitespace-nowrap">{dmy(grn.received_date)}</TableCell>
                            <TableCell>{grn.vendors?.name || <span className="text-muted-foreground">—</span>}</TableCell>
                            <TableCell className="text-primary font-medium">
                              {grn.purchase_orders?.po_number || (
                                <span className="font-normal text-muted-foreground">Without a PO</span>
                              )}
                            </TableCell>
                            <TableCell className="text-right">{grn.grn_items?.length || 0}</TableCell>
                            <TableCell>{getStatusBadge(grn.status)}</TableCell>
                            <TableCell onClick={(e) => e.stopPropagation()}><div className="flex justify-end gap-1">
                              {canEdit && <Button variant="ghost" size="icon" title="Edit" aria-label={`Edit ${grn.grn_number}`} onClick={() => setEditingGRN(grn)}><Edit className="h-4 w-4" /></Button>}
                              {canEdit && canDeleteGRN(grn) && <Button variant="ghost" size="icon" title="Delete" aria-label={`Delete ${grn.grn_number}`} onClick={() => handleDeleteGRN(grn)}><Trash2 className="h-4 w-4" /></Button>}
                            </div></TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </>
                ) : (
                  <EmptyState title={searchQuery ? "No GRN matches" : "Nothing received yet"} hint={searchQuery ? "Try the GRN or PO number, or the vendor." : "Receive material on the Create GRN tab. It then shows here."} />
                )}
              </CardContent>
            </Card>
          )}


        {opened && (
          <Dialog open onOpenChange={(o) => { if (!o) { showRow(selectedGRN); setSelectedGRN(null); } }}>
            <DialogContent nav={<RecordNav ids={filteredGRNs.map((g) => g.id)} current={opened.id} onGo={setSelectedGRN} noun="GRN" />} className="max-h-[90vh] max-w-4xl content-start overflow-y-auto">
              <DialogHeader>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3"><DialogTitle className="font-mono text-xl">{opened.grn_number}</DialogTitle>{getStatusBadge(opened.status)}</div>
                  {canEdit && <Button size="sm" onClick={() => { setSelectedGRN(null); setEditingGRN(opened); }}><Edit className="h-4 w-4" /> Edit</Button>}
                </div>
                <DialogDescription>{opened.vendors?.name ?? "No vendor"}, received {dmy(opened.received_date)}</DialogDescription>
              </DialogHeader>
              <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">
                <div><dt className="text-muted-foreground">PO</dt><dd className="font-medium">{opened.purchase_orders ? <button type="button" title="See the PO" className="rounded-sm text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => setSeePo(opened.purchase_orders.id)}>{opened.purchase_orders.po_number}</button> : "Without a PO"}</dd></div>
                <div><dt className="text-muted-foreground">Invoice</dt><dd className="font-medium">{opened.invoice_number ? `${opened.invoice_number}${opened.invoice_date ? `, ${dmy(opened.invoice_date)}` : ""}` : "—"}</dd></div>
                {opened.notes && <div className="col-span-2 sm:col-span-1"><dt className="text-muted-foreground">Note</dt><dd>{opened.notes}</dd></div>}
              </dl>
              <SameDelivery grn={opened} />
              <div className="overflow-x-auto rounded-md border">
                <Table>
                  <TableHeader><TableRow><TableHead>Part</TableHead><TableHead className="text-right">On the PO</TableHead><TableHead className="text-right">Received</TableHead><TableHead>IQC</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {(opened.grn_items ?? []).map((item: any) => (
                      <TableRow key={item.id}>
                        <TableCell><PartCode code={item.parts?.part_code} className="font-medium" /> <span className="text-muted-foreground">{item.parts?.name}</span></TableCell>
                        <TableCell className="text-right">{item.po_line ? num(item.po_line.quantity) : "—"}</TableCell>
                        <TableCell className="text-right font-medium">{num(item.received_quantity)}</TableCell>
                        <TableCell><Badge variant={item.iqc_outcome === "ACCEPTED" ? "default" : item.iqc_outcome === "REJECTED" ? "destructive" : "warning"}>{item.iqc_outcome || "PENDING"}</Badge></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </DialogContent>
          </Dialog>
        )}

        {seePo && <PurchaseOrderWindow id={seePo} ids={[seePo]} onGo={setSeePo} onClose={() => setSeePo("")} />}
        {editingGRN && <GRNEditDialog grn={editingGRN} onClose={() => { setEditingGRN(null); refetch(); }} />}

        {/* Delete Confirmation Dialog */}
        <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete GRN</AlertDialogTitle>
              <AlertDialogDescription>
                Delete GRN {grnToDelete?.grn_number}? Its lines go too, and the stock it put into quarantine is taken back out. This can't be undone.
              </AlertDialogDescription>
              <SameDelivery grn={grnToDelete ?? undefined} />
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction 
                onClick={confirmDeleteGRN}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                Delete
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </DashboardLayout>
  );
};

export default GRN;

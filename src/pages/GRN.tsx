
import { DashboardLayout } from "@/components/Layout/DashboardLayout";
import { PageHeader } from "@/components/shell/PageHeader";
import { TabBar } from "@/components/shell/TabBar";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Package, Edit, Search, Filter, Trash2 } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { useGRN, useDeleteGRN } from "@/hooks/useGRN";
import GRNForm from "@/components/PPC/GRNForm";
import { NonPOGRNForm } from "@/components/PPC/NonPOGRNForm";
import { ContainerGRNForm } from "@/components/PPC/ContainerGRNForm";
import { Input } from "@/components/ui/input";
import { GRNEditDialog } from "@/components/Store/GRNEditDialog";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";

const grnTabs = [
  { id: "create", label: "Create GRN" },
  { id: "tracking", label: "GRN Tracking" },
];

const GRN = () => {
  const [activeTab, setActiveTab] = useState("create");

  const [selectedGRN, setSelectedGRN] = useState<string | null>(null);
  const [editingGRN, setEditingGRN] = useState<any>(null);
  const [searchQuery, setSearchQuery] = useState("");
  // A link can open the right way to receive: /grn?mode=container
  const [params] = useSearchParams();
  const [grnMode, setGrnMode] = useState<"po" | "container" | "none">(() => { const m = params.get("mode"); return m === "container" || m === "none" ? m : "po"; });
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
  const filteredGRNs = existingGRNs?.filter(grn => 
    grn.grn_number.toLowerCase().includes(searchQuery.toLowerCase()) ||
    grn.vendors?.name?.toLowerCase().includes(searchQuery.toLowerCase()) ||
    grn.purchase_orders?.po_number?.toLowerCase().includes(searchQuery.toLowerCase())
  ) || [];

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'IQC_PENDING':
        return <Badge variant="outline" className="bg-accent text-primary hover:bg-accent">Received</Badge>;
      case 'IQC_DONE':
        return <Badge variant="outline" className="bg-success-wash text-success hover:bg-success-wash">IQC Completed</Badge>;
      case 'STORE_CONFIRMED':
        return <Badge variant="default">Store Received</Badge>;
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
                <div className="inline-flex rounded-md border p-0.5" role="group" aria-label="How to receive">
                  {([["po", "Against a PO"], ["container", "From a packing list"], ["none", "Without a PO"]] as const).map(([id, label]) => (
                    <Button key={id} type="button" size="sm" variant={grnMode === id ? "default" : "ghost"} className="h-8"
                            aria-pressed={grnMode === id} onClick={() => setGrnMode(id)}>{label}</Button>
                  ))}
                </div>
              </div>

              {grnMode === "po" ? <GRNForm /> : grnMode === "container" ? <ContainerGRNForm /> : <NonPOGRNForm />}
            </div>

          )}

          {activeTab === "tracking" && (

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-4">
                <CardTitle>GRN Tracking</CardTitle>
                <div className="flex items-center gap-2">
                  <div className="relative">
                    <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                      placeholder="Search GRN, PO, or vendor..."
                      className="pl-8 w-64"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                    />
                  </div>
                  <Button variant="outline" size="sm">
                    <Filter className="h-4 w-4 mr-2" />
                    Filter
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                {grnLoading ? (
                  <div className="text-center py-8">Loading GRNs...</div>
                ) : filteredGRNs && filteredGRNs.length > 0 ? (
                  <>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>GRN Number</TableHead>
                          <TableHead>Date</TableHead>
                          <TableHead>Vendor</TableHead>
                          <TableHead>PO Reference</TableHead>
                          <TableHead>Items Count</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead>Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredGRNs.map((grn) => (
                          <TableRow key={grn.id}>
                            <TableCell className="whitespace-nowrap font-mono font-medium">{grn.grn_number}</TableCell>
                            <TableCell>{new Date(grn.received_date).toLocaleDateString()}</TableCell>
                            <TableCell>{grn.vendors?.name || 'N/A'}</TableCell>
                            <TableCell className="text-primary font-medium">
                              {grn.purchase_orders?.po_number || (
                                <span className="text-muted-foreground italic">Non-PO</span>
                              )}
                            </TableCell>
                            <TableCell>{grn.grn_items?.length || 0}</TableCell>
                            <TableCell>{getStatusBadge(grn.status)}</TableCell>
                            <TableCell><div className="flex flex-nowrap items-center gap-2">
                              <Button 
                                variant="outline" 
                                size="sm"
                                onClick={() => setSelectedGRN(selectedGRN === grn.id ? null : grn.id)}
                              >
                                {selectedGRN === grn.id ? "Hide Details" : "View Details"}
                              </Button>
                              {canEdit && (
                                <Button 
                                  variant="outline" 
                                  size="sm"
                                  onClick={() => setEditingGRN(grn)}
                                  className="gap-1"
                                >
                                  <Edit className="h-4 w-4" />
                                  Edit
                                </Button>
                              )}
                              {canEdit && canDeleteGRN(grn) && (
                                <Button 
                                  variant="outline" 
                                  size="sm"
                                  onClick={() => handleDeleteGRN(grn)}
                                  className="gap-1 text-destructive hover:text-destructive"
                                >
                                  <Trash2 className="h-4 w-4" />
                                  Delete
                                </Button>
                              )}
                            </div></TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                    
                    {selectedGRN && (
                      <div className="mt-6 border-t pt-4">
                        <h3 className="text-lg font-medium mb-4">GRN Details: {filteredGRNs.find(grn => grn.id === selectedGRN)?.grn_number}</h3>
                        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-4">
                          <div>
                            <span className="text-sm text-muted-foreground">Status</span>
                            <p className="font-medium">
                              {filteredGRNs.find(grn => grn.id === selectedGRN)?.status}
                            </p>
                          </div>
                          <div>
                            <span className="text-sm text-muted-foreground">PO Reference</span>
                            <p className="font-medium">
                              {filteredGRNs.find(grn => grn.id === selectedGRN)?.purchase_orders?.po_number || (
                                <span className="text-muted-foreground italic">Non-PO GRN</span>
                              )}
                            </p>
                          </div>
                          <div>
                            <span className="text-sm text-muted-foreground">Vendor</span>
                            <p className="font-medium">
                              {filteredGRNs.find(grn => grn.id === selectedGRN)?.vendors?.name}
                            </p>
                          </div>
                          <div>
                            <span className="text-sm text-muted-foreground">Invoice</span>
                            <p className="font-medium">
                              {(() => { const g: any = filteredGRNs.find(grn => grn.id === selectedGRN);
                                return g?.invoice_number ? `${g.invoice_number}${g.invoice_date ? ` · ${new Date(g.invoice_date).toLocaleDateString()}` : ''}` : g?.notes || 'N/A'; })()}
                            </p>
                          </div>
                        </div>
                        
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead>Material Code</TableHead>
                              <TableHead>Material Name</TableHead>
                              <TableHead>Expected/PO Quantity</TableHead>
                              <TableHead>Received Quantity</TableHead>
                              <TableHead>IQC Status</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {filteredGRNs.find(grn => grn.id === selectedGRN)?.grn_items?.map((item, idx) => (
                              <TableRow key={idx}>
                                <TableCell className="font-mono">{item.parts?.part_code}</TableCell>
                                <TableCell>{item.parts?.name}</TableCell>
                                <TableCell>{(item as any).po_quantity?.toLocaleString?.() ?? item.received_quantity?.toLocaleString()}</TableCell>
                                <TableCell>{item.received_quantity?.toLocaleString()}</TableCell>
                                <TableCell>
                                  <Badge 
                                    variant="outline"
                                    className={
                                      item.iqc_outcome === 'ACCEPTED' ? "bg-success-wash text-success hover:bg-success-wash" :
                                      item.iqc_outcome === 'REJECTED' ? "bg-destructive-wash text-destructive hover:bg-destructive-wash" :
                                      "bg-warning-wash text-warning hover:bg-warning-wash"
                                    }
                                  >
                                    {item.iqc_outcome || 'PENDING'}
                                  </Badge>
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="text-center py-8">
                    <p className="text-muted-foreground">
                      {searchQuery ? "No GRNs found matching your search" : "No GRNs found"}
                    </p>
                    <p className="text-sm text-muted-foreground mt-2">Create your first GRN to get started</p>
                  </div>
                )}
              </CardContent>
            </Card>
          )}


        {editingGRN && <GRNEditDialog grn={editingGRN} onClose={() => { setEditingGRN(null); refetch(); }} />}

        {/* Delete Confirmation Dialog */}
        <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete GRN</AlertDialogTitle>
              <AlertDialogDescription>
                Delete GRN {grnToDelete?.grn_number}? Its lines go too, and the stock it put into quarantine is taken back out. This can't be undone.
              </AlertDialogDescription>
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

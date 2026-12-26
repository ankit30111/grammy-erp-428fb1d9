import { ExcelButton } from "@/components/ui/list-tools";
import { find, textOf } from "@/lib/find";
import { CloseNote } from "@/components/ui/close-note";
import { useState, type ReactNode } from "react";
import { Edit, FileText, Plus, Search, Trash2 } from "lucide-react";
import { DashboardLayout } from "@/components/Layout/DashboardLayout";
import { PageHeader } from "@/components/shell/PageHeader";
import { RecordNav } from "@/components/shell/RecordNav";
import { ApprovalBadge } from "@/components/Approvals/ApprovalBadge";
import { VendorForm } from "@/components/forms/VendorForm";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Loading } from "@/components/ui/meter";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { SignedStorageLink } from "@/components/ui/signed-storage-link";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TableEmpty, TableSkeleton } from "@/components/ui/table-state";
import { useAsked } from "@/hooks/useAsked";
import { usePermissions } from "@/hooks/usePermissions";
import { useSafeClose } from "@/hooks/useSafeClose";
import { useVendorContacts, useVendorFinance, useVendors } from "@/hooks/useVendors";
import { showRow } from "@/lib/showRow";

const Detail = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="min-w-0">
    <dt className="text-sm text-muted-foreground">{label}</dt>
    <dd className="break-words">{children || <span className="text-muted-foreground">—</span>}</dd>
  </div>
);

/** Everyone at the vendor beyond the main contact. */
const VendorContactsSection = ({ vendorId }: { vendorId: string }) => {
  const { data: contacts = [] } = useVendorContacts(vendorId);
  if (!contacts.length) return null;
  return (
    <div className="space-y-2">
      <h4 className="group-title">Other contacts</h4>
      <div className="divide-y rounded-md border">
        {contacts.map((c) => (
          // Name | phone | email, with the email given the most room: names are
          // short, addresses are long and must stay on one line where they fit.
          <div key={c.id}
               className="grid grid-cols-1 gap-x-4 gap-y-0.5 px-3 py-2 text-sm sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,2fr)] sm:items-baseline">
            <span className="font-medium">
              {c.name || "-"}
              {c.designation && <span className="font-normal text-muted-foreground"> · {c.designation}</span>}
            </span>
            <span className="whitespace-nowrap tabular-nums text-muted-foreground">{c.phone || ""}</span>
            <span className="text-muted-foreground [overflow-wrap:anywhere]">{c.email || ""}</span>
          </div>
        ))}
      </div>
    </div>
  );
};

/** Bank details and certificates, for Management and Admin. */
const VendorFinanceSection = ({ vendorId }: { vendorId: string }) => {
  const { canApprove: isAdmin } = usePermissions();
  const { data: finance, isLoading, error } = useVendorFinance(vendorId, isAdmin);

  if (!isAdmin) {
    return (
      <p className="text-sm text-muted-foreground">
        Bank details and certificates are visible to Management and Admin only.
      </p>
    );
  }
  if (isLoading) return <Loading />;
  if (error) return <p className="text-sm text-destructive">Unable to load sensitive details.</p>;

  return (
    <>
      <dl className="grid grid-cols-2 gap-4">
        <Detail label="Bank">{finance?.bank_name}</Detail>
        <Detail label="Account holder">{finance?.account_holder_name}</Detail>
        <Detail label="Account number">{finance?.bank_account_number}</Detail>
        <Detail label="IFSC">{finance?.ifsc_code}</Detail>
        <Detail label="PAN">{finance?.pan_number}</Detail>
      </dl>
      <div className="space-y-2">
        <h4 className="group-title">Documents</h4>
        <div className="flex flex-col space-y-2">
          {finance?.gst_certificate_url && (
            <SignedStorageLink
              bucket="vendor-documents"
              path={finance.gst_certificate_url}
              variant="ghost"
              size="sm"
              className="flex items-center justify-start space-x-2 text-primary hover:text-primary px-0 h-auto"
            >
              <FileText className="h-4 w-4" />
              <span>GST certificate</span>
            </SignedStorageLink>
          )}
          {finance?.msme_certificate_url && (
            <SignedStorageLink
              bucket="vendor-documents"
              path={finance.msme_certificate_url}
              variant="ghost"
              size="sm"
              className="flex items-center justify-start space-x-2 text-primary hover:text-primary px-0 h-auto"
            >
              <FileText className="h-4 w-4" />
              <span>MSME / Udyam certificate</span>
            </SignedStorageLink>
          )}
          {!finance?.gst_certificate_url && !finance?.msme_certificate_url && (
            <p className="text-muted-foreground">No documents yet</p>
          )}
        </div>
      </div>
    </>
  );
};

const Vendors = () => {
  const { vendors, isLoading, deleteVendor } = useVendors();
  const { canEditMasters, canApprove } = usePermissions();
  const [searchQuery, setSearchQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [viewId, setViewId] = useState<string | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [typed, setTyped] = useState(false);
  const [removing, setRemoving] = useState<any>(null);

  const q = searchQuery.trim().toLowerCase();
  const { rows: shown, close } = find(vendors, q, (v) => textOf(v.vendor_code, v.name, v.email, v.supplies, v.gst_number, v.contact_person_name, v.location));
  const ids = shown.map((v) => v.id), vendor = (id: string | null) => vendors.find((v) => v.id === id);
  const viewed = vendor(viewId), edited = vendor(editId), nextId = editId ? ids[ids.indexOf(editId) + 1] : undefined;
  const edit = (id: string) => { setTyped(false); setViewId(null); setEditId(id); };
  const closeEdit = useSafeClose(typed, () => { const was = editId; setEditId(null); showRow(was); });
  useAsked("open", setViewId, !isLoading);
  useAsked("new", () => setAdding(true), canEditMasters);

  return (
    <DashboardLayout>
      <PageHeader title="Vendors" actions={canEditMasters && <Button onClick={() => setAdding(true)}><Plus className="h-4 w-4" /> Add vendor</Button>} />

      <Card>
        <CardContent className="space-y-4 p-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-[16rem] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input aria-label="Search vendors" placeholder="Code, name, what they supply, contact, GST" className="pl-9" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} />
            </div>
            <span className="text-sm text-muted-foreground">{!isLoading && `${shown.length} vendor${shown.length === 1 ? "" : "s"}${q ? " found" : ""}`}</span>
            {shown.length > 0 && <ExcelButton name="Vendors" header={["Code", "Vendor", "Supplies", "Contact", "Phone", "Email", "Location", "GST number"]} rows={() => shown.map((v: any) => [v.vendor_code, v.name, v.supplies, v.contact_person_name, v.contact_number, v.email, v.location, v.gst_number])} />}
          </div>
          <CloseNote show={close} q={searchQuery} />
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-20">Code</TableHead>
                  <TableHead>Vendor</TableHead>
                  <TableHead className="hidden md:table-cell">Contact person</TableHead>
                  <TableHead className="hidden lg:table-cell">Phone</TableHead>
                  <TableHead className="hidden xl:table-cell">GST number</TableHead>
                  <TableHead className="w-24"><span className="sr-only">Actions</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? <TableSkeleton columns={6} rows={8} />
                  : !shown.length ? <TableEmpty columns={6} message={q ? "No vendor matches" : "No vendors yet"} hint={q ? "Try another word, or part of the name." : canEditMasters ? "Add the first one with Add vendor." : undefined} />
                  : shown.map((v) => (
                    <TableRow key={v.id} data-row={v.id} className="cursor-pointer" onClick={() => setViewId(v.id)}>
                      <TableCell className="whitespace-nowrap font-mono">{v.vendor_code}</TableCell>
                      <TableCell className="break-words"><span className="font-medium">{v.name}</span><ApprovalBadge status={v.approval_status} reason={v.rejection_reason} />{v.supplies && <span className="block text-sm text-muted-foreground">{v.supplies}</span>}</TableCell>
                      <TableCell className="hidden md:table-cell">{v.contact_person_name || <span className="text-muted-foreground">—</span>}</TableCell>
                      <TableCell className="hidden whitespace-nowrap lg:table-cell">{v.contact_number || <span className="text-muted-foreground">—</span>}</TableCell>
                      <TableCell className="hidden whitespace-nowrap font-mono xl:table-cell">{v.gst_number || <span className="text-muted-foreground">—</span>}</TableCell>
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        <div className="flex justify-end gap-1">
                          {canEditMasters && <Button variant="ghost" size="icon" aria-label={`Edit ${v.name}`} title="Edit" onClick={() => edit(v.id)}><Edit className="h-4 w-4" /></Button>}
                          {canApprove && <Button variant="ghost" size="icon" aria-label={`Remove ${v.name}`} title="Remove" onClick={() => setRemoving(v)}><Trash2 className="h-4 w-4" /></Button>}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* One vendor, with the arrows to the ones before and after */}
      <Sheet open={!!viewed} onOpenChange={(o) => { if (!o) { showRow(viewId); setViewId(null); } }}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-2xl" nav={viewed && <RecordNav ids={ids} current={viewed.id} onGo={setViewId} noun="vendor" />}>
          {viewed && (
            <>
              <SheetHeader className="space-y-1">
                <SheetTitle className="text-[21px]">{viewed.name}</SheetTitle>
                <SheetDescription>{[viewed.vendor_code, viewed.supplies, viewed.location].filter(Boolean).join(", ")}</SheetDescription>
              </SheetHeader>
              {canEditMasters && <Button size="sm" className="mt-4" onClick={() => edit(viewed.id)}><Edit className="h-4 w-4" /> Edit</Button>}
              <div key={viewed.id} className="space-y-6 py-5">
                <dl className="grid grid-cols-2 gap-4">
                  <Detail label="Contact person">{[viewed.contact_person_name, viewed.contact_designation].filter(Boolean).join(", ")}</Detail>
                  <Detail label="Phone">{viewed.contact_number}</Detail>
                  <Detail label="Email">{viewed.email}</Detail>
                  <Detail label="GST number">{viewed.gst_number}</Detail>
                  <div className="col-span-2"><Detail label="Address">{viewed.address}</Detail></div>
                </dl>
                <VendorContactsSection vendorId={viewed.id} />
                <VendorFinanceSection vendorId={viewed.id} />
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>

      <Dialog open={!!edited} onOpenChange={(o) => !o && closeEdit()}>
        <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto" nav={edited && <RecordNav ids={ids} current={edited.id} onGo={edit} noun="vendor" unsaved={typed} />}>
          {edited && (
            <>
              <DialogHeader><DialogTitle className="leading-snug">Edit {edited.name}</DialogTitle></DialogHeader>
              <VendorForm key={edited.id} editingVendor={edited} onTyped={() => setTyped(true)} hasNext={!!nextId}
                onSuccess={(next) => { if (next && nextId) { edit(nextId); return; } const was = editId; setTyped(false); setEditId(null); showRow(was); }} />
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
          <DialogHeader><DialogTitle>Add a vendor</DialogTitle></DialogHeader>
          <VendorForm onSuccess={() => setAdding(false)} />
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {removing?.name}?</AlertDialogTitle>
            <AlertDialogDescription>The vendor is taken off the lists and cannot be chosen any more. Its purchase orders and receipts stay.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive hover:bg-destructive/90" onClick={() => deleteVendor.mutate(removing.id)}>Remove</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DashboardLayout>
  );
};

export default Vendors;

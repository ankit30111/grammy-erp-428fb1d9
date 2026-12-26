import { ExcelButton } from "@/components/ui/list-tools";
import { SortHead } from "@/components/ui/sort-head";
import { sortRows } from "@/lib/sortRows";
import { find, textOf } from "@/lib/find";
import { CloseNote } from "@/components/ui/close-note";
import { useState, useEffect, useRef } from "react";
import { DashboardLayout } from "@/components/Layout/DashboardLayout";
import { PageHeader } from "@/components/shell/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { RecordNav } from "@/components/shell/RecordNav";
import { useAsked } from "@/hooks/useAsked";
import { useSafeClose } from "@/hooks/useSafeClose";
import { showRow } from "@/lib/showRow";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Edit, Trash2, MapPin, Upload } from "lucide-react";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { useCustomerForm } from "@/hooks/useCustomerForm";
import { CustomerBrandPicker } from "@/components/Customers/CustomerBrandPicker";
import { useBrands } from "@/hooks/usePartCategories";
import { DOC_ACCEPT } from "@/lib/uploads";

interface Customer {
  id: string;
  customer_code: string;
  name: string;
  brand_name?: string | null;
  customer_brands?: { brand: string }[];
  contact_person_name?: string | null;
  email: string | null;
  contact_number: string | null;
  address: string | null;
  gst_number?: string;
  bank_account_number?: string;
  ifsc_code?: string;
  gst_certificate_url?: string;
  msme_certificate_url?: string;
  brand_authorization_url?: string;
  is_active: boolean;
}

interface CustomerWarehouse {
  id: string;
  customer_id: string;
  warehouse_name: string;
  address: string;
  contact_person?: string;
  contact_number?: string;
  is_active: boolean;
}

const CustomersManagement = () => {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [warehouses, setWarehouses] = useState<CustomerWarehouse[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>("");
  const { canEditCustomers, canApprove } = usePermissions();
  const [isAddingCustomer, setIsAddingCustomer] = useState(false);
  const [isEditingCustomer, setIsEditingCustomer] = useState(false);
  const [isAddingWarehouse, setIsAddingWarehouse] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const { toast } = useToast();
  const { brands } = useBrands();
  const brandName = (letter: string) => brands.find((b) => b.letter === letter)?.name ?? letter;

  // Use the new customer form hook
  const {
    formData,
    validationErrors,
    isSubmitting,
    handleSubmit,
    handleUpdate,
    updateFormField,
    setFormData,
    resetForm
  } = useCustomerForm();

  const [warehouseForm, setWarehouseForm] = useState({
    warehouse_name: "",
    address: "",
    contact_person: "",
    contact_number: ""
  });

  useEffect(() => {
    fetchCustomers();
  }, []);

  useEffect(() => {
    if (selectedCustomerId) {
      fetchWarehouses(selectedCustomerId);
    } else {
      setWarehouses([]);
    }
  }, [selectedCustomerId]);

  const fetchCustomers = async () => {
    // Safe (non-financial) columns only. Banking + certificate URLs are
    // revoked at the column level — fetched via get_customer_finance RPC
    // on edit. See migration 003e.
    const { data, error } = await supabase
      .from('customers')
      .select(
        'id, customer_code, name, brand_name, contact_person_name, email, contact_number, address, gst_number, is_active, created_at, updated_at, created_by, customer_brands ( brand )'
      )
      // CUST001, CUST002 ... in the order they were created.
      .order('customer_code');

    if (error) {
      console.error('Error fetching customers:', error);
      toast({
        title: "Error",
        description: "Failed to fetch customers",
        variant: "destructive"
      });
    } else {
      // Cast to local Customer shape; financial fields default to undefined
      // and are populated via RPC when the edit dialog opens.
      setCustomers((data as Customer[]) || []);
    }
  };

  const fetchWarehouses = async (customerId: string) => {
    const { data, error } = await supabase
      .from('customer_warehouses')
      .select('*')
      .eq('customer_id', customerId)
      .order('warehouse_name');
    
    if (error) {
      console.error('Error fetching warehouses:', error);
    } else {
      setWarehouses(data || []);
    }
  };

  const handleCreateCustomer = async () => {
    const result = await handleSubmit();
    if (result.success) {
      setIsAddingCustomer(false);
      fetchCustomers();
    }
  };

  const [q, setQ] = useState(""), [sort, setSort] = useState("");
  const brandsOf = (c: Customer) => (c.customer_brands ?? []).map((b) => brandName(b.brand)).join(", ");
  // Contact and GST number stand in the edit window: only who can open it finds by them and gets them in the Excel file.
  const { rows: found, close } = find(customers.filter((c) => c.is_active), q, (c) => textOf(c.customer_code, c.name, brandsOf(c), ...(canEditCustomers ? [c.contact_person_name, c.contact_number, c.email, c.gst_number] : [])));
  const active = sortRows(found, sort, (c, key) => (key === "name" ? c.name : c.customer_code)), ids = active.map((c) => c.id);
  const at = editingCustomer ? ids.indexOf(editingCustomer.id) : -1, nextCustomer = at >= 0 ? active[at + 1] : undefined;
  const [typed, setTyped] = useState(false);
  const closeEdit = useSafeClose(typed, () => { opening.current++; setIsEditingCustomer(false); showRow(editingCustomer?.id); setEditingCustomer(null); resetForm(); });

  const handleUpdateCustomer = async (andNext = false) => {
    if (!editingCustomer) return;

    const result = await handleUpdate(editingCustomer.id);
    if (result.success) {
      fetchCustomers();
      if (andNext && nextCustomer) { void openEditDialog(nextCustomer); return; }
      setTyped(false);
      setIsEditingCustomer(false);
      showRow(editingCustomer.id);
      setEditingCustomer(null);
    }
  };

  const handleDeleteCustomer = async (customerId: string) => {
    if (!confirm('Are you sure you want to delete this customer?')) return;

    try {
      const { error } = await supabase
        .from('customers')
        .update({ is_active: false })
        .eq('id', customerId);

      if (error) throw error;

      toast({
        title: "Success",
        description: "Customer deleted successfully"
      });
      
      fetchCustomers();
      if (selectedCustomerId === customerId) {
        setSelectedCustomerId("");
      }
    } catch (error) {
      console.error('Error deleting customer:', error);
      toast({
        title: "Error",
        description: "Failed to delete customer",
        variant: "destructive"
      });
    }
  };

  const handleCreateWarehouse = async () => {
    if (!warehouseForm.warehouse_name || !warehouseForm.address || !selectedCustomerId) {
      toast({
        title: "Error",
        description: "Please fill in all required fields",
        variant: "destructive"
      });
      return;
    }

    const { error } = await supabase
      .from('customer_warehouses')
      .insert([{
        ...warehouseForm,
        customer_id: selectedCustomerId
      }]);

    if (error) {
      console.error('Error creating warehouse:', error);
      toast({
        title: "Error",
        description: "Failed to create warehouse",
        variant: "destructive"
      });
    } else {
      toast({
        title: "Success",
        description: "Warehouse created successfully"
      });
      setIsAddingWarehouse(false);
      setWarehouseForm({
        warehouse_name: "",
        address: "",
        contact_person: "",
        contact_number: ""
      });
      fetchWarehouses(selectedCustomerId);
    }
  };

  /** Which customer was opened last: an answer for the one before must not land in this form. */
  const opening = useRef(0);
  const openEditDialog = async (customer: Customer) => {
    const turn = ++opening.current;
    setEditingCustomer(customer);
    setSelectedCustomerId(customer.id);
    setTyped(false);

    // Pre-fill safe fields immediately so the dialog renders without delay.
    setFormData({
      name: customer.name,
      brands: (customer.customer_brands ?? []).map((b) => b.brand),
      contact_person_name: customer.contact_person_name ?? "",
      email: customer.email ?? "",
      contact_number: customer.contact_number ?? "",
      address: customer.address ?? "",
      gst_number: customer.gst_number || "",
      bank_account_number: "",
      ifsc_code: "",
      gst_certificate: null,
      msme_certificate: null,
      brand_authorization: null
    });
    setIsEditingCustomer(true);

    // Fetch admin-only financial fields via the SECURITY DEFINER RPC.
    // Non-admin users will get a 42501 here — silently leave bank fields blank.
    const { data: finance, error: financeError } = await supabase
      .rpc("get_customer_finance", { p_customer_id: customer.id })
      .maybeSingle();

    if (turn !== opening.current) return;
    if (financeError) {
      // Most common: non-admin user opening the edit dialog. Don't toast — the
      // edit dialog still works for the safe fields they can update.
      console.warn("get_customer_finance not authorized:", financeError.message);
      return;
    }

    if (finance) {
      setFormData((prev) => ({
        ...prev,
        bank_account_number: finance.bank_account_number || "",
        ifsc_code: finance.ifsc_code || "",
        financeLoaded: true,
      }));
    }
  };

  useAsked("open", (id) => {
    const customer = customers.find((c) => c.id === id);
    if (!customer) return;
    setSelectedCustomerId(id);
    if (canEditCustomers) void openEditDialog(customer); else showRow(id);
  }, customers.length > 0);

  // A plain function returning JSX, not a component: defined inside this page, a
  // component would be a new type on every render, React would remount the
  // inputs on each keystroke and the cursor would leave the field.
  const customerFormFields = () => (
    <div className="space-y-4" onInput={() => setTyped(true)}>
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="name">Customer Name *</Label>
          <Input
            id="name"
            value={formData.name}
            onChange={(e) => updateFormField('name', e.target.value)}
            placeholder="Enter customer name"
            className={validationErrors.name ? "border-destructive" : ""}
          />
          {validationErrors.name && (
            <p className="text-sm text-destructive">{validationErrors.name}</p>
          )}
        </div>
      </div>

      <CustomerBrandPicker value={formData.brands} onChange={(b) => { setTyped(true); updateFormField('brands', b); }} canAdd={canEditCustomers} />

      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="contact_person_name">Contact Person Name</Label>
          <Input
            id="contact_person_name"
            value={formData.contact_person_name}
            onChange={(e) => updateFormField('contact_person_name', e.target.value)}
            placeholder="Enter contact person name"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="contact_number">Contact Number</Label>
          <Input
            id="contact_number"
            value={formData.contact_number}
            onChange={(e) => updateFormField('contact_number', e.target.value)}
            placeholder="+91-9876543210"
          />
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="email">Contact Email ID</Label>
        <Input
          id="email"
          type="email"
          value={formData.email}
          onChange={(e) => updateFormField('email', e.target.value)}
          placeholder="customer@example.com"
          className={validationErrors.email ? "border-destructive" : ""}
        />
        {validationErrors.email && (
          <p className="text-sm text-destructive">{validationErrors.email}</p>
        )}
      </div>

      <div className="space-y-2">
        <Label htmlFor="address">Address</Label>
        <Textarea
          id="address"
          value={formData.address}
          onChange={(e) => updateFormField('address', e.target.value)}
          placeholder="Enter complete address"
        />
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="gst_number">GST Number *</Label>
          <Input
            id="gst_number"
            value={formData.gst_number}
            onChange={(e) => updateFormField('gst_number', e.target.value)}
            placeholder="27ABCDE1234F1Z5"
            className={validationErrors.gst_number ? "border-destructive" : ""}
          />
          {validationErrors.gst_number && (
            <p className="text-sm text-destructive">{validationErrors.gst_number}</p>
          )}
        </div>
        <div className="space-y-2">
          <Label htmlFor="bank_account_number">Bank Account Number</Label>
          <Input
            id="bank_account_number"
            value={formData.bank_account_number}
            onChange={(e) => updateFormField('bank_account_number', e.target.value)}
            placeholder="1234567890"
          />
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="ifsc_code">IFSC Code</Label>
        <Input
          id="ifsc_code"
          value={formData.ifsc_code}
          onChange={(e) => updateFormField('ifsc_code', e.target.value)}
          placeholder="HDFC0001234"
        />
      </div>

      <div className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="gst_certificate">GST Certificate (PDF / JPG / PNG)</Label>
          <div className="flex items-center space-x-2">
            <Input
              id="gst_certificate"
              type="file"
              accept={DOC_ACCEPT}
              onChange={(e) => updateFormField('gst_certificate', e.target.files?.[0] || null)}
            />
            <Upload className="h-4 w-4" />
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="msme_certificate">MSME/UDYAM Certificate (PDF / JPG / PNG)</Label>
          <div className="flex items-center space-x-2">
            <Input
              id="msme_certificate"
              type="file"
              accept={DOC_ACCEPT}
              onChange={(e) => updateFormField('msme_certificate', e.target.files?.[0] || null)}
            />
            <Upload className="h-4 w-4" />
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="brand_authorization">Brand Authorization Letter (PDF / JPG / PNG)</Label>
          <div className="flex items-center space-x-2">
            <Input
              id="brand_authorization"
              type="file"
              accept={DOC_ACCEPT}
              onChange={(e) => updateFormField('brand_authorization', e.target.files?.[0] || null)}
            />
            <Upload className="h-4 w-4" />
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <DashboardLayout>
      <PageHeader title="Customers" actions={canEditCustomers && <Button onClick={() => setIsAddingCustomer(true)}><Plus className="h-4 w-4" /> Add customer</Button>} />
      <div className="space-y-6">
        <Dialog open={isAddingCustomer} onOpenChange={(open) => {
          setIsAddingCustomer(open);
          if (!open) resetForm();
        }}>
          <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Add a customer</DialogTitle>
            </DialogHeader>
            {customerFormFields()}
            <DialogFooter sticky>
              <Button onClick={handleCreateCustomer} disabled={isSubmitting || !formData.name.trim() || !formData.gst_number.trim()}>
                {isSubmitting ? "Saving…" : "Add customer"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Edit Customer Dialog */}
        <Dialog open={isEditingCustomer} onOpenChange={(open) => !open && closeEdit()}>
          <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto"
            nav={editingCustomer && <RecordNav ids={ids} current={editingCustomer.id} noun="customer" unsaved={typed} onGo={(id) => { const c = active.find((x) => x.id === id); if (c) void openEditDialog(c); }} />}>
            <DialogHeader><DialogTitle className="leading-snug">Edit {editingCustomer?.name}</DialogTitle></DialogHeader>
            <div key={editingCustomer?.id}>{customerFormFields()}</div>
            <DialogFooter sticky>
              {nextCustomer && <Button variant="outline" onClick={() => handleUpdateCustomer(true)} disabled={isSubmitting || !formData.name.trim() || !formData.gst_number.trim()}>Save and next</Button>}
              <Button onClick={() => handleUpdateCustomer()} disabled={isSubmitting || !formData.name.trim() || !formData.gst_number.trim()}>
                {isSubmitting ? "Saving…" : "Save"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Customers Table */}
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
              <CardTitle>Customers</CardTitle>
              <div className="flex w-full items-center gap-2 sm:w-auto">
                <Input aria-label="Search customers" className="min-w-0 flex-1 sm:w-56" placeholder="Code, name or brand" value={q} onChange={(e) => setQ(e.target.value)} />
                {active.length > 0 && <ExcelButton name="Customers" header={["Code", "Customer", "Brands", ...(canEditCustomers ? ["Contact", "Phone", "Email", "Address", "GST number"] : [])]} rows={() => active.map((c) => [c.customer_code, c.name, brandsOf(c), ...(canEditCustomers ? [c.contact_person_name, c.contact_number, c.email, c.address, c.gst_number] : [])])} />}
              </div>
            </CardHeader>
            <CardContent>
              <CloseNote show={close} q={q} className="pb-3" />
              <Table>
                <TableHeader>
                  <TableRow>
                    <SortHead name="code" sort={sort} onSort={setSort}>Code</SortHead>
                    <SortHead name="name" sort={sort} onSort={setSort}>Name</SortHead>
                    <TableHead>Status</TableHead>
                    <TableHead><span className="sr-only">Actions</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {active.length === 0 && q && <TableRow><TableCell colSpan={4} className="py-8 text-center text-sm text-muted-foreground">No customer matches.</TableCell></TableRow>}
                  {active.map((customer) => (
                    <TableRow key={customer.id} data-row={customer.id} title="Show its warehouses" data-state={customer.id === selectedCustomerId ? "selected" : undefined}
                              className="cursor-pointer" onClick={() => setSelectedCustomerId(customer.id)}>
                      <TableCell className="whitespace-nowrap font-mono">{customer.customer_code}</TableCell>
                      <TableCell>
                        <div>
                          <div className="font-medium">{customer.name}</div>
                          {(customer.customer_brands ?? []).length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {(customer.customer_brands ?? []).map(({ brand }) => (
                                <span key={brand} className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-xs text-muted-foreground">
                                  {brandName(brand)}<span className="font-mono opacity-70">{brand}</span>
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant={customer.is_active ? "default" : "secondary"}>
                          {customer.is_active ? "Active" : "Inactive"}
                        </Badge>
                      </TableCell>
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        <div className="flex justify-end gap-1">
                          {canEditCustomers && (
                            <Button variant="ghost" size="icon" title="Edit" aria-label={`Edit ${customer.name}`} onClick={() => openEditDialog(customer)}>
                              <Edit className="h-4 w-4" />
                            </Button>
                          )}
                          {canApprove && (
                            <Button variant="ghost" size="icon" title="Remove" aria-label={`Remove ${customer.name}`} onClick={() => handleDeleteCustomer(customer.id)}>
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          {/* Warehouses Section */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center justify-between">
                <span>Warehouses{selectedCustomerId ? ` of ${customers.find((c) => c.id === selectedCustomerId)?.name ?? ""}` : ""}</span>
                {selectedCustomerId && canEditCustomers && (
                  <Dialog open={isAddingWarehouse} onOpenChange={setIsAddingWarehouse}>
                    <DialogTrigger asChild>
                      <Button size="sm">
                        <Plus className="h-4 w-4 mr-2" />
                        Add Warehouse
                      </Button>
                    </DialogTrigger>
                    <DialogContent className="max-w-md">
                      <DialogHeader>
                        <DialogTitle>Add New Warehouse</DialogTitle>
                      </DialogHeader>
                      <div className="space-y-4">
                        <div className="space-y-2">
                          <Label htmlFor="warehouse_name">Warehouse Name *</Label>
                          <Input
                            id="warehouse_name"
                            value={warehouseForm.warehouse_name}
                            onChange={(e) => setWarehouseForm({...warehouseForm, warehouse_name: e.target.value})}
                          />
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="warehouse_address">Address *</Label>
                          <Textarea
                            id="warehouse_address"
                            value={warehouseForm.address}
                            onChange={(e) => setWarehouseForm({...warehouseForm, address: e.target.value})}
                          />
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="contact_person">Contact Person</Label>
                          <Input
                            id="contact_person"
                            value={warehouseForm.contact_person}
                            onChange={(e) => setWarehouseForm({...warehouseForm, contact_person: e.target.value})}
                          />
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="warehouse_contact">Contact Number</Label>
                          <Input
                            id="warehouse_contact"
                            value={warehouseForm.contact_number}
                            onChange={(e) => setWarehouseForm({...warehouseForm, contact_number: e.target.value})}
                          />
                        </div>
                        <Button onClick={handleCreateWarehouse} className="w-full">
                          Create Warehouse
                        </Button>
                      </div>
                    </DialogContent>
                  </Dialog>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="customer-select">Select Customer</Label>
                  <Select value={selectedCustomerId} onValueChange={setSelectedCustomerId}>
                    <SelectTrigger>
                      <SelectValue placeholder="Choose a customer to view warehouses" />
                    </SelectTrigger>
                    <SelectContent>
                      {customers.filter(c => c.is_active).map((customer) => (
                        <SelectItem key={customer.id} value={customer.id}>
                          {customer.customer_code} - {customer.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {selectedCustomerId ? (
                  warehouses.length > 0 ? (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Warehouse</TableHead>
                          <TableHead>Contact</TableHead>
                          <TableHead>Status</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {warehouses.map((warehouse) => (
                          <TableRow key={warehouse.id}>
                            <TableCell>
                              <div>
                                <div className="font-medium">{warehouse.warehouse_name}</div>
                                <div className="text-sm text-muted-foreground">{warehouse.address}</div>
                              </div>
                            </TableCell>
                            <TableCell>
                              <div className="text-sm">
                                <div>{warehouse.contact_person}</div>
                                <div className="text-muted-foreground">{warehouse.contact_number}</div>
                              </div>
                            </TableCell>
                            <TableCell>
                              <Badge variant={warehouse.is_active ? "default" : "secondary"}>
                                {warehouse.is_active ? "Active" : "Inactive"}
                              </Badge>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  ) : (
                    <div className="text-center text-muted-foreground py-8">
                      <MapPin className="h-12 w-12 mx-auto mb-4 opacity-50" />
                      <p>No warehouse is entered for this customer yet</p>
                    </div>
                  )
                ) : (
                  <div className="text-center text-muted-foreground py-8">
                    <MapPin className="h-12 w-12 mx-auto mb-4 opacity-50" />
                    <p>Click a customer to see its warehouses</p>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </DashboardLayout>
  );
};

export default CustomersManagement;

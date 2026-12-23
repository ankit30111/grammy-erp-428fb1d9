
import { useCallback, useMemo, useState } from "react";
import { DashboardLayout } from "@/components/Layout/DashboardLayout";
import { PageHeader } from "@/components/shell/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Ban, Plus, Edit, RotateCcw, Trash2, Search, X } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { 
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger, 
  SelectValue 
} from "@/components/ui/select";
import { format, addMonths } from "date-fns";
import { useCustomers } from "@/hooks/useCustomers";
import { useFinishedGoodParts } from "@/hooks/useProducts";
import { useProjections, useCreateProjection, useDeleteProjection, useUpdateProjection } from "@/hooks/useProjections";
import { EditProjectionDialog } from "@/components/Projections/EditProjectionDialog";
import { ProjectionGrid } from "@/components/Projections/ProjectionGrid";
import { useBrands, usePartCategories } from "@/hooks/usePartCategories";

const ALL = "all";
type Filters = { brand: string; category: string; month: string; customer: string; search: string };
const NO_FILTERS: Filters = { brand: ALL, category: ALL, month: ALL, customer: ALL, search: "" };

// Generate the next 12 months
const generateMonths = () => {
  const months = [];
  const today = new Date();
  
  for (let i = 0; i < 12; i++) {
    const date = addMonths(today, i);
    const monthYear = format(date, "MMM yyyy");
    const value = format(date, "yyyy-MM");
    months.push({ label: monthYear, value });
  }
  
  return months;
};

const months = generateMonths();

const Projection = () => {
  const [newProjection, setNewProjection] = useState({
    customer_id: "",
    part_id: "",
    quantity: "",
    month: "",
  });
  const [editingProjection, setEditingProjection] = useState<any>(null);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const { toast } = useToast();

  // Fetch data from database
  const { data: customers, isLoading: customersLoading } = useCustomers();
  const { data: products, isLoading: productsLoading } = useFinishedGoodParts();
  const { data: projections, isLoading: projectionsLoading } = useProjections();
  const { categories } = usePartCategories();
  const { brands } = useBrands();
  const createProjection = useCreateProjection();
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [view, setView] = useState<"grid" | "list">("grid");
  const setFilter = (key: keyof Filters, value: string) => setFilters((f) => ({ ...f, [key]: value }));
  const filtersOn = JSON.stringify(filters) !== JSON.stringify(NO_FILTERS);

  const brandName = useCallback((code?: string | null) => (code ? brands.find((b) => b.letter === code)?.name ?? code : ""), [brands]);
  const categoryName = (code?: string | null) => (code ? categories.find((c) => c.prefix === code)?.name ?? code : "");

  // Filter choices come from the projections themselves, so every choice shows at least one row.
  const options = useMemo(() => {
    const rows = (projections ?? []) as any[];
    const uniq = (vals: (string | null | undefined)[]) => [...new Set(vals.filter(Boolean) as string[])];
    return {
      brands: uniq(rows.map((r) => r.parts?.brand)).sort(),
      categories: uniq(rows.map((r) => r.parts?.category)).sort(),
      months: uniq(rows.map((r) => String(r.month ?? "").slice(0, 7))).sort(),
      customers: uniq(rows.map((r) => r.customers?.id)).map((id) => ({ id, name: rows.find((r) => r.customers?.id === id)?.customers?.name ?? "" }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  }, [projections]);

  // Earliest month first (the list arrives in that order); within a month, by finished good code.
  const shown = useMemo(() => {
    const q = filters.search.trim().toLowerCase();
    return ((projections ?? []) as any[])
      .filter((r) =>
        (filters.brand === ALL || r.parts?.brand === filters.brand) &&
        (filters.category === ALL || r.parts?.category === filters.category) &&
        (filters.month === ALL || String(r.month ?? "").startsWith(filters.month)) &&
        (filters.customer === ALL || r.customers?.id === filters.customer) &&
        (!q || `${r.parts?.part_code ?? ""} ${r.parts?.name ?? ""}`.toLowerCase().includes(q)))
      .sort((a, b) => String(a.month).localeCompare(String(b.month)) || String(a.parts?.part_code ?? "").localeCompare(String(b.parts?.part_code ?? "")));
  }, [projections, filters]);
  // A cancelled projection stays in the list and counts for nothing.
  const active = useMemo(() => shown.filter((r) => r.status !== "CANCELLED"), [shown]);
  const shownQty = active.reduce((n, r) => n + (Number(r.quantity) || 0), 0);
  const deleteProjection = useDeleteProjection();
  const updateProjection = useUpdateProjection();
  const setCancelled = (p: any, cancel: boolean) => updateProjection.mutate({ id: p.id, updates: { status: cancel ? "CANCELLED" : "NEW" } }, {
    onSuccess: () => toast({ title: cancel ? "Projection cancelled" : "Projection is back", description: `${p.parts?.part_code} for ${p.customers?.name}, ${formatMonth(p.month)}` }),
    onError: (e: any) => toast({ title: "That could not be saved", description: e?.message, variant: "destructive" }),
  });

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setNewProjection((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const handleSelectChange = (name: string, value: string) => {
    setNewProjection((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const handleAddProjection = async () => {
    // Validate inputs
    if (!newProjection.customer_id || !newProjection.part_id || !newProjection.quantity || !newProjection.month) {
      toast({
        title: "Missing fields",
        description: "Please fill in all required fields",
        variant: "destructive",
      });
      return;
    }

    try {
      await createProjection.mutateAsync({
        customer_id: newProjection.customer_id,
        part_id: newProjection.part_id,
        quantity: parseInt(newProjection.quantity),
        month: `${newProjection.month}-01`,
      });

      // Reset form
      setNewProjection({
        customer_id: "",
        part_id: "",
        quantity: "",
        month: "",
      });

      toast({
        title: "Projection added",
        description: "New customer projection has been added successfully",
      });
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to add projection. Please try again.",
        variant: "destructive",
      });
    }
  };

  const handleEditProjection = (projection: any) => {
    setEditingProjection(projection);
    setIsEditDialogOpen(true);
  };

  const handleDeleteProjection = async (projectionId: string) => {
    if (window.confirm("Are you sure you want to delete this projection?")) {
      try {
        await deleteProjection.mutateAsync(projectionId);
        toast({
          title: "Projection deleted",
          description: "Customer projection has been deleted successfully",
        });
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : "Failed to delete projection. Please try again.";
        toast({
          title: "Cannot delete projection",
          description: errorMessage,
          variant: "destructive",
        });
      }
    }
  };

  // Format month for display
  const formatMonth = (monthValue: string) => {
    if (!monthValue) return "";
    try {
      return format(new Date(monthValue), "MMM yyyy");
    } catch {
      return monthValue;
    }
  };

  return (
    <DashboardLayout>
      <PageHeader title="Projections" />
      <div className="grid gap-4 pt-4 md:gap-6">


        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Plus size={20} className="text-primary" />
              Add New Projection
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label htmlFor="customer" className="text-sm font-medium mb-1 block">
                  Customer
                </label>
                <Select
                  value={newProjection.customer_id}
                  onValueChange={(value) => handleSelectChange("customer_id", value)}
                  disabled={customersLoading}
                >
                  <SelectTrigger id="customer">
                    <SelectValue placeholder={customersLoading ? "Loading..." : "Select customer"} />
                  </SelectTrigger>
                  <SelectContent>
                    {customers?.map((customer) => (
                      <SelectItem key={customer.id} value={customer.id}>
                        {customer.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label htmlFor="product" className="text-sm font-medium mb-1 block">
                  Finished Good
                </label>
                <Select
                  value={newProjection.part_id}
                  onValueChange={(value) => handleSelectChange("part_id", value)}
                  disabled={productsLoading}
                >
                  <SelectTrigger id="product">
                    <SelectValue placeholder={productsLoading ? "Loading..." : "Select finished good"} />
                  </SelectTrigger>
                  <SelectContent>
                    {products?.map((product) => (
                      <SelectItem key={product.id} value={product.id}>
                        {product.part_code} — {product.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label htmlFor="quantity" className="text-sm font-medium mb-1 block">
                  Quantity
                </label>
                <Input
                  id="quantity"
                  name="quantity"
                  type="number"
                  min="1"
                  value={newProjection.quantity}
                  onChange={handleInputChange}
                  placeholder="Required quantity"
                />
              </div>
              <div>
                <label htmlFor="deliveryMonth" className="text-sm font-medium mb-1 block">
                  Delivery Month
                </label>
                <Select
                  value={newProjection.month}
                  onValueChange={(value) => handleSelectChange("month", value)}
                >
                  <SelectTrigger id="deliveryMonth">
                    <SelectValue placeholder="Select month" />
                  </SelectTrigger>
                  <SelectContent>
                    {months.map((month) => (
                      <SelectItem key={month.value} value={month.value}>
                        {month.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="md:col-span-2 lg:col-span-4 flex justify-end mt-2">
                <Button 
                  onClick={handleAddProjection}
                  disabled={createProjection.isPending}
                >
                  {createProjection.isPending ? "Adding..." : "Add Projection"}
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-3">
                <CardTitle>Current Projections</CardTitle>
                <div className="pill-tabs w-auto" role="tablist" aria-label="View">
                  {(["grid", "list"] as const).map((v) => (
                    <button key={v} type="button" role="tab" aria-selected={view === v}
                      className={`pill-tab ${view === v ? "active" : ""}`} onClick={() => setView(v)}>
                      {v === "grid" ? "Model × month" : "List"}
                    </button>
                  ))}
                </div>
              </div>
              {!projectionsLoading && (
                <span className="text-sm text-muted-foreground">
                  {shown.length} of {projections?.length ?? 0} · {shownQty.toLocaleString("en-IN")} pcs
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-[minmax(0,1.4fr)_repeat(4,minmax(0,1fr))_auto]">
              <div className="relative col-span-2 sm:col-span-3 lg:col-span-1">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input className="pl-9" placeholder="Search code or name" value={filters.search}
                  onChange={(e) => setFilter("search", e.target.value)} aria-label="Search finished good" />
              </div>
              <Select value={filters.brand} onValueChange={(v) => setFilter("brand", v)}>
                <SelectTrigger aria-label="Brand"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All brands</SelectItem>
                  {options.brands.map((b) => <SelectItem key={b} value={b}>{brandName(b)}</SelectItem>)}
                </SelectContent>
              </Select>
              <Select value={filters.category} onValueChange={(v) => setFilter("category", v)}>
                <SelectTrigger aria-label="Category"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All categories</SelectItem>
                  {options.categories.map((c) => <SelectItem key={c} value={c}>{categoryName(c)}</SelectItem>)}
                </SelectContent>
              </Select>
              <Select value={filters.month} onValueChange={(v) => setFilter("month", v)}>
                <SelectTrigger aria-label="Month"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All months</SelectItem>
                  {options.months.map((m) => <SelectItem key={m} value={m}>{formatMonth(`${m}-01`)}</SelectItem>)}
                </SelectContent>
              </Select>
              <Select value={filters.customer} onValueChange={(v) => setFilter("customer", v)}>
                <SelectTrigger aria-label="Customer"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All customers</SelectItem>
                  {options.customers.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                </SelectContent>
              </Select>
              <Button variant="ghost" className="col-span-2 sm:col-span-1" disabled={!filtersOn} onClick={() => setFilters(NO_FILTERS)}>
                <X className="mr-1 h-4 w-4" /> Clear
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {projectionsLoading ? (
              <div className="text-center py-4">Loading projections...</div>
            ) : view === "grid" && active.length > 0 ? (
              <ProjectionGrid rows={active} brandName={brandName}
                onOpen={(partCode, month) => { setFilters({ ...NO_FILTERS, search: partCode, month }); setView("list"); }} />
            ) : (
              <div className="overflow-x-auto">
              <Table className="min-w-[52rem] [&_td]:px-3 [&_th]:px-3">
                <TableHeader>
                  <TableRow>
                    <TableHead className="min-w-[9rem]">Customer</TableHead>
                    <TableHead className="min-w-[12rem]">Finished Good</TableHead>
                    <TableHead className="text-right">Projected</TableHead>
                    <TableHead className="text-right">Scheduled</TableHead>
                    <TableHead className="text-right">Vouchered</TableHead>
                    <TableHead className="text-right">Remaining</TableHead>
                    <TableHead>Month</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="w-24"><span className="sr-only">Actions</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shown.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={9} className="py-6 text-center text-muted-foreground">
                        {filtersOn ? "No projection matches these filters." : "No projections yet."}
                      </TableCell>
                    </TableRow>
                  )}
                  {shown.map((projection: any) => {
                    const scheduledQty = Number(projection.scheduled_quantity) || 0;
                    const voucheredQty = Number(projection.vouchered_quantity) || 0;
                    const remainingQty = Math.max(0, Number(projection.quantity) - scheduledQty);

                    return (
                      <TableRow key={projection.id} className={projection.status === "CANCELLED" ? "opacity-60" : undefined}>
                        <TableCell className="font-medium">
                          {projection.customers?.name}
                        </TableCell>
                        <TableCell>
                          {projection.parts?.part_code ? (
                            <span className="block w-fit whitespace-nowrap rounded bg-muted px-1 font-mono text-xs">{projection.parts.part_code}</span>
                          ) : null}
                          {projection.parts?.name}
                          {(projection.parts?.category || projection.parts?.brand) && (
                            <span className="block text-xs text-muted-foreground">
                              {[categoryName(projection.parts?.category), brandName(projection.parts?.brand)].filter(Boolean).join(" · ")}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{Number(projection.quantity).toLocaleString("en-IN")}</TableCell>
                        <TableCell className="text-right tabular-nums">{scheduledQty.toLocaleString("en-IN")}</TableCell>
                        <TableCell className="text-right tabular-nums">{voucheredQty.toLocaleString("en-IN")}</TableCell>
                        <TableCell className={`text-right tabular-nums ${remainingQty > 0 ? "text-warning font-medium" : "text-success"}`}>
                          {remainingQty.toLocaleString("en-IN")}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">{formatMonth(projection.month)}</TableCell>
                        <TableCell>
                          <span className={`px-2 py-1 rounded-full text-xs ${
                            projection.status === "New" ? "bg-accent text-primary" : 
                            projection.status === "Confirmed" ? "bg-success-wash text-success" : 
                            "bg-muted text-foreground"
                          }`}>
                            {projection.status === "CANCELLED" ? "Cancelled" : projection.status === "NEW" ? "New" : projection.status}
                          </span>
                        </TableCell>
                        <TableCell>
                          <div className="flex justify-end gap-1.5">
                            <Button
                              size="icon"
                              variant="outline"
                              className="h-8 w-8"
                              aria-label="Edit projection"
                              onClick={() => handleEditProjection(projection)}
                            >
                              <Edit className="h-4 w-4" />
                            </Button>
                            <Button
                              size="icon"
                              variant="outline"
                              className="h-8 w-8"
                              aria-label={projection.status === "CANCELLED" ? "Bring projection back" : "Cancel projection"}
                              title={projection.status === "CANCELLED" ? "Bring back" : "Cancel"}
                              disabled={updateProjection.isPending}
                              onClick={() => setCancelled(projection, projection.status !== "CANCELLED")}
                            >
                              {projection.status === "CANCELLED" ? <RotateCcw className="h-4 w-4" /> : <Ban className="h-4 w-4" />}
                            </Button>
                            <Button
                              size="icon"
                              variant="outline"
                              className="h-8 w-8"
                              aria-label="Delete projection"
                              onClick={() => handleDeleteProjection(projection.id)}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
              </div>
            )}
          </CardContent>
        </Card>

        <EditProjectionDialog
          projection={editingProjection}
          isOpen={isEditDialogOpen}
          onClose={() => {
            setIsEditDialogOpen(false);
            setEditingProjection(null);
          }}
        />
      </div>
    </DashboardLayout>
  );
};

export default Projection;

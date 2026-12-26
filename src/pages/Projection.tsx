import { createPortal } from "react-dom";
import { ExcelButton } from "@/components/ui/list-tools";
import { SortHead } from "@/components/ui/sort-head";
import { sortRows } from "@/lib/sortRows";
import { CloseNote } from "@/components/ui/close-note";
import { find, textOf } from "@/lib/find";
import { useCallback, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { DashboardLayout } from "@/components/Layout/DashboardLayout";
import { PageHeader } from "@/components/shell/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Ban, ClipboardList, Edit, FileCheck2, RotateCcw, Trash2, Search, X } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { 
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger, 
  SelectValue 
} from "@/components/ui/select";
import { format } from "date-fns";
import { useAuth } from "@/contexts/AuthContext";
import { useCustomerPos } from "@/hooks/useCustomerPos";
import { usePlans } from "@/hooks/usePlans";
import { useProjections, useDeleteProjection, useUpdateProjection } from "@/hooks/useProjections";
import { EditProjectionDialog } from "@/components/Projections/EditProjectionDialog";
import { ForecastForm } from "@/components/Projections/ForecastForm";
import { Confirmed, ProjectionGrid } from "@/components/Projections/ProjectionGrid";
import { useCanPlanSales } from "@/components/Projections/CustomerPos";
import { CustomerPoForm } from "@/components/Projections/CustomerPoForm";
import { PlanForm } from "@/components/Plans/PlanForm";
import { Segmented } from "@/components/ui/segmented";
import { useBrands, usePartCategories } from "@/hooks/usePartCategories";
import { Loading } from "@/components/ui/meter";

const ALL = "all";
type Filters = { brand: string; category: string; month: string; customer: string; search: string };
const NO_FILTERS: Filters = { brand: ALL, category: ALL, month: ALL, customer: ALL, search: "" };

const leftOf = (r: any) => Math.max(0, Number(r.quantity) - (Number(r.scheduled_quantity) || 0));

const Projection = () => {
  const [editingProjection, setEditingProjection] = useState<any>(null);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const { toast } = useToast();

  // Fetch data from database
  const { data: projections, isLoading: projectionsLoading } = useProjections();
  const { categories } = usePartCategories();
  const { brands } = useBrands();
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [view, setView] = useState<"grid" | "list">("grid");
  const [tools, setTools] = useState<HTMLElement | null>(null);
  const setFilter = (key: keyof Filters, value: string) => setFilters((f) => ({ ...f, [key]: value }));
  const filtersOn = JSON.stringify(filters) !== JSON.stringify(NO_FILTERS);

  const brandName = useCallback((code?: string | null) => (code ? brands.find((b) => b.letter === code)?.name ?? code : ""), [brands]);
  const categoryName = (code?: string | null) => (code ? categories.find((c) => c.prefix === code)?.name ?? code : "");

  const { data: customerPos = [] } = useCustomerPos(), { data: plans = [] } = usePlans();
  // Filter choices come from the projections and customer POs themselves, so every choice shows at least one row.
  const options = useMemo(() => {
    const rows = [...((projections ?? []) as any[]), ...customerPos.filter((po) => po.status !== "CANCELLED").flatMap((po) => po.lines.map((l) => ({ parts: l.parts, month: l.due_on, customers: po.customers })))] as any[];
    const uniq = (vals: (string | null | undefined)[]) => [...new Set(vals.filter(Boolean) as string[])];
    return {
      brands: uniq(rows.map((r) => r.parts?.brand)).sort(),
      categories: uniq(rows.map((r) => r.parts?.category)).sort(),
      months: uniq(rows.map((r) => String(r.month ?? "").slice(0, 7))).sort(),
      customers: uniq(rows.map((r) => r.customers?.id)).map((id) => ({ id, name: rows.find((r) => r.customers?.id === id)?.customers?.name ?? "" }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  }, [projections, customerPos]);

  const [sort, setSort] = useState("");
  // Earliest month first (the list arrives in that order); within a month, by finished good code.
  const { shown, close } = useMemo(() => {
    const { rows, close } = find(((projections ?? []) as any[])
      .filter((r) =>
        (filters.brand === ALL || r.parts?.brand === filters.brand) &&
        (filters.category === ALL || r.parts?.category === filters.category) &&
        (filters.month === ALL || String(r.month ?? "").startsWith(filters.month)) &&
        (filters.customer === ALL || r.customers?.id === filters.customer)), filters.search, (r) => textOf(r.parts?.part_code, r.parts?.name));
    const byMonth = [...rows].sort((a, b) => String(a.month).localeCompare(String(b.month)) || String(a.parts?.part_code ?? "").localeCompare(String(b.parts?.part_code ?? "")));
    return { close, shown: sortRows(byMonth, sort, (r, key) => (key === "customer" ? r.customers?.name : key === "code" ? r.parts?.part_code : key === "projected" ? Number(r.quantity) : key === "remaining" ? leftOf(r) : key === "status" ? r.status : r.month)) };
  }, [projections, filters, sort]);
  // A cancelled projection stays in the list and counts for nothing.
  const active = useMemo(() => shown.filter((r) => r.status !== "CANCELLED"), [shown]);
  const shownQty = active.reduce((n, r) => n + (Number(r.quantity) || 0), 0);
  // What customers have confirmed, and what is already in a production plan, for the same filters.
  const confirmed = useMemo<Confirmed[]>(() => {
    // a PO that is delivered was still confirmed
    const lines = customerPos.filter((po) => po.status !== "CANCELLED" && (filters.customer === ALL || po.customer_id === filters.customer)).flatMap((po) => po.lines
      // boards and other parts sold on their own too: they stand below the models
      .filter((l) => l.parts && (filters.brand === ALL || l.parts.brand === filters.brand) && (filters.category === ALL || l.parts.category === filters.category)
        && (filters.month === ALL || l.due_on.startsWith(filters.month)))
      .map((l) => ({ part: { ...l.parts!, id: l.part_id }, month: l.due_on.slice(0, 7), quantity: Number(l.quantity), customer: { id: po.customer_id, name: po.customers?.name ?? "" }, po: { id: po.id, number: po.po_number } })));
    return find(lines, filters.search, (l) => `${l.part.part_code} ${l.part.name}`).rows;
  }, [customerPos, filters]);
  const inPlans = useMemo(() => {
    const by = new Map<string, number>();
    for (const p of plans) if (p.status === "OPEN") by.set(p.part_id, (by.get(p.part_id) ?? 0) + Number(p.quantity));
    return by;
  }, [plans]);
  const { canAccessModule } = useAuth() as any;
  const can = { edit: canAccessModule("planning"), logPo: useCanPlanSales(), plan: canAccessModule("planning") || canAccessModule("purchase") };
  const [po, setPo] = useState<{ customer_id: string; part_id: string; quantity: number } | null>(null);
  const [plan, setPlan] = useState<{ part: string; qty: number; month: string } | null>(null);
  const deleteProjection = useDeleteProjection();
  const updateProjection = useUpdateProjection();
  const setCancelled = (p: any, cancel: boolean) => updateProjection.mutate({ id: p.id, updates: { status: cancel ? "CANCELLED" : "NEW" } }, {
    onSuccess: () => toast({ title: cancel ? "Projection cancelled" : "Projection is back", description: `${p.parts?.part_code} for ${p.customers?.name}, ${formatMonth(p.month)}` }),
    onError: (e: any) => toast({ title: "That could not be saved", description: e?.message, variant: "destructive" }),
  });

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
      <PageHeader title="Projections" actions={
        <>
          <Button variant="outline" asChild><Link to="/customer-pos"><FileCheck2 className="h-4 w-4" /> Customer POs</Link></Button>
          <Button variant="outline" asChild><Link to="/plans"><ClipboardList className="h-4 w-4" /> Production plans</Link></Button>
        </>
      } />
      <div className="grid gap-4 md:gap-6">
        {can.edit && <ForecastForm />}

        <Card>
          <CardHeader className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-3">
                <CardTitle>Current projections</CardTitle>
                <Segmented label="View" value={view} onChange={setView} options={[["grid", "Model × month"], ["list", "List"]]} />
              </div>
              <div className="flex items-center gap-3">
                {!projectionsLoading && (
                  <span className="text-sm text-muted-foreground">
                    {shown.length} of {projections?.length ?? 0}, {shownQty.toLocaleString("en-IN")} pcs
                  </span>
                )}
                <span ref={setTools} className="contents" />
              </div>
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
          <CardContent className="space-y-3">
            <CloseNote show={close && shown.length > 0} q={filters.search} />
            {projectionsLoading ? (
              <Loading className="justify-center py-4">Loading projections…</Loading>
            ) : view === "grid" && (active.length > 0 || confirmed.length > 0) ? (
              <ProjectionGrid tools={tools} rows={active} confirmed={confirmed} inPlans={inPlans} brandName={brandName} can={can}
                onLogPo={(part_id, customer_id, quantity) => setPo({ part_id, customer_id, quantity })}
                onPlan={(part, month, qty) => setPlan({ part, qty, month })}
                onOpen={(partCode, month) => { setFilters({ ...NO_FILTERS, search: partCode, month }); setView("list"); }} />
            ) : (
              <>
              {shown.length > 0 && tools && createPortal(<ExcelButton name="Projections" header={["Customer", "Part code", "Product", "Category", "Brand", "Projected", "Scheduled", "Vouchered", "Remaining", "Month", "Status"]}
                rows={() => shown.map((r) => [r.customers?.name, r.parts?.part_code, r.parts?.name, categoryName(r.parts?.category), brandName(r.parts?.brand), Number(r.quantity), Number(r.scheduled_quantity) || 0, Number(r.vouchered_quantity) || 0, leftOf(r), formatMonth(r.month), String(r.status ?? "").toLowerCase()])} />, tools)}
              <div className="overflow-x-auto">
              <Table className="min-w-[52rem] [&_td]:px-3 [&_th]:px-3">
                <TableHeader>
                  <TableRow>
                    <SortHead name="customer" sort={sort} onSort={setSort} className="min-w-[9rem]">Customer</SortHead>
                    <SortHead name="code" sort={sort} onSort={setSort} className="min-w-[12rem]">Finished Good</SortHead>
                    <SortHead name="projected" down sort={sort} onSort={setSort} className="text-right">Projected</SortHead>
                    <TableHead className="text-right">Scheduled</TableHead>
                    <TableHead className="text-right">Vouchered</TableHead>
                    <SortHead name="remaining" down sort={sort} onSort={setSort} className="text-right">Remaining</SortHead>
                    <SortHead name="month" sort={sort} onSort={setSort}>Month</SortHead>
                    <SortHead name="status" sort={sort} onSort={setSort}>Status</SortHead>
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
                    const remainingQty = leftOf(projection);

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
              </>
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
        {po && <CustomerPoForm preset={po} onClose={() => setPo(null)} />}
        {plan && <PlanForm preset={plan} onClose={() => setPlan(null)} />}
      </div>
    </DashboardLayout>
  );
};

export default Projection;

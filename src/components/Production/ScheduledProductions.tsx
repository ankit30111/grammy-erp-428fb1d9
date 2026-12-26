import { ExcelButton } from "@/components/ui/list-tools";
import { SortHead } from "@/components/ui/sort-head";
import { sortRows } from "@/lib/sortRows";
import { find, textOf } from "@/lib/find";
import { CloseNote } from "@/components/ui/close-note";
import { Input } from "@/components/ui/input";
import { dmy } from "@/hooks/usePlans";
import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Calendar, Package, Eye } from "lucide-react";
import { format } from "date-fns";
import ProductionVoucherDetailView from "./ProductionVoucherDetailView";
import { Loading } from "@/components/ui/meter";

const ScheduledProductions = () => {
  const [selectedProduction, setSelectedProduction] = useState<any>(null);

  // Fetch all production orders that are not completed
  const { data: productionOrders = [], isLoading, error } = useQuery({
    queryKey: ["scheduled-production-orders"],
    queryFn: async () => {
      console.log("🔍 Fetching all production orders...");
      
      const { data, error } = await supabase
        .from("production_orders")
        .select(`
          *,
          parts!part_id (
            id,
            name,
            part_code
          ),
          production_order_lines (
            production_lines (
              name
            )
          ),
          production_schedules!production_schedule_id (
            production_lines (
              name
            ),
            scheduled_date,
            production_plans ( plan_number ),
            projections!projection_id (
              customers!customer_id (
                name
              )
            )
          )
        `)
        .not("status", "eq", "COMPLETED")
        .order("planned_date", { ascending: true });

      if (error) {
        console.error("❌ Error fetching production orders:", error);
        throw error;
      }

      console.log("📋 All production orders found:", data);
      console.log("📊 Production orders count:", data?.length || 0);
      
      return data || [];
    },
    refetchInterval: 5000, // Real-time updates
  });

  const STATUS: Record<string, string> = { PLANNED: "Scheduled", IN_PRODUCTION: "In Progress", KIT_PREPARED: "Kit Prepared", KIT_SENT: "Materials Sent", COMPLETED: "Pending OQC" };
  const getStatusBadge = (status: string) => <Badge variant={status === "IN_PRODUCTION" ? "default" : ["KIT_PREPARED", "KIT_SENT", "COMPLETED"].includes(status) ? "outline" : "secondary"}>{STATUS[status] ?? status}</Badge>;

  // A voucher can run on several lines — show all of them.
  const getProductionLineDisplay = (production: any) => {
    const orderLines = production?.production_order_lines;
    if (!Array.isArray(orderLines)) return "Not Assigned";

    const lines = Array.from(
      new Set(orderLines.map((row: any) => row?.production_lines?.name).filter(Boolean))
    );

    return lines.length > 0 ? lines.join(', ') : "Not Assigned";
  };

  const [q, setQ] = useState(""), [sort, setSort] = useState("");
  const forWhom = (p: any): string => p.production_schedules?.projections?.customers?.name || p.production_schedules?.production_plans?.plan_number || "Stock build";
  const { rows: found, close } = find(productionOrders as any[], q, (p) => textOf(p.voucher_number, p.parts?.part_code, p.parts?.name, forWhom(p), getProductionLineDisplay(p), STATUS[p.status] ?? p.status));
  const shown = sortRows(found, sort, (p, key) => (key === "product" ? p.parts?.name : key === "code" ? p.parts?.part_code : key === "customer" ? forWhom(p) : key === "date" ? p.planned_date : key === "quantity" ? Number(p.quantity) : key === "status" ? STATUS[p.status] ?? p.status : p.voucher_number));

  if (isLoading) {
    return (
      <Loading className="justify-center py-10">Loading scheduled productions…</Loading>
    );
  }

  if (error) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Calendar className="h-5 w-5" />
            Scheduled Productions - Error
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="text-center py-8 text-destructive">
            <p>Error loading production orders: {error.message}</p>
            <p className="text-sm mt-1">Please check the console for more details</p>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <>
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
          <CardTitle className="flex items-center gap-2">
            <Calendar className="h-5 w-5" />
            Scheduled Productions
          </CardTitle>
          {productionOrders.length > 0 && <div className="flex w-full items-center gap-2 sm:w-auto">
            <Input aria-label="Search scheduled productions" className="min-w-0 flex-1 sm:w-64" placeholder="Voucher, product, customer or line" value={q} onChange={(e) => setQ(e.target.value)} />
            {shown.length > 0 && <ExcelButton name="Scheduled productions" header={["Voucher", "Part code", "Product", "Customer or plan", "Scheduled", "Quantity", "Lines", "Status"]} rows={() => shown.map((p) => [p.voucher_number, p.parts?.part_code, p.parts?.name, forWhom(p), p.planned_date ? dmy(p.planned_date) : "", Number(p.quantity), getProductionLineDisplay(p), STATUS[p.status] ?? p.status])} />}
          </div>}
        </CardHeader>
        <CardContent>
          <CloseNote show={close} q={q} className="pb-3" />
          {productionOrders.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <p>No scheduled productions found</p>
              <p className="text-sm mt-1">Production orders will appear here when scheduled</p>
            </div>
          ) : shown.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">No production matches.</p> : (
            <Table>
              <TableHeader>
                <TableRow>
                  <SortHead name="number" down sort={sort} onSort={setSort}>Voucher</SortHead>
                  <SortHead name="product" sort={sort} onSort={setSort}>Product</SortHead>
                  <SortHead name="code" sort={sort} onSort={setSort}>Code</SortHead>
                  <SortHead name="customer" sort={sort} onSort={setSort}>Customer</SortHead>
                  <SortHead name="date" sort={sort} onSort={setSort}>Date</SortHead>
                  <SortHead name="quantity" down sort={sort} onSort={setSort}>Quantity</SortHead>
                  <TableHead>Lines</TableHead>
                  <SortHead name="status" sort={sort} onSort={setSort}>Status</SortHead>
                  <TableHead>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((production) => (
                  <TableRow key={production.id}>
                    <TableCell className="font-medium">
                      {production.voucher_number}
                    </TableCell>
                    <TableCell>{production.parts?.name || 'N/A'}</TableCell>
                    <TableCell className="font-mono">
                      {production.parts?.part_code || 'N/A'}
                    </TableCell>
                    <TableCell>
                      {forWhom(production)}
                    </TableCell>
                    <TableCell>
                      {production.planned_date ? format(new Date(production.planned_date), "MMM dd, yyyy") : 'N/A'}
                    </TableCell>
                    <TableCell className="font-medium">{production.quantity}</TableCell>
                    <TableCell className="max-w-xs">
                      <div className="text-sm">
                        {getProductionLineDisplay(production)}
                      </div>
                    </TableCell>
                    <TableCell>{getStatusBadge(production.status)}</TableCell>
                    <TableCell>
                      <div className="flex gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setSelectedProduction(production)}
                          className="gap-1"
                        >
                          <Eye className="h-3 w-3" />
                          View
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Enhanced Production Voucher Detail View */}
      {selectedProduction && (
        <ProductionVoucherDetailView
          production={selectedProduction}
          isOpen={!!selectedProduction}
          onClose={() => setSelectedProduction(null)}
        />
      )}
    </>
  );
};

export default ScheduledProductions;

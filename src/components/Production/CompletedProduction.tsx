import { ExcelButton } from "@/components/ui/list-tools";
import { SortHead } from "@/components/ui/sort-head";
import { sortRows } from "@/lib/sortRows";
import { dmy } from "@/hooks/usePlans";
import { find, textOf } from "@/lib/find";
import { CloseNote } from "@/components/ui/close-note";
import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Search, CheckCircle, Calendar, Package, Undo2 } from "lucide-react";
import { ReturnToStoreDialog } from "@/components/Production/ReturnToStoreDialog";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { format } from "date-fns";
import { Loading } from "@/components/ui/meter";

const CompletedProduction = () => {
  const [searchTerm, setSearchTerm] = useState("");
  const [returning, setReturning] = useState<any>(null);

  // Fetch completed production orders
  const { data: completedProduction = [], isLoading } = useQuery({
    queryKey: ["completed-production-orders"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("production_orders")
        .select(`
          *,
          parts!part_id ( name, part_code ),
          production_schedules!inner(
            *,
            projections(
              customers(name),
              parts(name, part_code)
            )
          )
        `)
        // schedule_status has no PENDING_OQC or OQC_APPROVED. Passing them made
        // Postgres reject the whole query, so this tab showed nothing at all -
        // including the COMPLETED orders it would have matched.
        .in("status", ["COMPLETED", "OQC_PASSED", "OQC_FAILED"])
        .order("updated_at", { ascending: false });
      
      if (error) throw error;
      return data || [];
    },
  });

  const [sort, setSort] = useState("");
  const { rows: found, close } = find(completedProduction, searchTerm, (o) => textOf(o.voucher_number, o.parts?.part_code, o.parts?.name, o.production_schedules?.projections?.customers?.name));

  const filteredProduction = sortRows(found, sort, (o, key) => (key === "product" ? o.parts?.name : key === "customer" ? o.production_schedules?.projections?.customers?.name : key === "quantity" ? Number(o.quantity) : key === "planned" ? o.planned_date : key === "done" ? o.updated_at : key === "status" ? o.status : o.voucher_number));

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'COMPLETED': return 'warning';   // produced, OQC not yet ruled
      case 'OQC_PASSED': return 'default';
      case 'OQC_FAILED': return 'destructive';
      default: return 'secondary';
    }
  };

  if (isLoading) {
    return (
      <Card>
        <CardContent className="p-0"><Loading className="justify-center py-10">Loading completed production…</Loading></CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2">
            Completed Production
          </CardTitle>
          <div className="flex w-full items-center gap-2 sm:w-auto"><div className="relative flex-1 sm:w-64">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search voucher, product, customer..."
              className="pl-9"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>{filteredProduction.length > 0 && <ExcelButton name="Completed production" header={["Voucher", "Part code", "Product", "Customer", "Quantity", "Scheduled", "Completed", "Status"]} rows={() => filteredProduction.map((o) => [o.voucher_number, o.parts?.part_code, o.parts?.name, o.production_schedules?.projections?.customers?.name ?? "Stock build", Number(o.quantity), dmy(o.planned_date), format(new Date(o.updated_at), "dd-MM-yyyy"), o.status.replace("_", " ").toLowerCase()])} />}</div>
        </div>
      </CardHeader>
      <CardContent>
        <CloseNote show={close} q={searchTerm} className="pb-3" />
        {filteredProduction.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground">
            <p>No completed production orders found</p>
            <p className="text-sm">Production orders will appear here once completed</p>
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <SortHead name="number" down sort={sort} onSort={setSort}>Voucher No.</SortHead>
                <SortHead name="product" sort={sort} onSort={setSort}>Product</SortHead>
                <SortHead name="customer" sort={sort} onSort={setSort}>Customer</SortHead>
                <SortHead name="quantity" down sort={sort} onSort={setSort}>Quantity</SortHead>
                <SortHead name="planned" down sort={sort} onSort={setSort}>Scheduled Date</SortHead>
                <SortHead name="done" down sort={sort} onSort={setSort}>Completion Date</SortHead>
                <SortHead name="status" sort={sort} onSort={setSort}>Status</SortHead>
                <TableHead>Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredProduction.map((order) => (
                <TableRow key={order.id}>
                  <TableCell className="font-mono font-medium">
                    {order.voucher_number}
                  </TableCell>
                  <TableCell>
                    <div>
                      <div className="font-medium">
                        {order.parts?.name}
                      </div>
                      <div className="text-sm text-muted-foreground">
                        {order.parts?.part_code}
                      </div>
                    </div>
                  </TableCell>
                  <TableCell>
                    {order.production_schedules?.projections?.customers?.name ?? "Stock build"}
                  </TableCell>
                  <TableCell className="font-medium">
                    {order.quantity.toLocaleString()}
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-1">
                      <Calendar className="h-4 w-4 text-muted-foreground" />
                      {format(new Date(order.planned_date), "MMM dd, yyyy")}
                    </div>
                  </TableCell>
                  <TableCell>
                    {format(new Date(order.updated_at), "MMM dd, yyyy")}
                  </TableCell>
                  <TableCell>
                    <Badge variant={getStatusColor(order.status) as any}>
                      {order.status.replace('_', ' ')}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <Button variant="outline" size="sm" className="gap-2" onClick={() => setReturning(order)}>
                      <Undo2 className="h-4 w-4" />
                      Return material
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
      {returning && <ReturnToStoreDialog order={returning} onClose={() => setReturning(null)} />}
    </Card>
  );
};

export default CompletedProduction;

import { ExcelButton } from "@/components/ui/list-tools";
import { SortHead } from "@/components/ui/sort-head";
import { sortRows } from "@/lib/sortRows";
import { find, textOf } from "@/lib/find";
import { CloseNote } from "@/components/ui/close-note";
import { Input } from "@/components/ui/input";
import { dmy } from "@/hooks/usePlans";
import { useState, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { TableEmpty } from "@/components/ui/table-state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Truck, FileText, Package } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";

interface PackedSpareOrder {
  id: string;
  spare_order_number: string;
  customer_id: string;
  order_date: string;
  status: string;
  notes?: string;
  customers: {
    id: string;
    customer_code: string;
    name: string;
  };
  spare_order_items: Array<{
    id: string;
    part_id: string;
    quantity: number;
    parts: {
      id: string;
      part_code: string;
      name: string;
      category: string;
    };
  }>;
}

const SpareDispatch = () => {
  const [packedOrders, setPackedOrders] = useState<PackedSpareOrder[]>([]);
  const { toast } = useToast();

  useEffect(() => {
    fetchPackedSpareOrders();
  }, []);

  const fetchPackedSpareOrders = async () => {
    const { data, error } = await supabase
      .from('spare_orders')
      .select(`
        id,
        spare_order_number,
        customer_id,
        order_date,
        status,
        notes,
        customers:customer_id (
          id,
          customer_code,
          name
        ),
        spare_order_items (
          id,
          part_id,
          quantity,
          parts:part_id (
            id,
            part_code,
            name,
            category
          )
        )
      `)
      .eq('status', 'PACKED')
      .order('created_at', { ascending: false });
    
    if (error) {
      console.error('Error fetching packed spare orders:', error);
    } else {
      setPackedOrders(data || []);
    }
  };

  const handleGenerateBill = async (orderId: string) => {
    try {
      // Update order status to DISPATCHED
      const { error } = await supabase
        .from('spare_orders')
        .update({ status: 'DISPATCHED' })
        .eq('id', orderId);

      if (error) throw error;

      toast({
        title: "Bill Generated",
        description: "Spare order has been marked as dispatched and bill generated",
      });

      // Refresh the list
      fetchPackedSpareOrders();
    } catch (error) {
      console.error('Error generating bill:', error);
      toast({
        title: "Error",
        description: "Failed to generate bill",
        variant: "destructive"
      });
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'PACKED': return 'bg-accent text-primary';
      case 'DISPATCHED': return 'bg-success-wash text-success';
      default: return 'bg-muted text-foreground';
    }
  };

  const [q, setQ] = useState(""), [sort, setSort] = useState("");
  const { rows: found, close } = find(packedOrders, q, (o) => textOf(o.spare_order_number, o.customers?.name));
  const shown = sortRows(found, sort, (o, key) => (key === "customer" ? o.customers?.name : key === "date" ? o.order_date : key === "items" ? o.spare_order_items.length : o.spare_order_number));

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
          <CardTitle className="flex items-center gap-2">
            Packed Spare Orders Ready for Dispatch
          </CardTitle>
          {packedOrders.length > 0 && <div className="flex w-full items-center gap-2 sm:w-auto">
            <Input aria-label="Search packed spare orders" className="flex-1 sm:w-64" placeholder="Order number or customer" value={q} onChange={(e) => setQ(e.target.value)} />
            {shown.length > 0 && <ExcelButton name="Packed spare orders" header={["Order", "Customer", "Order date", "Items", "Status"]} rows={() => shown.map((o) => [o.spare_order_number, o.customers?.name, dmy(o.order_date), o.spare_order_items.length, o.status.toLowerCase()])} />}
          </div>}
        </CardHeader>
        <CardContent>
          <CloseNote show={close} q={q} className="pb-3" />
          <Table>
            <TableHeader>
              <TableRow>
                <SortHead name="number" down sort={sort} onSort={setSort}>Order Number</SortHead>
                <SortHead name="customer" sort={sort} onSort={setSort}>Customer</SortHead>
                <SortHead name="date" sort={sort} onSort={setSort}>Order Date</SortHead>
                <SortHead name="items" down sort={sort} onSort={setSort}>Items</SortHead>
                <TableHead>Status</TableHead>
                <TableHead>Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {packedOrders.length > 0 && shown.length === 0 ? <TableEmpty columns={6} message="No packed order matches" /> : packedOrders.length === 0 ? (
                <TableEmpty
                  columns={6}
                  message="Nothing packed and waiting"
                  hint="Spare orders appear here once the store has packed them."
                />
              ) : shown.map((order) => (
                <TableRow key={order.id}>
                  <TableCell className="font-mono">{order.spare_order_number}</TableCell>
                  <TableCell>{order.customers.name}</TableCell>
                  <TableCell>{new Date(order.order_date).toLocaleDateString()}</TableCell>
                  <TableCell>
                    <div className="flex items-center gap-1">
                      <Package className="h-4 w-4" />
                      {order.spare_order_items.length} items
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge className={getStatusColor(order.status)}>
                      {order.status}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <Button
                      onClick={() => handleGenerateBill(order.id)}
                      size="sm"
                      className="flex items-center gap-1"
                    >
                      <FileText className="h-4 w-4" />
                      Generate Bill
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
};

export default SpareDispatch;

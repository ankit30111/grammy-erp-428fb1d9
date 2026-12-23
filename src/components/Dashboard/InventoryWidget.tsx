
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { Package2, AlertTriangle, ShoppingCart, Truck } from "lucide-react";
import { useRealTimeQuery } from "@/hooks/useRealTimeQuery";
import { useDashboardScope } from "@/contexts/DashboardScopeContext";

export const InventoryWidget = () => {
  const { scopePlantId } = useDashboardScope();
  const scopeKey = scopePlantId ?? "all";

  // Live stock value (main store) with real-time updates
  const { data: inventoryValue } = useRealTimeQuery({
    queryKey: ['inventory-value', scopeKey],
    queryFn: async () => {
      let q = supabase
        .from('stock_balance')
        .select('quantity, stock_locations!inner(code)')
        .eq('stock_locations.code', 'MAIN');
      if (scopePlantId) q = q.eq('plant_id', scopePlantId);
      const { data, error } = await q;
      if (error) throw error;
      const totalUnits = data?.reduce((sum, item: any) => sum + Number(item.quantity || 0), 0) || 0;
      return totalUnits;
    },
    tableName: 'stock_balance',
  });

  // Material shortages with real-time updates
  const { data: shortages } = useRealTimeQuery({
    queryKey: ['material-shortages-count', scopeKey],
    queryFn: async () => {
      // Counted in the database, on the same rule as the shortage list.
      const { data, error } = await (supabase as any).rpc('shortage_count', { p_plant: scopePlantId ?? null });
      if (error) throw error;
      return Number(data || 0);
    },
    tableName: 'stock_ledger',
  });

  // Open POs with real-time updates
  const { data: openPOs } = useRealTimeQuery({
    queryKey: ['open-pos', scopeKey],
    queryFn: async () => {
      let q = supabase
        .from('purchase_orders')
        .select('id')
        .in('status', ['PENDING_APPROVAL']);
      if (scopePlantId) q = q.eq('plant_id', scopePlantId);
      const { data, error } = await q;
      if (error) throw error;
      return data?.length || 0;
    },
    tableName: 'purchase_orders',
  });

  // Pending GRNs with real-time updates
  const { data: pendingGRNs } = useRealTimeQuery({
    queryKey: ['pending-grns-count', scopeKey],
    queryFn: async () => {
      let q = supabase.from('grn').select('id').eq('status', 'IQC_PENDING');
      if (scopePlantId) q = q.eq('plant_id', scopePlantId);
      const { data, error } = await q;
      if (error) throw error;
      return data?.length || 0;
    },
    tableName: 'grn',
  });

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-[14.5px] font-medium text-muted-foreground">Total Inventory</CardTitle>
          <Package2 className="h-4 w-4 text-muted-foreground" />
        </CardHeader>
        <CardContent>
          <div className="text-2xl font-bold">{inventoryValue?.toLocaleString() || 0}</div>
          <p className="text-xs text-muted-foreground">
            Total units in stock
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-[14.5px] font-medium text-muted-foreground">Material Shortages</CardTitle>
          <AlertTriangle className="h-4 w-4 text-muted-foreground" />
        </CardHeader>
        <CardContent>
          <div className="text-2xl font-bold text-destructive">{shortages || 0}</div>
          <p className="text-xs text-muted-foreground">
            Active shortages
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-[14.5px] font-medium text-muted-foreground">Open POs</CardTitle>
          <ShoppingCart className="h-4 w-4 text-muted-foreground" />
        </CardHeader>
        <CardContent>
          <div className="text-2xl font-bold text-primary">{openPOs || 0}</div>
          <p className="text-xs text-muted-foreground">
            Pending purchase orders
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-[14.5px] font-medium text-muted-foreground">Pending GRNs</CardTitle>
          <Truck className="h-4 w-4 text-muted-foreground" />
        </CardHeader>
        <CardContent>
          <div className="text-2xl font-bold text-warning">{pendingGRNs || 0}</div>
          <p className="text-xs text-muted-foreground">
            Awaiting receipt
          </p>
        </CardContent>
      </Card>
    </div>
  );
};


import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { Package, Clock, CheckCircle, AlertCircle } from "lucide-react";
import { format, startOfMonth, endOfMonth, isPast } from "date-fns";
import { useRealTimeQuery } from "@/hooks/useRealTimeQuery";
import { useMultiTableRealTime } from "@/hooks/useMultiTableRealTime";
import { useDashboardScope } from "@/contexts/DashboardScopeContext";

export const OrderFulfillmentWidget = () => {
  const { scopePlantId } = useDashboardScope();
  const scopeKey = scopePlantId ?? "all";

  // Monthly orders with real-time updates
  const { data: monthlyOrders } = useRealTimeQuery({
    queryKey: ['monthly-orders', scopeKey],
    queryFn: async () => {
      let q = supabase
        .from('production_orders')
        .select('*')
        .gte('created_at', startOfMonth(new Date()).toISOString())
        .lte('created_at', endOfMonth(new Date()).toISOString());
      if (scopePlantId) q = q.eq('plant_id', scopePlantId);
      const { data, error } = await q;
      if (error) throw error;
      return data?.length || 0;
    },
    tableName: 'production_orders',
  });

  // Order completion rate with real-time updates
  const { data: completionRate } = useRealTimeQuery({
    queryKey: ['order-completion-rate', scopeKey],
    queryFn: async () => {
      let q = supabase
        .from('production_orders')
        .select('status')
        .gte('created_at', startOfMonth(new Date()).toISOString())
        .lte('created_at', endOfMonth(new Date()).toISOString());
      if (scopePlantId) q = q.eq('plant_id', scopePlantId);
      const { data, error } = await q;
      if (error) throw error;
      
      const total = data?.length || 0;
      const completed = data?.filter(order => order.status === 'COMPLETED').length || 0;
      
      return total > 0 ? Math.round((completed / total) * 100) : 0;
    },
    tableName: 'production_orders',
  });

  // Delayed orders with real-time updates
  const { data: delayedOrders } = useRealTimeQuery({
    queryKey: ['delayed-orders', scopeKey],
    queryFn: async () => {
      let q = supabase
        .from('production_orders')
        .select('planned_date, status')
        .in('status', ['PLANNED', 'IN_PRODUCTION']);
      if (scopePlantId) q = q.eq('plant_id', scopePlantId);
      const { data, error } = await q;
      if (error) throw error;
      
      const delayed = data?.filter(order => 
        isPast(new Date(order.planned_date)) && order.status !== 'COMPLETED'
      ).length || 0;
      
      return delayed;
    },
    tableName: 'production_orders',
  });

  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-[14.5px] font-medium text-muted-foreground">Monthly Orders</CardTitle>
          <Package className="h-4 w-4 text-muted-foreground" />
        </CardHeader>
        <CardContent>
          <div className="text-2xl font-bold">{monthlyOrders || 0}</div>
          <p className="text-xs text-muted-foreground">
            Orders received this month
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-[14.5px] font-medium text-muted-foreground">Completion Rate</CardTitle>
          <CheckCircle className="h-4 w-4 text-muted-foreground" />
        </CardHeader>
        <CardContent>
          <div className="text-2xl font-bold text-success">{completionRate ?? 0}%</div>
          <p className="text-xs text-muted-foreground">
            Orders completed on time
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-[14.5px] font-medium text-muted-foreground">Delayed Orders</CardTitle>
          <AlertCircle className="h-4 w-4 text-muted-foreground" />
        </CardHeader>
        <CardContent>
          <div className="text-2xl font-bold text-destructive">{delayedOrders || 0}</div>
          <p className="text-xs text-muted-foreground">
            Orders past due date
          </p>
        </CardContent>
      </Card>
    </div>
  );
};

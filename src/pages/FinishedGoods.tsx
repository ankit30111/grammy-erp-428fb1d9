
import { useState } from "react";
import { DashboardLayout } from "@/components/Layout/DashboardLayout";
import { PageHeader } from "@/components/shell/PageHeader";
import { ReadyStock } from "@/components/Dispatch/ReadyStock";
import { useEntries, usePositions } from "@/hooks/useDispatch";
import { num, today as day } from "@/hooks/usePlans";
import { KPICard } from "@/components/Dashboard/KPICard";
import { ChartWidget } from "@/components/Dashboard/ChartWidget";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip } from "recharts";
import { Package, TrendingUp, AlertTriangle, Clock } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { isPermissionError } from "@/lib/permissions";
import { AccessDenied } from "@/components/Auth/AccessDenied";
import { toast } from "sonner";

const FinishedGoods = () => {
  const { data: positions = [] } = usePositions(), { data: entries = [] } = useEntries();
  const { data: finishedGoodsData, isLoading } = useQuery({
    queryKey: ['finished-goods-dashboard'],
    queryFn: async () => {
      // Run the three queries in parallel but tolerate partial failure: if
      // one is RLS-denied (e.g. user lacks 'sales' for dispatch_orders) we
      // still render whatever else loaded, and a toast tells them what was
      // skipped — instead of the whole page going blank.
      const today = new Date().toISOString().split('T')[0];

      const [inventoryRes, productionRes, dispatchRes] = await Promise.allSettled([
        supabase.from('finished_goods_inventory').select(`
          *,
          parts!inner(name, part_code)
        `),
        supabase.from('production_orders').select('*').eq('status', 'COMPLETED').gte('updated_at', today),
        supabase.from('dispatch_orders').select('*').gte('created_at', today),
      ]);

      const handle = (
        res: PromiseSettledResult<{ data: any; error: any }>,
        label: string,
      ) => {
        if (res.status === 'rejected') {
          if (isPermissionError(res.reason)) {
            return { data: null, denied: true };
          }
          toast.error(`Couldn't load ${label}`);
          return { data: null, denied: false };
        }
        if (res.value.error) {
          if (isPermissionError(res.value.error)) {
            return { data: null, denied: true };
          }
          toast.error(`Couldn't load ${label}`);
          return { data: null, denied: false };
        }
        return { data: res.value.data, denied: false };
      };

      const inventory = handle(inventoryRes, 'finished goods inventory');
      const production = handle(productionRes, 'today\'s production');
      const dispatch = handle(dispatchRes, 'today\'s dispatches');

      const totalStock = inventory.data?.reduce((sum: number, item: any) => sum + Number(item.quantity_available ?? 0), 0) || 0;
      const todayProduction = production.data?.reduce((sum: number, order: any) => sum + order.quantity, 0) || 0;
      const todayDispatches = dispatch.data?.length || 0;

      const oldStock = inventory.data?.filter((item: any) => {
        const daysDiff = Math.floor(
          (new Date().getTime() - new Date(item.created_at).getTime()) / (1000 * 3600 * 24),
        );
        return daysDiff > 30 && Number(item.quantity_available) > 0;
      }).length || 0;

      // If the *primary* query (inventory) was denied, treat the whole
      // dashboard as inaccessible so the user sees the AccessDenied card.
      const allDenied = inventory.denied && production.denied && dispatch.denied;

      return {
        totalStock,
        todayProduction,
        todayDispatches,
        oldStock,
        inventory: inventory.data || [],
        inventoryDenied: inventory.denied,
        allDenied,
      };
    },
  });

  const stockByProduct = finishedGoodsData?.inventory?.reduce((acc: any[], item) => {
    const existing = acc.find(p => p.product === item.parts?.name);
    if (existing) {
      existing.quantity += Number(item.quantity_available);
    } else {
      acc.push({
        product: item.parts?.name || 'Unknown',
        quantity: Number(item.quantity_available)
      });
    }
    return acc;
  }, []) || [];

  if (finishedGoodsData?.allDenied) {
    return (
      <DashboardLayout>
        <AccessDenied area="Finished Goods" variant="page" />
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout>
      <PageHeader
        title="Finished Goods"
      />
      <div className="space-y-6">
        <ReadyStock />
        {/* KPI Cards */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <KPICard
            title="Total Finished Goods Stock"
            value={num(positions.reduce((n, p) => n + Number(p.ready), 0))}
            icon={Package}
            isLoading={isLoading}
            subtitle="Pieces ready now"
          />
          <KPICard
            title="Daily Production Inflow"
            value={num(Number(finishedGoodsData?.todayProduction ?? 0) + entries.filter((e) => e.kind === "MADE" && e.made_on === day()).reduce((n, e) => n + Number(e.quantity), 0))}
            icon={TrendingUp}
            isLoading={isLoading}
            subtitle="Pieces finished today"
          />
          <KPICard
            title="Daily Outflow"
            value={finishedGoodsData?.todayDispatches || 0}
            icon={Package}
            isLoading={isLoading}
            subtitle="Dispatches today"
          />
          <KPICard
            title="Aging Stock"
            value={finishedGoodsData?.oldStock || 0}
            icon={AlertTriangle}
            isLoading={isLoading}
            subtitle="Items >30 days old"
            className="border-warning/30"
          />
        </div>

        {/* Charts */}
        <div className="grid grid-cols-1 gap-4">
          <div>
            <ChartWidget title="Product-wise Stock Levels" description="Current inventory by product">
            <BarChart data={stockByProduct.slice(0, 8)}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="product" angle={-45} textAnchor="end" height={80} />
              <YAxis />
              <Tooltip />
              <Bar dataKey="quantity" fill="hsl(var(--primary))" />
            </BarChart>
            </ChartWidget>
          </div>
        </div>

        {/* Inventory Table */}
        <Card className="border-none shadow-none">
          <CardHeader>
            <CardTitle>Finished goods by lot</CardTitle>
          </CardHeader>
          <CardContent>
            {finishedGoodsData?.inventory?.length ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Product</TableHead>
                    <TableHead>Lot Number</TableHead>
                    <TableHead className="text-right">Built</TableHead>
                    <TableHead className="text-right">Dispatched</TableHead>
                    <TableHead className="text-right">In stock</TableHead>
                    <TableHead>Received on</TableHead>
                    <TableHead>Age (Days)</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {finishedGoodsData.inventory.filter((item: any) => Number(item.quantity_available) > 0).map((item: any) => {
                    const age = Math.floor((new Date().getTime() - new Date(item.created_at).getTime()) / (1000 * 3600 * 24));
                    return (
                      <TableRow key={item.id}>
                        <TableCell className="font-medium"><span className="font-mono">{item.parts?.part_code}</span> {item.parts?.name}</TableCell>
                        <TableCell>{item.lot_number || '—'}</TableCell>
                        <TableCell className="text-right tabular-nums">{Number(item.quantity_in).toLocaleString("en-IN")}</TableCell>
                        <TableCell className="text-right tabular-nums">{Number(item.quantity_dispatched).toLocaleString("en-IN")}</TableCell>
                        <TableCell className="text-right font-medium tabular-nums">{Number(item.quantity_available).toLocaleString("en-IN")}</TableCell>
                        <TableCell>{new Date(item.created_at).toLocaleDateString("en-GB")}</TableCell>
                        <TableCell>
                          <span className={age > 30 ? 'text-destructive font-medium' : ''}>
                            {age} days
                          </span>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            ) : (
              <div className="text-center py-8 text-muted-foreground">
                <p>No finished goods inventory found</p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </DashboardLayout>
  );
};

export default FinishedGoods;

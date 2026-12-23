
import { DashboardLayout } from "@/components/Layout/DashboardLayout";
import { PageHeader } from "@/components/shell/PageHeader";

import { KPICard } from "@/components/Dashboard/KPICard";
import { ChartWidget } from "@/components/Dashboard/ChartWidget";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { format } from "date-fns";
import { Link } from "react-router-dom";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Legend, Tooltip } from "recharts";
import { AlertTriangle, ArrowRight, Barcode, Calendar, ClipboardList, Package, TrendingUp } from "lucide-react";
import { usePPCDashboardData } from "@/hooks/useDashboardData";
import { useNavigate } from "react-router-dom";
import { useProjections } from "@/hooks/useProjections";
import { useProductionSchedules } from "@/hooks/useProductionSchedules";
import { usePurchaseOrders } from "@/hooks/usePurchaseOrders";
import { useState, useEffect, useMemo } from "react";
import { calculateMaterialShortages, MaterialShortage } from "@/utils/materialShortageCalculator";
import { useToast } from "@/hooks/use-toast";

const PPCDashboard = () => {
  const { data, isLoading } = usePPCDashboardData();
  const navigate = useNavigate();
  const { data: allProjections } = useProjections();
  const projections = useMemo(() => allProjections?.filter((p: any) => p.status !== "CANCELLED"), [allProjections]);
  const { data: schedules } = useProductionSchedules();
  const { data: purchaseOrders } = usePurchaseOrders();
  const [shortages, setShortages] = useState<MaterialShortage[]>([]);
  const { toast } = useToast();

  const calculateShortages = async () => {
    if (!projections?.length) return;
    
    try {
      const calculatedShortages = await calculateMaterialShortages(projections.map(p => p.id));
      setShortages(calculatedShortages.filter((line) => line.shortage > 0));
    } catch (error) {
      console.error('Error calculating shortages:', error);
    }
  };

  useEffect(() => {
    if (projections?.length) {
      calculateShortages();
    }
  }, [projections]);

  const unscheduledProjections = projections?.filter(projection => {
    return projection.quantity > (projection.scheduled_quantity || 0);
  }) || [];

  // What customers want and what already has a production date, in pieces, month by month.
  const chartData = useMemo(() => {
    const by = new Map<string, { month: string; projected: number; scheduled: number }>();
    for (const p of (projections ?? []) as any[]) {
      const m = String(p.month).slice(0, 7), x = by.get(m) ?? { month: m, projected: 0, scheduled: 0 };
      x.projected += Number(p.quantity) || 0; x.scheduled += Number(p.scheduled_quantity) || 0;
      by.set(m, x);
    }
    return [...by.values()].sort((a, b) => a.month.localeCompare(b.month)).map((x) => ({ ...x, month: format(new Date(`${x.month}-01T00:00:00`), "MMM yy") }));
  }, [projections]);

  return (
    <DashboardLayout>
      <PageHeader title="PPC" />
      <div className="space-y-6">

        <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
          <KPICard
            title="Total Projections"
            value={projections?.length || 0}
            icon={Calendar}
            isLoading={isLoading}
            subtitle="Customer projections received"
          />
          <KPICard
            title="Unscheduled Projections"
            value={unscheduledProjections.length}
            icon={TrendingUp}
            isLoading={isLoading}
            subtitle="Requiring production scheduling"
            className={unscheduledProjections.length > 0 ? "border-warning/30" : ""}
          />
          <KPICard
            title="Material Shortages"
            value={shortages.length}
            icon={AlertTriangle}
            isLoading={isLoading}
            subtitle="Requiring purchase orders"
            className={shortages.length > 0 ? "border-destructive/30" : ""}
          />
          <KPICard
            title="Scheduled Production"
            value={schedules?.length || 0}
            icon={Package}
            isLoading={isLoading}
            subtitle="Ready for production"
          />
        </div>

        {/* Charts and Quick Actions */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <ChartWidget title="Projected and scheduled" description="Pieces per month">
            <BarChart data={chartData} margin={{ top: 8, right: 8, left: 4, bottom: 0 }} barGap={3} barCategoryGap="28%">
              <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
              <XAxis dataKey="month" tickLine={false} axisLine={false} tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 13 }} />
              <YAxis tickLine={false} axisLine={false} width={56} tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 13 }} tickFormatter={(n: number) => n.toLocaleString("en-IN")} />
              <Tooltip cursor={{ fill: "hsl(var(--accent))" }} formatter={(n: number) => `${n.toLocaleString("en-IN")} pcs`} contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 10, color: "hsl(var(--foreground))" }} />
              <Legend iconType="circle" iconSize={9} formatter={(v) => <span style={{ color: "hsl(var(--foreground))", fontSize: 13.5 }}>{v}</span>} />
              <Bar name="Projected" dataKey="projected" fill="hsl(var(--primary) / .28)" radius={[5, 5, 0, 0]} maxBarSize={42} />
              <Bar name="Scheduled" dataKey="scheduled" fill="hsl(var(--primary))" radius={[5, 5, 0, 0]} maxBarSize={42} />
            </BarChart>
          </ChartWidget>

          <Card>
            <CardHeader>
              <CardTitle>Go to</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-2">
              {/* Only pages that have no entry of their own in the menu. */}
              {([["/planning?tab=schedule", "Schedule production", Calendar], ["/planning?tab=scheduled", "Productions scheduled", ClipboardList], ["/dashboard/ppc/serial-numbers", "Serial numbers", Barcode], ["/purchase-discrepancies", "Purchase discrepancies", AlertTriangle]] as const).map(([to, label, Icon]) => (
                <Button key={to} asChild variant="outline" className="group h-11 w-full justify-start"><Link to={to}><Icon className="h-4 w-4 text-primary" /> {label}<ArrowRight className="ml-auto h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" /></Link></Button>
              ))}
            </CardContent>
          </Card>
        </div>

        {/* Material Shortages Summary */}
        {shortages.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle>
                Material Shortage Summary
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                {shortages.slice(0, 5).map(shortage => (
                  <div key={shortage.part_id} className="flex items-center justify-between p-3 border rounded-lg">
                    <div>
                      <div className="font-medium">{shortage.part_code} - {shortage.material_name}</div>
                      <div className="text-sm text-muted-foreground">
                        Required: {shortage.total_required} | 
                        Available: {shortage.available_quantity} | 
                        Short: {shortage.shortage_quantity}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-sm font-medium text-destructive">
                        -{shortage.shortage_quantity}
                      </div>
                    </div>
                  </div>
                ))}
                {shortages.length > 5 && (
                  <div className="text-center pt-2">
                    <Button 
                      onClick={() => navigate('/purchase')} 
                      variant="outline" 
                      size="sm"
                    >
                      View All {shortages.length} Shortages
                    </Button>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </DashboardLayout>
  );
};

export default PPCDashboard;

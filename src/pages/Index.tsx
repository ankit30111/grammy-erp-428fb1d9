import { useEffect, useState, type ReactNode } from "react";
import { DashboardLayout } from "@/components/Layout/DashboardLayout";
import { PageHeader } from "@/components/shell/PageHeader";
import { InventoryWidget } from "@/components/Dashboard/InventoryWidget";
import { Today } from "@/components/Dashboard/Today";
import { MyTasks } from "@/components/Dashboard/MyTasks";
import { OrderFulfillmentWidget } from "@/components/Dashboard/OrderFulfillmentWidget";
import { ProductionOverviewWidget } from "@/components/Dashboard/ProductionOverviewWidget";
import { ProductionStatusWidget } from "@/components/Dashboard/ProductionStatusWidget";
import { QualityMetricsWidget } from "@/components/Dashboard/QualityMetricsWidget";
import { VendorPerformanceWidget } from "@/components/Dashboard/VendorPerformanceWidget";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";

const SECTIONS: [string, ReactNode][] = [
  ["Orders and fulfilment", <OrderFulfillmentWidget />],
  ["Production", <ProductionOverviewWidget />],
  ["Production lines today", <ProductionStatusWidget />],
  ["Inventory and materials", <InventoryWidget />],
  ["Quality", <QualityMetricsWidget />],
  ["Vendors", <VendorPerformanceWidget />],
];

/** Is this computer connected? The figures on this page refresh by themselves as long as it is. */
function useOnline() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const look = () => setOnline(navigator.onLine);
    window.addEventListener("online", look);
    window.addEventListener("offline", look);
    return () => { window.removeEventListener("online", look); window.removeEventListener("offline", look); };
  }, []);
  return online;
}

const greeting = () => { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"; };

export default function Index() {
  const { userProfile } = useAuth();
  const online = useOnline();
  const name = userProfile?.full_name?.trim().split(/\s+/)[0];
  const today = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });

  return (
    <DashboardLayout>
      <PageHeader
        tabTitle="Dashboard"
        title={name ? `${greeting()}, ${name}` : greeting()}
        meta={
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>{today}</span>
            <span className={cn("flex items-center gap-2", !online && "font-medium text-destructive")}>
              <i aria-hidden className={cn("h-2 w-2 rounded-full", online ? "bg-success" : "bg-destructive")} />
              {online ? "Live" : "No connection"}
            </span>
          </span>
        }
      />
      <div className="grid gap-8">
        <MyTasks />
        <Today />
        {SECTIONS.map(([title, widget]) => (
          <section key={title} aria-label={title}>
            <h2 className="section-title mb-3">{title}</h2>
            {widget}
          </section>
        ))}
      </div>
    </DashboardLayout>
  );
}

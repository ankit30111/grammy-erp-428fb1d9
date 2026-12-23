
import { useEffect, useState, lazy, Suspense } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { PackagePlus, Plus } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader } from "@/components/shell/PageHeader";
import { TabBar } from "@/components/shell/TabBar";
import { Button } from "@/components/ui/button";
import { StockEntryDialog } from "@/components/Store/StockEntryDialog";
import { useAuth } from "@/contexts/AuthContext";
import { useAsked } from "@/hooks/useAsked";
import { useOldStock } from "@/hooks/usePlans";
import { Loading } from "@/components/ui/meter";
import { showRow } from "@/lib/showRow";

// Lazy load components for better performance
const ProductionVoucherDetails = lazy(() => import("@/components/Store/ProductionVoucherDetails"));
const ProductionVoucherList = lazy(() => import("@/components/Store/ProductionVoucherList"));
const GRNReceiving = lazy(() => import("@/components/Store/GRNReceiving"));
const MaterialRequestsTab = lazy(() => import("@/components/Store/MaterialRequestsTab"));
const LogBook = lazy(() => import("@/components/Store/LogBook"));
const InventoryManagement = lazy(() => import("@/components/Store/InventoryManagement"));
const ProductionFeedbackTab = lazy(() => import("@/components/Store/ProductionFeedbackTab"));
const ReturnsTab = lazy(() => import("@/components/Store/ReturnsTab"));
const StockReconciliation = lazy(() => import("@/components/Store/StockReconciliation"));

// Loading component for tab content
const TabLoader = () => (
  <Loading className="justify-center py-10" />
);

const StoreDashboard = () => {
  const [selectedVoucherId, setSelectedVoucherId] = useState<string | null>(null);
  const [voucherIds, setVoucherIds] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState("production-vouchers");
  const [entry, setEntry] = useState(false);
  const navigate = useNavigate();
  const { canAccessModule } = useAuth() as any;
  const { data: oldStock = [] } = useOldStock();
  const [params, setParams] = useSearchParams();
  // Old stock used to be counted on a tab of its own; links to it open the count page on the same parts.
  useEffect(() => {
    if (params.get("tab") !== "confirm-stock") return;
    setParams((now) => { const next = new URLSearchParams(now); next.set("tab", "stock-reconciliation"); next.set("show", "old"); return next; }, { replace: true });
  }, [params, setParams]);
  useAsked("new", () => setEntry(true));

  // Get pending feedback count for tab badge with optimized query
  const { data: pendingFeedbackCount = 0 } = useQuery({
    queryKey: ["pending-feedback-count"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("material_requests")
        .select("id", { count: 'exact' })
        .eq("status", "PENDING");
      
      if (error) return 0;
      return data?.length || 0;
    },
    refetchInterval: 30000, // Reduced frequency for better performance
    staleTime: 20000, // Cache for 20 seconds
  });

  const tabs = [
    { id: "production-vouchers", label: "Production Vouchers" },
    { id: "grn-receiving", label: "GRN Receiving" },
    { id: "production-feedback", label: "Production Feedback", count: pendingFeedbackCount },
    { id: "material-requests", label: "Material Requests" },
    { id: "returns", label: "Returns" },
    { id: "inventory", label: "Inventory" },
    // The number is the old stock that still waits for its first count.
    { id: "stock-reconciliation", label: "Stock Reconciliation", count: oldStock.length },
    { id: "logbook", label: "LogBook" },
  ];

  const handleTabChange = (value: string) => {
    setActiveTab(value);
    setSelectedVoucherId(null);
  };

  return (
    <div className="mx-auto w-full min-w-0 py-4">
      {!selectedVoucherId && (
        <PageHeader title="Store" actions={canAccessModule("store") && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => navigate("/grn")}><PackagePlus className="h-4 w-4" /> Receive material</Button>
            <Button onClick={() => setEntry(true)}><Plus className="h-4 w-4" /> New stock entry</Button>
          </div>
        )} />
      )}

      {!selectedVoucherId && <TabBar tabs={tabs} value={activeTab} onChange={handleTabChange} />}

      <div className={selectedVoucherId ? "" : "pt-4"}>
        {activeTab === "production-vouchers" && (
          <Suspense fallback={<TabLoader />}>
            {selectedVoucherId ? (
              <ProductionVoucherDetails
                key={selectedVoucherId}
                voucherId={selectedVoucherId}
                ids={voucherIds}
                onGo={setSelectedVoucherId}
                onBack={() => { showRow(selectedVoucherId); setSelectedVoucherId(null); }}
              />
            ) : (
              <ProductionVoucherList onSelectVoucher={(id, ids) => { setVoucherIds(ids); setSelectedVoucherId(id); }} />
            )}
          </Suspense>
        )}

        {activeTab === "grn-receiving" && (
          <Suspense fallback={<TabLoader />}>
            <GRNReceiving />
          </Suspense>
        )}

        {activeTab === "production-feedback" && (
          <Suspense fallback={<TabLoader />}>
            <ProductionFeedbackTab />
          </Suspense>
        )}

        {activeTab === "returns" && (
          <Suspense fallback={<TabLoader />}>
            <ReturnsTab />
          </Suspense>
        )}

        {activeTab === "material-requests" && (
          <Suspense fallback={<TabLoader />}>
            <MaterialRequestsTab />
          </Suspense>
        )}

        {activeTab === "inventory" && (
          <Suspense fallback={<TabLoader />}>
            <InventoryManagement />
          </Suspense>
        )}

        {activeTab === "stock-reconciliation" && (
          <Suspense fallback={<TabLoader />}>
            <StockReconciliation />
          </Suspense>
        )}

        {activeTab === "logbook" && (
          <Suspense fallback={<TabLoader />}>
            <LogBook />
          </Suspense>
        )}
      </div>
      {entry && <StockEntryDialog onClose={() => setEntry(false)} />}
    </div>
  );
};

export default StoreDashboard;

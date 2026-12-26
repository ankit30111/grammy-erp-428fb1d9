import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { DashboardLayout } from "@/components/Layout/DashboardLayout";
import { PageHeader } from "@/components/shell/PageHeader";
import { TabBar } from "@/components/shell/TabBar";
import { Segmented } from "@/components/ui/segmented";
import { CreatePo } from "@/components/Purchase/CreatePo";
import { addDrafts, Draft, groupDrafts, useDrafts } from "@/components/Purchase/drafts";
import { MaterialShortagesPage } from "@/components/Purchase/MaterialShortagesPage";
import { PlanShortages } from "@/components/Purchase/PlanShortages";
import { PurchaseOrderRegister } from "@/components/Purchase/PurchaseOrderRegister";
import { usePlans } from "@/hooks/usePlans";

/** What is short, the POs made from it, and the POs that exist. */
export default function Purchase() {
  const [activeTab, setActiveTab] = useState("material-shortages");
  const [params, setParams] = useSearchParams();
  const { data: plans = [] } = usePlans();
  const [drafts, setDrafts] = useDrafts();
  // Shortages are worked out for the production plans or for the projections. The plans come first as
  // soon as there is one; the switch on the page changes it.
  const wanted = params.get("for");
  const view = wanted === "plans" || wanted === "projections" || wanted === "none" ? wanted : plans.some((p) => p.status === "OPEN") ? "plans" : "projections";
  const setView = (v: "plans" | "projections" | "none") => setParams({ tab: "material-shortages", for: v }, { replace: true });
  const prepare = (more: Draft[]) => setDrafts(addDrafts(drafts, more));
  const tabs = [
    { id: "material-shortages", label: "Material Shortages" },
    { id: "create-po", label: "Create PO", count: groupDrafts(drafts).filter(([k]) => k !== "none").length },
    { id: "purchase-orders", label: "Purchase Orders" },
  ];

  return (
    <DashboardLayout>
      <PageHeader title="Purchase" />
      <TabBar tabs={tabs} value={activeTab} onChange={setActiveTab} keep={["for"]} />
      <div className="grid gap-4 pt-4">
        {activeTab === "material-shortages" && (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm text-muted-foreground">Parts needed for</span>
              <Segmented label="Parts needed for" value={view} onChange={setView} options={[["plans", "Production plans"], ["none", "Without a plan"], ["projections", "Projections"]]} />
            </div>
            {view !== "projections" ? <PlanShortages key={view} loose={view === "none"} onPrepare={prepare} /> : <MaterialShortagesPage onPrepare={prepare} />}
          </>
        )}
        {activeTab === "create-po" && <CreatePo drafts={drafts} setDrafts={setDrafts} />}
        {activeTab === "purchase-orders" && <PurchaseOrderRegister />}
      </div>
    </DashboardLayout>
  );
}

import { DashboardLayout } from "@/components/Layout/DashboardLayout";
import { PageHeader } from "@/components/shell/PageHeader";
import { TabBar } from "@/components/shell/TabBar";
import { Dispatches } from "@/components/Dispatch/Dispatches";
import { useParam } from "@/components/Plans/fields";
import SpareDispatch from "./sales/SpareDispatch";

const tabs = [{ id: "dispatch", label: "Dispatch" }, { id: "spare-dispatch", label: "Spare Dispatch" }];

export default function Sales() {
  const [tab, setTab] = useParam("tab", "dispatch");
  return (
    <DashboardLayout>
      <PageHeader title="Sales" />
      <TabBar tabs={tabs} value={tab === "spare-dispatch" ? tab : "dispatch"} onChange={setTab} />
      <div className="pt-4">{tab === "spare-dispatch" ? <SpareDispatch /> : <Dispatches />}</div>
    </DashboardLayout>
  );
}

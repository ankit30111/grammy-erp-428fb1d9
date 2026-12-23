import { DashboardLayout } from "@/components/Layout/DashboardLayout";
import { PageHeader } from "@/components/shell/PageHeader";
import { CustomerPos } from "@/components/Projections/CustomerPos";

/** The log of the POs customers have confirmed. */
export default function CustomerPosPage() {
  return <DashboardLayout><PageHeader title="Customer POs" /><CustomerPos /></DashboardLayout>;
}

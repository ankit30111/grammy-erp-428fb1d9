import { DashboardLayout } from "@/components/Layout/DashboardLayout";
import { PageHeader } from "@/components/shell/PageHeader";
import { CustomerPos } from "@/components/Board/CustomerPos";
import { PlanBoard } from "@/components/Board/PlanBoard";

export const PlanBoardPage = () => <DashboardLayout><PageHeader title="Plan Board" /><PlanBoard /></DashboardLayout>;
export const CustomerPosPage = () => <DashboardLayout><PageHeader title="Customer POs" /><CustomerPos /></DashboardLayout>;

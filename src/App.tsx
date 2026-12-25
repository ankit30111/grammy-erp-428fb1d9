import ScannedPart from "@/pages/ScannedPart";
import { IdleSignOut } from "@/components/Auth/IdleSignOut";
import { useState } from "react";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Navigate } from "react-router-dom";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { ThemeProvider } from "@/contexts/ThemeContext";

import Auth from "./pages/Auth";
import OAuthConsent from "./pages/OAuthConsent";
import Index from "./pages/Index";
import Quality from "./pages/Quality";
import IQC from "./pages/quality/IQC";
import PQC from "./pages/quality/PQC";
import OQC from "./pages/quality/OQC";
import CAPA from "./pages/quality/CAPA";
import Production from "./pages/Production";
import PlanningEnhanced from "./pages/PlanningEnhanced";
import Store from "./pages/Store";
import Sales from "./pages/Sales";
import Purchase from "./pages/Purchase";
import Projection from "./pages/Projection";
import ProductionPlans, { ProductionPlanPage } from "./pages/ProductionPlans";
import CustomerPosPage from "./pages/CustomerPos";
import FinishedGoods from "./pages/FinishedGoods";
import CustomerComplaints from "./pages/CustomerComplaints";
import ContainerTracking from "./pages/ContainerTracking";
import SpareOrders from "./pages/SpareOrders";
import HRManagement from "./pages/management/HRManagement";
import CustomersManagement from "./pages/management/CustomersManagement";
import Vendors from "./pages/Vendors";
import PartsManagement from "./pages/management/PartsManagement";
import PlantsManagement from "./pages/management/PlantsManagement";
import AccessControl from "./pages/management/AccessControl";
import SystemCheck from "./pages/management/SystemCheck";
import DataImportExport from "./pages/management/DataImportExport";
import NotFound from "./pages/NotFound";
import PPCDashboard from "@/pages/dashboards/PPCDashboard";
import SerialNumberManagement from "./pages/SerialNumberManagement";
import StoreDashboard from "@/pages/dashboards/StoreDashboard";
import ProductionMainDashboard from "@/pages/dashboards/ProductionMainDashboard";
import SalesDashboard from "@/pages/dashboards/SalesDashboard";
import HRDashboard from "@/pages/dashboards/HRDashboard";
import GRN from "./pages/GRN";
import Approvals from "./pages/Approvals";
import MyTasksPage from "./pages/MyTasksPage";
import Files from "./pages/Files";
import Ask from "./pages/Ask";
import PurchaseDiscrepancies from "./pages/PurchaseDiscrepancies";
import { AuthGuard } from "@/components/Auth/AuthGuard";
import { ModuleGuard } from "@/components/Auth/ModuleGuard";
import { AppShell } from "@/components/Layout/AppShell";
import PLMDashboard from "./pages/rnd/PLMDashboard";
import PLMProduct from "./pages/rnd/PLMProduct";
import IcLibrary from "./pages/rnd/IcLibrary";
import Models from "./pages/models/Models";
import ModelDetail from "./pages/models/ModelDetail";

function App() {
  const [queryClient] = useState(() => new QueryClient());

  return (
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider delayDuration={250}>
          <Toaster />
          <Sonner />
          <BrowserRouter>
            <IdleSignOut />
            <Routes>
              {/* Login page: nobody is signed in yet */}
              <Route path="/" element={<Auth />} />
              {/* Connecting Claude to the ERP: the person logs in, then allows it to act as them. */}
              <Route path="/oauth/consent" element={<OAuthConsent />} />

              {/* Every other page needs a login and is shown inside the same frame (menu and top bar). */}
              <Route element={<AuthGuard><AppShell /></AuthGuard>}>
                <Route path="/dashboard" element={<Index />} />
                <Route path="/my-tasks" element={<MyTasksPage />} />
                <Route path="/files" element={<Files />} />
                <Route path="/ask" element={<Ask />} />
                <Route path="/dashboard/ppc" element={<PPCDashboard />} />
                <Route path="/dashboard/ppc/serial-numbers" element={<SerialNumberManagement />} />
                <Route path="/quality" element={<Quality />} />
                <Route path="/quality/iqc" element={<IQC />} />
                <Route path="/quality/pqc" element={<PQC />} />
                <Route path="/quality/oqc" element={<OQC />} />
                <Route path="/quality/capa" element={<CAPA />} />
                <Route path="/production" element={<Production />} />
                <Route path="/planning" element={<PlanningEnhanced />} />
                <Route path="/store" element={<Store />} />
                <Route path="/grn" element={<GRN />} />
                <Route path="/approvals" element={<ModuleGuard module="approvals" area="Approvals"><Approvals /></ModuleGuard>} />
                <Route path="/purchase-discrepancies" element={<PurchaseDiscrepancies />} />
                <Route path="/sales" element={<Sales />} />
                <Route path="/purchase" element={<Purchase />} />
                <Route path="/projection" element={<Projection />} />
                <Route path="/board" element={<Navigate to="/projection" replace />} />
                <Route path="/plans" element={<ProductionPlans />} />
                <Route path="/plans/:id" element={<ProductionPlanPage />} />
                <Route path="/customer-pos" element={<CustomerPosPage />} />
                <Route path="/finished-goods" element={<FinishedGoods />} />
                <Route path="/customer-complaints" element={<CustomerComplaints />} />
                <Route path="/container-tracking" element={<ContainerTracking />} />
                <Route path="/spare-orders" element={<SpareOrders />} />
                <Route path="/management/hr" element={<HRManagement />} />
                <Route path="/management/customers" element={<CustomersManagement />} />
                <Route path="/vendors" element={<Vendors />} />
                <Route path="/management/parts" element={<PartsManagement />} />
                <Route path="/p/:code" element={<ScannedPart />} />
                <Route path="/management/products" element={<Navigate to="/management/parts" replace />} />
                <Route path="/management/raw-materials" element={<Navigate to="/management/parts" replace />} />
                <Route path="/settings" element={<Navigate to="/dashboard" replace />} />
                <Route path="/management/plants" element={<PlantsManagement />} />
                <Route path="/management/access-control" element={<AccessControl />} />
                <Route path="/management/import-export" element={<DataImportExport />} />
                <Route path="/management/system-check" element={<SystemCheck />} />
                <Route path="/dashboards/store" element={<StoreDashboard />} />
                <Route path="/dashboards/production" element={<ProductionMainDashboard />} />
                <Route path="/dashboards/sales" element={<SalesDashboard />} />
                <Route path="/dashboards/hr" element={<HRDashboard />} />
                <Route path="/rnd" element={<PLMDashboard />} />
                <Route path="/rnd/ics" element={<IcLibrary />} />
                <Route path="/rnd/products/:code" element={<PLMProduct />} />
                <Route path="/models" element={<Models />} />
                <Route path="/models/:code" element={<ModelDetail />} />
              </Route>

              <Route path="*" element={<NotFound />} />
            </Routes>
          </BrowserRouter>
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}

export default App;

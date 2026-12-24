
import { find, textOf } from "@/lib/find";
import { CloseNote } from "@/components/ui/close-note";
import { useState } from "react";
import { DashboardLayout } from "@/components/Layout/DashboardLayout";
import { PageHeader } from "@/components/shell/PageHeader";
import { TabBar } from "@/components/shell/TabBar";
import { qualityRouteTabs } from "@/components/shell/moduleTabs";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { FileCheck, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import EnhancedPQCActionsDialog from "@/components/quality/EnhancedPQCActionsDialog";

const pqcTabs = [
  { id: "active", label: "Active Production" },
  { id: "completed", label: "Completed Production" },
  { id: "analytics", label: "Analytics" },
];

const PQC = () => {
  const [selectedTab, setSelectedTab] = useState("active");

  const [selectedProduction, setSelectedProduction] = useState<string | null>(null);
  const [showActionsDialog, setShowActionsDialog] = useState(false);

  // Fetch active production orders
  const { data: activeProduction = [] } = useQuery({
    queryKey: ["active-production"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("production_orders")
        .select(`
          *,
          parts!inner(part_code, name),
          kit_preparation (
            status
          ),
          production_schedules!inner(
            *,
            projections(
              customers(name)
            )
          )
        `)
        .eq("status", "IN_PRODUCTION");

      if (error) throw error;
      return data || [];
    },
  });

  // Fetch completed production orders
  const { data: completedProduction = [] } = useQuery({
    queryKey: ["completed-production"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("production_orders")
        .select(`
          *,
          parts!inner(name),
          production_schedules!inner(
            *,
            projections(
              customers(name)
            )
          )
        `)
        .eq("status", "COMPLETED")
        .order("updated_at", { ascending: false })
        .limit(300);

      if (error) throw error;
      return data || [];
    },
  });
  // The latest ten; the search looks through more.
  const [q, setQ] = useState(""), { rows: found, close } = find(completedProduction as any[], q, (p) => textOf(p.voucher_number, p.parts?.part_code, p.parts?.name, p.production_schedules?.projections?.customers?.name));

  const handleActionsClick = (productionId: string) => {
    setSelectedProduction(productionId);
    setShowActionsDialog(true);
  };

  return (
    <DashboardLayout>
      <PageHeader title="Quality Department" />
      <TabBar tabs={qualityRouteTabs} className="mb-3" />
      <TabBar tabs={pqcTabs} value={selectedTab} onChange={setSelectedTab} />
      <div className="grid gap-4 pt-4 md:gap-6">
        

          
          {selectedTab === "active" && (
<div className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle>Active Production Lines</CardTitle>
              </CardHeader>
              <CardContent>
                {activeProduction.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground">
                    No active production orders found
                  </div>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Voucher</TableHead>
                        <TableHead>Product</TableHead>
                        <TableHead>Customer</TableHead>
                        <TableHead>Quantity</TableHead>
                        <TableHead>Kit Status</TableHead>
                        <TableHead>Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {activeProduction.map((prod) => (
                        <TableRow key={prod.id}>
                          <TableCell className="font-medium">{prod.voucher_number}</TableCell>
                          <TableCell>{prod.parts?.name}</TableCell>
                          <TableCell>{prod.production_schedules?.projections?.customers?.name ?? "Stock build"}</TableCell>
                          <TableCell>{prod.quantity}</TableCell>
                          <TableCell>
                            <Badge variant="outline">
                              {prod.kit_preparation?.[0]?.status?.replace('_', ' ')}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <Button 
                              size="sm" 
                              variant="outline"
                              onClick={() => handleActionsClick(prod.id)}
                            >
                              Actions
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </div>
)}
          
          {selectedTab === "completed" && (
<div>
            <Card>
              <CardHeader className="flex flex-col sm:flex-row items-start sm:items-center justify-between space-y-2 sm:space-y-0">
                <CardTitle>Completed Production</CardTitle>
                <div className="relative w-full sm:w-64">
                  <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input placeholder="Search by voucher or product" className="pl-8" value={q} onChange={(e) => setQ(e.target.value)} />
                </div>
              </CardHeader>
              <CardContent>
                <CloseNote show={close} q={q} className="pb-3" />
                {found.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground">
                    No completed production orders found
                  </div>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Voucher</TableHead>
                        <TableHead>Product</TableHead>
                        <TableHead>Customer</TableHead>
                        <TableHead>Quantity</TableHead>
                        <TableHead>Completion Date</TableHead>
                        <TableHead>Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(q.trim() ? found : found.slice(0, 10)).map((prod: any) => (
                        <TableRow key={prod.id}>
                          <TableCell className="font-medium">{prod.voucher_number}</TableCell>
                          <TableCell>{prod.parts?.name}</TableCell>
                          <TableCell>{prod.production_schedules?.projections?.customers?.name ?? "Stock build"}</TableCell>
                          <TableCell>{prod.quantity.toLocaleString()}</TableCell>
                          <TableCell>{new Date(prod.updated_at).toLocaleDateString()}</TableCell>
                          <TableCell>
                            <Button variant="outline" size="sm">
                              <FileCheck className="h-3 w-3 mr-1" />
                              Report
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </div>
)}
          
          {selectedTab === "analytics" && (
<div>
            <Card>
              <CardHeader>
                <CardTitle>Quality Analytics</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-center py-8 text-muted-foreground">
                  Analytics data will be available once production data is collected
                </div>
              </CardContent>
            </Card>
          </div>
)}
        

        {/* Enhanced PQC Actions Dialog */}
        {selectedProduction && (
          <EnhancedPQCActionsDialog
            productionOrderId={selectedProduction}
            isOpen={showActionsDialog}
            onClose={() => {
              setShowActionsDialog(false);
              setSelectedProduction(null);
            }}
          />
        )}
      </div>
    </DashboardLayout>
  );
};

export default PQC;

import { ExcelButton } from "@/components/ui/list-tools";
import { SortHead } from "@/components/ui/sort-head";
import { sortRows } from "@/lib/sortRows";
import { find, textOf } from "@/lib/find";
import { CloseNote } from "@/components/ui/close-note";
import { format } from "date-fns";
import { PartCode } from "@/components/Parts/PartMarks";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertTriangle, Package, Plus, RefreshCw } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useState } from "react";
import { useToast } from "@/hooks/use-toast";

const MaterialRequests = () => {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newRequest, setNewRequest] = useState({
    productionOrderId: '',
    rawMaterialId: '',
    requestedQuantity: 0,
    reason: ''
  });

  // Fetch running production orders (IN_PRODUCTION status)
  const { data: runningProductions = [] } = useQuery({
    queryKey: ["running-production-orders"],
    queryFn: async () => {
      console.log("🔍 Fetching running production orders...");
      
      const { data, error } = await supabase
        .from("production_orders")
        .select(`
          id,
          voucher_number,
          quantity,
          status,
          production_order_lines (
            production_lines (
              name
            )
          ),
          parts!inner(
            id,
            name,
            part_code
          )
        `)
        .eq("status", "IN_PRODUCTION")
        .order("voucher_number");
      
      if (error) {
        console.error("❌ Error fetching running productions:", error);
        throw error;
      }
      
      console.log("🏭 Running productions:", data);
      return data || [];
    },
    refetchInterval: 10000, // Refresh every 10 seconds
  });

  // Fetch BOM materials for selected production order
  const { data: bomMaterials = [] } = useQuery({
    queryKey: ["bom-materials", newRequest.productionOrderId],
    queryFn: async () => {
      if (!newRequest.productionOrderId) return [];
      
      console.log("🔍 Fetching BOM materials for production:", newRequest.productionOrderId);
      
      // Get the product ID from the selected production order
      const selectedProduction = runningProductions.find(p => p.id === newRequest.productionOrderId);
      if (!selectedProduction) return [];
      
      const { data, error } = await supabase
        .from("bom")
        .select(`
          id,
          quantity,
          uom,
          parts!child_part_id(
            id,
            part_code,
            name,
            category
          )
        `)
        .eq("parent_part_id", selectedProduction.parts.id)
        .eq("is_active", true);
      
      if (error) {
        console.error("❌ Error fetching BOM materials:", error);
        throw error;
      }
      
      console.log("📋 BOM materials:", data);
      return data || [];
    },
    enabled: !!newRequest.productionOrderId && runningProductions.length > 0,
  });

  // Fetch existing material requests
  const { data: materialRequests = [], refetch } = useQuery({
    queryKey: ["material-requests"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("material_requests")
        .select(`
          *,
          production_orders!inner(
            voucher_number,
            parts!inner(
              name
            )
          ),
          parts!inner(
            name, 
            part_code
          )
        `)
        .order("created_at", { ascending: false });
      
      if (error) {
        console.error("❌ Error fetching material requests:", error);
        throw error;
      }
      
      return data || [];
    },
    refetchInterval: 5000, // Real-time updates
  });

  const [q, setQ] = useState(""), [sort, setSort] = useState("");
  const { rows: found, close } = find(materialRequests as any[], q, (r) => textOf(r.production_orders?.voucher_number, r.production_orders?.parts?.name, r.parts?.part_code, r.parts?.name, r.reason, r.status));
  const shown = sortRows(found, sort, (r, key) => (key === "voucher" ? r.production_orders?.voucher_number : key === "product" ? r.production_orders?.parts?.name : key === "material" ? r.parts?.part_code : key === "status" ? r.status : r.created_at));

  // Create material request mutation
  const createRequestMutation = useMutation({
    mutationFn: async (requestData: typeof newRequest) => {
      console.log("🔄 Creating material request:", requestData);
      
      const { data, error } = await supabase
        .from("material_requests")
        .insert({
          production_order_id: requestData.productionOrderId,
          part_id: requestData.rawMaterialId,
          requested_quantity: requestData.requestedQuantity,
          reason: requestData.reason,
          requested_by: null
        } as any)
        .select()
        .single();
      
      if (error) {
        console.error("❌ Error creating material request:", error);
        throw error;
      }

      // Auto-log material request creation
      const { error: logError } = await supabase.rpc('log_material_movement', {
        p_raw_material_id: requestData.rawMaterialId,
        p_movement_type: 'MATERIAL_REQUEST_CREATED',
        p_quantity: requestData.requestedQuantity,
        p_reference_id: data.id,
        p_reference_type: 'MATERIAL_REQUEST',
        p_reference_number: `REQ-${data.id.slice(0, 8)}`,
        p_notes: `Material request created for production. Reason: ${requestData.reason}`
      });

      if (logError) {
        console.error("❌ Error logging material request:", logError);
      }
      
      console.log("✅ Material request created and logged:", data);
      return data;
    },
    onSuccess: () => {
      toast({
        title: "Request Submitted",
        description: "Material request has been sent to store for approval",
      });
      
      // Reset form
      setNewRequest({
        productionOrderId: '',
        rawMaterialId: '',
        requestedQuantity: 0,
        reason: ''
      });
      setShowCreateForm(false);
      
      // Refresh data
      queryClient.invalidateQueries({ queryKey: ["material-requests"] });
    },
    onError: (error: Error) => {
      console.error("❌ Failed to create material request:", error);
      toast({
        title: "Request Failed",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const handleSubmitRequest = () => {
    if (!newRequest.productionOrderId || !newRequest.rawMaterialId || 
        newRequest.requestedQuantity <= 0 || !newRequest.reason.trim()) {
      toast({
        title: "Validation Error",
        description: "Please fill in all required fields",
        variant: "destructive",
      });
      return;
    }
    
    createRequestMutation.mutate(newRequest);
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'APPROVED': return 'default';
      case 'REJECTED': return 'destructive';
      case 'PENDING': return 'secondary';
      default: return 'outline';
    }
  };

  // A voucher can run on several lines — show all of them.
  const getProductionLineDisplay = (orderLines: any) => {
    if (!Array.isArray(orderLines)) return 'Not Assigned';

    const lines = Array.from(
      new Set(orderLines.map((row: any) => row?.production_lines?.name).filter(Boolean))
    );
    return lines.length > 0 ? lines.join(', ') : 'Not Assigned';
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2">
            Material Requests
            <Badge variant="outline">Real-time Updates</Badge>
          </CardTitle>
          <div className="flex gap-2">
            <Button 
              variant="outline" 
              size="sm" 
              onClick={() => refetch()}
              className="gap-1"
            >
              <RefreshCw className="h-3 w-3" />
              Refresh
            </Button>
            <Button onClick={() => setShowCreateForm(!showCreateForm)} className="gap-2">
              <Plus className="h-4 w-4" />
              New Request
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {showCreateForm && (
            <Card className="mb-6">
              <CardHeader>
                <CardTitle>Request Additional Material</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-4">
                  <div>
                    <label className="text-sm font-medium">Production Order *</label>
                    <Select
                      value={newRequest.productionOrderId}
                      onValueChange={(value) => setNewRequest(prev => ({ 
                        ...prev, 
                        productionOrderId: value,
                        rawMaterialId: '' // Reset material selection
                      }))}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Select running production order" />
                      </SelectTrigger>
                      <SelectContent>
                        {runningProductions.map((production) => (
                          <SelectItem key={production.id} value={production.id}>
                            <div className="flex flex-col">
                              <span className="font-medium">
                                {production.voucher_number} - {production.parts.name}
                              </span>
                              <span className="text-xs text-muted-foreground">
                                Qty: {production.quantity} | Lines: {getProductionLineDisplay(production.production_order_lines)}
                              </span>
                            </div>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  
                  <div>
                    <label className="text-sm font-medium">Raw Material *</label>
                    <Select
                      value={newRequest.rawMaterialId}
                      onValueChange={(value) => setNewRequest(prev => ({ ...prev, rawMaterialId: value }))}
                      disabled={!newRequest.productionOrderId}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Select material from BOM" />
                      </SelectTrigger>
                      <SelectContent>
                        {bomMaterials.map((bomItem) => (
                          <SelectItem key={bomItem.parts.id} value={bomItem.parts.id}>
                            <div className="flex flex-col">
                              <span className="font-medium">
                                {bomItem.parts.part_code} - {bomItem.parts.name}
                              </span>
                              <span className="text-xs text-muted-foreground">
                                Category: {bomItem.parts.category} | BOM Qty: {bomItem.quantity} {bomItem.uom ?? ""}
                              </span>
                            </div>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  
                  <div>
                    <label className="text-sm font-medium">Requested Quantity *</label>
                    <Input
                      type="number"
                      min="1"
                      value={newRequest.requestedQuantity || ''}
                      onChange={(e) => setNewRequest(prev => ({ 
                        ...prev, 
                        requestedQuantity: parseInt(e.target.value) || 0 
                      }))}
                      placeholder="Enter quantity needed"
                    />
                  </div>
                  
                  <div>
                    <label className="text-sm font-medium">Reason *</label>
                    <Textarea
                      value={newRequest.reason}
                      onChange={(e) => setNewRequest(prev => ({ ...prev, reason: e.target.value }))}
                      placeholder="Explain why additional material is needed (e.g., shortage discovered, damaged material, etc.)"
                      rows={3}
                    />
                  </div>
                </div>
                
                <div className="flex justify-end gap-4">
                  <Button variant="outline" onClick={() => setShowCreateForm(false)}>
                    Cancel
                  </Button>
                  <Button 
                    onClick={handleSubmitRequest}
                    disabled={createRequestMutation.isPending}
                  >
                    {createRequestMutation.isPending ? "Submitting..." : "Submit Request"}
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}
          
          {materialRequests.length > 0 && <div className="mb-3 flex items-center gap-2">
            <Input aria-label="Search material requests" className="min-w-0 flex-1 sm:max-w-sm" placeholder="Voucher, product, material or reason" value={q} onChange={(e) => setQ(e.target.value)} />
            {shown.length > 0 && <ExcelButton name="Material requests" header={["Date", "Production order", "Product", "Part code", "Material", "Requested", "Reason", "Status"]} rows={() => shown.map((r) => [format(new Date(r.created_at), "dd-MM-yyyy"), r.production_orders?.voucher_number, r.production_orders?.parts?.name, r.parts?.part_code, r.parts?.name, Number(r.requested_quantity), r.reason, String(r.status).toLowerCase()])} />}
          </div>}
          <CloseNote show={close} q={q} className="pb-3" />
          {materialRequests.length > 0 && shown.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">No request matches.</p> : materialRequests.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <p>No material requests found</p>
              <p className="text-sm mt-1">Create a request when you need additional materials for production</p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <SortHead name="date" down sort={sort} onSort={setSort}>Date</SortHead>
                  <SortHead name="voucher" sort={sort} onSort={setSort}>Production Order</SortHead>
                  <SortHead name="product" sort={sort} onSort={setSort}>Product</SortHead>
                  <SortHead name="material" sort={sort} onSort={setSort}>Material</SortHead>
                  <TableHead>Requested Qty</TableHead>
                  <TableHead>Reason</TableHead>
                  <SortHead name="status" sort={sort} onSort={setSort}>Status</SortHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((request) => (
                  <TableRow key={request.id}>
                    <TableCell>
                      {new Date(request.created_at).toLocaleDateString()}
                    </TableCell>
                    <TableCell className="font-medium">
                      {request.production_orders?.voucher_number}
                    </TableCell>
                    <TableCell>
                      {request.production_orders?.parts?.name}
                    </TableCell>
                    <TableCell>
                      <div>
                        <PartCode code={request.parts?.part_code} className="font-medium" />
                        <p className="text-sm text-muted-foreground">{request.parts?.name}</p>
                      </div>
                    </TableCell>
                    <TableCell className="font-medium">
                      {request.requested_quantity} units
                    </TableCell>
                    <TableCell>
                      <span className="text-sm">{request.reason}</span>
                    </TableCell>
                    <TableCell>
                      <Badge variant={getStatusColor(request.status) as any}>
                        {request.status}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

export default MaterialRequests;

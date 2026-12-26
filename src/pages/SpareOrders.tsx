import { ExcelButton } from "@/components/ui/list-tools";
import { SortHead } from "@/components/ui/sort-head";
import { sortRows } from "@/lib/sortRows";
import { find, textOf } from "@/lib/find";
import { CloseNote } from "@/components/ui/close-note";
import { TableEmpty } from "@/components/ui/table-state";
import { dmy } from "@/hooks/usePlans";
import { useState, useEffect } from "react";
import { DashboardLayout } from "@/components/Layout/DashboardLayout";
import { PageHeader } from "@/components/shell/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Plus, Wrench, Package } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { RawMaterialDropdown } from "@/components/PPC/RawMaterialDropdown";

interface Customer {
  id: string;
  customer_code: string;
  name: string;
}

interface RawMaterial {
  id: string;
  part_code: string;
  name: string;
  category: string;
}

interface SpareOrder {
  id: string;
  spare_order_number: string;
  customer_id: string;
  order_date: string;
  status: string;
  notes?: string;
  customers: Customer;
  spare_order_items: Array<{
    id: string;
    part_id: string;
    quantity: number;
    parts: RawMaterial;
  }>;
}

const SpareOrders = () => {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [rawMaterials, setRawMaterials] = useState<RawMaterial[]>([]);
  const [spareOrders, setSpareOrders] = useState<SpareOrder[]>([]);
  const [isCreatingOrder, setIsCreatingOrder] = useState(false);
  const { toast } = useToast();

  const [orderForm, setOrderForm] = useState({
    customer_id: "",
    order_date: new Date().toISOString().split('T')[0],
    notes: ""
  });

  const [orderItems, setOrderItems] = useState<Array<{
    part_id: string;
    quantity: number;
  }>>([]);

  const [currentItem, setCurrentItem] = useState({
    part_id: "",
    quantity: 1
  });

  useEffect(() => {
    fetchCustomers();
    fetchRawMaterials();
    fetchSpareOrders();
  }, []);

  const fetchCustomers = async () => {
    const { data, error } = await supabase
      .from('customers')
      .select('id, customer_code, name')
      .eq('is_active', true)
      .order('name');
    
    if (error) {
      console.error('Error fetching customers:', error);
    } else {
      setCustomers(data || []);
    }
  };

  const fetchRawMaterials = async () => {
    const { data, error } = await supabase
      .from('parts')
      .select('id, part_code, name, category')
      .neq('source_type', 'MODEL')
      .eq('is_active', true)
      .order('name');
    
    if (error) {
      console.error('Error fetching raw materials:', error);
    } else {
      setRawMaterials(data || []);
    }
  };

  const fetchSpareOrders = async () => {
    const { data, error } = await supabase
      .from('spare_orders')
      .select(`
        id,
        spare_order_number,
        customer_id,
        order_date,
        status,
        notes,
        customers:customer_id (
          id,
          customer_code,
          name
        ),
        spare_order_items (
          id,
          part_id,
          quantity,
          parts:part_id (
            id,
            part_code,
            name,
            category
          )
        )
      `)
      .order('created_at', { ascending: false });
    
    if (error) {
      console.error('Error fetching spare orders:', error);
    } else {
      setSpareOrders(data || []);
    }
  };

  const addItemToOrder = () => {
    if (!currentItem.part_id || currentItem.quantity <= 0) {
      toast({
        title: "Error",
        description: "Please select a raw material and enter a valid quantity",
        variant: "destructive"
      });
      return;
    }

    const existingItemIndex = orderItems.findIndex(item => item.part_id === currentItem.part_id);
    
    if (existingItemIndex >= 0) {
      const updatedItems = [...orderItems];
      updatedItems[existingItemIndex].quantity += currentItem.quantity;
      setOrderItems(updatedItems);
    } else {
      setOrderItems([...orderItems, currentItem]);
    }

    setCurrentItem({
      part_id: "",
      quantity: 1
    });
  };

  const removeItemFromOrder = (index: number) => {
    setOrderItems(orderItems.filter((_, i) => i !== index));
  };

  const handleCreateSpareOrder = async () => {
    if (!orderForm.customer_id || orderItems.length === 0) {
      toast({
        title: "Error",
        description: "Please fill in all required fields and add at least one item",
        variant: "destructive"
      });
      return;
    }

    try {
      // Create spare order without part_id
      const { data: spareOrder, error: orderError } = await supabase
        .from('spare_orders')
        .insert({
          customer_id: orderForm.customer_id,
          order_date: orderForm.order_date,
          notes: orderForm.notes,
          spare_order_number: '' // This will be auto-generated by trigger
        } as any)
        .select()
        .single();

      if (orderError) throw orderError;

      // Create spare order items
      const itemsToInsert = orderItems.map(item => ({
        spare_order_id: spareOrder.id,
        ...item
      }));

      const { error: itemsError } = await supabase
        .from('spare_order_items')
        .insert(itemsToInsert);

      if (itemsError) throw itemsError;

      toast({
        title: "Success",
        description: "Spare order created successfully"
      });

      setIsCreatingOrder(false);
      setOrderForm({
        customer_id: "",
        order_date: new Date().toISOString().split('T')[0],
        notes: ""
      });
      setOrderItems([]);
      fetchSpareOrders();

    } catch (error) {
      console.error('Error creating spare order:', error);
      toast({
        title: "Error",
        description: "Failed to create spare order",
        variant: "destructive"
      });
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'PENDING': return 'bg-warning-wash text-warning';
      case 'PACKED': return 'bg-accent text-primary';
      case 'DISPATCHED': return 'bg-success-wash text-success';
      case 'CANCELLED': return 'bg-destructive-wash text-destructive';
      default: return 'bg-muted text-foreground';
    }
  };

  const [q, setQ] = useState(""), [sort, setSort] = useState("");
  const { rows: found, close } = find(spareOrders, q, (o) => textOf(o.spare_order_number, o.customers?.name, o.status));
  const shown = sortRows(found, sort, (o, key) => (key === "customer" ? o.customers?.name : key === "date" ? o.order_date : key === "items" ? o.spare_order_items?.length ?? 0 : key === "status" ? o.status : o.spare_order_number));

  return (
    <DashboardLayout>
      <PageHeader title="Spare Orders" />
      <div className="space-y-6 pt-4">
        <div className="flex justify-end items-center">

          <Dialog open={isCreatingOrder} onOpenChange={setIsCreatingOrder}>
            <DialogTrigger asChild>
              <Button>
                <Plus className="h-4 w-4 mr-2" />
                Create Spare Order
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>Create New Spare Order</DialogTitle>
              </DialogHeader>
              <div className="space-y-6">
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="customer">Customer *</Label>
                    <Select value={orderForm.customer_id} onValueChange={(value) => setOrderForm({...orderForm, customer_id: value})}>
                      <SelectTrigger>
                        <SelectValue placeholder="Select customer" />
                      </SelectTrigger>
                      <SelectContent>
                        {customers.map((customer) => (
                          <SelectItem key={customer.id} value={customer.id}>
                            {customer.name} ({customer.customer_code})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="order_date">Order Date *</Label>
                    <Input
                      id="order_date"
                      type="date"
                      value={orderForm.order_date}
                      onChange={(e) => setOrderForm({...orderForm, order_date: e.target.value})}
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="notes">Notes</Label>
                  <Textarea
                    id="notes"
                    value={orderForm.notes}
                    onChange={(e) => setOrderForm({...orderForm, notes: e.target.value})}
                    placeholder="Additional notes..."
                  />
                </div>

                <div className="border-t pt-4">
                  <h3 className="text-lg font-medium mb-4">Add Spare Parts</h3>
                  <div className="grid grid-cols-3 gap-4 mb-4">
                    <div className="space-y-2">
                      <Label>Raw Material / Spare Part *</Label>
                      <RawMaterialDropdown
                        value={currentItem.part_id}
                        onValueChange={(value) => setCurrentItem({ ...currentItem, part_id: value })}
                        placeholder="Search by part name or code..."
                      />
                    </div>
                    <div className="space-y-2">
                      <Label>Quantity *</Label>
                      <Input
                        type="number"
                        min="1"
                        value={currentItem.quantity}
                        onChange={(e) => setCurrentItem({...currentItem, quantity: parseInt(e.target.value) || 1})}
                      />
                    </div>
                    <div className="flex items-end">
                      <Button onClick={addItemToOrder} className="w-full">
                        Add Item
                      </Button>
                    </div>
                  </div>

                  {orderItems.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="font-medium">Order Items</h4>
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Spare Part</TableHead>
                            <TableHead>Quantity</TableHead>
                            <TableHead>Actions</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {orderItems.map((item, index) => {
                            const material = rawMaterials.find(m => m.id === item.part_id);
                            return (
                              <TableRow key={index}>
                                <TableCell>
                                  {material ? `${material.name} (${material.part_code})` : 'Material not found'}
                                </TableCell>
                                <TableCell>{item.quantity}</TableCell>
                                <TableCell>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => removeItemFromOrder(index)}
                                  >
                                    Remove
                                  </Button>
                                </TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                    </div>
                  )}
                </div>

                <Button onClick={handleCreateSpareOrder} className="w-full">
                  Create Spare Order
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        </div>

        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
            <CardTitle>
              Spare Orders
            </CardTitle>
            <div className="flex w-full items-center gap-2 sm:w-auto">
              <Input aria-label="Search spare orders" className="flex-1 sm:w-64" placeholder="Order number, customer or status" value={q} onChange={(e) => setQ(e.target.value)} />
              {shown.length > 0 && <ExcelButton name="Spare orders" header={["Order", "Customer", "Order date", "Items", "Status"]} rows={() => shown.map((o) => [o.spare_order_number, o.customers?.name, dmy(o.order_date), o.spare_order_items?.length ?? 0, o.status.toLowerCase()])} />}
            </div>
          </CardHeader>
          <CardContent>
            <CloseNote show={close} q={q} className="pb-3" />
            <Table>
              <TableHeader>
                <TableRow>
                  <SortHead name="number" down sort={sort} onSort={setSort}>Order Number</SortHead>
                  <SortHead name="customer" sort={sort} onSort={setSort}>Customer</SortHead>
                  <SortHead name="date" down sort={sort} onSort={setSort}>Order Date</SortHead>
                  <SortHead name="items" down sort={sort} onSort={setSort}>Items</SortHead>
                  <SortHead name="status" sort={sort} onSort={setSort}>Status</SortHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.length === 0 && <TableEmpty columns={5} message={q ? "No spare order matches" : "No spare orders yet"} />}
                {shown.map((order) => (
                  <TableRow key={order.id}>
                    <TableCell className="font-mono">{order.spare_order_number}</TableCell>
                    <TableCell>{order.customers?.name || 'Unknown Customer'}</TableCell>
                    <TableCell>{new Date(order.order_date).toLocaleDateString()}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1">
                        <Package className="h-4 w-4" />
                        {order.spare_order_items?.length || 0} items
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge className={getStatusColor(order.status)}>
                        {order.status}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </DashboardLayout>
  );
};

export default SpareOrders;

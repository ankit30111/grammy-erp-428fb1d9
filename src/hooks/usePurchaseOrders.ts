import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { usePlantId } from "@/hooks/usePlantId";

export type PoStatus =
  | "DRAFT"
  | "PENDING_APPROVAL"
  | "APPROVED"
  | "PARTIALLY_RECEIVED"
  | "RECEIVED"
  | "CANCELLED";

export const usePurchaseOrders = () => {
  const plantId = usePlantId();
  return useQuery({
    queryKey: ["purchase_orders", plantId],
    enabled: !!plantId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("purchase_orders")
        .select(
          `*,
           vendors ( id, name ),
           purchase_order_items (
             *,
             parts ( id, name, part_code, uom )
           )`,
        )
        .eq("plant_id", plantId!)
        .order("created_at", { ascending: false });

      if (error) throw error;

      // received_quantity is maintained on the item by the GRN trigger.
      return (data || []).map((po: any) => ({
        ...po,
        purchase_order_items: (po.purchase_order_items || []).map((item: any) => ({
          ...item,
          received_quantity: Number(item.received_quantity || 0),
          // A line that was closed short is not waiting for anything more.
          pending_quantity: item.closed_at ? 0 : Math.max(0, Number(item.quantity || 0) - Number(item.received_quantity || 0)),
        })),
      }));
    },
  });
};

export const useUpdatePOStatus = () => {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  return useMutation({
    mutationFn: async ({ poId, status }: { poId: string; status: PoStatus }) => {
      const { error } = await supabase.from("purchase_orders").update({ status }).eq("id", poId);
      if (error) throw error;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["purchase_orders"] });

      const statusMap: Record<string, string> = {
        PENDING_APPROVAL: "sent for approval",
        APPROVED: "approved",
        CANCELLED: "cancelled",
      };

      toast({
        title: "Purchase order updated",
        description: `Purchase order ${statusMap[variables.status] || variables.status.toLowerCase()}`,
      });
    },
    onError: (error: any) => {
      console.error("Error updating PO status:", error);
      toast({
        title: "Could not update the purchase order",
        description: error?.message || "Please try again",
        variant: "destructive",
      });
    },
  });
};

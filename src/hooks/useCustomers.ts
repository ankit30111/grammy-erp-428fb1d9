import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

// Safe columns only. Banking + certificate URLs are revoked at the column
// level for `authenticated` (see migration 003e); they're admin-readable via
// the get_customer_finance(uuid) RPC, fetched on demand from the edit dialog.
const CUSTOMER_SAFE_COLS =
  "id, customer_code, name, brand_name, contact_person_name, email, contact_number, address, gst_number, is_active, created_at, updated_at, created_by";

export const useCustomers = () => {
  return useQuery({
    queryKey: ["customers"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("customers")
        .select(CUSTOMER_SAFE_COLS)
        .order("name");

      if (error) {
        console.error("Error fetching customers:", error);
        throw error;
      }
      return data || [];
    },
    retry: 3,
    retryDelay: 1000,
  });
};

/** Adds a customer with only the name (and GST number), from where it is found missing. The rest is filled in under Customers. */
export const useAddCustomer = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ name, gst }: { name: string; gst?: string }) => {
      const { data: all, error: e1 } = await supabase.from("customers").select("customer_code, name"); if (e1) throw e1;
      if ((all ?? []).some((c) => c.name.trim().toLowerCase() === name.trim().toLowerCase())) throw new Error("This customer is already in the list");
      const next = Math.max(0, ...(all ?? []).map((c) => Number(c.customer_code.replace(/\D/g, "")) || 0)) + 1;
      const { data, error } = await supabase.from("customers").insert({ customer_code: `CUST${String(next).padStart(3, "0")}`, name: name.trim(), gst_number: gst || null } as any).select("id").single();
      if (error) throw error; return data.id as string;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["customers"] }),
  });
};

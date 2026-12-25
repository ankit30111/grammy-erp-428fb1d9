import { useEffect } from "react";
import { Navigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ScanLine } from "lucide-react";
import { DashboardLayout } from "@/components/Layout/DashboardLayout";
import { PageHeader } from "@/components/shell/PageHeader";
import { Button } from "@/components/ui/button";
import { EmptyState, Loading } from "@/components/ui/meter";
import { supabase } from "@/integrations/supabase/client";

/** The address on a label: /p/E-121. It opens the part itself. */
export default function ScannedPart() {
  const { code = "" } = useParams(), { data, isLoading, error } = useQuery({ queryKey: ["parts", "scanned", code], queryFn: async () => { const { data, error } = await supabase.from("parts").select("id").eq("part_code", code.toUpperCase()).maybeSingle(); if (error) throw error; return data; } });
  useEffect(() => { try { sessionStorage.removeItem("erp-after-login"); } catch { /* ignore */ } }, []);
  if (data) return <Navigate to={`/management/parts?open=${data.id}`} replace />;
  return <DashboardLayout><PageHeader title={code} />{isLoading ? <Loading className="justify-center py-16" /> : <EmptyState title={error ? "The part could not be opened" : `There is no part ${code}`} hint={error ? (error as any).message : "The label may be of an old code, or was not read well."} action={<Button onClick={() => window.dispatchEvent(new Event("erp-scan"))}><ScanLine className="h-4 w-4" /> Scan again</Button>} />}</DashboardLayout>;
}

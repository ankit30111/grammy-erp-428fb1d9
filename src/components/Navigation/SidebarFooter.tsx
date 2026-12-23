import { LogOut } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";

export const SidebarFooter = ({ collapsed }: { collapsed: boolean }) => {
  const navigate = useNavigate();

  const signOut = async () => {
    const { error } = await supabase.auth.signOut();
    if (error) { toast.error(`Could not sign out: ${error.message}`); return; }
    toast.success("Signed out");
    navigate("/");
  };

  return (
    <div className="mt-auto border-t border-sidebar-border p-2">
      <button type="button" onClick={signOut} title={collapsed ? "Sign out" : undefined} aria-label="Sign out" className={cn("nav-link w-full", collapsed && "justify-center px-0")}>
        <span className="nav-tile"><LogOut size={18} /></span>
        {!collapsed && "Sign out"}
      </button>
    </div>
  );
};

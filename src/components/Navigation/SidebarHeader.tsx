import { Link } from "react-router-dom";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { cn } from "@/lib/utils";

interface SidebarHeaderProps {
  collapsed: boolean;
  /** Absent in the phone/tablet menu, which closes with its own button. */
  onToggle?: () => void;
}

export const SidebarHeader = ({ collapsed, onToggle }: SidebarHeaderProps) => (
  <div className={cn("flex h-14 shrink-0 items-center border-b border-sidebar-border", collapsed ? "justify-center" : "gap-1 pl-4 pr-2")}>
    {!collapsed && (
      <Link to="/dashboard" className="flex min-w-0 flex-1 items-center gap-2.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="Grammy ERP, to the dashboard">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-primary text-[16px] font-bold text-primary-foreground shadow-[inset_0_1px_0_hsl(0_0%_100%/0.18)]">G</span>
        <span className="truncate text-[15.5px] font-bold tracking-[-0.01em] text-foreground">Grammy ERP</span>
      </Link>
    )}
    {onToggle && (
      <button type="button" onClick={onToggle} aria-label={collapsed ? "Make the menu wide" : "Make the menu narrow"} title={collapsed ? "Wide menu" : "Narrow menu"}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
      </button>
    )}
  </div>
);

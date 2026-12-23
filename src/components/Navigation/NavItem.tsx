import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

interface NavItemProps {
  to: string;
  icon: ReactNode;
  label: string;
  active: boolean;
  collapsed: boolean;
  /** How much work waits for this person on that page. */
  waiting?: number;
}

export const NavItem = ({ to, icon, label, active, collapsed, waiting = 0 }: NavItemProps) => {
  const link = (
    <Link to={to} aria-current={active ? "page" : undefined} aria-label={waiting ? `${label}, ${waiting} waiting` : label}
      className={cn("nav-link", active && "active", collapsed && "justify-center px-0")}>
      <span className="nav-tile">{icon}</span>
      {!collapsed && <span className="min-w-0 flex-1 truncate">{label}</span>}
      {waiting > 0 && (collapsed
        ? <span className="absolute right-1.5 top-1 h-2 w-2 rounded-full bg-primary ring-2 ring-sidebar" />
        : <span className="mr-1 rounded-full bg-primary/10 px-2 py-1 text-[12.5px] font-semibold leading-none text-primary">{waiting > 99 ? "99+" : waiting}</span>)}
    </Link>
  );
  if (!collapsed) return <li>{link}</li>;
  return (
    <Tooltip>
      <TooltipTrigger asChild><li>{link}</li></TooltipTrigger>
      <TooltipContent side="right">{label}{waiting > 0 && ` (${waiting} waiting)`}</TooltipContent>
    </Tooltip>
  );
};

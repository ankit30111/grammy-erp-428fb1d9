import { useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import { cn } from "@/lib/utils";
import { useMyTasks } from "@/components/Dashboard/MyTasks";
import { NavItem } from "./NavItem";
import { SidebarHeader } from "./SidebarHeader";
import { SidebarFooter } from "./SidebarFooter";
import { managementItems, menuPathOf, navigationItems, NavigationItem } from "./navigationConfig";
import { useAuth } from "@/contexts/AuthContext";

const KEY = "erp-menu-small";
const wasSmall = () => { try { return localStorage.getItem(KEY) === "1"; } catch { return false; } };

/** inDrawer: shown inside the slide-over menu on phones and tablets: full width, never collapsed. */
export function Sidebar({ inDrawer = false }: { inDrawer?: boolean }) {
  const [small, setSmall] = useState(wasSmall);
  const collapsed = !inDrawer && small;
  const { isAdmin, canAccessModule } = useAuth();
  const { data: tasks } = useMyTasks();
  // A product page or an inspection page still belongs to its menu entry, so that entry stays lit.
  const here = menuPathOf(useLocation().pathname);

  const toggle = () => setSmall((s) => {
    try { localStorage.setItem(KEY, s ? "0" : "1"); } catch { /* private window: only for this visit */ }
    return !s;
  });

  const groups = useMemo(() => {
    const visible = (item: NavigationItem) => (item.adminOnly ? isAdmin : item.module ? canAccessModule(item.module) : true);
    const map = new Map<string, NavigationItem[]>();
    for (const item of [...navigationItems, ...managementItems]) {
      if (!visible(item)) continue;
      const key = item.group ?? "Other";
      map.set(key, [...(map.get(key) ?? []), item]);
    }
    return [...map.entries()];
  }, [isAdmin, canAccessModule]);

  // The same work as "Waiting for you", counted next to the page where it is done.
  const waiting = useMemo(() => {
    const n = new Map<string, number>();
    for (const t of tasks ?? []) {
      const to = menuPathOf(t.link);
      if (to) n.set(to, (n.get(to) ?? 0) + t.waiting);
    }
    return n;
  }, [tasks]);

  return (
    <div
      className={cn(
        "flex h-full flex-col border-r border-sidebar-border bg-sidebar transition-[width] duration-300 ease-settle",
        inDrawer ? "w-full" : collapsed ? "w-[60px]" : "w-64",
      )}
    >
      <SidebarHeader collapsed={collapsed} onToggle={inDrawer ? undefined : toggle} />

      <nav aria-label="Menu" className="flex-1 space-y-4 overflow-y-auto overflow-x-hidden px-2 py-3">
        {groups.map(([group, items]) => (
          <div key={group}>
            {collapsed
              ? <div aria-hidden className="mx-2 mb-2 border-t border-sidebar-border first:hidden" />
              : <div className="px-2 pb-1 text-[13px] font-semibold text-muted-foreground/80">{group}</div>}
            <ul className="space-y-0.5">
              {items.map((item) => (
                <NavItem key={item.to} to={item.to} icon={item.icon} label={item.label} collapsed={collapsed}
                  active={item.to === here} waiting={waiting.get(item.to)} />
              ))}
            </ul>
          </div>
        ))}
      </nav>

      <SidebarFooter collapsed={collapsed} />
    </div>
  );
}

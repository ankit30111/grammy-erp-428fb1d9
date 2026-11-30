
import { useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { NavItem } from "./NavItem";
import { SidebarHeader } from "./SidebarHeader";
import { SidebarFooter } from "./SidebarFooter";
import { navigationItems, managementItems, NavigationItem } from "./navigationConfig";
import { useAuth } from "@/contexts/AuthContext";

/** inDrawer: shown inside the slide-over menu on phones and tablets: full width, never collapsed. */
export function Sidebar({ inDrawer = false }: { inDrawer?: boolean }) {
  const [collapsedState, setCollapsed] = useState(false);
  const collapsed = inDrawer ? false : collapsedState;
  const { isAdmin, canAccessModule } = useAuth();

  const allowedTabs: string[] = [];
  const userPermissions = null;
  const isLoading = false;

  const itemVisible = (item: NavigationItem) => {
    if (item.adminOnly) return isAdmin;
    if (item.module) return canAccessModule(item.module);
    return true;
  };

  const grouped = useMemo(() => {
    const groups = new Map<string, NavigationItem[]>();
    for (const item of navigationItems) {
      if (!itemVisible(item)) continue;
      const key = item.group ?? "OTHER";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(item);
    }
    return Array.from(groups.entries());
  }, [isAdmin, canAccessModule]);

  const visibleManagement = useMemo(
    () => managementItems.filter(itemVisible),
    [isAdmin, canAccessModule],
  );

  return (
    <div
      className={cn(
        "bg-sidebar flex flex-col transition-all duration-300 border-r border-sidebar-border",
        inDrawer ? "h-full w-full" : "h-screen",
        !inDrawer && (collapsed ? "w-16" : "w-64")
      )}
    >
      <SidebarHeader collapsed={collapsed} onToggle={inDrawer ? undefined : () => setCollapsed(!collapsed)} />

      <nav className="flex-1 py-3 px-2 space-y-4 overflow-y-auto">
        {grouped.map(([group, items]) => (
          <div key={group} className="space-y-0.5">
            {!collapsed && (
              <div className="text-[14px] font-semibold uppercase tracking-wider text-sidebar-foreground/50 px-3 py-1.5">
                {group}
              </div>
            )}
            <ul className="space-y-0.5">
              {items.map((item) => (
                <NavItem
                  key={item.to}
                  to={item.to}
                  icon={item.icon}
                  label={item.label}
                  collapsed={collapsed}
                  allowedTabs={allowedTabs}
                  subItems={item.subItems}
                  badge={item.badge}
                />
              ))}
            </ul>
          </div>
        ))}

        {visibleManagement.length > 0 && (
          <div className="space-y-0.5">
            {!collapsed && (
              <div className="text-[14px] font-semibold uppercase tracking-wider text-sidebar-foreground/50 px-3 py-1.5">
                MANAGEMENT
              </div>
            )}
            <ul className="space-y-0.5">
              {visibleManagement.map((item) => (
                <NavItem
                  key={item.to}
                  to={item.to}
                  icon={item.icon}
                  label={item.label}
                  collapsed={collapsed}
                  allowedTabs={allowedTabs}
                />
              ))}
            </ul>
          </div>
        )}
      </nav>

      <SidebarFooter 
        collapsed={collapsed} 
        allowedTabs={allowedTabs} 
        userPermissions={userPermissions} 
        isLoading={isLoading} 
      />
    </div>
  );
}

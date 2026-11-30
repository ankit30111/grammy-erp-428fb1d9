
import { ReactNode, useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { ClockWarning } from "./ClockWarning";
import { Sidebar } from "@/components/Navigation/Sidebar";
import { Bell, Menu, Search } from "lucide-react";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { UserProfileDropdown } from "./UserProfileDropdown";
import { ThemeToggle } from "./ThemeToggle";

interface DashboardLayoutProps {
  children: ReactNode;
}

/**
 * The page shell. It adapts to the screen (responsive layout): from 1024 px wide the menu is a
 * fixed sidebar; on phones and tablets it is hidden behind a menu button and slides in over the
 * page, so the page itself gets the whole width.
 */
export function DashboardLayout({ children }: DashboardLayoutProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const { pathname, search } = useLocation();
  useEffect(() => setMenuOpen(false), [pathname, search]);

  return (
    <div className="flex h-[100dvh] bg-background">
      <div className="hidden lg:flex">
        <Sidebar />
      </div>
      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent side="left" className="w-[18rem] max-w-[85vw] p-0">
          <SheetTitle className="sr-only">Menu</SheetTitle>
          <Sidebar inDrawer />
        </SheetContent>
      </Sheet>
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="bg-card/80 backdrop-blur supports-[backdrop-filter]:bg-card/60 border-b border-border h-14 flex items-center px-3 sm:px-4 lg:px-6 gap-2 sm:gap-4">
          <Button variant="ghost" size="icon" className="shrink-0 lg:hidden" aria-label="Open menu" onClick={() => setMenuOpen(true)}>
            <Menu className="h-5 w-5" />
          </Button>
          <div className="hidden min-w-0 flex-1 max-w-md sm:block">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search across your workspace..."
                className="pl-9 h-9 bg-muted/50 border-transparent focus-visible:bg-card focus-visible:border-border"
              />
            </div>
          </div>

          <div className="flex items-center gap-1 ml-auto">
            <ThemeToggle />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="relative text-muted-foreground hover:text-foreground">
                  <Bell className="h-4 w-4" />
                  <span className="absolute top-1.5 right-1.5 bg-primary text-primary-foreground text-[13px] font-semibold rounded-full h-4 w-4 flex items-center justify-center">
                    3
                  </span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-72">
                <DropdownMenuLabel>Notifications</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="cursor-pointer">
                  <div className="flex flex-col gap-1">
                    <p className="font-medium">Quality Alert: Batch 452A</p>
                    <p className="text-xs text-muted-foreground">10 minutes ago</p>
                  </div>
                </DropdownMenuItem>
                <DropdownMenuItem className="cursor-pointer">
                  <div className="flex flex-col gap-1">
                    <p className="font-medium">Inventory Low: SKU-78452</p>
                    <p className="text-xs text-muted-foreground">35 minutes ago</p>
                  </div>
                </DropdownMenuItem>
                <DropdownMenuItem className="cursor-pointer">
                  <div className="flex flex-col gap-1">
                    <p className="font-medium">New PO Approval Required</p>
                    <p className="text-xs text-muted-foreground">1 hour ago</p>
                  </div>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="cursor-pointer justify-center text-primary">
                  View all notifications
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <UserProfileDropdown />
          </div>
        </header>

        <ClockWarning />
        <main className="min-w-0 flex-1 overflow-auto bg-background p-3 sm:p-4 lg:p-6">{children}</main>
      </div>
    </div>
  );
}

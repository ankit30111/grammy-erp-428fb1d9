
import { lazy, ReactNode, Suspense, useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { ClockWarning } from "./ClockWarning";
import { Sidebar } from "@/components/Navigation/Sidebar";
import { CalendarRange, Menu, Search } from "lucide-react";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TaskBell } from "./TaskBell";
import { UserProfileDropdown } from "./UserProfileDropdown";
import { ThemeToggle } from "./ThemeToggle";

const PlanBoard = lazy(() => import("@/components/Board/PlanBoard").then((m) => ({ default: m.PlanBoard })));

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
  // The plan board opens over any page, so the page underneath stays as it was.
  const [boardOpen, setBoardOpen] = useState(false);
  useEffect(() => { setMenuOpen(false); setBoardOpen(false); }, [pathname, search]);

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
            {pathname !== "/board" && (
              <Button variant="outline" size="sm" className="mr-1 h-9" aria-label="Open the plan board" onClick={() => setBoardOpen(true)}>
                <CalendarRange className="h-4 w-4" /> <span className="hidden sm:inline">Plan Board</span>
              </Button>
            )}
            <ThemeToggle />
            <TaskBell />

            <UserProfileDropdown />
          </div>
        </header>

        <Sheet open={boardOpen} onOpenChange={setBoardOpen}>
          <SheetContent side="right" className="w-full overflow-y-auto p-4 sm:max-w-[min(64rem,94vw)] sm:p-6">
            <SheetTitle className="mb-4 pr-8">Plan Board</SheetTitle>
            {boardOpen && <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}><PlanBoard /></Suspense>}
          </SheetContent>
        </Sheet>

        <ClockWarning />
        <main className="min-w-0 flex-1 overflow-auto bg-background p-3 sm:p-4 lg:p-6">{children}</main>
      </div>
    </div>
  );
}

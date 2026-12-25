import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, Outlet, useLocation, useNavigationType } from "react-router-dom";
import { CalendarRange, Menu, Search } from "lucide-react";
import { Sidebar } from "@/components/Navigation/Sidebar";
import { IntakeButton } from "@/components/Intake/Camera";
import { Intake } from "@/components/Intake/Intake";
import { NextStep } from "@/components/shell/NextStep";
import { GlobalSearch } from "@/components/Search/GlobalSearch";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { useAuth } from "@/contexts/AuthContext";
import { useNewVersion } from "@/hooks/useNewVersion";
import { ClockWarning } from "./ClockWarning";
import { PageError } from "./PageError";
import { TaskBell } from "./TaskBell";
import { ThemeToggle } from "./ThemeToggle";
import { UserProfileDropdown } from "./UserProfileDropdown";

/** How far down each visited page was scrolled, so Back returns to the same place in a long list. */
const scrolledTo = new Map<string, number>();

function usePageMotion() {
  const ref = useRef<HTMLElement>(null);
  const { pathname, key } = useLocation();
  const how = useNavigationType();
  const restoring = useRef(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      el.animate?.([{ opacity: 0.35, transform: "translateY(5px)" }, { opacity: 1, transform: "none" }], { duration: 220, easing: "cubic-bezier(.16,1,.3,1)" });
    }
    const goal = how === "POP" ? scrolledTo.get(key) ?? 0 : 0;
    el.scrollTop = goal;
    if (!goal) return;
    // The list has to load before the old place exists again.
    restoring.current = true;
    const until = Date.now() + 2500;
    let frame = 0;
    const again = () => {
      el.scrollTop = goal;
      if (Math.abs(el.scrollTop - goal) > 2 && Date.now() < until) frame = requestAnimationFrame(again);
      else restoring.current = false;
    };
    const stop = () => { restoring.current = false; cancelAnimationFrame(frame); };
    frame = requestAnimationFrame(again);
    el.addEventListener("wheel", stop, { once: true, passive: true });
    el.addEventListener("touchstart", stop, { once: true, passive: true });
    return () => { stop(); el.removeEventListener("wheel", stop); el.removeEventListener("touchstart", stop); };
    // A changed filter or tab in the address is still the same page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const note = () => { if (!restoring.current) scrolledTo.set(key, el.scrollTop); };
    note();
    el.addEventListener("scroll", note, { passive: true });
    return () => el.removeEventListener("scroll", note);
  }, [key]);

  return ref;
}

/**
 * The frame around every page: menu, top bar, search. It is drawn once and stays while
 * the pages change inside it, so the menu keeps its place and the page alone is replaced.
 *
 * From 1024 px wide the menu is a fixed sidebar; on phones and tablets it is hidden behind a menu
 * button and slides in over the page, so the page itself gets the whole width.
 */
export function AppShell() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const { pathname, search } = useLocation();
  const { canAccessModule } = useAuth();
  const main = usePageMotion();
  useNewVersion();
  useEffect(() => { setMenuOpen(false); }, [pathname, search]);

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
        <header className="flex h-14 items-center gap-2 border-b border-border bg-card px-3 sm:gap-3 sm:px-4 lg:px-6">
          <Button variant="ghost" size="icon" className="shrink-0 lg:hidden" aria-label="Open menu" onClick={() => setMenuOpen(true)}>
            <Menu className="h-5 w-5" />
          </Button>
          <button type="button" onClick={() => setSearchOpen(true)} aria-label="Search the ERP"
            className="group hidden h-9 min-w-0 max-w-md flex-1 items-center gap-2.5 rounded-lg border border-transparent bg-sunken px-3 text-left text-[14.5px] text-muted-foreground transition-[border-color,background-color,box-shadow] duration-150 hover:border-primary/30 hover:bg-card hover:shadow-xs focus-visible:border-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/15 sm:flex">
            <Search className="h-4 w-4 shrink-0 transition-colors group-hover:text-primary" />
            <span className="flex-1 truncate">Search a part, PO, file, person or page</span>
            <kbd className="rounded-[5px] border bg-card px-1.5 py-0.5 font-sans text-[12px] font-medium">Ctrl K</kbd>
          </button>
          <Button variant="ghost" size="icon" className="shrink-0 text-muted-foreground sm:hidden" aria-label="Search the ERP" onClick={() => setSearchOpen(true)}>
            <Search className="h-[18px] w-[18px]" />
          </Button>

          <div className="ml-auto flex items-center gap-1">
            {pathname !== "/projection" && canAccessModule("commerce") && (
              <Button variant="outline" className="mr-1" asChild>
                <Link to="/projection" aria-label="Open the projections"><CalendarRange className="h-4 w-4" /> <span className="hidden sm:inline">Projections</span></Link>
              </Button>
            )}
            <span className="mr-1"><IntakeButton /></span>
            <ThemeToggle />
            <TaskBell />
            <UserProfileDropdown />
          </div>
        </header>

        <Intake />
        <NextStep />
        <GlobalSearch open={searchOpen} onOpenChange={setSearchOpen} />

        <ClockWarning />
        <main ref={main} className="min-w-0 flex-1 overflow-auto bg-background p-3 sm:p-4 lg:p-6">
          <PageError where={pathname}><Outlet /></PageError>
        </main>
      </div>
    </div>
  );
}

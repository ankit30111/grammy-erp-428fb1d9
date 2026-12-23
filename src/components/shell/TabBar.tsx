import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";

import { cn } from "@/lib/utils";

export interface TabBarItem {
  id: string;
  label: string;
  count?: number;
  /** When set, the tab behaves as a route link instead of an in-page tab. */
  to?: string;
}

interface TabBarProps {
  tabs: TabBarItem[];
  value?: string;
  onChange?: (value: string) => void;
  /** Sync the active in-page tab to the ?tab= query parameter. Defaults to true. */
  syncToUrl?: boolean;
  /** Query parameter name used when syncing. Defaults to "tab". */
  paramName?: string;
  /** Other words in the address that mean the same on every tab. The filters of one tab are left behind. */
  keep?: string[];
  className?: string;
}

export function TabBar({
  tabs,
  value,
  onChange,
  syncToUrl = true,
  paramName = "tab",
  keep = [],
  className,
}: TabBarProps) {
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  const isRouteMode = tabs.some((tab) => Boolean(tab.to));
  const paramValue = searchParams.get(paramName);
  const validIds = tabs.map((tab) => tab.id);

  // On mount (and whenever the URL param changes) adopt the tab named in the URL.
  useEffect(() => {
    if (isRouteMode || !syncToUrl || !onChange) return;
    if (paramValue && validIds.includes(paramValue) && paramValue !== value) {
      onChange(paramValue);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paramValue, isRouteMode, syncToUrl]);

  const handleSelect = (id: string) => {
    onChange?.(id);
    if (!syncToUrl) return;
    const next = new URLSearchParams([...searchParams].filter(([k]) => keep.includes(k)));
    next.set(paramName, id);
    setSearchParams(next, { replace: true });
  };

  const isRouteActive = (to: string) => {
    if (location.pathname === to) return true;
    // Longest matching prefix wins so an "Overview" root tab is not always active.
    const bestMatch = tabs
      .filter((tab) => tab.to && (location.pathname === tab.to || location.pathname.startsWith(`${tab.to}/`)))
      .sort((a, b) => (b.to as string).length - (a.to as string).length)[0];
    return bestMatch?.to === to;
  };

  // One highlight that slides from tab to tab, instead of each tab switching its own on and off.
  const bar = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ x: number; w: number } | null>(null);
  const activeId = tabs.find((tab) => (tab.to ? isRouteActive(tab.to) : tab.id === value))?.id;
  useLayoutEffect(() => {
    const el = bar.current;
    if (!el) return;
    const measure = () => {
      const tab = el.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
      setAt((old) => (!tab ? null : old && old.x === tab.offsetLeft && old.w === tab.offsetWidth ? old : { x: tab.offsetLeft, w: tab.offsetWidth }));
      return tab;
    };
    const tab = measure();
    // On a narrow screen the row scrolls: bring the open tab into view.
    if (tab && el.scrollWidth > el.clientWidth) el.scrollTo({ left: tab.offsetLeft - (el.clientWidth - tab.offsetWidth) / 2, behavior: "smooth" });
    const watch = new ResizeObserver(() => { measure(); });
    el.querySelectorAll('[role="tab"]').forEach((t) => watch.observe(t));
    return () => watch.disconnect();
  }, [activeId, tabs.length]);

  /** The arrow keys walk through the tabs once one of them is focused. */
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const all = [...(bar.current?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [])];
    const next = all[all.indexOf(document.activeElement as HTMLElement) + (e.key === "ArrowRight" ? 1 : -1)];
    if (!next) return;
    e.preventDefault();
    next.focus();
    next.click();
  };

  return (
    <div ref={bar} className={cn("pill-tabs", at && "slides", className)} role="tablist" onKeyDown={onKey}>
      {at && <span aria-hidden className="pill-slide" style={{ width: at.w, transform: `translateX(${at.x}px)` }} />}
      {tabs.map((tab) => {
        const isActive = tab.to ? isRouteActive(tab.to) : tab.id === value;
        const inner = (
          <>
            <span>{tab.label}</span>
            {(tab.count ?? 0) > 0 && (
              <span className={cn("rounded-full px-[7px] py-px text-[12.5px] font-semibold leading-[1.35]", isActive ? "bg-primary/10 text-primary" : "bg-foreground/[0.07] text-foreground/75")}>
                {tab.count}
              </span>
            )}
          </>
        );

        if (tab.to) {
          return (
            <Link
              key={tab.id}
              to={tab.to}
              role="tab"
              aria-selected={isActive}
              className={cn("pill-tab", isActive && "active")}
            >
              {inner}
            </Link>
          );
        }

        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            className={cn("pill-tab", isActive && "active")}
            onClick={() => handleSelect(tab.id)}
          >
            {inner}
          </button>
        );
      })}
    </div>
  );
}

import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { CalendarClock, CheckCircle2, CircleAlert, PackageSearch } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { dmy, today } from "@/hooks/usePlans";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";

interface Item { kind: "LATE" | "SHORT" | "COMING"; area: string; title: string; detail: string; due: string | null; link: string; po_id: string | null }
const COLUMNS = [["LATE", "Late", CircleAlert, "text-destructive", "Nothing is late."], ["SHORT", "Short", PackageSearch, "text-warning", "No plan is short of parts."], ["COMING", "Next 7 days", CalendarClock, "text-primary", "Nothing is due this week."]] as const;
const days = (d: string) => { const n = Math.round((Date.parse(d) - Date.parse(today())) / 86_400_000); return n < -1 ? `${-n} days late` : n === -1 ? "1 day late" : n === 0 ? "today" : n === 1 ? "tomorrow" : dmy(d); };

/** The start of the day: what is late, what is short for the plans and what comes this week. Read from the records, a click opens the place where it is worked on. */
export function Today() {
  const [all, setAll] = useState<string[]>([]);
  const { data = [], isLoading, error } = useQuery({ queryKey: ["today-board"], refetchInterval: 120_000, refetchOnWindowFocus: true, queryFn: async () => { const { data, error } = await (supabase as any).rpc("today_board"); if (error) throw error; return (data ?? []) as Item[]; } });
  if (error) return null;
  return (
    <section aria-label="Today" data-today><h2 className="section-title mb-3">Today</h2>
      <div className="grid gap-3 lg:grid-cols-3">{COLUMNS.map(([kind, title, Icon, color, none]) => { const list = data.filter((d) => d.kind === kind), open = all.includes(kind), shown = open ? list : list.slice(0, 5); return (
        <div key={kind} data-board={kind} className="min-w-0 rounded-lg border bg-card shadow-sm">
          <h3 className="flex items-center gap-2 border-b px-4 py-3 text-sm font-semibold"><Icon className={cn("h-4 w-4", list.length ? color : "text-muted-foreground")} /> {title}{list.length > 0 && <span className={cn("ml-auto text-lg font-bold leading-none tabular-nums", color)}>{list.length}</span>}</h3>
          {isLoading ? <div className="space-y-2 p-4"><Skeleton className="h-9" /><Skeleton className="h-9" /></div> : !list.length ? <p className="flex items-center gap-2 px-4 py-4 text-sm text-muted-foreground"><CheckCircle2 className="h-4 w-4 text-success" /> {none}</p>
            : <ul className="divide-y">{shown.map((d) => <li key={d.link + d.title}><Link to={d.link} className="flex items-start justify-between gap-3 px-4 py-2.5 text-sm hover:bg-muted/50"><span className="min-w-0"><span className="block truncate font-medium">{d.title}</span><span className="block truncate text-xs text-muted-foreground">{d.area}: {d.detail}</span></span>{d.due && <span className={cn("shrink-0 whitespace-nowrap text-xs", d.due < today() ? "font-medium text-destructive" : "text-muted-foreground")}>{days(d.due)}</span>}</Link></li>)}</ul>}
          {list.length > 5 && <button type="button" className="w-full border-t px-4 py-2 text-left text-sm font-medium text-primary hover:bg-muted/50" onClick={() => setAll(open ? all.filter((k) => k !== kind) : [...all, kind])}>{open ? "Show fewer" : `Show all ${list.length}`}</button>}
        </div>); })}</div>
    </section>
  );
}

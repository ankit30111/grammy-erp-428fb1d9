import type { ReactElement } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, CheckCircle2, ListTodo } from "lucide-react";
import { managementItems, menuPathOf, navigationItems } from "@/components/Navigation/navigationConfig";
import { Skeleton } from "@/components/ui/skeleton";
import { supabase } from "@/integrations/supabase/client";

export interface Task { key: string; area: string; title: string; waiting: number; oldest: string | null; link: string }

/** Days between a date and today, in words. */
export const age = (iso: string | null) => {
  if (!iso) return "";
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const days = Math.round((today.getTime() - new Date(iso.slice(0, 10) + "T00:00:00").getTime()) / 86_400_000);
  return days > 1 ? `oldest ${days} days` : days === 1 ? "oldest from yesterday" : days === 0 ? "from today" : `due in ${-days} day${days === -1 ? "" : "s"}`;
};

export function useMyTasks() {
  return useQuery({
    queryKey: ["my-tasks"], refetchInterval: 30_000, refetchOnWindowFocus: true,
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("my_tasks");
      if (error) throw error;
      return (data ?? []) as Task[];
    },
  });
}

/** The picture of the page where a task is done, the same one as in the menu. */
export const taskIcon = (link: string): ReactElement => {
  const to = menuPathOf(link);
  return [...navigationItems, ...managementItems].find((i) => i.to === to)?.icon ?? <ListTodo size={18} />;
};

/**
 * "Waiting for you": the work each department has pending, taken from the records themselves. Nobody
 * sends a task; it appears when the work exists and disappears when the work is done. A click leads to
 * the page where it is done.
 */
export function MyTasks() {
  const { data: tasks = [], isLoading, error } = useMyTasks();
  const sorted = [...tasks].sort((a, b) => a.area.localeCompare(b.area) || (a.oldest ?? "9999").localeCompare(b.oldest ?? "9999"));
  const total = tasks.reduce((n, t) => n + t.waiting, 0);

  return (
    <section aria-label="Waiting for you">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="section-title">Waiting for you</h2>
        {total > 0 && <Link to="/my-tasks" className="group inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline">{total.toLocaleString("en-IN")} item{total === 1 ? "" : "s"} in {tasks.length} task{tasks.length === 1 ? "" : "s"} <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" /></Link>}
      </div>

      {error ? <p className="text-sm text-destructive">{(error as any).message}</p>
        : isLoading ? (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">{[0, 1, 2, 3].map((n) => <Skeleton key={n} className="h-[74px] rounded-lg" />)}</div>
        ) : !tasks.length ? (
          <p className="flex items-center gap-2 rounded-lg border bg-card px-4 py-5 text-sm text-muted-foreground shadow-sm"><CheckCircle2 className="h-4 w-4 text-success" /> Nothing is waiting for you.</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {sorted.map((t) => (
              <li key={t.key} className="min-w-0">
                <Link to={t.link} className="card-hover group flex h-full items-center gap-3 rounded-lg border border-border/80 bg-card px-3.5 py-3 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[11px] bg-accent text-accent-foreground transition-colors duration-200 group-hover:bg-primary group-hover:text-primary-foreground">{taskIcon(t.link)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14.5px] font-semibold leading-snug">{t.title}</span>
                    <span className="block text-[13px] leading-snug text-muted-foreground">{t.area}{t.oldest ? `, ${age(t.oldest)}` : ""}</span>
                  </span>
                  <span className="shrink-0 text-[22px] font-bold leading-none tracking-[-0.02em] text-primary">{t.waiting.toLocaleString("en-IN")}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
    </section>
  );
}

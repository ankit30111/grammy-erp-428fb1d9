import { useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Bell, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { age, useMyTasks } from "@/components/Dashboard/MyTasks";
import { Loading } from "@/components/ui/meter";

/** Oldest first, so what has waited longest is at the top. */
const byOldest = (a: { oldest: string | null }, b: { oldest: string | null }) =>
  (a.oldest ?? "9999").localeCompare(b.oldest ?? "9999");

/** What the bell last said about next steps. Outside the component: every page brings its own bell. */
let lastTurn: string | null = null;

/**
 * The bell shows the signed-in person's pending tasks (the same list as "Waiting for you"). The
 * number is how many tasks are open; a task goes away by itself when the work is done.
 */
export function TaskBell() {
  const { data: tasks = [], isLoading, error } = useMyTasks();
  const sorted = [...tasks].sort(byOldest);
  const count = tasks.length;

  // A step before mine was just closed: say so at once, on whatever page I am.
  const navigate = useNavigate();
  const turn = tasks.filter((t) => t.key === "task-ready" || t.key === "task-tell").map((t) => `${t.title}|${t.waiting}`).join("~");
  useEffect(() => {
    if (isLoading) return;
    if (lastTurn !== null && turn && turn !== lastTurn) {
      for (const t of turn.split("~").filter((x) => !lastTurn!.split("~").includes(x))) toast.info(t.slice(0, t.lastIndexOf("|")), { duration: 12_000, action: { label: "Open", onClick: () => navigate("/my-tasks") } });
    }
    lastTurn = turn;
  }, [turn, isLoading, navigate]);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="relative text-muted-foreground hover:text-foreground"
          aria-label={count ? `${count} task${count === 1 ? "" : "s"} waiting for you` : "No tasks waiting"}>
          <Bell className="h-4 w-4" />
          {count > 0 && (
            <span className="absolute right-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[11px] font-semibold leading-none text-primary-foreground">
              {count > 9 ? "9+" : count}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[min(22rem,calc(100vw-1.5rem))]">
        <DropdownMenuLabel className="flex items-baseline justify-between gap-2">
          <span>Waiting for you</span>
          {count > 0 && <span className="text-xs font-normal text-muted-foreground">{count} task{count === 1 ? "" : "s"}</span>}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {isLoading ? <Loading className="px-2 py-3" />
          : error ? <p className="px-2 py-3 text-sm text-destructive">{(error as any).message}</p>
          : !count ? (
            <p className="flex items-center gap-2 px-2 py-3 text-sm text-muted-foreground"><CheckCircle2 className="h-4 w-4 text-success" /> Nothing is waiting for you.</p>
          ) : (
            <div className="max-h-[60dvh] overflow-y-auto">
              {sorted.slice(0, 8).map((t) => (
                <DropdownMenuItem key={t.key} asChild className="cursor-pointer">
                  <Link to={t.link} className="flex items-start gap-3">
                    <span className="mt-0.5 min-w-[2.25rem] rounded bg-primary/10 px-1.5 py-0.5 text-center text-sm font-semibold tabular-nums text-primary">{t.waiting.toLocaleString("en-IN")}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{t.title}</span>
                      <span className="block text-xs text-muted-foreground">{t.area}{t.oldest ? ` · ${age(t.oldest)}` : ""}</span>
                    </span>
                  </Link>
                </DropdownMenuItem>
              ))}
            </div>
          )}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild className="cursor-pointer justify-center text-primary">
          <Link to="/my-tasks">{count > 8 ? `See all ${count} tasks` : "Open my tasks"}</Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

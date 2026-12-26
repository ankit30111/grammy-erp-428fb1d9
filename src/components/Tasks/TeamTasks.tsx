import { FileSpreadsheet } from "lucide-react";
import { saveList } from "@/lib/bulk";
import { dmy } from "@/hooks/usePlans";
const dmyOf = (d?: string | null) => (d ? dmy(d) : "");
import { useState } from "react";
import { CheckCircle2, ChevronDown, Copy, Flag, ListTree, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { useAsked } from "@/hooks/useAsked";
import { useTeamTasks, type TaskStatus, type TeamTask } from "@/hooks/useTeamTasks";
import { Badge } from "@/components/ui/badge";
import { Option, Pick } from "@/components/Plans/fields";
import { AddSubTask } from "./SubTasks";
import { STATUS_LABEL, TaskDialog } from "./TaskDialog";
import { Loading } from "@/components/ui/meter";

const ORDER: TaskStatus[] = ["OPEN", "IN_PROGRESS", "CLOSED"];
const fmt = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const day = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const first = (name: string) => name.split(" ")[0];

const SORTS: Option[] = [["due", "Due date, earliest first"], ["due-last", "Due date, latest first"], ["new", "Newest added first"], ["old", "Oldest added first"]];
type Compare = (a: TeamTask, b: TeamTask) => number;
/** Closed ones last, urgent ones on top whatever is chosen, then the chosen order. A task without a due date comes after those that have one. */
const sorter = (sort: string, hot: (t: TeamTask) => boolean): Compare => (a, b) =>
  Number(a.status === "CLOSED") - Number(b.status === "CLOSED") || Number(hot(b)) - Number(hot(a)) ||
  (sort === "new" ? b.created_at.localeCompare(a.created_at) : sort === "old" ? a.created_at.localeCompare(b.created_at)
    : Number(!a.due_date) - Number(!b.due_date) || (sort === "due-last" ? -1 : 1) * (a.due_date ?? "").localeCompare(b.due_date ?? "")) || a.title.localeCompare(b.title);
const KEPT = "task-sort", kept = () => { try { return localStorage.getItem(KEPT) || "due"; } catch { return "due"; } };

/** The person's open tasks as one WhatsApp message. */
const whatsapp = (name: string, tasks: TeamTask[]) =>
  [`${first(name)}, your open tasks (${fmt(today())}):`, "", ...tasks.map((t, i) => `${i + 1}. ${t.is_urgent ? "🔴 *URGENT* " : ""}${t.title}${t.due_date ? ` - *${fmt(t.due_date)}*` : ""}${t.remarks ? ` (_${t.remarks.replace(/\s+/g, " ")}_)` : ""}`)].join("\n");

/** Steps in the order they are done: a step comes after the one it waits for. */
const inOrder = (steps: TeamTask[]) => {
  const out: TeamTask[] = [], left = [...steps].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const add = (s: TeamTask) => { out.push(s); left.filter((x) => x.depends_on === s.id && !out.includes(x)).forEach(add); };
  left.filter((s) => !s.depends_on || !left.some((x) => x.id === s.depends_on)).forEach(add);
  return [...out, ...left.filter((s) => !out.includes(s))];
};

/**
 * Tasks given to people, from meetings or by a head. One person owns a task and can split it into
 * sub-tasks for others; the task shows how many are done. A sub-task can wait for another one, and its
 * person is told in the bell when it is their turn. The heads see everybody's tasks.
 */
export function TeamTasks() {
  const { user } = useAuth();
  const { isHead, people, tasks, context, isLoading, error, progress, save, urgent, remove } = useTeamTasks();
  const [sort, setSort] = useState(kept), order = (v: string) => { setSort(v); try { localStorage.setItem(KEPT, v); } catch { /* only for this visit */ } };
  const [who, setWho] = useState<string | null>(null);
  const [showClosed, setShowClosed] = useState(false);
  const [editing, setEditing] = useState<TeamTask | "new" | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());

  useAsked("open", (id) => {
    const task = tasks.find((t) => t.id === id);
    if (task) setEditing(task); else toast.error("That task is not in your list.");
  }, !isLoading);
  useAsked("new", () => setEditing("new"), isHead);

  const byId = new Map(tasks.map((t) => [t.id, t]));
  const stepsOf = (id: string) => tasks.filter((t) => t.parent_id === id);
  /** Urgent itself, or one of its open steps is. */
  const hot = (t: TeamTask) => t.status !== "CLOSED" && (t.is_urgent || stepsOf(t.id).some((s) => s.is_urgent && s.status !== "CLOSED")), inSort = sorter(sort, hot);
  /** A sub-task is shown inside its task; on its own only to a person who cannot see the task. */
  const top = tasks.filter((t) => !t.parent_id || !byId.has(t.parent_id));
  const mine = tasks.find((t) => t.assignee_id === user?.id)?.assignee_name;
  const owners = [...new Set(tasks.filter((t) => showClosed || t.status !== "CLOSED").map((t) => t.assignee_name))]
    .sort((a, b) => Number(b === mine) - Number(a === mine) || a.localeCompare(b));
  const chosen = who && owners.includes(who) ? who : null;
  const rows = top.filter((t) => (showClosed || t.status !== "CLOSED")
    && (!chosen || t.assignee_name === chosen || stepsOf(t.id).some((s) => s.assignee_name === chosen && (showClosed || s.status !== "CLOSED")))).sort(inSort);
  const now = today();
  const canSplit = (t: TeamTask) => !t.parent_id && (isHead || t.assignee_id === user?.id);
  const canChange = (t: TeamTask) => isHead || (!!t.parent_id && byId.get(t.parent_id)?.assignee_id === user?.id);
  const toggle = (id: string) => setOpen((o) => { const n = new Set(o); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const setStatus = (t: TeamTask, status: TaskStatus) => progress.mutate({ id: t.id, status }, {
    onSuccess: () => {
      if (status !== "CLOSED") return;
      const next = tasks.filter((x) => x.depends_on === t.id && x.status === "OPEN").map((x) => x.assignee_name + (x.assignee_id ? "" : " (no login, tell them)"));
      toast.success(next.length ? `Closed. Next: ${next.join(", ")}` : "Task closed", { action: { label: "Undo", onClick: () => progress.mutate({ id: t.id, status: t.status }) } });
    },
  });
  // The arrows in the window go through the tasks of this list, or through the steps of the same task.
  const around = !editing || editing === "new" ? [] : (editing.parent_id && byId.has(editing.parent_id) ? inOrder(stepsOf(editing.parent_id)) : rows).map((t) => t.id);
  const goTo = (id: string) => setEditing(byId.get(id) ?? null);
  const copy = async () => {
    if (!chosen) return;
    try { await navigator.clipboard.writeText(whatsapp(chosen, tasks.filter((t) => t.assignee_name === chosen && t.status !== "CLOSED" && !t.waiting).sort(inSort))); toast.success("Copied. Paste it in WhatsApp."); }
    catch { toast.error("Could not copy"); }
  };

  const line = (t: TeamTask, step?: number) => {
    const closed = t.status === "CLOSED", late = !closed && !!t.due_date && t.due_date < now, steps = stepsOf(t.id), done = steps.filter((s) => s.status === "CLOSED").length;
    const ctx = context.find((c) => c.id === t.id), after = t.depends_on ? byId.get(t.depends_on)?.title ?? ctx?.after_title : null, yours = !closed && !t.waiting && !!t.ready_at;
    const red = !closed && t.is_urgent, stepRed = !red && hot(t), mayMark = !closed && canChange(t);
    const next = ORDER[(ORDER.indexOf(t.status) + 1) % 3];
    return (
      <div data-urgent={red || undefined} className={cn("flex items-start gap-3 border-l-4 border-l-transparent px-3 py-2.5 hover:bg-muted/50", red && "border-l-destructive bg-destructive-wash hover:bg-destructive-wash", step !== undefined && "pl-4 sm:pl-10")}>
        <Checkbox className="mt-0.5" checked={closed} disabled={progress.isPending || t.waiting || (!closed && done < steps.length)} aria-label={`${closed ? "Reopen" : "Close"}: ${t.title}`}
          onCheckedChange={(v) => setStatus(t, v === true ? "CLOSED" : "OPEN")} />
        <div className="min-w-0 flex-1">
          <p className={cn("text-sm font-medium", closed && "text-muted-foreground line-through", t.waiting && "text-muted-foreground")}>{red && <Badge variant="destructive" className="mr-2 align-[1px]">Urgent</Badge>}{t.title}</p>
          {ctx && !byId.has(t.parent_id!) && <p className="text-xs text-muted-foreground">Part of: {ctx.parent_title} ({ctx.owner_name}, {ctx.steps_done}/{ctx.steps} done)</p>}
          {t.remarks && <p className="whitespace-pre-line text-sm text-muted-foreground">{t.remarks}</p>}
          <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
            {(isHead || step !== undefined) && <span className="font-medium text-foreground">{t.assignee_name}{!t.assignee_id && " (no login)"}</span>}
            {t.waiting && after && <span className="font-medium text-warning">Waits for: {after}</span>}
            {yours && <span className="font-medium text-primary">{t.assignee_id === user?.id ? "Your turn now" : "Their turn now"}</span>}
            {t.due_date && <span className={cn(late && "font-medium text-destructive")}>{late ? "Late, was due" : "Due"} {fmt(t.due_date)}</span>}
            {stepRed && <span className="font-medium text-destructive">A sub-task is urgent</span>}
            <span>Added {fmt(day(t.created_at))}</span>
            {t.source === "MEETING" && <span>Meeting{t.meeting_date ? ` ${fmt(t.meeting_date)}` : ""}{t.meeting_title ? `: ${t.meeting_title}` : ""}</span>}
          </p>
          {steps.length > 0 && (
            <button type="button" className="mt-1.5 flex min-h-7 items-center gap-2 text-xs font-medium" aria-expanded={open.has(t.id)} onClick={() => toggle(t.id)}>
              <span className="flex h-1.5 w-20 overflow-hidden rounded-full bg-muted" aria-hidden="true"><i className="block h-full bg-primary" style={{ width: `${(done / steps.length) * 100}%` }} /></span>
              <span className="tabular-nums">{done}/{steps.length} done</span><ChevronDown className={cn("h-3.5 w-3.5 transition-transform", open.has(t.id) && "rotate-180")} />
            </button>
          )}
          {!steps.length && canSplit(t) && !closed && (
            <button type="button" className="mt-1 flex min-h-7 items-center gap-1.5 text-left text-xs text-primary hover:underline" aria-expanded={open.has(t.id)} onClick={() => toggle(t.id)}><ListTree className="h-3.5 w-3.5" /> Split into sub-tasks</button>
          )}
        </div>
        <Button size="sm" variant={t.status === "IN_PROGRESS" ? "secondary" : "outline"} className="h-7 shrink-0 px-2 text-xs" disabled={progress.isPending || t.waiting}
          aria-label={`Status ${t.waiting ? "Waiting" : STATUS_LABEL[t.status]}.${t.waiting ? "" : ` Change to ${STATUS_LABEL[next]}`}`}
          onClick={() => setStatus(t, next)}>{t.waiting ? "Waiting" : STATUS_LABEL[t.status]}</Button>
        {mayMark && <Button size="icon" variant="ghost" className={cn("h-7 w-7 shrink-0", red ? "text-destructive" : "text-muted-foreground")} aria-pressed={red} disabled={urgent.isPending} title={red ? "Not urgent any more" : "Mark as urgent"} aria-label={`${red ? "Not urgent any more" : "Mark as urgent"}: ${t.title}`} onClick={() => urgent.mutate({ id: t.id, urgent: !red })}><Flag className={cn("h-3.5 w-3.5", red && "fill-current")} /></Button>}
        <Button size="icon" variant="ghost" className="h-7 w-7 shrink-0" aria-label={`Change: ${t.title}`} onClick={() => setEditing(t)}><Pencil className="h-3.5 w-3.5" /></Button>
      </div>
    );
  };

  return (
    <Card>
      <CardContent className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">{isHead ? "Tasks given to people" : "Tasks given to you"}</h2>
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-52"><Pick small label="Sort tasks" value={sort} onChange={order} options={SORTS} /></div>
            <label className="flex min-h-9 items-center gap-2 text-sm text-muted-foreground">
              <Checkbox checked={showClosed} onCheckedChange={(v) => setShowClosed(v === true)} /> Show closed
            </label>
            {isHead && chosen && <Button size="sm" variant="outline" onClick={copy}><Copy className="mr-1.5 h-3.5 w-3.5" />Copy for WhatsApp</Button>}
            {rows.length > 0 && <Button size="sm" variant="outline" title="Download this list as an Excel file" onClick={() => saveList("Tasks", ["Task", "Owner", "Due", "Status", "Urgent", "Remarks", "Sub-task of", "Added", "Meeting"], rows.flatMap((x) => [x, ...tasks.filter((c) => c.parent_id === x.id)]).map((x) => [x.title, x.assignee_name, dmyOf(x.due_date), x.status.toLowerCase().replace(/_/g, " "), x.is_urgent ? "yes" : "", x.remarks, x.parent_id ? byId.get(x.parent_id)?.title : "", dmyOf(x.created_at), x.meeting_title]))}><FileSpreadsheet className="mr-1 h-4 w-4" />Excel</Button>}
            {isHead && <Button size="sm" onClick={() => setEditing("new")}><Plus className="mr-1 h-4 w-4" />New task</Button>}
          </div>
        </div>

        {isHead && owners.length > 1 && (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Show tasks of">
            {[null, ...owners].map((o) => (
              <Button key={o ?? "all"} size="sm" variant={chosen === o ? "default" : "outline"} aria-pressed={chosen === o} onClick={() => setWho(o)}>
                {o ? (owners.filter((x) => first(x) === first(o)).length > 1 ? o : first(o)) : "Everyone"}
                <span className="ml-1.5 text-xs tabular-nums opacity-70">{tasks.filter((t) => t.status !== "CLOSED" && (!o || t.assignee_name === o)).length}</span>
              </Button>
            ))}
          </div>
        )}

        {isLoading ? <Loading />
          : error ? <p className="text-sm text-destructive">{(error as any).message}</p>
          : !rows.length ? <p className="flex items-center gap-2 text-sm text-muted-foreground"><CheckCircle2 className="h-4 w-4 text-success" /> No open tasks.</p>
          : (
            <ul className="divide-y rounded-md border">
              {rows.map((t) => {
                const steps = inOrder(stepsOf(t.id));
                return (
                  <li key={t.id} data-task={t.title}>
                    {line(t)}
                    {open.has(t.id) && (
                      <div className="border-t bg-muted/20">
                        {steps.length > 0 && <ul className="divide-y">{steps.map((s, i) => <li key={s.id} data-step={s.title}>{line(s, i)}</li>)}</ul>}
                        {canSplit(t) && t.status !== "CLOSED" && <div className={cn("px-3 py-3 sm:pl-10", steps.length > 0 && "border-t")}><AddSubTask task={t} steps={steps} people={people} saving={save.isPending} onAdd={(d, after) => save.mutate(d, { onSuccess: (id) => after(id) })} /></div>}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
      </CardContent>

      {editing && (
        <TaskDialog
          ids={around} onGo={goTo}
          task={editing === "new" ? null : editing} people={people} full={editing === "new" ? isHead : canChange(editing)} saving={save.isPending || progress.isPending || remove.isPending}
          steps={editing !== "new" && editing.parent_id && canChange(editing) ? inOrder(stepsOf(editing.parent_id)).filter((s) => s.id !== editing.id) : undefined}
          onClose={() => setEditing(null)}
          onSave={(draft, andNext) => {
            const next = andNext && editing !== "new" ? around[around.indexOf(editing.id) + 1] : undefined;
            const close = { onSuccess: () => { if (next) { toast.success("Saved"); goTo(next); } else setEditing(null); } };
            if (editing === "new" || canChange(editing)) save.mutate({ ...draft, remarks: draft.remarks || null, id: editing === "new" ? undefined : editing.id }, close);
            else progress.mutate({ id: editing.id, status: draft.status, remarks: draft.remarks ?? "" }, close);
          }}
          onDelete={editing !== "new" && canChange(editing) ? () => remove.mutate(editing.id, { onSuccess: () => setEditing(null) }) : undefined}
        />
      )}
    </Card>
  );
}

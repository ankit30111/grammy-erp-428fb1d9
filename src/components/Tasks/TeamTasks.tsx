import { useState } from "react";
import { CheckCircle2, Copy, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { useTeamTasks, type TaskStatus, type TeamTask } from "@/hooks/useTeamTasks";
import { STATUS_LABEL, TaskDialog } from "./TaskDialog";

const ORDER: TaskStatus[] = ["OPEN", "IN_PROGRESS", "CLOSED"];
const fmt = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const first = (name: string) => name.split(" ")[0];

/** Late and dated tasks first, then those without a date; closed ones last. */
const byDue = (a: TeamTask, b: TeamTask) =>
  Number(a.status === "CLOSED") - Number(b.status === "CLOSED") ||
  (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999") || a.title.localeCompare(b.title);

/** The person's open tasks as one WhatsApp message. */
const whatsapp = (name: string, tasks: TeamTask[]) =>
  [`${first(name)}, your open tasks (${fmt(today())}):`, "", ...tasks.map((t, i) => `${i + 1}. ${t.title}${t.due_date ? ` - *${fmt(t.due_date)}*` : ""}${t.remarks ? ` (_${t.remarks.replace(/\s+/g, " ")}_)` : ""}`)].join("\n");

/**
 * Tasks given to people, from meetings or by a head. The owner ticks a task to close it and adds
 * remarks; the heads see everybody's tasks and can change any of them.
 */
export function TeamTasks() {
  const { user } = useAuth();
  const { isHead, people, tasks, isLoading, error, progress, save, remove } = useTeamTasks();
  const [who, setWho] = useState<string | null>(null);
  const [showClosed, setShowClosed] = useState(false);
  const [editing, setEditing] = useState<TeamTask | "new" | null>(null);

  const mine = tasks.find((t) => t.assignee_id === user?.id)?.assignee_name;
  const owners = [...new Set(tasks.filter((t) => showClosed || t.status !== "CLOSED").map((t) => t.assignee_name))]
    .sort((a, b) => Number(b === mine) - Number(a === mine) || a.localeCompare(b));
  const chosen = who && owners.includes(who) ? who : null;
  const rows = tasks.filter((t) => (showClosed || t.status !== "CLOSED") && (!chosen || t.assignee_name === chosen)).sort(byDue);
  const now = today();

  const setStatus = (t: TeamTask, status: TaskStatus) => progress.mutate({ id: t.id, status }, {
    onSuccess: () => { if (status === "CLOSED") toast.success("Task closed", { action: { label: "Undo", onClick: () => progress.mutate({ id: t.id, status: t.status }) } }); },
  });
  const copy = async () => {
    if (!chosen) return;
    try { await navigator.clipboard.writeText(whatsapp(chosen, rows.filter((t) => t.status !== "CLOSED"))); toast.success("Copied. Paste it in WhatsApp."); }
    catch { toast.error("Could not copy"); }
  };

  return (
    <Card>
      <CardContent className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">{isHead ? "Tasks given to people" : "Tasks given to you"}</h2>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex min-h-9 items-center gap-2 text-sm text-muted-foreground">
              <Checkbox checked={showClosed} onCheckedChange={(v) => setShowClosed(v === true)} /> Show closed
            </label>
            {isHead && chosen && <Button size="sm" variant="outline" onClick={copy}><Copy className="mr-1.5 h-3.5 w-3.5" />Copy for WhatsApp</Button>}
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

        {isLoading ? <p className="text-sm text-muted-foreground">Loading…</p>
          : error ? <p className="text-sm text-destructive">{(error as any).message}</p>
          : !rows.length ? <p className="flex items-center gap-2 text-sm text-muted-foreground"><CheckCircle2 className="h-4 w-4 text-success" /> No open tasks.</p>
          : (
            <ul className="divide-y rounded-md border">
              {rows.map((t) => {
                const closed = t.status === "CLOSED";
                const late = !closed && !!t.due_date && t.due_date < now;
                return (
                  <li key={t.id} className="flex items-start gap-3 px-3 py-2.5 hover:bg-muted/50">
                    <Checkbox className="mt-0.5" checked={closed} disabled={progress.isPending} aria-label={`${closed ? "Reopen" : "Close"}: ${t.title}`}
                      onCheckedChange={(v) => setStatus(t, v === true ? "CLOSED" : "OPEN")} />
                    <div className="min-w-0 flex-1">
                      <p className={cn("text-sm font-medium", closed && "text-muted-foreground line-through")}>{t.title}</p>
                      {t.remarks && <p className="whitespace-pre-line text-sm text-muted-foreground">{t.remarks}</p>}
                      <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                        {isHead && <span className="font-medium text-foreground">{t.assignee_name}{!t.assignee_id && " (no login)"}</span>}
                        {t.due_date && <span className={cn(late && "font-medium text-destructive")}>{late ? "Late, was due" : "Due"} {fmt(t.due_date)}</span>}
                        {t.source === "MEETING" && <span>Meeting{t.meeting_date ? ` ${fmt(t.meeting_date)}` : ""}{t.meeting_title ? `: ${t.meeting_title}` : ""}</span>}
                      </p>
                    </div>
                    <Button size="sm" variant={t.status === "IN_PROGRESS" ? "secondary" : "outline"} className="h-7 shrink-0 px-2 text-xs" disabled={progress.isPending}
                      aria-label={`Status ${STATUS_LABEL[t.status]}. Change to ${STATUS_LABEL[ORDER[(ORDER.indexOf(t.status) + 1) % 3]]}`}
                      onClick={() => setStatus(t, ORDER[(ORDER.indexOf(t.status) + 1) % 3])}>{STATUS_LABEL[t.status]}</Button>
                    <Button size="icon" variant="ghost" className="h-7 w-7 shrink-0" aria-label={`Change: ${t.title}`} onClick={() => setEditing(t)}><Pencil className="h-3.5 w-3.5" /></Button>
                  </li>
                );
              })}
            </ul>
          )}
      </CardContent>

      {editing && (
        <TaskDialog
          key={editing === "new" ? "new" : editing.id}
          task={editing === "new" ? null : editing} people={people} full={isHead} saving={save.isPending || progress.isPending || remove.isPending}
          onClose={() => setEditing(null)}
          onSave={(draft) => {
            const close = { onSuccess: () => setEditing(null) };
            if (isHead) save.mutate({ ...draft, remarks: draft.remarks || null, id: editing === "new" ? undefined : editing.id }, close);
            else if (editing !== "new") progress.mutate({ id: editing.id, status: draft.status, remarks: draft.remarks ?? "" }, close);
          }}
          onDelete={isHead && editing !== "new" ? () => remove.mutate(editing.id, { onSuccess: () => setEditing(null) }) : undefined}
        />
      )}
    </Card>
  );
}

import { useEffect, useState } from "react";
import { RecordNav } from "@/components/shell/RecordNav";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useSafeClose } from "@/hooks/useSafeClose";
import { Checkbox } from "@/components/ui/checkbox";
import { saysUrgent, type TaskDraft, type TaskStatus, type TeamTask } from "@/hooks/useTeamTasks";
import { cn } from "@/lib/utils";

export const STATUS_LABEL: Record<TaskStatus, string> = { OPEN: "Open", IN_PROGRESS: "In progress", CLOSED: "Closed" };
const OTHER = "other";

interface Props {
  /** The task to change, or null for a new one. */
  task: TeamTask | null;
  people: { id: string; full_name: string }[];
  /** Heads change everything, and the owner of a task its sub-tasks. The others change status and remarks. */
  full: boolean;
  /** On a sub-task: the other steps it can wait for. */
  steps?: TeamTask[];
  saving: boolean;
  onClose: () => void;
  onSave: (draft: TaskDraft, andNext: boolean) => void;
  onDelete?: () => void;
  /** The tasks in the order of the list behind the window, for the arrows. */
  ids?: string[];
  onGo?: (id: string) => void;
}

export function TaskDialog({ ids = [], onGo, ...p }: Props) {
  const [unsaved, setUnsaved] = useState(false), close = useSafeClose(unsaved, p.onClose), id = p.task?.id;
  return (
    <Dialog open onOpenChange={(o) => !o && close()}>
      <DialogContent className="sm:max-w-lg" nav={id && onGo && <RecordNav ids={ids} current={id} noun="task" unsaved={unsaved} onGo={onGo} />}>
        <TaskForm key={id ?? "new"} {...p} hasNext={!!id && !!ids[ids.indexOf(id) + 1] && ids.includes(id)} onDirty={setUnsaved} />
      </DialogContent>
    </Dialog>
  );
}

function TaskForm({ task, people, full, steps, saving, hasNext, onDirty, onClose, onSave, onDelete }: Omit<Props, "ids" | "onGo"> & { hasNext: boolean; onDirty: (dirty: boolean) => void }) {
  const [title, setTitle] = useState(task?.title ?? "");
  const [owner, setOwner] = useState(task ? task.assignee_id ?? OTHER : "");
  const [ownerName, setOwnerName] = useState(task && !task.assignee_id ? task.assignee_name : "");
  const [due, setDue] = useState(task?.due_date ?? "");
  const [status, setStatus] = useState<TaskStatus>(task?.status ?? "OPEN");
  const [remarks, setRemarks] = useState(task?.remarks ?? "");
  const [after, setAfter] = useState(task?.depends_on ?? "");
  // Ticked by itself when the text says urgent, until somebody decides otherwise.
  const [marked, setMarked] = useState<boolean | null>(task ? task.is_urgent : null), hot = marked ?? saysUrgent(`${title} ${remarks}`);
  const [askDelete, setAskDelete] = useState(false);

  const person = people.find((p) => p.id === owner);
  const name = owner === OTHER ? ownerName.trim() : person?.full_name ?? task?.assignee_name ?? "";
  const ready = !!title.trim() && !!owner && !!name;

  const dirty = JSON.stringify([title, owner, ownerName, due, status, remarks, after, hot]) !== JSON.stringify([task?.title ?? "", task ? task.assignee_id ?? OTHER : "", task && !task.assignee_id ? task.assignee_name : "", task?.due_date ?? "", task?.status ?? "OPEN", task?.remarks ?? "", task?.depends_on ?? "", task?.is_urgent ?? false]);
  useEffect(() => { onDirty(dirty); return () => onDirty(false); }, [dirty]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = (andNext: boolean) => {
    if (!ready || saving) return;
    onSave({ title: title.trim(), assignee_id: owner === OTHER ? null : owner, assignee_name: name, due_date: due || null, status, remarks: remarks.trim(), is_urgent: hot, ...(steps ? { depends_on: after || null } : {}) }, andNext);
  };

  return (
    <>
        <DialogHeader><DialogTitle>{steps ? "Change sub-task" : task ? "Change task" : "New task"}</DialogTitle></DialogHeader>
        <form onSubmit={(e) => { e.preventDefault(); submit(false); }} className="space-y-4">
          {full ? (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="task-title">Task</Label>
                <Textarea id="task-title" rows={2} value={title} onChange={(e) => setTitle(e.target.value)} />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="task-owner">Owner</Label>
                  <Select value={owner} onValueChange={setOwner}>
                    <SelectTrigger id="task-owner"><SelectValue placeholder="Choose a person" /></SelectTrigger>
                    <SelectContent>
                      {people.map((p) => <SelectItem key={p.id} value={p.id}>{p.full_name}</SelectItem>)}
                      <SelectItem value={OTHER}>Someone without a login</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="task-due">Due date</Label>
                  <DatePicker id="task-due" value={due} onChange={setDue} placeholder="No date" />
                </div>
              </div>
              {steps && (
                <div className="space-y-1.5">
                  <Label htmlFor="task-after">Starts</Label>
                  <Select value={after || "now"} onValueChange={(v) => setAfter(v === "now" ? "" : v)}>
                    <SelectTrigger id="task-after"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="now">Can start now</SelectItem>
                      {steps.map((s) => <SelectItem key={s.id} value={s.id}>After: {s.title}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              )}
              <label className={cn("flex w-fit cursor-pointer items-center gap-2.5 rounded-md text-sm", hot && "font-medium text-destructive")}><Checkbox checked={hot} onCheckedChange={(v) => setMarked(v === true)} /> Urgent, keep it on top</label>
              {owner === OTHER && (
                <div className="space-y-1.5">
                  <Label htmlFor="task-name">Name</Label>
                  <Input id="task-name" value={ownerName} onChange={(e) => setOwnerName(e.target.value)} />
                  <p className="text-xs text-muted-foreground">They cannot see it in the ERP; the heads keep it up to date.</p>
                </div>
              )}
            </>
          ) : <p className="text-sm font-medium">{title}</p>}
          <div className="space-y-1.5">
            <Label htmlFor="task-status">Status</Label>
            <Select value={status} onValueChange={(v) => setStatus(v as TaskStatus)}>
              <SelectTrigger id="task-status"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(STATUS_LABEL).map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="task-remarks">Remarks</Label>
            <Textarea id="task-remarks" rows={3} value={remarks} onChange={(e) => setRemarks(e.target.value)} />
          </div>
          <DialogFooter className="gap-2">
            {onDelete && (
              <Button type="button" variant={askDelete ? "destructive" : "ghost"} className="sm:mr-auto" disabled={saving}
                onClick={() => (askDelete ? onDelete() : setAskDelete(true))}>{askDelete ? "Delete for good?" : "Delete"}</Button>
            )}
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            {hasNext && <Button type="button" variant="outline" disabled={!ready || saving} onClick={() => submit(true)}>Save and next</Button>}
            <Button type="submit" disabled={!ready || saving}>{saving ? "Saving…" : "Save"}</Button>
          </DialogFooter>
        </form>
    </>
  );
}

import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DatePicker } from "@/components/ui/date-picker";
import { Option, Pick } from "@/components/Plans/fields";
import { saysUrgent, type TaskDraft, type TeamTask } from "@/hooks/useTeamTasks";

const OTHER = "other";

/** One line to split a task: what, who, by when, and after which step. */
export function AddSubTask({ task, steps, people, saving, onAdd }: { task: TeamTask; steps: TeamTask[]; people: { id: string; full_name: string }[]; saving: boolean; onAdd: (d: TaskDraft, done: (id: string) => void) => void }) {
  const [f, set] = useState({ title: "", who: "", name: "", due: "", after: "" });
  const person = people.find((p) => p.id === f.who), name = f.who === OTHER ? f.name.trim() : person?.full_name ?? "", ok = !!f.title.trim() && !!name;
  const add = () => onAdd({ title: f.title.trim(), assignee_id: f.who === OTHER ? null : f.who, assignee_name: name, due_date: f.due || null, status: "OPEN", remarks: null, is_urgent: saysUrgent(f.title), parent_id: task.id, depends_on: f.after || null },
    // In a chain the next step usually follows the one just added.
    (id) => set({ title: "", who: "", name: "", due: "", after: f.after ? id : "" }));
  return (
    <form className="grid grid-cols-2 items-center gap-2 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_9.5rem_minmax(0,1fr)_auto]" onSubmit={(e) => { e.preventDefault(); if (ok && !saving) add(); }}>
      <Input className="col-span-2 h-9 lg:col-span-1" aria-label="Sub-task" placeholder="What has to be done" value={f.title} onChange={(e) => set({ ...f, title: e.target.value })} />
      <div className="min-w-0 space-y-2"><Pick small label="Give it to" value={f.who} onChange={(who) => set({ ...f, who })} options={[...people.map((p): Option => [p.id, p.full_name]), [OTHER, "Someone without a login"]]} placeholder="Give it to" />
        {f.who === OTHER && <Input className="h-9" aria-label="Name" placeholder="Name, for example Vinod" value={f.name} onChange={(e) => set({ ...f, name: e.target.value })} />}</div>
      <DatePicker value={f.due} onChange={(due) => set({ ...f, due })} placeholder="Due date" />
      <Pick small label="Starts" value={f.after} onChange={(after) => set({ ...f, after })} options={[["", "Can start now"], ...steps.map((s): Option => [s.id, `After: ${s.title}`])]} />
      <Button type="submit" size="sm" className="h-9" disabled={!ok || saving}><Plus className="h-4 w-4" /> Add</Button>
    </form>
  );
}

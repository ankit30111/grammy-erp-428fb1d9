import { useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Plus, BookOpen } from "lucide-react";
import { type Program, usePrograms, useSkills, useTrainingMutations } from "@/hooks/useTraining";
import { ProgramWorkspace } from "./training/ProgramWorkspace";

export type ProgramDraft = Partial<Program> & { program_name: string };
export const EMPTY_PROGRAM: ProgramDraft = { program_name: "", pass_mark: 60 };
const sel = "h-10 w-full rounded-md border border-input bg-background px-2 text-sm";

/** The form for a training program, used to create one and to edit it later. */
export function ProgramForm({ initial, saving, submitLabel, onSubmit, onCancel }: {
  initial: ProgramDraft; saving: boolean; submitLabel: string; onSubmit: (p: ProgramDraft) => void; onCancel?: () => void;
}) {
  const [f, setF] = useState<ProgramDraft>(initial);
  const { data: skills = [] } = useSkills();
  const m = useTrainingMutations();
  const [newSkill, setNewSkill] = useState<string | null>(null);
  const text = (k: keyof Program) => ({ value: ((f as any)[k] as string | null) ?? "", onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value || null }) });
  const num = (k: keyof Program) => ({ type: "number", value: (f as any)[k] == null ? "" : String((f as any)[k]), onChange: (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value === "" ? null : Number(e.target.value) }) });
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (f.program_name.trim()) onSubmit({ ...f, program_name: f.program_name.trim(), pass_mark: f.pass_mark || 60 }); }}>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="md:col-span-2"><Label htmlFor="p-name">Program name</Label>
          <Input id="p-name" required value={f.program_name} onChange={(e) => setF({ ...f, program_name: e.target.value })} /></div>
        <div><Label htmlFor="p-trainer">Trainer</Label><Input id="p-trainer" {...text("trainer_name")} /></div>
        <div><Label htmlFor="p-audience">Who should attend</Label><Input id="p-audience" placeholder="Department, role, new joiners…" {...text("audience")} /></div>
        <div><Label htmlFor="p-hours">Duration (hours)</Label><Input id="p-hours" min="0" {...num("duration_hours")} /></div>
        <div><Label htmlFor="p-cost">Cost (₹)</Label><Input id="p-cost" min="0" step="0.01" {...num("cost")} /></div>
        <div><Label htmlFor="p-venue">Venue</Label><Input id="p-venue" placeholder="Training room, line 2…" {...text("venue")} /></div>
        <div><Label htmlFor="p-max">Max participants per session</Label><Input id="p-max" min="0" {...num("max_participants")} /></div>
        <div><Label htmlFor="p-pass">Pass mark (%)</Label><Input id="p-pass" min="1" max="100" {...num("pass_mark")} /></div>
        <div>
          <Label htmlFor="p-skill">Skill given on passing</Label>
          {newSkill === null ? (
            <select id="p-skill" className={sel} value={f.skill_id ?? ""} onChange={(e) => e.target.value === "__new" ? setNewSkill("") : setF({ ...f, skill_id: e.target.value || null })}>
              <option value="">No skill</option>
              {skills.map((s) => <option key={s.id} value={s.id}>{s.skill_name}</option>)}
              <option value="__new">+ New skill…</option>
            </select>
          ) : (
            <div className="flex gap-2">
              <Input autoFocus value={newSkill} placeholder="e.g. Soldering – certified" onChange={(e) => setNewSkill(e.target.value)} />
              <Button type="button" variant="outline" disabled={!newSkill.trim() || m.createSkill.isPending}
                      onClick={() => m.createSkill.mutate(newSkill, { onSuccess: (id: string) => { setF({ ...f, skill_id: id }); setNewSkill(null); } })}>Add</Button>
            </div>
          )}
        </div>
        <div><Label htmlFor="p-valid">Skill valid for (months)</Label><Input id="p-valid" min="1" placeholder="Leave empty if it never expires" {...num("skill_valid_months")} /></div>
      </div>
      <div><Label htmlFor="p-desc">Description</Label><Textarea id="p-desc" rows={2} {...text("description")} /></div>
      <div><Label htmlFor="p-obj">Objectives</Label><Textarea id="p-obj" rows={2} placeholder="What the trainee should be able to do afterwards" {...text("objectives")} /></div>
      <div><Label htmlFor="p-topics">Topics covered</Label><Textarea id="p-topics" rows={3} placeholder="One topic per line" {...text("topics")} /></div>
      <div><Label htmlFor="p-assess">How completion is checked</Label><Textarea id="p-assess" rows={2} placeholder="Test, practical on the line, supervisor sign-off…" {...text("assessment")} /></div>
      <DialogFooter className="gap-2">
        {onCancel && <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>}
        <Button type="submit" disabled={saving || !f.program_name.trim()}>{saving ? "Saving…" : submitLabel}</Button>
      </DialogFooter>
    </form>
  );
}

/**
 * HR → Training: programs, each with modules, a test series, sessions and results. Open a
 * program to manage it; results show on each employee's record.
 */
export function TrainingManagement() {
  const { data: programs = [], isLoading } = usePrograms();
  const m = useTrainingMutations();
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const shown = programs.filter((p) => showArchived || p.is_active);
  const opened = programs.find((p) => p.id === openId) ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-semibold">Training</h2>
        <div className="flex items-center gap-2">
          {programs.some((p) => !p.is_active) && (
            <Button variant="ghost" size="sm" onClick={() => setShowArchived(!showArchived)}>{showArchived ? "Hide archived" : "Show archived"}</Button>
          )}
          <Button onClick={() => setCreating(true)}><Plus className="mr-2 h-4 w-4" /> Create program</Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><BookOpen className="h-5 w-5" /> Programs</CardTitle>
          <CardDescription>Open a program to add modules, the test, sessions and results.</CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? <p className="text-sm text-muted-foreground">Loading…</p> : !shown.length ? (
            <p className="text-sm text-muted-foreground">No programs yet. Create one to start.</p>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {shown.map((p) => (
                <button key={p.id} type="button" onClick={() => setOpenId(p.id)}
                        className="rounded-lg border p-4 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold">{p.program_name}</h3>
                    {!p.is_active && <Badge variant="secondary">Archived</Badge>}
                  </div>
                  {p.description && <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{p.description}</p>}
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    <span>Trainer: {p.trainer_name || "not set"}</span>
                    {p.duration_hours != null && <span>{p.duration_hours} h</span>}
                    <span>Pass mark {p.pass_mark}%</span>
                    {p.skill && <span>Gives: {p.skill.skill_name}</span>}
                  </div>
                </button>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Create training program</DialogTitle>
            <DialogDescription>Add modules, the test and sessions after creating it.</DialogDescription>
          </DialogHeader>
          <ProgramForm initial={EMPTY_PROGRAM} saving={m.saveProgram.isPending} submitLabel="Create program"
                       onSubmit={(p) => m.saveProgram.mutate(p, { onSuccess: (id: string) => { setCreating(false); setOpenId(id); } })} />
        </DialogContent>
      </Dialog>

      {opened && <ProgramWorkspace program={opened} onClose={() => setOpenId(null)} />}
    </div>
  );
}

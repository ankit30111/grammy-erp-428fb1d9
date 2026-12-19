
import { useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { Plus, BookOpen, Pencil } from "lucide-react";

type Program = {
  id?: string; program_name: string; description: string | null; objectives: string | null; topics: string | null;
  audience: string | null; venue: string | null; assessment: string | null; trainer_name: string | null;
  duration_hours: number | null; cost: number | null; start_date: string | null; end_date: string | null; max_participants: number | null;
};
const EMPTY: Program = {
  program_name: "", description: null, objectives: null, topics: null, audience: null, venue: null, assessment: null,
  trainer_name: null, duration_hours: null, cost: null, start_date: null, end_date: null, max_participants: null,
};
const fmtD = (d?: string | null) => (d ? d.slice(0, 10).split("-").reverse().join("-") : "");

/** The form for a training program, used both to create one and to edit it later. */
function ProgramForm({ initial, saving, submitLabel, onSubmit, onCancel }: {
  initial: Program; saving: boolean; submitLabel: string; onSubmit: (p: Program) => void; onCancel?: () => void;
}) {
  const [f, setF] = useState<Program>(initial);
  const text = (k: keyof Program) => ({ value: (f[k] as string | null) ?? "", onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value || null }) });
  const num = (k: keyof Program) => ({ type: "number", value: f[k] == null ? "" : String(f[k]), onChange: (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value === "" ? null : Number(e.target.value) }) });
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (f.program_name.trim()) onSubmit({ ...f, program_name: f.program_name.trim() }); }}>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="md:col-span-2"><Label htmlFor="p-name">Program name</Label>
          <Input id="p-name" required value={f.program_name} onChange={(e) => setF({ ...f, program_name: e.target.value })} /></div>
        <div><Label htmlFor="p-trainer">Trainer</Label><Input id="p-trainer" {...text("trainer_name")} /></div>
        <div><Label htmlFor="p-audience">Who should attend</Label><Input id="p-audience" placeholder="Department, role, new joiners…" {...text("audience")} /></div>
        <div><Label htmlFor="p-hours">Duration (hours)</Label><Input id="p-hours" min="0" {...num("duration_hours")} /></div>
        <div><Label htmlFor="p-cost">Cost (₹)</Label><Input id="p-cost" min="0" step="0.01" {...num("cost")} /></div>
        <div><Label htmlFor="p-start">Start date</Label><Input id="p-start" type="date" {...text("start_date")} /></div>
        <div><Label htmlFor="p-end">End date</Label><Input id="p-end" type="date" {...text("end_date")} /></div>
        <div><Label htmlFor="p-max">Max participants</Label><Input id="p-max" min="0" {...num("max_participants")} /></div>
        <div><Label htmlFor="p-venue">Venue</Label><Input id="p-venue" placeholder="Training room, line 2, online…" {...text("venue")} /></div>
      </div>
      <div><Label htmlFor="p-desc">Description</Label><Textarea id="p-desc" rows={2} {...text("description")} /></div>
      <div><Label htmlFor="p-obj">Objectives</Label><Textarea id="p-obj" rows={2} placeholder="What the trainee should be able to do afterwards" {...text("objectives")} /></div>
      <div><Label htmlFor="p-topics">Topics covered</Label><Textarea id="p-topics" rows={4} placeholder="One topic per line" {...text("topics")} /></div>
      <div><Label htmlFor="p-assess">How completion is checked</Label><Textarea id="p-assess" rows={2} placeholder="Written test, practical on the line, supervisor sign-off…" {...text("assessment")} /></div>
      <DialogFooter className="gap-2">
        {onCancel && <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>}
        <Button type="submit" disabled={saving || !f.program_name.trim()}>{saving ? "Saving…" : submitLabel}</Button>
      </DialogFooter>
    </form>
  );
}

const Detail = ({ label, value, pre }: { label: string; value?: React.ReactNode; pre?: boolean }) => (
  <div className="min-w-0">
    <div className="text-xs text-muted-foreground">{label}</div>
    <div className={pre ? "whitespace-pre-wrap break-words text-sm" : "break-words text-sm"}>{value || <span className="text-muted-foreground">—</span>}</div>
  </div>
);

export function TrainingManagement() {
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: trainingPrograms, isLoading } = useQuery({
    queryKey: ['training-programs'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('training_programs')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) throw error;
      return data as unknown as (Program & { id: string })[];
    }
  });
  const opened = trainingPrograms?.find((p) => p.id === openId) ?? null;

  const { data: enrollments } = useQuery({
    queryKey: ['training-enrollments'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('employee_training')
        .select(`
          *,
          employees:employee_id (first_name, last_name, employee_code),
          training_programs:training_program_id (program_name)
        `);
      
      if (error) throw error;
      return data;
    }
  });

  const strip = ({ id: _id, ...rest }: Program) => rest;
  const createProgramMutation = useMutation({
    mutationFn: async (p: Program) => {
      const { error } = await (supabase as any).from('training_programs').insert([strip(p)]);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['training-programs'] });
      toast({ title: "Training program created" });
      setIsDialogOpen(false);
    },
    onError: (error: any) => toast({ title: "Error creating training program", description: error.message, variant: "destructive" }),
  });

  const updateProgramMutation = useMutation({
    mutationFn: async (p: Program) => {
      const { id, ...rest } = p as Program & { id: string };
      const { created_at: _c, updated_at: _u, ...fields } = rest as any;
      const { error } = await (supabase as any).from('training_programs').update(fields).eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['training-programs'] });
      toast({ title: "Training program saved" });
      setEditing(false);
    },
    onError: (error: any) => toast({ title: "Could not save the program", description: error.message, variant: "destructive" }),
  });

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'completed': return 'bg-success';
      case 'enrolled': return 'bg-primary';
      case 'dropped': return 'bg-destructive';
      default: return 'bg-gray-500';
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h2 className="text-xl font-semibold">Training Management</h2>
        <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
          <DialogTrigger asChild>
            <Button>
              <Plus className="h-4 w-4 mr-2" />
              Create Program
            </Button>
          </DialogTrigger>
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle>Create Training Program</DialogTitle>
              <DialogDescription>
                Create a new training program for employee development.
              </DialogDescription>
            </DialogHeader>
            
            <ProgramForm initial={EMPTY} saving={createProgramMutation.isPending} submitLabel="Create Program"
                         onSubmit={(p) => createProgramMutation.mutate(p)} />
          </DialogContent>
        </Dialog>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>
              <BookOpen className="h-5 w-5" />
              Training Programs
            </CardTitle>
            <CardDescription>Available training programs</CardDescription>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <div>Loading training programs...</div>
            ) : (
              <div className="space-y-4">
                {trainingPrograms?.map((program) => (
                  <button key={program.id} type="button" onClick={() => { setOpenId(program.id); setEditing(false); }}
                          className="block w-full rounded-lg border p-4 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <h3 className="font-semibold">{program.program_name}</h3>
                    {program.description && <p className="text-sm text-muted-foreground mt-1 line-clamp-2">{program.description}</p>}
                    <div className="flex justify-between items-center mt-2 text-sm">
                      <span>Trainer: {program.trainer_name || 'TBD'}</span>
                      <span>{program.duration_hours != null ? `${program.duration_hours}h` : ""}</span>
                    </div>
                    {program.start_date && (
                      <div className="text-sm text-muted-foreground mt-1">
                        {new Date(program.start_date).toLocaleDateString()} - {' '}
                        {program.end_date ? new Date(program.end_date).toLocaleDateString() : 'Ongoing'}
                      </div>
                    )}
                  </button>
                ))}
                {!trainingPrograms?.length && <p className="text-sm text-muted-foreground">No programs yet. Create one to start.</p>}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>
              Training Enrollments
            </CardTitle>
            <CardDescription>Employee training progress</CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Employee</TableHead>
                  <TableHead>Program</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Score</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {enrollments?.slice(0, 10).map((enrollment) => (
                  <TableRow key={enrollment.id}>
                    <TableCell className="text-sm">
                      {enrollment.employees?.employee_code}
                    </TableCell>
                    <TableCell className="text-sm">
                      {enrollment.training_programs?.program_name}
                    </TableCell>
                    <TableCell>
                      <Badge className={getStatusColor(enrollment.status || 'enrolled')}>
                        {enrollment.status}
                      </Badge>
                    </TableCell>
                    <TableCell>{enrollment.score || '-'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>

      {/* One program: everything about it, and Edit to add or change details. */}
      <Dialog open={!!opened} onOpenChange={(o) => { if (!o) { setOpenId(null); setEditing(false); } }}>
        <DialogContent className="max-w-2xl">
          {opened && (
            <>
              <DialogHeader className="pr-8">
                <DialogTitle>{opened.program_name}</DialogTitle>
                <DialogDescription>{editing ? "Change or add details, then save." : `Trainer: ${opened.trainer_name || "not set"}`}</DialogDescription>
              </DialogHeader>
              {editing ? (
                <ProgramForm initial={opened} saving={updateProgramMutation.isPending} submitLabel="Save changes"
                             onSubmit={(p) => updateProgramMutation.mutate({ ...p, id: opened.id })} onCancel={() => setEditing(false)} />
              ) : (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    <Detail label="Who should attend" value={opened.audience} />
                    <Detail label="Duration" value={opened.duration_hours != null ? `${opened.duration_hours} hours` : null} />
                    <Detail label="Cost" value={opened.cost != null ? `₹ ${Number(opened.cost).toLocaleString("en-IN")}` : null} />
                    <Detail label="Dates" value={opened.start_date ? `${fmtD(opened.start_date)} – ${opened.end_date ? fmtD(opened.end_date) : "ongoing"}` : null} />
                    <Detail label="Max participants" value={opened.max_participants} />
                    <Detail label="Venue" value={opened.venue} />
                  </div>
                  <Detail label="Description" value={opened.description} pre />
                  <Detail label="Objectives" value={opened.objectives} pre />
                  <Detail label="Topics covered" value={opened.topics} pre />
                  <Detail label="How completion is checked" value={opened.assessment} pre />
                  <DialogFooter>
                    <Button onClick={() => setEditing(true)}><Pencil className="mr-2 h-4 w-4" /> Edit program</Button>
                  </DialogFooter>
                </div>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

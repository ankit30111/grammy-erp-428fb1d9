import { useMemo, useState } from "react";
import { Archive, ArchiveRestore, ExternalLink, FileText, Film, Pencil, Plus, Printer, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import {
  type Enrolment, type Program, type Question, type Session, type TrainingModule,
  openTrainingFile, pct, useEmployeesLite, useProgramDetail, useTrainingMutations,
} from "@/hooks/useTraining";
import { ProgramForm } from "../TrainingManagement";
import { TestTaker } from "./TestTaker";
import { Loading } from "@/components/ui/meter";

const fmtD = (d?: string | null) => (d ? d.slice(0, 10).split("-").reverse().join("-") : "");
const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
const Detail = ({ label, value, pre }: { label: string; value?: React.ReactNode; pre?: boolean }) => (
  <div className="min-w-0">
    <div className="text-xs text-muted-foreground">{label}</div>
    <div className={cn("break-words text-sm", pre && "whitespace-pre-wrap")}>{value || <span className="text-muted-foreground">—</span>}</div>
  </div>
);
const name = (e?: Enrolment["employee"]) => (e ? [e.first_name, e.last_name].filter(Boolean).join(" ") : "");

type Tab = "details" | "modules" | "test" | "sessions";

/** One training program: details, modules, the test series, and sessions with results. */
export function ProgramWorkspace({ program: p, onClose }: { program: Program; onClose: () => void }) {
  const { data, isLoading } = useProgramDetail(p.id);
  const [tab, setTab] = useState<Tab>("details");
  const tabs: { id: Tab; label: string }[] = [
    { id: "details", label: "Details" },
    { id: "modules", label: `Modules${data ? ` (${data.modules.length})` : ""}` },
    { id: "test", label: `Test${data ? ` (${data.questions.length})` : ""}` },
    { id: "sessions", label: `Sessions & results${data ? ` (${data.enrolments.length})` : ""}` },
  ];
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="w-[min(96vw,1100px)] max-w-none max-h-[94vh] overflow-y-auto">
        <DialogHeader className="pr-8">
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle>{p.program_name}</DialogTitle>
            {!p.is_active && <Badge variant="secondary">Archived</Badge>}
          </div>
          <DialogDescription>{[p.trainer_name && `Trainer: ${p.trainer_name}`, `Pass mark ${p.pass_mark}%`, p.skill && `Gives: ${p.skill.skill_name}`].filter(Boolean).join(" · ")}</DialogDescription>
        </DialogHeader>
        <div className="pill-tabs" role="tablist">
          {tabs.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={cn("pill-tab", tab === t.id && "active")} onClick={() => setTab(t.id)}>{t.label}</button>
          ))}
        </div>
        {isLoading || !data ? <Loading /> : (
          <>
            {tab === "details" && <DetailsTab p={p} onDeleted={onClose} />}
            {tab === "modules" && <ModulesTab p={p} modules={data.modules} />}
            {tab === "test" && <TestTab p={p} questions={data.questions} />}
            {tab === "sessions" && <SessionsTab p={p} sessions={data.sessions} enrolments={data.enrolments} questions={data.questions} />}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function DetailsTab({ p, onDeleted }: { p: Program; onDeleted: () => void }) {
  const m = useTrainingMutations();
  const [editing, setEditing] = useState(false);
  if (editing) {
    return <ProgramForm initial={p} saving={m.saveProgram.isPending} submitLabel="Save changes"
                        onSubmit={(v) => m.saveProgram.mutate({ ...v, id: p.id }, { onSuccess: () => setEditing(false) })} onCancel={() => setEditing(false)} />;
  }
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Detail label="Who should attend" value={p.audience} />
        <Detail label="Duration" value={p.duration_hours != null ? `${p.duration_hours} hours` : null} />
        <Detail label="Cost" value={p.cost != null ? `₹ ${Number(p.cost).toLocaleString("en-IN")}` : null} />
        <Detail label="Venue" value={p.venue} />
        <Detail label="Max per session" value={p.max_participants} />
        <Detail label="Pass mark" value={`${p.pass_mark}%`} />
        <Detail label="Skill given" value={p.skill?.skill_name} />
        <Detail label="Skill valid for" value={p.skill_valid_months ? `${p.skill_valid_months} months` : p.skill ? "No expiry" : null} />
      </div>
      <Detail label="Description" value={p.description} pre />
      <Detail label="Objectives" value={p.objectives} pre />
      <Detail label="Topics covered" value={p.topics} pre />
      <Detail label="How completion is checked" value={p.assessment} pre />
      <div className="flex flex-wrap justify-end gap-2 border-t pt-3">
        <Button variant="ghost" className="text-destructive" onClick={() => window.confirm(`Delete ${p.program_name} with its modules, test and sessions? This can't be undone.`) && m.deleteProgram.mutate(p.id, { onSuccess: onDeleted })}>
          <Trash2 className="mr-1 h-4 w-4" /> Delete
        </Button>
        <Button variant="outline" onClick={() => m.saveProgram.mutate({ id: p.id, program_name: p.program_name, is_active: !p.is_active })}>
          {p.is_active ? <><Archive className="mr-1 h-4 w-4" /> Archive</> : <><ArchiveRestore className="mr-1 h-4 w-4" /> Restore</>}
        </Button>
        <Button onClick={() => setEditing(true)}><Pencil className="mr-1 h-4 w-4" /> Edit program</Button>
      </div>
      <p className="text-xs text-muted-foreground">A program with results can't be deleted (the employees' history would be lost); archive it instead.</p>
    </div>
  );
}

function ModulesTab({ p, modules }: { p: Program; modules: TrainingModule[] }) {
  const m = useTrainingMutations();
  const [editing, setEditing] = useState<Partial<TrainingModule> | null>(null);
  return (
    <div className="space-y-3">
      <div className="flex justify-end"><Button size="sm" onClick={() => setEditing({ program_id: p.id, title: "", sort: modules.length + 1 })}><Plus className="mr-1 h-4 w-4" /> Add module</Button></div>
      {!modules.length && <p className="text-sm text-muted-foreground">No modules yet. A module can hold a written lesson, a video link, and files or videos.</p>}
      <ol className="space-y-3">
        {modules.map((mod, i) => (
          <li key={mod.id} className="space-y-2 rounded-md border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-medium">{i + 1}. {mod.title}</h4>
              <div className="flex gap-1">
                <Button size="sm" variant="ghost" onClick={() => setEditing(mod)}><Pencil className="mr-1 h-4 w-4" /> Edit</Button>
                <Button size="icon" variant="ghost" aria-label={`Remove ${mod.title}`} onClick={() => window.confirm(`Remove module "${mod.title}" and its files?`) && m.deleteModule.mutate(mod.id)}><Trash2 className="h-4 w-4" /></Button>
              </div>
            </div>
            {mod.content && <p className="whitespace-pre-wrap break-words text-sm">{mod.content}</p>}
            {mod.video_url && (
              <a href={mod.video_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm text-primary underline-offset-2 hover:underline">
                <Film className="h-4 w-4" /> Video link <ExternalLink className="h-3 w-3" />
              </a>
            )}
            <div className="flex flex-wrap items-center gap-2">
              {mod.files.map((f) => (
                <span key={f.id} className="inline-flex items-center gap-1 rounded border px-2 py-1 text-xs">
                  <button type="button" className="inline-flex items-center gap-1 hover:underline" onClick={() => openTrainingFile(f.file_path)}>
                    {f.kind === "VIDEO" ? <Film className="h-3.5 w-3.5" /> : <FileText className="h-3.5 w-3.5" />}{f.file_name}
                  </button>
                  <button type="button" aria-label={`Remove ${f.file_name}`} className="text-muted-foreground hover:text-destructive" onClick={() => m.deleteModuleFile.mutate(f.id)}>×</button>
                </span>
              ))}
              <label className="inline-flex cursor-pointer items-center gap-1 rounded border border-dashed px-2 py-1 text-xs text-muted-foreground hover:bg-accent">
                <Upload className="h-3.5 w-3.5" /> {m.addModuleFile.isPending ? "Uploading…" : "Upload file or video"}
                <input type="file" className="sr-only" accept=".pdf,.ppt,.pptx,.doc,.docx,.xls,.xlsx,image/*,video/*"
                       onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) m.addModuleFile.mutate({ moduleId: mod.id, programId: p.id, file }); }} />
              </label>
            </div>
          </li>
        ))}
      </ol>
      {editing && (
        <Dialog open onOpenChange={(o) => !o && setEditing(null)}>
          <DialogContent className="max-w-2xl">
            <DialogHeader><DialogTitle>{editing.id ? "Edit module" : "Add module"}</DialogTitle></DialogHeader>
            <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (editing.title?.trim()) m.saveModule.mutate({ ...editing, title: editing.title.trim() }, { onSuccess: () => setEditing(null) }); }}>
              <div><Label htmlFor="m-title">Title</Label><Input id="m-title" required value={editing.title ?? ""} onChange={(e) => setEditing({ ...editing, title: e.target.value })} /></div>
              <div><Label htmlFor="m-content">Written lesson</Label><Textarea id="m-content" rows={8} value={editing.content ?? ""} placeholder="Steps, rules, do's and don'ts…" onChange={(e) => setEditing({ ...editing, content: e.target.value || null })} /></div>
              <div><Label htmlFor="m-video">Video link</Label><Input id="m-video" type="url" value={editing.video_url ?? ""} placeholder="https://… (YouTube, Drive)" onChange={(e) => setEditing({ ...editing, video_url: e.target.value || null })} /></div>
              <div><Label htmlFor="m-sort">Order</Label><Input id="m-sort" type="number" className="w-24" value={editing.sort ?? 0} onChange={(e) => setEditing({ ...editing, sort: Number(e.target.value) || 0 })} /></div>
              <p className="text-xs text-muted-foreground">Files and videos are uploaded on the module after saving.</p>
              <DialogFooter className="gap-2">
                <Button type="button" variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
                <Button type="submit" disabled={!editing.title?.trim() || m.saveModule.isPending}>Save module</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

/** Opens a printable test paper (no answers) or the answer key in a new window. */
function printPaper(p: Program, questions: Question[], key: boolean) {
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
  const total = questions.reduce((s, q) => s + q.marks, 0);
  const body = questions.map((q, i) => `
    <div class="q"><div><b>${i + 1}.</b> ${esc(q.question)} <span class="m">(${q.marks} mark${q.marks === 1 ? "" : "s"})</span></div>
      <ol type="A">${q.options.map((o, j) => `<li${key && j === q.correct_index ? ' class="ok"' : ""}>${esc(o)}${key && j === q.correct_index ? " ✔" : ""}</li>`).join("")}</ol></div>`).join("");
  const w = window.open("", "_blank");
  if (!w) return;
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(p.program_name)} – ${key ? "Answer key" : "Test"}</title>
  <style>body{font-family:Arial,sans-serif;margin:24px;font-size:14px}h1{font-size:18px;margin:0 0 4px}.meta{display:grid;grid-template-columns:1fr 1fr;gap:8px 24px;margin:12px 0 18px}
  .meta div{border-bottom:1px solid #999;padding:6px 0}.q{margin:0 0 14px;page-break-inside:avoid}.m{color:#666;font-size:12px}ol{margin:6px 0 0 18px}li{margin:3px 0}.ok{font-weight:bold}
  @media print{button{display:none}}</style></head><body>
  <button onclick="window.print()">Print</button>
  <h1>Grammy Group of Companies · ${esc(p.program_name)}</h1>
  <div>${key ? "ANSWER KEY – keep with HR" : `Pass mark ${p.pass_mark}% · Total ${total} marks · Tick one answer for each question`}</div>
  ${key ? "" : '<div class="meta"><div>Name:</div><div>Employee code:</div><div>Department:</div><div>Date:</div><div>Trainer:</div><div>Marks obtained:</div></div>'}
  ${body}</body></html>`);
  w.document.close();
}

function TestTab({ p, questions }: { p: Program; questions: Question[] }) {
  const m = useTrainingMutations();
  const [editing, setEditing] = useState<Partial<Question> | null>(null);
  const total = questions.reduce((s, q) => s + q.marks, 0);
  const blank = (): Partial<Question> => ({ program_id: p.id, question: "", options: ["", "", "", ""], correct_index: 0, marks: 1, sort: questions.length + 1 });
  const save = () => {
    if (!editing) return;
    const options = (editing.options ?? []).map((o) => o.trim());
    const filled = options.filter(Boolean);
    const correctText = options[editing.correct_index ?? 0];
    if (!editing.question?.trim() || filled.length < 2 || !correctText) return;
    m.saveQuestion.mutate({ ...editing, question: editing.question.trim(), options: filled, correct_index: filled.indexOf(correctText) }, { onSuccess: () => setEditing(null) });
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm text-muted-foreground">{questions.length} question{questions.length === 1 ? "" : "s"} · {total} marks · pass at {p.pass_mark}% ({Math.ceil((total * p.pass_mark) / 100)} marks)</span>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" disabled={!questions.length} onClick={() => printPaper(p, questions, false)}><Printer className="mr-1 h-4 w-4" /> Print test paper</Button>
          <Button size="sm" variant="outline" disabled={!questions.length} onClick={() => printPaper(p, questions, true)}><Printer className="mr-1 h-4 w-4" /> Answer key</Button>
          <Button size="sm" onClick={() => setEditing(blank())}><Plus className="mr-1 h-4 w-4" /> Add question</Button>
        </div>
      </div>
      {!questions.length && <p className="text-sm text-muted-foreground">No questions yet. Add multiple-choice questions; the trainee picks one answer each.</p>}
      <ol className="space-y-2">
        {questions.map((q, i) => (
          <li key={q.id} className="rounded-md border p-3 text-sm">
            <div className="flex items-start justify-between gap-2">
              <p className="font-medium">{i + 1}. {q.question} <span className="font-normal text-muted-foreground">({q.marks} mark{q.marks === 1 ? "" : "s"})</span></p>
              <div className="flex shrink-0 gap-1">
                <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Edit question" onClick={() => setEditing({ ...q, options: [...q.options, ...Array(Math.max(0, 4 - q.options.length)).fill("")] })}><Pencil className="h-4 w-4" /></Button>
                <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Remove question" onClick={() => window.confirm("Remove this question?") && m.deleteQuestion.mutate(q.id)}><Trash2 className="h-4 w-4" /></Button>
              </div>
            </div>
            <ol type="A" className="ml-5 mt-1 list-[upper-alpha] space-y-0.5">
              {q.options.map((o, j) => <li key={j} className={j === q.correct_index ? "font-semibold text-success" : ""}>{o}{j === q.correct_index ? " ✓" : ""}</li>)}
            </ol>
          </li>
        ))}
      </ol>
      {editing && (
        <Dialog open onOpenChange={(o) => !o && setEditing(null)}>
          <DialogContent className="max-w-xl">
            <DialogHeader><DialogTitle>{editing.id ? "Edit question" : "Add question"}</DialogTitle><DialogDescription>Fill 2 to 6 options and mark the right one.</DialogDescription></DialogHeader>
            <div className="space-y-3">
              <div><Label htmlFor="q-text">Question</Label><Textarea id="q-text" rows={2} value={editing.question ?? ""} onChange={(e) => setEditing({ ...editing, question: e.target.value })} /></div>
              <div className="space-y-2">
                {(editing.options ?? []).map((o, j) => (
                  <div key={j} className="flex items-center gap-2">
                    <input type="radio" name="correct" aria-label={`Option ${String.fromCharCode(65 + j)} is correct`} checked={editing.correct_index === j} onChange={() => setEditing({ ...editing, correct_index: j })} />
                    <span className="w-5 text-sm text-muted-foreground">{String.fromCharCode(65 + j)}</span>
                    <Input value={o} placeholder={`Option ${String.fromCharCode(65 + j)}`} onChange={(e) => { const opts = [...(editing.options ?? [])]; opts[j] = e.target.value; setEditing({ ...editing, options: opts }); }} />
                  </div>
                ))}
                {(editing.options?.length ?? 0) < 6 && <Button type="button" size="sm" variant="ghost" onClick={() => setEditing({ ...editing, options: [...(editing.options ?? []), ""] })}>+ Option</Button>}
              </div>
              <div className="flex items-center gap-2"><Label htmlFor="q-marks">Marks</Label><Input id="q-marks" type="number" min="1" className="w-20" value={editing.marks ?? 1} onChange={(e) => setEditing({ ...editing, marks: Math.max(1, Number(e.target.value) || 1) })} /></div>
            </div>
            <DialogFooter className="gap-2">
              <Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
              <Button disabled={m.saveQuestion.isPending} onClick={save}>Save question</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

function SessionsTab({ p, sessions, enrolments, questions }: { p: Program; sessions: Session[]; enrolments: Enrolment[]; questions: Question[] }) {
  const m = useTrainingMutations();
  const [editing, setEditing] = useState<(Partial<Session> & { file?: File | null }) | null>(null);
  const [openSession, setOpenSession] = useState<string | null>(sessions[0]?.id ?? null);
  const [adding, setAdding] = useState<Session | null>(null);
  const [taking, setTaking] = useState<{ session: Session; enrolment: Enrolment } | null>(null);
  const [paper, setPaper] = useState<{ session: Session; enrolment: Enrolment } | null>(null);
  const maxMarks = questions.reduce((s, q) => s + q.marks, 0) || 100;
  const unassigned = enrolments.filter((e) => !e.session_id);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm text-muted-foreground">
          {enrolments.filter((e) => e.passed).length} passed · {enrolments.filter((e) => e.passed === false).length} failed · {enrolments.filter((e) => e.passed == null).length} waiting for the test
        </span>
        <Button size="sm" onClick={() => setEditing({ program_id: p.id, session_date: today(), trainer_name: p.trainer_name, venue: p.venue })}><Plus className="mr-1 h-4 w-4" /> New session</Button>
      </div>
      {!sessions.length && <p className="text-sm text-muted-foreground">No sessions yet. A session is one batch on one date: add the people, then record each test.</p>}
      {sessions.map((s) => {
        const people = enrolments.filter((e) => e.session_id === s.id).sort((a, b) => (a.employee?.employee_code ?? "").localeCompare(b.employee?.employee_code ?? ""));
        const isOpen = openSession === s.id;
        return (
          <div key={s.id} className="rounded-md border">
            <button type="button" className="flex w-full flex-wrap items-center justify-between gap-2 px-3 py-2 text-left hover:bg-accent/50" onClick={() => setOpenSession(isOpen ? null : s.id)}>
              <span className="font-medium">{fmtD(s.session_date)}{s.trainer_name ? ` · ${s.trainer_name}` : ""}{s.venue ? ` · ${s.venue}` : ""}</span>
              <span className="text-xs text-muted-foreground">{people.length} people · {people.filter((e) => e.passed).length} passed{s.attendance_path ? " · attendance sheet ✓" : ""}</span>
            </button>
            {isOpen && (
              <div className="space-y-3 border-t p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" onClick={() => setAdding(s)}><Plus className="mr-1 h-4 w-4" /> Add employees</Button>
                  {s.attendance_path
                    ? <Button size="sm" variant="outline" onClick={() => openTrainingFile(s.attendance_path!)}><FileText className="mr-1 h-4 w-4" /> Attendance sheet</Button>
                    : <span className="text-xs text-muted-foreground">No attendance sheet uploaded.</span>}
                  <Button size="sm" variant="ghost" onClick={() => setEditing({ ...s, file: null })}><Pencil className="mr-1 h-4 w-4" /> Edit session</Button>
                  <Button size="sm" variant="ghost" className="text-destructive" onClick={() => window.confirm("Remove this session? Results already recorded stay on the employees' records.") && m.deleteSession.mutate(s.id)}><Trash2 className="mr-1 h-4 w-4" /> Remove</Button>
                </div>
                {s.notes && <p className="whitespace-pre-wrap text-sm text-muted-foreground">{s.notes}</p>}
                {!people.length ? <p className="text-sm text-muted-foreground">Nobody added yet.</p> : (
                  <div className="overflow-x-auto rounded-md border">
                    <Table className="min-w-[44rem] text-sm">
                      <TableHeader>
                        <TableRow>
                          <TableHead>Employee</TableHead><TableHead>Result</TableHead><TableHead className="text-right">Score</TableHead>
                          <TableHead>How</TableHead><TableHead className="w-64" />
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {people.map((e) => (
                          <TableRow key={e.id}>
                            <TableCell><span className="font-mono">{e.employee?.employee_code}</span> {name(e.employee)}
                              {e.employee?.department && <span className="block text-xs text-muted-foreground">{e.employee.department}</span>}</TableCell>
                            <TableCell>{e.passed ? <Badge>Passed</Badge> : e.passed === false ? <Badge variant="destructive">Failed</Badge> : <Badge variant="secondary">Test pending</Badge>}
                              {e.attempts > 1 && <span className="ml-1 text-xs text-muted-foreground">{e.attempts} attempts</span>}</TableCell>
                            <TableCell className="text-right tabular-nums">{e.score != null ? `${Number(e.score)}/${Number(e.max_score)} (${pct(e)}%)` : "—"}</TableCell>
                            <TableCell className="text-xs">{e.mode === "SCREEN" ? "On screen" : e.mode === "PAPER" ? "Paper" : "—"}
                              {e.answer_sheet_path && <button type="button" className="ml-1 underline" onClick={() => openTrainingFile(e.answer_sheet_path!)}>sheet</button>}</TableCell>
                            <TableCell className="whitespace-nowrap text-right">
                              <Button size="sm" variant="outline" className="h-7 px-2" disabled={!questions.length} title={questions.length ? "" : "Add test questions first"} onClick={() => setTaking({ session: s, enrolment: e })}>Test on screen</Button>
                              <Button size="sm" variant="outline" className="ml-1 h-7 px-2" onClick={() => setPaper({ session: s, enrolment: e })}>Paper marks</Button>
                              {e.score == null && <Button size="icon" variant="ghost" className="ml-1 h-7 w-7" aria-label="Remove from session" onClick={() => m.unenrol.mutate(e.id)}><Trash2 className="h-4 w-4" /></Button>}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
      {unassigned.length > 0 && <p className="text-xs text-muted-foreground">{unassigned.length} older result(s) without a session.</p>}

      {editing && (
        <Dialog open onOpenChange={(o) => !o && setEditing(null)}>
          <DialogContent className="max-w-lg">
            <DialogHeader><DialogTitle>{editing.id ? "Edit session" : "New session"}</DialogTitle></DialogHeader>
            <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (editing.session_date) m.saveSession.mutate(editing, { onSuccess: (id: string) => { setEditing(null); setOpenSession(id); } }); }}>
              <div className="grid gap-3 sm:grid-cols-2">
                <div><Label htmlFor="s-date">Date</Label><Input id="s-date" type="date" required value={editing.session_date ?? ""} onChange={(e) => setEditing({ ...editing, session_date: e.target.value })} /></div>
                <div><Label htmlFor="s-trainer">Trainer</Label><Input id="s-trainer" value={editing.trainer_name ?? ""} onChange={(e) => setEditing({ ...editing, trainer_name: e.target.value || null })} /></div>
                <div className="sm:col-span-2"><Label htmlFor="s-venue">Venue</Label><Input id="s-venue" value={editing.venue ?? ""} onChange={(e) => setEditing({ ...editing, venue: e.target.value || null })} /></div>
              </div>
              <div><Label htmlFor="s-notes">Notes</Label><Textarea id="s-notes" rows={2} value={editing.notes ?? ""} onChange={(e) => setEditing({ ...editing, notes: e.target.value || null })} /></div>
              <div><Label htmlFor="s-att">Signed attendance sheet {editing.attendance_name ? `(now: ${editing.attendance_name})` : ""}</Label>
                <Input id="s-att" type="file" accept=".pdf,image/*" onChange={(e) => setEditing({ ...editing, file: e.target.files?.[0] ?? null })} /></div>
              <DialogFooter className="gap-2">
                <Button type="button" variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
                <Button type="submit" disabled={m.saveSession.isPending}>{m.saveSession.isPending ? "Saving…" : "Save session"}</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
      {adding && <AddEmployeesDialog p={p} session={adding} already={new Set(enrolments.filter((e) => e.session_id === adding.id).map((e) => e.employee_id))} onClose={() => setAdding(null)} />}
      {taking && <TestTaker program={p} session={taking.session} enrolment={taking.enrolment} onClose={() => setTaking(null)} />}
      {paper && <PaperMarksDialog p={p} max={maxMarks} session={paper.session} enrolment={paper.enrolment} onClose={() => setPaper(null)} />}
    </div>
  );
}

function AddEmployeesDialog({ p, session, already, onClose }: { p: Program; session: Session; already: Set<string>; onClose: () => void }) {
  const { data: employees = [] } = useEmployeesLite();
  const m = useTrainingMutations();
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return employees.filter((e) => (e.status ?? "active") === "active" && !already.has(e.id) &&
      (!s || `${e.employee_code} ${e.first_name} ${e.last_name ?? ""} ${e.department ?? ""}`.toLowerCase().includes(s)));
  }, [employees, q, already]);
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>Add employees to {fmtD(session.session_date)}</DialogTitle>
          <DialogDescription>{p.max_participants ? `Up to ${p.max_participants} per session.` : "Tick everyone attending."}</DialogDescription></DialogHeader>
        <Input autoFocus placeholder="Search code, name or department" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="flex justify-between text-xs text-muted-foreground">
          <span>{picked.size} selected</span>
          <button type="button" className="underline" onClick={() => setPicked(new Set(list.map((e) => e.id)))}>Select all shown ({list.length})</button>
        </div>
        <ul className="max-h-80 divide-y overflow-y-auto rounded-md border">
          {list.map((e) => (
            <li key={e.id}>
              <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-accent">
                <input type="checkbox" checked={picked.has(e.id)} onChange={() => toggle(e.id)} />
                <span className="font-mono">{e.employee_code}</span>
                <span className="min-w-0 flex-1 truncate">{[e.first_name, e.last_name].filter(Boolean).join(" ")}</span>
                <span className="text-xs text-muted-foreground">{e.department}</span>
              </label>
            </li>
          ))}
          {!list.length && <li className="px-3 py-3 text-sm text-muted-foreground">Nobody to add.</li>}
        </ul>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={!picked.size || m.enrol.isPending}
                  onClick={() => m.enrol.mutate({ programId: p.id, sessionId: session.id, sessionDate: session.session_date, employeeIds: [...picked] }, { onSuccess: onClose })}>
            Add {picked.size || ""}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PaperMarksDialog({ p, max, session, enrolment, onClose }: { p: Program; max: number; session: Session; enrolment: Enrolment; onClose: () => void }) {
  const m = useTrainingMutations();
  const [score, setScore] = useState(enrolment.mode === "PAPER" && enrolment.score != null ? String(Number(enrolment.score)) : "");
  const [sheet, setSheet] = useState<File | null>(null);
  const n = Number(score);
  const valid = score !== "" && n >= 0 && n <= max;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Paper test · {enrolment.employee?.employee_code} {name(enrolment.employee)}</DialogTitle>
          <DialogDescription>Marks out of {max}; pass at {p.pass_mark}% ({Math.ceil((max * p.pass_mark) / 100)} marks).</DialogDescription></DialogHeader>
        <div className="space-y-3">
          <div><Label htmlFor="pm-score">Marks obtained</Label><Input id="pm-score" type="number" min="0" max={max} step="0.5" value={score} onChange={(e) => setScore(e.target.value)} /></div>
          <div><Label htmlFor="pm-sheet">Scanned answer sheet</Label><Input id="pm-sheet" type="file" accept=".pdf,image/*" onChange={(e) => setSheet(e.target.files?.[0] ?? null)} /></div>
          {valid && <p className="text-sm">{Math.round((n * 1000) / max) / 10}% · <strong>{(n * 100) / max >= p.pass_mark ? "Pass" : "Fail"}</strong></p>}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={!valid || m.recordResult.isPending}
                  onClick={() => m.recordResult.mutate({ sessionId: session.id, employeeId: enrolment.employee_id, mode: "PAPER", score: n, sheet, programId: p.id }, { onSuccess: onClose })}>
            {m.recordResult.isPending ? "Saving…" : "Save result"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

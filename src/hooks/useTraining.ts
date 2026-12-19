import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

const db = supabase as any;
export const TRAINING_BUCKET = "training-materials";

export interface Program {
  id: string; program_name: string; description: string | null; objectives: string | null; topics: string | null;
  audience: string | null; venue: string | null; assessment: string | null; trainer_name: string | null;
  duration_hours: number | null; cost: number | null; start_date: string | null; end_date: string | null; max_participants: number | null;
  skill_id: string | null; pass_mark: number; skill_valid_months: number | null; is_active: boolean; created_at: string;
  skill?: { id: string; skill_name: string } | null;
}
export interface ModuleFile { id: string; module_id: string; kind: "FILE" | "VIDEO"; file_path: string; file_name: string; file_size: number | null }
export interface TrainingModule { id: string; program_id: string; title: string; content: string | null; video_url: string | null; sort: number; files: ModuleFile[] }
export interface Question { id: string; program_id: string; question: string; options: string[]; correct_index: number; marks: number; sort: number }
export interface Session {
  id: string; program_id: string; session_date: string; trainer_name: string | null; venue: string | null; notes: string | null;
  attendance_path: string | null; attendance_name: string | null; created_at: string;
}
export interface Enrolment {
  id: string; employee_id: string; training_program_id: string; session_id: string | null; status: string | null;
  score: number | null; max_score: number | null; passed: boolean | null; attempts: number; mode: string | null;
  answer_sheet_path: string | null; answer_sheet_name: string | null; enrollment_date: string | null; completion_date: string | null;
  employee?: { id: string; employee_code: string; first_name: string; last_name: string | null; department: string | null } | null;
}

export const pct = (e: { score: number | null; max_score: number | null }) =>
  e.score != null && e.max_score ? Math.round((Number(e.score) * 1000) / Number(e.max_score)) / 10 : null;

/** All programs with their skill, newest first. */
export function usePrograms() {
  return useQuery({
    queryKey: ["training-programs"],
    queryFn: async () => {
      const { data, error } = await db.from("training_programs").select("*, skill:skills ( id, skill_name )").order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as Program[];
    },
  });
}

/** Everything about one program: modules with files, questions, sessions, and who is enrolled. */
export function useProgramDetail(programId?: string | null) {
  return useQuery({
    queryKey: ["training-program", programId],
    enabled: !!programId,
    queryFn: async () => {
      const [mods, qs, ss, en] = await Promise.all([
        db.from("training_modules").select("*, files:training_module_files ( * )").eq("program_id", programId).order("sort").order("created_at"),
        db.from("training_questions").select("*").eq("program_id", programId).order("sort").order("created_at"),
        db.from("training_sessions").select("*").eq("program_id", programId).order("session_date", { ascending: false }),
        db.from("employee_training").select("*, employee:employees ( id, employee_code, first_name, last_name, department )").eq("training_program_id", programId),
      ]);
      for (const r of [mods, qs, ss, en]) if (r.error) throw r.error;
      return {
        modules: (mods.data ?? []) as TrainingModule[],
        questions: (qs.data ?? []) as Question[],
        sessions: (ss.data ?? []) as Session[],
        enrolments: (en.data ?? []) as Enrolment[],
      };
    },
  });
}

/** Skills (for "skill given on passing"). */
export function useSkills() {
  return useQuery({
    queryKey: ["skills"],
    queryFn: async () => {
      const { data, error } = await db.from("skills").select("id, skill_name, category").order("skill_name");
      if (error) throw error;
      return (data ?? []) as { id: string; skill_name: string; category: string | null }[];
    },
  });
}

/** Active employees, for adding to a session. */
export function useEmployeesLite() {
  return useQuery({
    queryKey: ["employees-lite"],
    queryFn: async () => {
      const { data, error } = await db.from("employees").select("id, employee_code, first_name, last_name, department, status").order("employee_code");
      if (error) throw error;
      return (data ?? []) as { id: string; employee_code: string; first_name: string; last_name: string | null; department: string | null; status: string | null }[];
    },
  });
}

/** One employee's training history and skills, for their record. */
export function useEmployeeTraining(employeeId?: string | null) {
  return useQuery({
    queryKey: ["employee-training", employeeId],
    enabled: !!employeeId,
    queryFn: async () => {
      const [tr, sk] = await Promise.all([
        db.from("employee_training").select("*, program:training_programs ( id, program_name ), session:training_sessions ( session_date, trainer_name )").eq("employee_id", employeeId),
        db.from("employee_skills").select("*, skill:skills ( skill_name, category )").eq("employee_id", employeeId),
      ]);
      if (tr.error) throw tr.error;
      if (sk.error) throw sk.error;
      return { training: (tr.data ?? []) as any[], skills: (sk.data ?? []) as any[] };
    },
  });
}

const clean = (s: string) => s.replace(/[^\w.-]+/g, "_");
export async function uploadTrainingFile(folder: string, file: File) {
  const path = `${folder.split("/").map(clean).join("/")}/${Date.now()}_${clean(file.name)}`;
  const { error } = await supabase.storage.from(TRAINING_BUCKET).upload(path, file);
  if (error) throw error;
  return path;
}
export async function openTrainingFile(path: string) {
  const { data, error } = await supabase.storage.from(TRAINING_BUCKET).createSignedUrl(path, 1800);
  if (error || !data) return toast.error("Could not open the file");
  window.open(data.signedUrl, "_blank", "noopener");
}

export function useTrainingMutations() {
  const qc = useQueryClient();
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["training-programs"] });
    qc.invalidateQueries({ queryKey: ["training-program"] });
    qc.invalidateQueries({ queryKey: ["employee-training"] });
    qc.invalidateQueries({ queryKey: ["skills"] });
  };
  const fail = (e: any) => toast.error(e?.message ?? "Could not save");
  const run = <T,>(fn: (v: T) => Promise<any>, ok?: string | ((r: any, v: T) => string)) =>
    useMutation({
      mutationFn: fn,
      onSuccess: (r: any, v: T) => { refresh(); if (ok) toast.success(typeof ok === "function" ? ok(r, v) : ok); },
      onError: fail,
    });

  const saveProgram = run(async ({ id, skill, created_at: _c, updated_at: _u, ...p }: Partial<Program> & { updated_at?: string }) => {
    const q = id ? db.from("training_programs").update(p).eq("id", id) : db.from("training_programs").insert(p);
    const { data, error } = await q.select("id").single();
    if (error) throw error;
    return data.id as string;
  }, "Program saved");
  const deleteProgram = run(async (id: string) => {
    const { data, error } = await db.rpc("training_program_delete", { p_id: id });
    if (error) throw error;
    return data;
  }, (name) => `${name} deleted`);
  const createSkill = run(async (name: string) => {
    const { data, error } = await db.from("skills").insert({ skill_name: name.trim(), category: "Training" }).select("id").single();
    if (error) throw error;
    return data.id as string;
  });

  const saveModule = run(async ({ id, files: _f, ...m }: Partial<TrainingModule>) => {
    const q = id ? db.from("training_modules").update(m).eq("id", id) : db.from("training_modules").insert(m);
    const { error } = await q;
    if (error) throw error;
  }, "Module saved");
  const deleteModule = run(async (id: string) => {
    const { error } = await db.from("training_modules").delete().eq("id", id);
    if (error) throw error;
  }, "Module removed");
  const addModuleFile = run(async ({ moduleId, programId, file }: { moduleId: string; programId: string; file: File }) => {
    const path = await uploadTrainingFile(`modules/${programId}/${moduleId}`, file);
    const kind = file.type.startsWith("video/") ? "VIDEO" : "FILE";
    const { error } = await db.from("training_module_files").insert({ module_id: moduleId, kind, file_path: path, file_name: file.name, file_size: file.size });
    if (error) throw error;
  }, (_r, v) => `${v.file.name} uploaded`);
  const deleteModuleFile = run(async (id: string) => {
    const { error } = await db.from("training_module_files").delete().eq("id", id);
    if (error) throw error;
  });

  const saveQuestion = run(async ({ id, ...q }: Partial<Question>) => {
    const r = id ? db.from("training_questions").update(q).eq("id", id) : db.from("training_questions").insert(q);
    const { error } = await r;
    if (error) throw error;
  }, "Question saved");
  const deleteQuestion = run(async (id: string) => {
    const { error } = await db.from("training_questions").delete().eq("id", id);
    if (error) throw error;
  });

  const saveSession = run(async ({ id, file, created_at: _c, ...s }: Partial<Session> & { file?: File | null }) => {
    if (file) {
      s.attendance_path = await uploadTrainingFile(`attendance/${s.program_id}`, file);
      s.attendance_name = file.name;
    }
    const q = id ? db.from("training_sessions").update(s).eq("id", id) : db.from("training_sessions").insert(s);
    const { data, error } = await q.select("id").single();
    if (error) throw error;
    return data.id as string;
  }, "Session saved");
  const deleteSession = run(async (id: string) => {
    const { error } = await db.from("training_sessions").delete().eq("id", id);
    if (error) throw error;
  }, "Session removed");

  /** Put employees on a session (enrolled). An employee already on the program moves to this session. */
  const enrol = run(async ({ programId, sessionId, sessionDate, employeeIds }: { programId: string; sessionId: string; sessionDate: string; employeeIds: string[] }) => {
    const rows = employeeIds.map((employee_id) => ({ employee_id, training_program_id: programId, session_id: sessionId, enrollment_date: sessionDate }));
    const { data: existing, error: e1 } = await db.from("employee_training").select("id, employee_id, status").eq("training_program_id", programId).in("employee_id", employeeIds);
    if (e1) throw e1;
    const had = new Map((existing ?? []).map((x: any) => [x.employee_id, x]));
    const fresh = rows.filter((r) => !had.has(r.employee_id)).map((r) => ({ ...r, status: "enrolled" }));
    if (fresh.length) { const { error } = await db.from("employee_training").insert(fresh); if (error) throw error; }
    const moved = [...had.values()].map((x: any) => x.id);
    if (moved.length) { const { error } = await db.from("employee_training").update({ session_id: sessionId }).in("id", moved); if (error) throw error; }
    return employeeIds.length;
  }, (n) => `${n} employee${n === 1 ? "" : "s"} added`);
  const unenrol = run(async (id: string) => {
    const { error } = await db.from("employee_training").delete().eq("id", id);
    if (error) throw error;
  });

  /** Record a result: on screen (answers, marked by the database) or on paper (marks + sheet). */
  const recordResult = useMutation({
    mutationFn: async (v: { sessionId: string; employeeId: string; mode: "SCREEN" | "PAPER"; answers?: Record<string, number>; score?: number; sheet?: File | null; programId: string }) => {
      let path: string | null = null;
      if (v.sheet) path = await uploadTrainingFile(`answer-sheets/${v.programId}`, v.sheet);
      const { data, error } = await db.rpc("training_record_result", {
        p_session: v.sessionId, p_employee: v.employeeId, p_mode: v.mode,
        p_answers: v.answers ?? null, p_score: v.score ?? null, p_sheet_path: path, p_sheet_name: v.sheet?.name ?? null,
      });
      if (error) throw error;
      return data as { score: number; max: number; pct: number; passed: boolean; pass_mark: number };
    },
    onSuccess: () => refresh(),
    onError: fail,
  });

  return { saveProgram, deleteProgram, createSkill, saveModule, deleteModule, addModuleFile, deleteModuleFile,
    saveQuestion, deleteQuestion, saveSession, deleteSession, enrol, unenrol, recordResult };
}

/** The test as the trainee sees it (no answers). */
export async function loadTestPaper(programId: string) {
  const { data, error } = await db.rpc("training_test_paper", { p_program: programId });
  if (error) throw error;
  return (data ?? []) as { id: string; question: string; options: string[]; marks: number }[];
}

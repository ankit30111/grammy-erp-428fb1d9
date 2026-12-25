import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

export type TaskStatus = "OPEN" | "IN_PROGRESS" | "CLOSED";
export interface TeamTask {
  id: string; title: string; assignee_id: string | null; assignee_name: string; due_date: string | null;
  status: TaskStatus; remarks: string | null; source: "MANUAL" | "MEETING";
  meeting_title: string | null; meeting_date: string | null; created_at: string;
  /** Set on a sub-task: the task it is a part of. */
  parent_id: string | null;
  /** The sub-task that has to be closed first. */
  depends_on: string | null;
  /** Kept by the database: true while depends_on is not closed. */
  waiting: boolean;
  ready_at: string | null;
  /** Red and above all others. */
  is_urgent: boolean;
}
export type TaskDraft = Pick<TeamTask, "title" | "assignee_id" | "assignee_name" | "due_date" | "status" | "remarks"> & { is_urgent?: boolean; parent_id?: string; depends_on?: string | null };
/** For a sub-task given to me: the task it belongs to and the step before it. */
export interface TaskContext { id: string; parent_title: string; owner_name: string; after_title: string | null; after_name: string | null; steps: number; steps_done: number }

/** The text itself says that it is urgent ("not urgent" does not). The same rule as says_urgent() in the database. */
export const saysUrgent = (s: string) => /\b(urgent|urgently|asap|top priority|high priority|highest priority)\b/.test(s.toLowerCase().replace(/\b(not|non|no longer|isn.t)[ -]+(so |very |that )?(urgent|asap)\b/g, ""));

const db = supabase as any;
const must = async (q: PromiseLike<{ data: any; error: any }>) => {
  const { data, error } = await q;
  if (error) throw error;
  return data;
};

/**
 * Tasks given to people. The database returns every task to a task head, and to anyone else their own
 * tasks and the sub-tasks of a task they own.
 */
export function useTeamTasks() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const enabled = !!user;

  const head = useQuery({ queryKey: ["task-head", user?.id], enabled, staleTime: 300_000, queryFn: async () => !!(await must(db.rpc("is_task_head"))) });
  const isHead = !!head.data;
  const tasks = useQuery({
    queryKey: ["team-tasks", user?.id], enabled, refetchInterval: 30_000, refetchOnWindowFocus: true,
    queryFn: async () => (await must(db.from("team_tasks")
      .select("id, title, assignee_id, assignee_name, due_date, status, remarks, source, meeting_title, meeting_date, created_at, parent_id, depends_on, waiting, ready_at, is_urgent")
      .order("created_at", { ascending: false }).limit(2000))) as TeamTask[],
  });
  const ownsOne = !!tasks.data?.some((t) => !t.parent_id && t.assignee_id === user?.id);
  const people = useQuery({
    queryKey: ["task-people", user?.id], enabled: enabled && (isHead || ownsOne), staleTime: 300_000,
    queryFn: async () => (await must(db.rpc("team_task_people"))) as { id: string; full_name: string }[],
  });
  const context = useQuery({
    queryKey: ["team-tasks", "context", user?.id], enabled: enabled && !!tasks.data?.some((t) => t.parent_id && t.assignee_id === user?.id), refetchInterval: 30_000,
    queryFn: async () => (await must(db.rpc("team_task_context"))) as TaskContext[],
  });

  const done = () => ["team-tasks", "my-tasks"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  const failed = (e: any) => toast.error(e?.message ?? "Not saved");

  /** Status and remarks: the person it was given to, the owner of its task, or a head. */
  const progress = useMutation({
    mutationFn: (v: { id: string; status: TaskStatus; remarks?: string | null }) =>
      must(db.rpc("team_task_progress", { p_id: v.id, p_status: v.status, p_remarks: v.remarks ?? null })),
    onSuccess: done, onError: failed,
  });
  /** Add or change a whole task: heads. A sub-task: also the owner of its task. */
  const save = useMutation({
    mutationFn: async ({ id, ...draft }: TaskDraft & { id?: string }) => {
      const rows = await must(id ? db.from("team_tasks").update(draft).eq("id", id).select("id") : db.from("team_tasks").insert(draft).select("id"));
      if (!rows?.length) throw new Error("This task is not yours to change");
      return rows[0].id as string;
    },
    onSuccess: (_id, v) => { done(); toast.success(v.parent_id && !v.id ? "Sub-task added" : "Task saved"); }, onError: failed,
  });
  const urgent = useMutation({ mutationFn: (v: { id: string; urgent: boolean }) => must(db.rpc("team_task_urgent", { p_id: v.id, p_urgent: v.urgent })), onSuccess: done, onError: failed });
  const remove = useMutation({
    mutationFn: (id: string) => must(db.from("team_tasks").delete().eq("id", id)),
    onSuccess: () => { done(); toast.success("Task deleted"); }, onError: failed,
  });

  return { isHead, people: people.data ?? [], tasks: tasks.data ?? [], context: context.data ?? [], isLoading: tasks.isLoading || head.isLoading, error: tasks.error ?? head.error, progress, save, urgent, remove };
}

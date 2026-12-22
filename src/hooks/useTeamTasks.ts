import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

export type TaskStatus = "OPEN" | "IN_PROGRESS" | "CLOSED";
export interface TeamTask {
  id: string; title: string; assignee_id: string | null; assignee_name: string; due_date: string | null;
  status: TaskStatus; remarks: string | null; source: "MANUAL" | "MEETING";
  meeting_title: string | null; meeting_date: string | null; created_at: string;
}
export type TaskDraft = Pick<TeamTask, "title" | "assignee_id" | "assignee_name" | "due_date" | "status" | "remarks">;

const db = supabase as any;
const must = async (q: PromiseLike<{ data: any; error: any }>) => {
  const { data, error } = await q;
  if (error) throw error;
  return data;
};

/** Tasks given to people. The database returns every task to a task head, and their own to anyone else. */
export function useTeamTasks() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const enabled = !!user;

  const head = useQuery({ queryKey: ["task-head", user?.id], enabled, staleTime: 300_000, queryFn: async () => !!(await must(db.rpc("is_task_head"))) });
  const isHead = !!head.data;
  const people = useQuery({
    queryKey: ["task-people", user?.id], enabled: enabled && isHead, staleTime: 300_000,
    queryFn: async () => (await must(db.rpc("team_task_people"))) as { id: string; full_name: string }[],
  });
  const tasks = useQuery({
    queryKey: ["team-tasks", user?.id], enabled, refetchInterval: 30_000, refetchOnWindowFocus: true,
    queryFn: async () => (await must(db.from("team_tasks")
      .select("id, title, assignee_id, assignee_name, due_date, status, remarks, source, meeting_title, meeting_date, created_at")
      .order("created_at", { ascending: false }).limit(2000))) as TeamTask[],
  });

  const done = () => ["team-tasks", "my-tasks"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  const failed = (e: any) => toast.error(e?.message ?? "Not saved");

  /** Status and remarks: the owner of the task or a head. */
  const progress = useMutation({
    mutationFn: (v: { id: string; status: TaskStatus; remarks?: string | null }) =>
      must(db.rpc("team_task_progress", { p_id: v.id, p_status: v.status, p_remarks: v.remarks ?? null })),
    onSuccess: done, onError: failed,
  });
  /** Add or change a whole task: heads only. */
  const save = useMutation({
    mutationFn: async ({ id, ...draft }: TaskDraft & { id?: string }) => {
      const rows = await must(id ? db.from("team_tasks").update(draft).eq("id", id).select("id") : db.from("team_tasks").insert(draft).select("id"));
      if (!rows?.length) throw new Error("This task is not yours to change");
    },
    onSuccess: () => { done(); toast.success("Task saved"); }, onError: failed,
  });
  const remove = useMutation({
    mutationFn: (id: string) => must(db.from("team_tasks").delete().eq("id", id)),
    onSuccess: () => { done(); toast.success("Task deleted"); }, onError: failed,
  });

  return { isHead, people: people.data ?? [], tasks: tasks.data ?? [], isLoading: tasks.isLoading || head.isLoading, error: tasks.error ?? head.error, progress, save, remove };
}

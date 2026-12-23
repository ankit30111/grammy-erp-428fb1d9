import { useEffect, useState } from "react";
import { CheckCircle2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { type Enrolment, type Program, type Session, loadTestPaper, useTrainingMutations } from "@/hooks/useTraining";
import { Loading } from "@/components/ui/meter";

/**
 * The test on screen: HR opens it for one employee, the employee answers, and the database marks
 * it (the answers never reach this screen). The result is shown at the end.
 */
export function TestTaker({ program: p, session, enrolment, onClose }: { program: Program; session: Session; enrolment: Enrolment; onClose: () => void }) {
  const m = useTrainingMutations();
  const [paper, setPaper] = useState<{ id: string; question: string; options: string[]; marks: number }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [result, setResult] = useState<{ score: number; max: number; pct: number; passed: boolean } | null>(null);
  useEffect(() => { loadTestPaper(p.id).then(setPaper).catch((e) => setError(e.message)); }, [p.id]);
  const who = `${enrolment.employee?.employee_code ?? ""} ${[enrolment.employee?.first_name, enrolment.employee?.last_name].filter(Boolean).join(" ")}`;
  const done = paper ? paper.filter((q) => answers[q.id] != null).length : 0;

  return (
    <Dialog open onOpenChange={(o) => !o && !m.recordResult.isPending && onClose()}>
      <DialogContent className="w-[min(96vw,820px)] max-w-none max-h-[94vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{p.program_name} · test</DialogTitle>
          <DialogDescription>{who} · choose one answer for each question</DialogDescription>
        </DialogHeader>
        {error ? <p className="text-sm text-destructive">{error}</p> : !paper ? <Loading /> : result ? (
          <div className="space-y-3 py-6 text-center">
            {result.passed ? <CheckCircle2 className="mx-auto h-14 w-14 text-success" /> : <XCircle className="mx-auto h-14 w-14 text-destructive" />}
            <p className="text-2xl font-semibold">{result.passed ? "Passed" : "Not passed"}</p>
            <p className="text-lg tabular-nums">{result.score} / {result.max} · {result.pct}%</p>
            <p className="text-sm text-muted-foreground">Pass mark {p.pass_mark}%.{result.passed && p.skill ? ` ${p.skill.skill_name} added to the employee's skills.` : ""}</p>
            <Button onClick={onClose}>Close</Button>
          </div>
        ) : (
          <>
            <ol className="space-y-4">
              {paper.map((q, i) => (
                <li key={q.id} className="space-y-2">
                  <p className="text-base font-medium">{i + 1}. {q.question} <span className="text-sm font-normal text-muted-foreground">({q.marks} mark{q.marks === 1 ? "" : "s"})</span></p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {q.options.map((o, j) => (
                      <button key={j} type="button" onClick={() => setAnswers({ ...answers, [q.id]: j })}
                              className={cn("rounded-md border px-3 py-3 text-left text-base transition-colors",
                                answers[q.id] === j ? "border-primary bg-primary/10 font-medium" : "hover:bg-accent")}>
                        <span className="mr-2 font-mono text-muted-foreground">{String.fromCharCode(65 + j)}</span>{o}
                      </button>
                    ))}
                  </div>
                </li>
              ))}
            </ol>
            <DialogFooter className="items-center gap-2 border-t pt-3">
              <span className="mr-auto text-sm text-muted-foreground">{done} of {paper.length} answered</span>
              <Button variant="outline" onClick={onClose}>Cancel</Button>
              <Button disabled={!paper.length || m.recordResult.isPending}
                      onClick={() => (done === paper.length || window.confirm(`${paper.length - done} question(s) not answered. Submit anyway?`)) &&
                        m.recordResult.mutate({ sessionId: session.id, employeeId: enrolment.employee_id, mode: "SCREEN", answers, programId: p.id }, { onSuccess: setResult })}>
                {m.recordResult.isPending ? "Marking…" : "Submit test"}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

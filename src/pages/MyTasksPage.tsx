import { Link } from "react-router-dom";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import { DashboardLayout } from "@/components/Layout/DashboardLayout";
import { PageHeader } from "@/components/shell/PageHeader";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { age, useMyTasks } from "@/components/Dashboard/MyTasks";
import { TeamTasks } from "@/components/Tasks/TeamTasks";
import { useAuth } from "@/contexts/AuthContext";
import { WireChanges } from "@/components/Wires/WireChanges";
import { Loading } from "@/components/ui/meter";

const fmt = (iso: string | null) => (iso ? new Date(iso.slice(0, 10) + "T00:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "");

/**
 * Two lists. First the tasks given to people, from meetings or by a head (TeamTasks). Then everything
 * waiting for the person's departments. Nobody assigns those: each is read from the records (a lot waiting for IQC, a PO to approve…) and stays here until the work is
 * done. The bell in the top bar shows the same list.
 */
export default function MyTasksPage() {
  const { data = [], isLoading, error, dataUpdatedAt } = useMyTasks();
  // Tasks given to the person have their own list above.
  const tasks = data.filter((t) => !t.key.startsWith("task-") && t.key !== "team-tasks" && t.key !== "wire-change");
  const { userProfile } = useAuth();
  const sorted = [...tasks].sort((a, b) => a.area.localeCompare(b.area) || (a.oldest ?? "9999").localeCompare(b.oldest ?? "9999"));
  const total = tasks.reduce((n, t) => n + t.waiting, 0);

  return (
    <DashboardLayout>
      <PageHeader
        title="My tasks"
        meta={<span>{userProfile?.full_name ? `${userProfile.full_name} · ` : ""}{tasks.length} department task{tasks.length === 1 ? "" : "s"}{total ? `, ${total.toLocaleString("en-IN")} items` : ""}</span>}
      />
      <TeamTasks />
      <WireChanges />
      <h2 className="mb-2 mt-6 text-base font-semibold">Waiting for your department</h2>
      <Card>
        <CardContent className="p-0">
          {isLoading ? <Loading className="p-5" />
            : error ? <p className="p-5 text-sm text-destructive">{(error as any).message}</p>
            : !tasks.length ? (
              <p className="flex items-center gap-2 p-5 text-sm text-muted-foreground"><CheckCircle2 className="h-4 w-4 text-success" /> Nothing is waiting for your department.</p>
            ) : (
              <>
              {/* Phones: one card per task */}
              <ul className="divide-y sm:hidden">
                {sorted.map((t) => (
                  <li key={t.key}>
                    <Link to={t.link} className="flex items-center gap-3 px-4 py-3 active:bg-muted/50">
                      <span className="min-w-[2.25rem] rounded bg-primary/10 px-1.5 py-0.5 text-center text-sm font-semibold tabular-nums text-primary">{t.waiting.toLocaleString("en-IN")}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium">{t.title}</span>
                        <span className="block text-xs text-muted-foreground">{t.area}{t.oldest ? ` · ${fmt(t.oldest)}, ${age(t.oldest)}` : ""}</span>
                      </span>
                      <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                    </Link>
                  </li>
                ))}
              </ul>
              <div className="hidden overflow-x-auto sm:block">
                <Table className="min-w-[40rem]">
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-32">Department</TableHead>
                      <TableHead>Task</TableHead>
                      <TableHead className="w-24 text-right">Waiting</TableHead>
                      <TableHead className="w-44">Oldest</TableHead>
                      <TableHead className="w-24" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {sorted.map((t) => (
                      <TableRow key={t.key}>
                        <TableCell className="text-muted-foreground">{t.area}</TableCell>
                        <TableCell className="font-medium">{t.title}</TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">{t.waiting.toLocaleString("en-IN")}</TableCell>
                        <TableCell>{fmt(t.oldest)}<span className="block text-xs text-muted-foreground">{age(t.oldest)}</span></TableCell>
                        <TableCell className="text-right">
                          <Button asChild size="sm" variant="outline"><Link to={t.link}>Open <ArrowRight className="ml-1 h-3.5 w-3.5" /></Link></Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              </>
            )}
        </CardContent>
      </Card>
      <p className="mt-3 text-xs text-muted-foreground">
        These come from the work itself and leave this list once it is done. Refreshed every 30 seconds
        {dataUpdatedAt ? `; last read ${new Date(dataUpdatedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}` : ""}.
      </p>
    </DashboardLayout>
  );
}

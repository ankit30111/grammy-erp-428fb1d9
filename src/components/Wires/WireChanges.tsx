import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/Plans/fields";
import { useMyTasks } from "@/components/Dashboard/MyTasks";
import { dmy, num } from "@/hooks/usePlans";
import { useOpenNotices, useReadNotices } from "@/hooks/useWires";

/** On My tasks, for Purchase, Store, Production and R&D: a wire was replaced or got longer. */
export function WireChanges() {
  const { data: tasks = [] } = useMyTasks(), mine = tasks.some((t) => t.key === "wire-change"), { data = [] } = useOpenNotices(), read = useReadNotices(), rows = data.filter((n) => !n.is_read);
  if (!mine || !rows.length) return null;
  return (
    <div className="mt-6"><Panel title="Wire changes to read" note="The yellow bar stays on the wire, its BOMs and its wire sets." action={rows.length > 1 ? <Button size="sm" variant="outline" disabled={read.isPending} onClick={() => read.mutate(rows.map((n) => n.id))}>Read all</Button> : undefined}>
      <ul className="divide-y" data-wire-changes>{rows.map((n) => <li key={n.id} className="flex items-center gap-3 px-4 py-3 text-sm"><span className="min-w-0 flex-1">{n.message}.<span className="block text-xs text-muted-foreground">From {dmy(n.from_date)}{n.old_stock > 0 ? `, ${num(n.old_stock)} old pieces left` : ""}</span></span><Button size="sm" variant="ghost" disabled={read.isPending} onClick={() => read.mutate([n.id])}><Check className="h-4 w-4" /> Read</Button></li>)}</ul>
    </Panel></div>
  );
}

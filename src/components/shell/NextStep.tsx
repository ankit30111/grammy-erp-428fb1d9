import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { offerNext, useNext } from "@/lib/next";

/** After a step is done: one button for the step that follows. It goes by itself after 20 seconds. */
export function NextStep() {
  const next = useNext(), nav = useNavigate(), { canAccessModule } = useAuth() as any, { canApprove } = usePermissions();
  useEffect(() => { if (!next) return; const t = setTimeout(() => offerNext(null), 20_000); return () => clearTimeout(t); }, [next]);
  if (!next) return null;
  const may = next.who === "approve" ? canApprove : canAccessModule(next.who);
  return (
    <div role="status" data-next-step className="fixed inset-x-3 bottom-16 z-40 mx-auto grid w-fit max-w-[calc(100vw-1.5rem)] grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 rounded-xl border bg-card py-2 pl-4 pr-2 shadow-lg duration-200 animate-in slide-in-from-bottom-4 sm:bottom-4 sm:grid-cols-[auto_minmax(0,1fr)_auto_auto]">
      <Check className="h-4 w-4 shrink-0 text-success" /><p className="min-w-0 text-sm"><span className="font-medium">{next.done}.</span>{!may && <span className="text-muted-foreground"> {next.otherwise}.</span>}</p>
      {may && <Button size="sm" className="col-span-2 col-start-1 row-start-2 sm:col-span-1 sm:col-start-3 sm:row-start-1" onClick={() => { nav(next.to); offerNext(null); }}>{next.label} <ArrowRight className="h-4 w-4" /></Button>}
      <Button size="icon" variant="ghost" className="col-start-3 row-start-1 h-8 w-8 sm:col-start-4" aria-label="Close" onClick={() => offerNext(null)}><X className="h-4 w-4" /></Button>
    </div>
  );
}

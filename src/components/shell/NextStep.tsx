import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { offerNext, useNext } from "@/lib/next";

/** After a step is done: one button for the step that follows. It goes by itself after a minute. */
export function NextStep() {
  const next = useNext(), nav = useNavigate(), { canAccessModule } = useAuth() as any, { canApprove } = usePermissions();
  useEffect(() => { if (!next) return; const t = setTimeout(() => offerNext(null), 60_000); return () => clearTimeout(t); }, [next]);
  if (!next) return null;
  const may = next.who === "approve" ? canApprove : canAccessModule(next.who);
  return (
    <div role="status" data-next-step className="fixed inset-x-3 bottom-16 z-40 mx-auto flex w-fit max-w-[calc(100vw-1.5rem)] items-center gap-3 rounded-xl border bg-card py-2 pl-4 pr-2 shadow-lg duration-200 animate-in slide-in-from-bottom-4 sm:bottom-4">
      <Check className="h-4 w-4 shrink-0 text-success" /><p className="min-w-0 text-sm"><span className="font-medium">{next.done}.</span>{!may && <span className="text-muted-foreground"> {next.otherwise}.</span>}</p>
      {may && <Button size="sm" className="shrink-0" onClick={() => { nav(next.to); offerNext(null); }}>{next.label} <ArrowRight className="h-4 w-4" /></Button>}
      <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0" aria-label="Close" onClick={() => offerNext(null)}><X className="h-4 w-4" /></Button>
    </div>
  );
}

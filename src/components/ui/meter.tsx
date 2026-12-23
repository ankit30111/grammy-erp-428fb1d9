import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Five bars like the level meter of a speaker. They move while something loads and lie still when
 * there is nothing to show.
 */
export const Meter = ({ quiet = false, className }: { quiet?: boolean; className?: string }) => (
  <span aria-hidden className={cn("meter", quiet && "quiet", className)}><i /><i /><i /><i /><i /></span>
);

export const Loading = ({ children = "Loading…", className }: { children?: ReactNode; className?: string }) => (
  // A span, so that it can stand inside a paragraph or a table cell as well.
  <span role="status" className={cn("flex items-center gap-2.5 text-sm text-muted-foreground", className)}>
    <Meter className="text-[13px]" /> {children}
  </span>
);

/** Nothing here, and what to do about it. */
export const EmptyState = ({ title, hint, action, className }: { title: ReactNode; hint?: ReactNode; action?: ReactNode; className?: string }) => (
  <div className={cn("flex flex-col items-center px-4 py-12 text-center", className)}>
    <Meter quiet className="mb-3 text-[26px]" />
    <p className="font-semibold">{title}</p>
    {hint && <p className="mt-1 max-w-[46ch] text-sm text-muted-foreground">{hint}</p>}
    {action && <div className="mt-4 flex justify-center">{action}</div>}
  </div>
);

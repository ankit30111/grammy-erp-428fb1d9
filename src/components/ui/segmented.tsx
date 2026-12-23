import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** A small choice between a few views of the same list: "Working | Left | All". */
export function Segmented<T extends string>({ options, value, onChange, label, className }: {
  options: readonly (readonly [NoInfer<T>, ReactNode])[]; value: T; onChange: (value: NoInfer<T>) => void; label: string; className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={cn("inline-flex rounded-[10px] bg-sunken p-[3px]", className)}>
      {options.map(([id, text]) => (
        <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}
          className={cn("min-h-[30px] rounded-[7px] px-3 text-[14px] font-medium leading-tight transition-[background-color,color,box-shadow] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            value === id ? "bg-card font-semibold text-primary shadow-xs" : "text-muted-foreground hover:text-foreground")}>
          {text}
        </button>
      ))}
    </div>
  );
}

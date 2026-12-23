import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

interface RecordNavProps {
  /** The records in the order in which the list behind the window shows them. */
  ids: string[];
  current: string;
  onGo: (id: string) => void;
  /** What one record is called, for example "employee". */
  noun: string;
  /** Something was typed and is not saved yet: the first press warns, the second press leaves. */
  unsaved?: boolean;
  className?: string;
}

const TYPING = 'input, textarea, select, [contenteditable="true"], [role="tablist"], [role="menu"], [role="listbox"], [role="combobox"], [role="slider"], [role="radiogroup"]';
const OPEN = '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"], [role="listbox"][data-state="open"]';

/**
 * "‹ 3 of 42 ›": the record before and the record after, without closing the window and going back
 * to the list. The arrow keys ← → do the same, except while somebody is typing.
 */
export function RecordNav({ ids, current, onGo, noun, unsaved = false, className }: RecordNavProps) {
  const root = useRef<HTMLDivElement>(null);
  const [warned, setWarned] = useState<-1 | 1 | null>(null);
  const at = ids.indexOf(current);

  useEffect(() => { setWarned(null); }, [current, unsaved]);
  useEffect(() => {
    if (!warned) return;
    const t = window.setTimeout(() => setWarned(null), 5000);
    return () => window.clearTimeout(t);
  }, [warned]);

  const go = (step: -1 | 1) => {
    const next = ids[at + step];
    if (at < 0 || !next) return;
    if (unsaved && warned !== step) { setWarned(step); return; }
    onGo(next);
  };
  const latest = useRef(go);
  latest.current = go;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (!step || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !root.current) return;
      if ((e.target as HTMLElement | null)?.closest?.(TYPING)) return;
      // Only the window on top listens; a page listens only when nothing is open over it.
      const open = document.querySelectorAll(OPEN);
      if ((open[open.length - 1] ?? null) !== root.current.closest('[role="dialog"]')) return;
      e.preventDefault();
      latest.current(step);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (at < 0 || ids.length < 2) return null;

  const arrow = (step: -1 | 1) => {
    const end = !ids[at + step];
    const name = `${step < 0 ? "Previous" : "Next"} ${noun}`;
    return (
      // aria-disabled, not disabled: at the end of the list the button keeps the focus and the keys keep working.
      <button type="button" aria-label={name} title={end ? `This is the ${step < 0 ? "first" : "last"} ${noun}` : `${name} (${step < 0 ? "←" : "→"} key)`}
        aria-disabled={end} onClick={() => go(step)}
        className={cn("flex h-8 w-8 items-center justify-center rounded-[7px] text-foreground/80 transition-[background-color,color,transform] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          end ? "cursor-default opacity-30" : "hover:bg-card hover:text-primary hover:shadow-xs active:scale-90", warned === step && "bg-warning-wash text-warning")}>
        {step < 0 ? <ChevronLeft className="h-[18px] w-[18px]" /> : <ChevronRight className="h-[18px] w-[18px]" />}
      </button>
    );
  };

  return (
    <div ref={root} role="group" aria-label={`Go through the ${noun}s`} className={cn("inline-flex shrink-0 items-center gap-0.5 rounded-[10px] bg-sunken p-0.5", className)}>
      {arrow(-1)}
      <span aria-live="polite" className={cn("min-w-[4.25rem] px-1 text-center text-[13.5px] font-medium leading-none text-muted-foreground", warned && "text-warning")}>
        {warned ? "Not saved. Press again to leave" : `${at + 1} of ${ids.length}`}
      </span>
      {arrow(1)}
    </div>
  );
}

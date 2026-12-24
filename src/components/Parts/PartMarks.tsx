import type { ReactNode } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Segmented } from "@/components/ui/segmented";
import { countryOf, type Marks, type PartSource, useMarkParts, usePartMarks } from "@/hooks/usePartMarks";
import { cn } from "@/lib/utils";

/**
 * How a part shows what it is, without words:
 *   CCL (critical component)   the part code stands on solid violet, its row has a violet edge
 *   where it comes from        a small flag before the code
 * Colour for the one, a picture for the other: they never mix, and both can be told apart without seeing colours.
 */

/** India or China. With `slot`, a dashed box where nobody has chosen yet; "made" keeps the place empty for a part made here. */
type Slot = boolean | "made";
export function SourceFlag({ source, slot, className }: { source: PartSource; slot?: Slot; className?: string }) {
  const box = cn("inline-block h-[13px] w-[19px] shrink-0 rounded-[2.5px]", className);
  if (!source) return slot ? <span aria-hidden className={cn(box, slot !== "made" && "border border-dashed border-muted-foreground/40")} /> : null;
  const name = `From ${countryOf(source)}`;
  return (
    <svg role="img" aria-label={name} viewBox="0 0 19 13" className={cn(box, "ring-1 ring-foreground/15")}>
      <title>{name}</title>
      {source === "LOCAL"
        ? <><path fill="#FF9933" d="M0 0h19v4.4H0z" /><path fill="#fff" d="M0 4.3h19v4.5H0z" /><path fill="#138808" d="M0 8.7h19V13H0z" /><circle cx="9.5" cy="6.5" r="1.5" fill="none" stroke="#000080" strokeWidth=".7" /></>
        : <><path fill="#DE2910" d="M0 0h19v13H0z" /><path fill="#FFDE00" d="M4.2 1.9l.95 2.1 2.25.2-1.7 1.5.5 2.25-2-1.2-2 1.2.5-2.25L1 4.2l2.25-.2z" /><g fill="#FFDE00"><circle cx="8.9" cy="1.9" r=".6" /><circle cx="10.4" cy="3.5" r=".6" /><circle cx="10.4" cy="5.7" r=".6" /><circle cx="8.9" cy="7.3" r=".6" /></g></>}
    </svg>
  );
}

interface CodeProps { code?: string | null; slot?: Slot; className?: string }
/** A part code with its marks. Give only the code; the marks are known. `slot` lines the codes up below each other. */
export const PartCode = ({ marks, ...p }: CodeProps & { marks?: Marks }) => (!p.code ? null : marks ? <Marked {...p} marks={marks} /> : <Looked {...p} />);
const Looked = (p: CodeProps) => { const known = usePartMarks(); return <Marked {...p} marks={known(p.code)} />; };
const Marked = ({ code, marks: m, slot, className }: CodeProps & { marks: Marks }) => (
  <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap font-mono", className)}>
    <SourceFlag source={m.source} slot={slot} />
    <span className={cn(m.ccl && "rounded-[5px] bg-ccl px-1.5 py-px font-semibold text-ccl-foreground")} title={m.ccl ? "Critical component (CCL)" : undefined}>
      {code}{m.ccl && <span className="sr-only"> critical component</span>}
    </span>
  </span>
);

/** The row of a critical component: a violet edge and a light tint. */
export const cclRow = (ccl: boolean) => (ccl ? "bg-ccl-wash shadow-[inset_3px_0_0_hsl(var(--ccl))] hover:bg-ccl-wash" : "");

export type MarkFilter = "" | "ccl" | "LOCAL" | "IMPORTED" | "none";
export const fitsMark = (f: MarkFilter, m: Marks, bought: boolean) => (f === "" ? true : f === "ccl" ? m.ccl : f === "none" ? bought && !m.source : m.source === f);

/** What the colours mean, how many there are, and a click shows only those. */
export function MarkLegend({ counts, value, onChange, className }: { counts: Record<Exclude<MarkFilter, "">, number>; value: MarkFilter; onChange: (f: MarkFilter) => void; className?: string }) {
  const items: [Exclude<MarkFilter, "">, ReactNode, string][] = [
    ["ccl", <span key="c" aria-hidden className="h-[13px] w-[19px] rounded-[3px] bg-ccl" />, "CCL"],
    ["LOCAL", <SourceFlag key="l" source="LOCAL" />, "India"],
    ["IMPORTED", <SourceFlag key="i" source="IMPORTED" />, "China"],
    ["none", <SourceFlag key="n" source={null} slot />, "Not set"],
  ];
  return (
    <div role="group" aria-label="Show only" className={cn("flex flex-wrap items-center gap-1.5", className)}>
      {items.filter(([id]) => counts[id] > 0 || value === id).map(([id, icon, label]) => (
        <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(value === id ? "" : id)}
          className={cn("inline-flex h-8 items-center gap-2 rounded-lg border px-2.5 text-sm transition-colors", value === id ? "border-primary bg-accent font-semibold" : "bg-card hover:bg-accent/60")}>
          <span aria-hidden className="inline-flex">{icon}</span>{label}<span className="font-normal text-muted-foreground">{counts[id].toLocaleString("en-IN")}</span>{value === id && <X className="h-3.5 w-3.5" />}
        </button>
      ))}
    </div>
  );
}

/** For the ticked parts: mark them in one click. */
export function MarkBar({ parts, onDone, onClear }: { parts: { id: string; marks: Marks; bought: boolean }[]; onDone?: () => void; onClear: () => void }) {
  const mark = useMarkParts(), bought = parts.filter((p) => p.bought), all = parts.every((p) => p.marks.ccl);
  const go = (list: typeof parts, change: { ccl?: boolean; source?: "LOCAL" | "IMPORTED" }) => mark.mutate({ parts: list, ...change }, { onSuccess: onDone });
  return (
    <div role="toolbar" aria-label="Mark the ticked parts" className="sticky bottom-3 z-20 mx-auto flex w-fit max-w-full flex-wrap items-center justify-center gap-2 rounded-xl border bg-popover p-2 shadow-lg">
      <span className="px-2 text-sm font-medium">{parts.length.toLocaleString("en-IN")} ticked</span>
      <Button size="sm" disabled={mark.isPending} className="bg-ccl text-ccl-foreground hover:bg-ccl/90" onClick={() => go(parts, { ccl: !all })}>{all ? "Take off CCL" : "Mark CCL"}</Button>
      {bought.length > 0 && (["LOCAL", "IMPORTED"] as const).map((s) => <Button key={s} size="sm" variant="outline" disabled={mark.isPending} onClick={() => go(bought, { source: s })}><span aria-hidden className="inline-flex"><SourceFlag source={s} /></span> {countryOf(s)}</Button>)}
      <Button size="sm" variant="ghost" onClick={onClear}>Clear</Button>
    </div>
  );
}

/** The two marks in a part's form. India and China are for bought parts only. */
export function MarkFields({ ccl, onCcl, source, onSource, bought }: { ccl: boolean; onCcl: (v: boolean) => void; source: PartSource; onSource: (s: PartSource) => void; bought: boolean }) {
  const choice = (s: PartSource, text: string) => [s ?? "none", <span key={text} className="inline-flex items-center gap-2"><span aria-hidden className="inline-flex"><SourceFlag source={s} slot /></span>{text}</span>] as const;
  return (
    <div className="flex flex-col gap-4">
      {bought && (
        <div className="space-y-2">
          <Label>Comes from</Label>
          <div><Segmented label="Comes from" value={source ?? "none"} onChange={(v) => onSource(v === "none" ? null : v)}
            options={[choice("LOCAL", "India"), choice("IMPORTED", "China"), choice(null, "Not set")] as readonly (readonly ["LOCAL" | "IMPORTED" | "none", ReactNode])[]} /></div>
        </div>
      )}
      <label className={cn("flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 text-sm transition-colors", ccl && "border-ccl/50 bg-ccl-wash")}>
        <Checkbox className="mt-0.5 data-[state=checked]:border-ccl data-[state=checked]:bg-ccl data-[state=checked]:text-ccl-foreground" checked={ccl} onCheckedChange={(v) => onCcl(!!v)} />
        <span><span className="font-medium">Critical component (CCL)</span><span className="block text-muted-foreground">PCB, wire, amplifier board or power supply</span></span>
      </label>
    </div>
  );
}

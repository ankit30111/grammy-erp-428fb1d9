import { PartCode } from "@/components/Parts/PartMarks";
import { ReactNode, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Check, ChevronsUpDown } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TableCell, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { monthText, today } from "@/hooks/usePlans";

export type Option = [value: string, label: string];

/** A labelled dropdown. An empty value is allowed ("All plans"). small: inside a table row. */
export function Pick({ label, value, onChange, options, className, small, placeholder, disabled }: { label: string; value: string; onChange: (v: string) => void; options: Option[]; className?: string; small?: boolean; placeholder?: string; disabled?: boolean }) {
  const select = (
    <Select value={options.some(([v]) => v === value) ? value || "_" : ""} onValueChange={(v) => onChange(v === "_" ? "" : v)} disabled={disabled}>
      <SelectTrigger aria-label={label} className={cn("w-full text-left [&>span]:min-w-0 [&>span]:truncate [&>svg]:shrink-0", small && "h-9 min-w-[8rem] text-sm")}><SelectValue placeholder={placeholder ?? "Choose"} /></SelectTrigger>
      <SelectContent>{options.map(([v, l]) => <SelectItem key={v || "_"} value={v || "_"}>{l}</SelectItem>)}</SelectContent>
    </Select>
  );
  return small ? select : <div className={cn("min-w-0 space-y-1", className)}><Label className="text-xs">{label}</Label>{select}</div>;
}

/** The same, for long lists: type to search. */
export function SearchPick({ label, value, onChange, options, className, small, placeholder = "Choose", empty = "Nothing matches.", disabled }: { label: string; value: string; onChange: (v: string) => void; options: Option[]; className?: string; small?: boolean; placeholder?: string; empty?: string; disabled?: boolean }) {
  const [open, setOpen] = useState(false), chosen = options.find(([v]) => v === value);
  const picker = (
    <Popover open={open} onOpenChange={setOpen} modal>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" role="combobox" aria-expanded={open} aria-label={label} disabled={disabled}
                className={cn("w-full justify-between gap-2 px-3 text-left text-sm font-normal normal-case tracking-normal", small ? "h-9" : "h-10", !chosen && "text-muted-foreground")}>
          <span className="min-w-0 truncate">{chosen?.[1] ?? placeholder}</span><ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[min(26rem,calc(100vw-2rem))] p-0" align="start">
        <Command>
          <CommandInput placeholder="Type to search" />
          <CommandList><CommandEmpty>{empty}</CommandEmpty><CommandGroup>
            {options.map(([v, l]) => <CommandItem key={v || "_"} value={`${l} ${v}`} onSelect={() => { onChange(v); setOpen(false); }}><Check className={cn("mr-2 h-4 w-4 shrink-0", v === value ? "opacity-100" : "opacity-0")} /><span className="min-w-0">{l}</span></CommandItem>)}
          </CommandGroup></CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
  return small ? picker : <div className={cn("min-w-0 space-y-1", className)}><Label className="text-xs">{label}</Label>{picker}</div>;
}

export function Field({ label, className, hint, ...p }: { label: string; hint?: ReactNode } & React.InputHTMLAttributes<HTMLInputElement>) {
  return <div className={cn("min-w-0 space-y-1", className)}><Label className="text-xs">{label}<Input className="mt-1" {...p} /></Label>{hint && <p className="text-xs text-muted-foreground">{hint}</p>}</div>;
}

/** Filters live in the address, so a link from another page opens the list already filtered. */
export function useParam(name: string, fallback = ""): [string, (v: string) => void] {
  const [q, set] = useSearchParams();
  return [q.get(name) ?? fallback, (v) => set((old) => { const n = new URLSearchParams(old); if (v === fallback) n.delete(name); else n.set(name, v); return n; }, { replace: true })];
}

export const Empty = ({ cols, children }: { cols: number; children: ReactNode }) => <TableRow><TableCell colSpan={cols} className="py-10 text-center text-sm text-muted-foreground">{children}</TableCell></TableRow>;

export const Panel = ({ title, note, action, children, className }: { title?: ReactNode; note?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) => (
  <Card><CardContent className={cn("p-0", className)}>
    {(title || action) && <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3"><div className="min-w-0"><h2 className="text-sm font-semibold">{title}</h2>{note && <p className="text-xs text-muted-foreground">{note}</p>}</div>{action}</div>}
    {children}
  </CardContent></Card>
);
export const PartText = ({ code, name }: { code?: string; name?: string }) => <><PartCode code={code} className="font-medium" /> <span className="text-muted-foreground">{name}</span></>;

export interface When { month: string; date: string }
/** The month a plan needs, and its date as soon as somebody knows it. A date sets its month; another month drops the date. */
export function MonthDate({ value, onChange, label = "Production", disabled, hint, className }: { value: When; onChange: (v: When) => void; label?: string; disabled?: boolean; hint?: ReactNode; className?: string }) {
  const now = today(), months = Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(+now.slice(0, 4), +now.slice(5, 7) - 1 + i, 1)).toISOString().slice(0, 7));
  const all = !value.month || months.includes(value.month) ? months : [value.month, ...months];
  return (
    <div className={cn("grid grid-cols-2 gap-3", className)}>
      <Pick label={`${label} month`} value={value.month} placeholder="Choose the month" disabled={disabled} onChange={(month) => onChange({ month, date: value.date.startsWith(month) ? value.date : "" })} options={all.map((m): Option => [m, monthText(m)])} />
      <Field label="Date, if known" type="date" value={value.date} disabled={disabled} hint={hint} onChange={(e) => onChange({ date: e.target.value, month: e.target.value ? e.target.value.slice(0, 7) : value.month })} />
    </div>
  );
}

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileText, Search } from "lucide-react";
import { Note } from "@/components/Paper/Paper";
import { Button } from "@/components/ui/button";
import { Command, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { num } from "@/hooks/usePlans";
import { supabase } from "@/integrations/supabase/client";
import type { PackingList, PaperLine } from "@/lib/intake/packingList";

export interface FoundPart { id: string; part_code: string; name: string }
/** Any part of the ERP, found the way the search box on top finds it. */
export function FindPart({ label, onPick }: { label: string; onPick: (p: FoundPart) => void }) {
  const [open, setOpen] = useState(false), [q, setQ] = useState(""), [asked, setAsked] = useState("");
  useEffect(() => { const t = window.setTimeout(() => setAsked(q.trim()), 250); return () => window.clearTimeout(t); }, [q]);
  const { data = [], isFetching } = useQuery({ queryKey: ["parts", "find-one", asked], enabled: open && asked.length > 1, queryFn: async () => { const { data, error } = await (supabase as any).rpc("search_everything", { p_q: asked }); if (error) throw error; return ((data ?? []) as { kind: string; id: string; code: string; title: string }[]).filter((h) => h.kind === "part").slice(0, 12); } });
  return (
    <Popover open={open} onOpenChange={setOpen} modal>
      <PopoverTrigger asChild><Button type="button" size="sm" variant="outline" aria-label={label}><Search className="h-4 w-4" /> Choose the part</Button></PopoverTrigger>
      <PopoverContent className="w-[min(24rem,calc(100vw-2rem))] p-0" align="end"><Command shouldFilter={false}>
        <CommandInput placeholder="Part code or name" value={q} onValueChange={setQ} />
        <CommandList><CommandGroup>{data.map((h) => <CommandItem key={h.id} value={h.id} onSelect={() => { onPick({ id: h.id, part_code: h.code, name: h.title }); setOpen(false); setQ(""); }}><span className="font-mono">{h.code}</span><span className="ml-2 min-w-0 truncate">{h.title}</span></CommandItem>)}</CommandGroup>
          {!data.length && <p className="px-3 py-4 text-center text-sm text-muted-foreground">{asked.length < 2 ? "Type two letters or more" : isFetching ? "Searching" : "No part matches"}</p>}</CommandList>
      </Command></PopoverContent>
    </Popover>
  );
}

export interface OpenLine extends PaperLine { id: string; unknown?: boolean }
/** The paper against what is entered: its total, and every line that did not find its product. */
export function PaperCheck({ list, entered, lines, onPart, onLeave }: { list: PackingList | null; entered: number; lines: OpenLine[]; onPart: (l: OpenLine, p: FoundPart) => void; onLeave: (ids: string[]) => void }) {
  if (!list?.total && !lines.length) return null;
  const same = !!list?.total && Math.abs(list.total - entered) < 0.01;
  return (
    <div data-paper-check className="space-y-2 rounded-md border px-3 py-2.5 text-sm">
      {!!list?.total && <p className="flex flex-wrap items-baseline gap-x-1.5"><FileText className="h-4 w-4 self-center text-muted-foreground" /> <span>On the paper <b className="font-semibold">{num(list.total)} pcs</b>, entered <b className={same ? "font-semibold text-success" : "font-semibold text-warning"}>{num(entered)}</b></span>{!same && <span className="text-muted-foreground">{entered < list.total ? `${num(list.total - entered)} are missing` : `${num(entered - list.total)} too many`}</span>}</p>}
      {list && !list.agrees && list.total !== null && <Note>The lines that could be read add up to {num(list.read)}, the paper says {num(list.total)}. Compare the quantities with the paper.</Note>}
      {lines.length > 0 && <>
        <p className="font-medium">{lines.length === 1 ? "1 line of the paper is not entered yet" : `${lines.length} lines of the paper are not entered yet`}</p>
        <ul className="divide-y rounded-md border">{lines.map((l) => (
          <li key={l.id} data-open-line={l.text} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2"><span className="min-w-0 flex-1 basis-40"><span className="block break-words">{l.text}{l.quantity !== null && <b className="ml-1.5 font-semibold">{num(l.quantity)}</b>}</span><span className="block text-xs text-muted-foreground">{l.unknown ? "There is no approved part with this code" : l.quantity === null ? "The quantity could not be read" : "No part code on the paper"}</span></span>
            <FindPart label={`Choose the part for ${l.text}`} onPick={(p) => onPart(l, p)} /><Button type="button" size="sm" variant="ghost" aria-label={`Leave out ${l.text}`} onClick={() => onLeave([l.id])}>Leave out</Button></li>))}</ul>
        {lines.length > 1 && <Button type="button" size="sm" variant="ghost" onClick={() => onLeave(lines.map((l) => l.id))}>Leave out all {lines.length}</Button>}</>}
    </div>
  );
}

import { useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Command as Cmd } from "cmdk";
import { CornerDownLeft, History, Plus, Search } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Meter } from "@/components/ui/meter";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { ACTIONS, allowed, Hit, KINDS, Place, PLACES, rankPlace } from "./places";
import { addRecent, readRecent, Recent } from "./recent";

interface Item { id: string; title: ReactNode; note?: ReactNode; icon: ReactElement; go: () => void }
interface Group { name: string; items: Item[] }

/** Waits until the typing pauses, so that a word is one question and not six. */
function useSettled(value: string, ms: number) {
  const [v, set] = useState(value);
  useEffect(() => { const t = window.setTimeout(() => set(value), ms); return () => window.clearTimeout(t); }, [value, ms]);
  return v;
}

/**
 * One box for everything: a part, a purchase order, a person, a page or a tab. Ctrl K or "/" opens
 * it from any page, Enter opens the first result.
 */
export function GlobalSearch({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable="true"]');
      const slash = e.key === "/" && !typing && !e.ctrlKey && !e.metaKey && !e.altKey && !document.querySelector('[role="dialog"][data-state="open"]');
      if (!slash && !((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k")) return;
      e.preventDefault();
      onOpenChange(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onOpenChange]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent aria-describedby={undefined}
        className="top-[max(1rem,10vh)] block w-[min(94vw,40rem)] max-w-none translate-y-0 gap-0 overflow-hidden p-0 data-[state=closed]:slide-out-to-top-[2%] data-[state=open]:slide-in-from-top-[2%] sm:p-0 [&>button:last-child]:hidden">
        <DialogTitle className="sr-only">Search the ERP</DialogTitle>
        <DialogDescription className="sr-only">Type a code, a name or a page. Enter opens the first result.</DialogDescription>
        {open && <Box close={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function Box({ close }: { close: () => void }) {
  const navigate = useNavigate();
  const { user, isAdmin, canAccessModule } = useAuth() as any;
  const me: string = user?.id ?? "";
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState("");
  const wait = useRef(false); // Enter was pressed before the answer came
  const t = q.trim();
  const asked = useSettled(t, 160);
  const [recent] = useState<Recent[]>(() => readRecent(me));

  const { data: hits = [], isFetching, error } = useQuery({
    queryKey: ["search-everything", asked], enabled: asked.length >= 2, staleTime: 30_000, placeholderData: keepPreviousData,
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("search_everything", { p_q: asked });
      if (error) throw error;
      return (data ?? []) as Hit[];
    },
  });
  const settled = t === asked && !isFetching;

  const groups = useMemo<Group[]>(() => {
    const open = (r: Recent) => () => { addRecent(me, r); close(); navigate(r.to); };
    const may = (p: Place) => allowed(p, isAdmin, canAccessModule);
    const place = (p: Place, icon?: ReactElement): Item => ({ id: `page:${p.to}`, title: p.label, note: p.under, icon: icon ?? p.icon ?? <Search size={17} />, go: open({ to: p.to, title: p.label, note: p.under }) });
    const start = (list: Place[]) => list.map((p): Item => ({ ...place(p, <Plus size={17} />), go: () => { close(); navigate(p.to); } }));

    if (t.length < 2) {
      return [
        { name: "Opened last", items: recent.map((r): Item => ({ id: `recent:${r.to}`, title: r.title, note: r.note, icon: (r.kind && KINDS[r.kind]?.icon) || <History size={17} />, go: open(r) })) },
        { name: "Start something", items: start(ACTIONS.filter(may)) },
      ].filter((g) => g.items.length);
    }

    const ranked = (list: Place[]) => list.filter(may).map((p) => ({ p, r: rankPlace(p, t) })).filter((x) => x.r >= 0).sort((a, b) => a.r - b.r);
    const pages = ranked(PLACES), acts = ranked(ACTIONS);
    const out: (Group & { best: number })[] = [];
    if (pages.length) out.push({ name: "Pages", items: pages.slice(0, 5).map((x) => place(x.p)), best: pages[0].r <= 1 ? 50 : 250 });
    if (acts.length) out.push({ name: "Start something", items: start(acts.slice(0, 3).map((x) => x.p)), best: 260 });
    for (const kind of [...new Set(hits.map((h) => h.kind))]) {
      const k = KINDS[kind];
      if (!k) continue;
      const list = hits.filter((h) => h.kind === kind);
      out.push({
        name: k.name, best: Math.min(...list.map((h) => h.place)),
        items: list.map((h): Item => {
          const text = [h.code, h.title].filter(Boolean).join(" ");
          return { id: `${kind}:${h.id}`, icon: k.icon, note: h.note, go: open({ to: k.to(h), title: text, note: k.name, kind }),
            title: <>{h.code && <span className="font-semibold">{h.code}</span>}{h.code && h.title && " "}<span className={h.code ? "text-foreground/75" : ""}>{h.title}</span></> };
        }),
      });
    }
    return out.sort((a, b) => a.best - b.best);
  }, [t, hits, recent, me, isAdmin, canAccessModule, close, navigate]);

  const first = groups[0]?.items[0];
  useEffect(() => { setPicked(first?.id ?? ""); }, [t, first?.id]);
  // Enter was faster than the answer: open the first result as soon as it is there.
  useEffect(() => { if (wait.current && settled) { wait.current = false; first?.go(); } }, [settled, first]);

  return (
    <Cmd shouldFilter={false} value={picked} onValueChange={setPicked} loop label="Search the ERP" className="flex max-h-[min(34rem,78vh)] flex-col">
      <div className="flex items-center gap-3 border-b px-4">
        <Search className="h-[18px] w-[18px] shrink-0 text-primary" />
        <Cmd.Input autoFocus value={q} onValueChange={(v) => { wait.current = false; setQ(v); }} placeholder="Part, PO, plan, complaint, person or page"
          onKeyDown={(e) => { if (e.key === "Enter" && t.length >= 2 && !settled && !picked.startsWith("page:")) { e.preventDefault(); wait.current = true; } }}
          className="h-[52px] w-full bg-transparent text-[16px] outline-none placeholder:text-muted-foreground" />
        {t.length >= 2 && !settled && <Meter className="shrink-0 text-[13px]" />}
      </div>
      <Cmd.List className="flex-1 overflow-y-auto overscroll-contain p-2">
        {groups.map((g) => (
          <Cmd.Group key={g.name} heading={g.name} className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-2.5 [&_[cmdk-group-heading]]:text-[13px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-muted-foreground">
            {g.items.map((i) => (
              <Cmd.Item key={i.id} value={i.id} onSelect={i.go}
                className="group flex cursor-pointer items-center gap-3 rounded-[10px] px-2.5 py-2 text-[14.5px] outline-none data-[selected=true]:bg-accent">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-sunken text-muted-foreground transition-colors group-data-[selected=true]:bg-card group-data-[selected=true]:text-primary">{i.icon}</span>
                <span className="min-w-0 flex-1 truncate">{i.title}</span>
                {i.note && <span className="hidden max-w-[40%] truncate text-[13.5px] text-muted-foreground sm:block">{i.note}</span>}
                <CornerDownLeft className="h-4 w-4 shrink-0 text-primary opacity-0 group-data-[selected=true]:opacity-100" />
              </Cmd.Item>
            ))}
          </Cmd.Group>
        ))}
        {t.length >= 2 && settled && !groups.length && (
          <div className="px-4 py-10 text-center text-sm">
            <p className="font-semibold">{error ? "The search did not answer" : `Nothing found for "${t}"`}</p>
            <p className="mt-1 text-muted-foreground">{error ? (error as any).message : "Try the code, or only a part of the name."}</p>
          </div>
        )}
      </Cmd.List>
      <p className="hidden items-center gap-4 border-t bg-surface-2 px-4 py-2 text-[13px] text-muted-foreground sm:flex">
        <span>↑ ↓ to choose</span><span>Enter to open</span><span>Esc to close</span>
      </p>
    </Cmd>
  );
}

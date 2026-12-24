import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUp, Cpu } from "lucide-react";
import { useParam } from "@/components/Plans/fields";
import { AnswerCard } from "@/components/Ask/AnswerCard";
import { DashboardLayout } from "@/components/Layout/DashboardLayout";
import { PageHeader } from "@/components/shell/PageHeader";
import { Button } from "@/components/ui/button";
import { Loading } from "@/components/ui/meter";
import { Progress } from "@/components/ui/progress";
import { answer, type Answer, type BoardAnswer, loadNames } from "@/lib/ask/answer";
import { canRun, engineState, MODEL, removeEngine, startEngine, useEngine, wasOn } from "@/lib/ask/engine";
import { SUGGESTIONS } from "@/lib/ask/library";
import { allowed } from "@/components/Search/places";
import { useAuth } from "@/contexts/AuthContext";

/** The state now, not the one of the last drawing. */
const state = () => engineState().at;
type Item = { id: number; question: string; a?: Answer | BoardAnswer; failed?: string };
let kept: Item[] = [], last = 0; // the answers stay while the person looks at another page

/**
 * Questions about the ERP in plain words. The ERP reads most of them itself, at once and on a phone too. For the others a
 * small open AI in this browser says the question again in standard words, and the ERP answers that. Every figure comes
 * from the database, with the person's own access rights.
 */
export default function Ask() {
  const [items, setItems] = useState<Item[]>(kept), [q, setQ] = useState(""), [asked, setAsked] = useParam("q"), box = useRef<HTMLTextAreaElement>(null);
  const { isAdmin, canAccessModule } = useAuth() as any;
  const ai = useEngine(), [able, setAble] = useState<boolean | null>(null);
  useEffect(() => { kept = items; }, [items]);
  useEffect(() => { loadNames().catch(() => undefined); canRun().then((yes) => { setAble(yes); if (yes && wasOn()) startEngine(); }); box.current?.focus(); }, []);

  const ask = useCallback(async (question: string) => {
    const t = question.trim(); if (!t) return;
    const id = ++last, put = (x: Partial<Item>) => setItems((l) => l.map((i) => (i.id === id ? { ...i, ...x } : i)));
    setQ(""); setItems((l) => [{ id, question: t }, ...l.filter((i) => i.question !== t)].slice(0, 30));
    try { if (wasOn() && (await canRun())) await startEngine(); put({ a: await answer(t, state() === "ready", (p) => allowed(p, isAdmin, canAccessModule)) }); } catch (e) { put({ failed: (e as Error).message }); }
  }, [isAdmin, canAccessModule]);
  // from the search box: /ask?q=…
  useEffect(() => { if (asked) { const t = asked; setAsked(""); ask(t); } }, [asked, ask, setAsked]);

  const gb = (MODEL.bytes / 1e9).toFixed(1);
  const turnOn = async (question?: string, file?: File) => { await startEngine(file); if (question && state() === "ready") ask(question); };
  const progress = ai.at === "loading" ? <div className="max-w-md space-y-2"><p className="text-sm">Loading the AI, {Math.round((ai.share ?? 0) * 100)}% of {gb} GB. {ai.minutes ? `About ${ai.minutes > 90 ? `${Math.round(ai.minutes / 6) / 10} hours` : `${ai.minutes} min`} to go. ` : ""}This happens once, and goes on where it stopped if it breaks. You can go on using the ERP in this tab.</p><Progress value={(ai.share ?? 0) * 100} aria-label="Loading the AI" /></div> : <Loading>Starting the AI</Loading>;
  const switchOn = (question?: string) => ai.at === "loading" || ai.at === "starting" ? progress : (
    <div className="space-y-3">
      {able === false ? <p className="text-sm">I did not understand this. Say it in a shorter way, with the part code or the vendor's name.</p> : <>
        <p className="text-sm">{question ? "I did not understand this. Say it in a shorter way, or switch on the AI: it" : "The ERP answers most questions by itself. For free speech there is an AI: it"} understands free speech. It runs on this computer only, sends nothing anywhere, and is loaded once ({gb} GB).</p>
        <Button onClick={() => turnOn(question)} disabled={able === null}><Cpu /> Switch on the AI</Button>
        {able && <p className="text-sm text-muted-foreground">Slow internet or little space? <a href={MODEL.url} download className="underline underline-offset-2 hover:text-foreground">Download the file yourself</a> ({gb} GB), then <label className="cursor-pointer underline underline-offset-2 focus-within:text-foreground hover:text-foreground">choose it here<input type="file" accept=".litertlm" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) turnOn(question, f); }} /></label>. It is chosen again each time the browser is opened.</p>}</>}
      {ai.at === "failed" && <p className="text-sm text-destructive">The AI could not start: {ai.why}</p>}
    </div>
  );

  return (
    <DashboardLayout>
      <PageHeader title="Ask the ERP" tabTitle="Ask" meta={ai.at === "ready" ? <span className="inline-flex items-center gap-2"><Cpu className="h-4 w-4 text-success" /> AI on, on this computer <button type="button" className="underline underline-offset-2 hover:text-foreground" onClick={() => removeEngine()}>Remove</button></span> : ai.at === "loading" ? `Loading the AI, ${Math.round((ai.share ?? 0) * 100)}%` : ai.at === "starting" ? "Starting the AI" : able && items.length > 0 && !items.some((i) => i.a && "problem" in i.a && i.a.problem === "needs-ai") ? <button type="button" className="inline-flex items-center gap-2 underline underline-offset-2 hover:text-foreground" onClick={() => turnOn()}><Cpu className="h-4 w-4" /> Switch on the AI ({gb} GB, once)</button> : undefined} />
      <div className="mx-auto grid w-full max-w-5xl grid-cols-1 gap-5">
        <form onSubmit={(e) => { e.preventDefault(); ask(q); }} className="flex items-end gap-2 rounded-2xl border bg-card p-2 pl-4 shadow-sm transition-shadow focus-within:border-primary/50 focus-within:shadow-md">
          <textarea ref={box} value={q} rows={1} onChange={(e) => setQ(e.target.value)} aria-label="Your question" placeholder="Ask anything: when did I order P-334 and when did it come?"
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); ask(q); } }}
            className="max-h-40 min-h-[2.75rem] flex-1 resize-none bg-transparent py-2.5 text-[16px] outline-none [field-sizing:content] placeholder:text-muted-foreground" />
          <Button type="submit" size="icon" aria-label="Ask" disabled={!q.trim()} className="mb-0.5 h-10 w-10 rounded-xl"><ArrowUp className="h-5 w-5" /></Button>
        </form>
        {!items.length && <div className="flex flex-wrap gap-2">{SUGGESTIONS.map((s) => <button key={s} type="button" onClick={() => ask(s)} className="rounded-full border bg-card px-3.5 py-1.5 text-sm transition-colors hover:bg-accent">{s}</button>)}</div>}
        {!items.length && able && ai.at !== "ready" && <section aria-label="AI" className="rounded-xl border bg-card p-4 sm:p-5">{switchOn()}</section>}
        {items.map((i) => (
          <div key={i.id} aria-live="polite" className="min-w-0">
            {i.failed ? <div className="rounded-xl border bg-card p-4"><p className="font-semibold">{i.question}</p><p className="mt-1 text-sm text-destructive">{i.failed}</p></div>
              : i.a ? <AnswerCard a={i.a} onAsk={ask} onSwitchOn={switchOn(i.question)} />
              : <div className="space-y-3 rounded-xl border bg-card p-4 sm:p-5"><p className="text-lg font-semibold leading-snug">{i.question}</p><Loading>{ai.at === "ready" ? "Thinking" : "Looking it up"}</Loading></div>}
          </div>
        ))}
      </div>
    </DashboardLayout>
  );
}

import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ChevronDown, Download, ThumbsDown, ThumbsUp } from "lucide-react";
import { toast } from "sonner";
import { PartCode } from "@/components/Parts/PartMarks";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { downloadErpFileById } from "@/hooks/useErpFiles";
import { type Answer, type BoardAnswer, judge, type Table as Data, type Value } from "@/lib/ask/answer";
import { cn } from "@/lib/utils";
import { downloadBytes, writeWorkbook } from "@/lib/xlsxLite";

const isMonth = (col: string) => /month/i.test(col), DAY = /^\d{4}-\d\d-\d\d/;
const month = (v: Value) => new Date(`${String(v).slice(0, 10)}T00:00:00`).toLocaleDateString("en-IN", { month: "short", year: "numeric" });
const isNumber = (v: Value) => typeof v === "number" || (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v));
const num = (v: Value) => Number(v).toLocaleString("en-IN", { maximumFractionDigits: 2 });
const heading = (c: string) => { const t = c.replace(/_/g, " ").trim(); return /^(pos|bom|iqc|grn number|po number|po date)$/i.test(t) ? t.replace(/\b(pos?|bom|iqc|grn)\b/i, (w) => (w.toLowerCase() === "pos" ? "POs" : w.toUpperCase())) : t.charAt(0).toUpperCase() + t.slice(1); };
const text = (col: string, v: Value): string => (v === null || v === "" ? "" : typeof v === "boolean" ? (v ? "Yes" : "No") : DAY.test(String(v)) ? (isMonth(col) ? month(v) : String(v).slice(0, 10).split("-").reverse().join("-")) : isNumber(v) && !/code|phone|number|name/i.test(col) ? num(v) : String(v));
const isCode = (c: string) => /^(part_code|product_code|belongs_to|code)$/i.test(c);
const measures = (t: Data) => t.cols.map((c, i) => i).filter((i) => !/code|phone|number|_id$|level/i.test(t.cols[i]) && t.rows.some((r) => r[i] !== null) && t.rows.every((r) => r[i] === null || isNumber(r[i])));

function Shown({ col, v }: { col: string; v: Value }): ReactNode {
  if (v !== null && isCode(col)) return <PartCode code={String(v)} />;
  if (v !== null && /^po_number$/i.test(col) && /P[O]/i.test(String(v))) return <Link className="whitespace-nowrap font-mono underline-offset-2 hover:underline" to={`/purchase?tab=purchase-orders&q=${encodeURIComponent(String(v))}`}>{String(v)}</Link>;
  return text(col, v);
}

/** One measure as bars, in one colour, with its value on every bar: columns for months, rows for everything else. */
function Bars({ t, grouped }: { t: Data; grouped: boolean }) {
  const ms = measures(t), labels = t.cols.map((_, i) => i).filter((i) => !ms.includes(i) && !/_id$/.test(t.cols[i]));
  const [pick, setPick] = useState<number | null>(null);
  const m = pick ?? ms.find((i) => /amount|value/i.test(t.cols[i])) ?? ms.find((i) => /quantity|pending|projected|produced|average|percent/i.test(t.cols[i])) ?? ms[0], first = labels[0];
  const time = first !== undefined && isMonth(t.cols[first]);
  const bars = useMemo(() => {
    if (m === undefined || first === undefined) return [];
    const by = new Map<string, { name: string; v: number }>();
    for (const r of t.rows) { const k = String(r[first]), name = time ? month(r[first]) : [r[first], isCode(t.cols[first]) && labels[1] !== undefined ? r[labels[1]] : null].filter(Boolean).join(" "), was = by.get(k); if (was) was.v += Number(r[m] ?? 0); else by.set(k, { name, v: Number(r[m] ?? 0) }); }
    const all = [...by.values()]; return time ? all : all.sort((a, b) => b.v - a.v);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t, m, first, time]);
  const twice = first !== undefined && bars.length < t.rows.length, sums = m !== undefined && !/average|percent|days|price/i.test(t.cols[m]);
  if (!grouped || bars.length < 2 || bars.filter((b) => b.v).length < 1 || (twice && !sums) || bars.some((b) => b.v < 0)) return null;
  const top = Math.max(...bars.map((b) => b.v)), shown = time ? bars.slice(-18) : bars.slice(0, 12);
  return (
    <figure className="space-y-3">
      <figcaption className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground"><span>{heading(t.cols[m])}{time ? " by month" : ""}</span>
        {ms.length > 1 && ms.length < 5 && <Segmented label="Show" value={String(m)} onChange={(v) => setPick(Number(v))} options={ms.map((i) => [String(i), heading(t.cols[i])] as const)} />}</figcaption>
      {time ? (
        <div className="flex h-52 items-end gap-2 overflow-x-auto border-b pt-5">
          {shown.map((b) => (
            <div key={b.name} title={`${b.name}: ${num(b.v)}`} className="group flex h-full min-w-[3.5rem] max-w-[6rem] flex-1 flex-col items-center justify-end gap-1">
              <span className="text-xs tabular-nums">{num(b.v)}</span>
              <span className="w-full max-w-12 rounded-t-[4px] bg-primary transition-opacity group-hover:opacity-80" style={{ height: `${Math.max(b.v ? 1.5 : 0, (b.v / top) * 78)}%` }} />
              <span className="whitespace-nowrap pb-1 text-xs text-muted-foreground">{b.name.replace(/^Sept/, "Sep").replace(/ 20(\d\d)$/, " $1")}</span>
            </div>
          ))}
        </div>
      ) : (
        <ul className="space-y-1.5">
          {shown.map((b) => (
            <li key={b.name} title={`${b.name}: ${num(b.v)}`} className="group grid grid-cols-[minmax(6rem,38%)_1fr] items-center gap-3 text-sm">
              <span className="truncate">{b.name}</span>
              <span className="flex items-center gap-2"><span className="h-3.5 rounded-r-[4px] bg-primary transition-opacity group-hover:opacity-80" style={{ width: `${Math.max(b.v ? 0.6 : 0, (b.v / top) * 78)}%` }} /><span className="text-xs tabular-nums">{num(b.v)}</span></span>
            </li>
          ))}
          {bars.length > shown.length && <li className="text-sm text-muted-foreground">and {num(bars.length - shown.length)} more in the table</li>}
        </ul>
      )}
    </figure>
  );
}

const PAGE = 12;
function Rows({ t }: { t: Data }) {
  const [all, setAll] = useState(false), file = t.cols.indexOf("file_id"), cols = t.cols.map((_, i) => i).filter((i) => i !== file), right = new Set(measures(t)), rows = all ? t.rows : t.rows.slice(0, PAGE);
  return (
    <div className="space-y-2">
      <Table>
        <TableHeader><TableRow>{cols.map((i) => <TableHead key={i} className={cn(right.has(i) && "text-right")}>{heading(t.cols[i])}</TableHead>)}{file >= 0 && <TableHead className="w-14"><span className="sr-only">Download</span></TableHead>}</TableRow></TableHeader>
        <TableBody>
          {rows.map((r, n) => (
            <TableRow key={n}>
              {cols.map((i) => <TableCell key={i} className={cn("text-sm", right.has(i) && "text-right tabular-nums", DAY.test(String(r[i])) && "whitespace-nowrap")}><Shown col={t.cols[i]} v={r[i]} /></TableCell>)}
              {file >= 0 && <TableCell><Button variant="ghost" size="icon" aria-label="Download" title="Download" onClick={() => downloadErpFileById(String(r[file]))}><Download className="h-4 w-4" /></Button></TableCell>}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {t.rows.length > PAGE && <Button variant="outline" size="sm" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${num(t.rows.length)}${t.more ? "+" : ""}`}</Button>}
    </div>
  );
}

/** The figures themselves: one number large, one line as facts, a list as a table with bars where they help. */
function Figures({ a }: { a: Answer }) {
  const t = a.table!, filled = t.rows.some((r) => r.some((v) => v !== null && v !== ""));
  if (!t.rows.length || !filled) return <p className="text-lg font-semibold">{a.notes.length && /^(There (are|is) no|No |The purchase orders have no)/.test(a.notes[0]) ? "Nothing entered yet" : "Nothing found"}</p>;
  if (t.rows.length === 1 && t.cols.length === 1) return <p><span className="text-3xl font-bold tabular-nums">{text(t.cols[0], t.rows[0][0])}</span> <span className="text-muted-foreground">{heading(t.cols[0]).toLowerCase()}</span></p>;
  if (t.rows.length === 1 && t.cols.length <= 8 && !t.cols.includes("file_id")) return (
    <dl className="flex flex-wrap gap-x-8 gap-y-3">{t.cols.map((c, i) => t.rows[0][i] !== null && <div key={c}><dt className="text-sm text-muted-foreground">{heading(c)}</dt><dd className={cn("text-lg font-semibold", isNumber(t.rows[0][i]) && "tabular-nums")}><Shown col={c} v={t.rows[0][i]} /></dd></div>)}</dl>
  );
  return <div className="space-y-5"><Bars t={t} grouped={/\bGROUP BY\b/i.test(a.sql ?? "") || isMonth(t.cols[0])} /><Rows t={t} /></div>;
}

const excel = (a: Answer) => { const t = a.table!, keep = t.cols.map((_, i) => i).filter((i) => t.cols[i] !== "file_id"); downloadBytes(writeWorkbook([{ name: "Answer", header: keep.map((i) => heading(t.cols[i])), rows: t.rows.map((r) => keep.map((i) => (isNumber(r[i]) && !/code|phone|number/i.test(t.cols[i]) ? Number(r[i]) : text(t.cols[i], r[i])))) }]), `${a.question.replace(/[^\w -]+/g, "").trim().slice(0, 60) || "Answer"}.xlsx`); };

export function AnswerCard({ a, onAsk, onSwitchOn }: { a: Answer | BoardAnswer; onAsk: (q: string) => void; onSwitchOn?: ReactNode }) {
  if ("cards" in a) return (
    <section aria-label={a.question} className="space-y-3">
      <h2 className="text-lg font-semibold">{a.title}</h2>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">{a.cards.map((c) => <div key={c.title} className="min-w-0 space-y-3 rounded-xl border bg-card p-4 shadow-xs"><h3 className="font-semibold">{c.title}</h3>{c.answer.problem ? <p className="text-sm text-destructive">{c.answer.error}</p> : <Figures a={c.answer} />}<Notes notes={c.answer.notes} /></div>)}</div>
    </section>
  );
  return (
    <section aria-label={a.question} className="min-w-0 space-y-4 rounded-xl border bg-card p-4 shadow-xs sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2"><h2 className="min-w-0 flex-1 basis-60 break-words text-lg font-semibold leading-snug">{a.question}</h2>
        {!!a.table?.rows.length && a.table.rows.length > 1 && <Button variant="outline" size="sm" onClick={() => excel(a)}><Download /> Excel</Button>}</div>
      {a.readAs && !a.problem && <p className="text-sm text-muted-foreground">Read as: <span className="font-medium text-foreground">{a.readAs}</span></p>}
      {a.pages ? <div className="space-y-2"><p className="text-sm text-muted-foreground">This is done here:</p>{a.pages.map((p) => <Link key={p.to} to={p.to} className="flex items-center gap-3 rounded-lg border px-3 py-2.5 font-medium transition-colors hover:bg-accent"><span className="min-w-0 flex-1">{p.label}{p.under && <span className="block text-sm font-normal text-muted-foreground">{p.under}</span>}</span><ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" /></Link>)}</div> : a.problem === "needs-ai" ? onSwitchOn : a.problem ? <p className="text-sm">The ERP has no answer to this, or I did not understand it. Say it in another way, with the part code or the vendor's name.</p> : <Figures a={a} />}
      <Notes notes={a.notes} />
      {a.others.length > 0 && (a.problem || !a.table?.rows.length) && <div className="flex flex-wrap items-center gap-2 text-sm"><span className="text-muted-foreground">Or ask:</span>{a.others.map((q) => <button key={q} type="button" onClick={() => onAsk(q)} className="rounded-full border px-3 py-1 transition-colors hover:bg-accent">{q}</button>)}</div>}
      {a.sql && !a.problem && <Found a={a} />}
    </section>
  );
}
const Notes = ({ notes }: { notes: string[] }) => (notes.length ? <div className="space-y-0.5 text-sm text-muted-foreground">{notes.map((n) => <p key={n}>{n}</p>)}</div> : null);

/** How the question was understood, so that a wrong reading is seen. */
function Found({ a }: { a: Answer }) {
  const [open, setOpen] = useState(false), [said, setSaid] = useState<"RIGHT" | "WRONG" | null>(null);
  const say = async (v: "RIGHT" | "WRONG") => { setSaid(v); if (a.log) await judge(a.log, v); toast.success(v === "RIGHT" ? "Noted" : "Noted. Say it in another way, or check it on the page itself."); };
  return (
    <div className="border-t pt-3 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="inline-flex min-w-0 flex-1 basis-56 items-center gap-1.5 text-left text-muted-foreground hover:text-foreground"><ChevronDown className={cn("h-4 w-4 shrink-0 transition-transform", !open && "-rotate-90")} /><span className="min-w-0 break-words">Looked in {a.from!.map((f) => f.replace(/_/g, " ")).join(" and ")}{a.where ? `, where ${a.where}` : ""}</span></button>
        <span className="flex items-center gap-1"><span className="text-muted-foreground">Right?</span>
          <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Right" aria-pressed={said === "RIGHT"} onClick={() => say("RIGHT")}><ThumbsUp className={cn("h-4 w-4", said === "RIGHT" && "fill-current text-success")} /></Button>
          <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Wrong" aria-pressed={said === "WRONG"} onClick={() => say("WRONG")}><ThumbsDown className={cn("h-4 w-4", said === "WRONG" && "fill-current text-destructive")} /></Button></span>
      </div>
      {open && <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap rounded-lg bg-sunken p-3 font-mono text-xs">{a.sql}</pre>}
    </div>
  );
}

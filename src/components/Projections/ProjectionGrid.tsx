import { ExcelButton } from "@/components/ui/list-tools";
import { Fragment, useMemo } from "react";
import { createPortal } from "react-dom";
import { format } from "date-fns";
import { cn } from "@/lib/utils";
import { CellItem, ProjectionCell } from "./ProjectionCell";

type GridPart = {
  id: string; part_code: string; name: string; category?: string | null; brand?: string | null; source_type?: string | null;
  model?: { part_code: string; name: string } | null;
};

/** A projection row as read by useProjections (with the part's model embedded). */
type Row = {
  id: string;
  month: string;
  quantity: number | string;
  scheduled_quantity?: number | string | null;
  customers?: { id: string; name: string } | null;
  parts?: GridPart | null;
};

/** What a customer has confirmed with a PO: one product, due in one month. */
export interface Confirmed { part: GridPart; month: string; quantity: number; customer: { id: string; name: string }; po: { id: string; number: string } }

interface Props {
  rows: Row[];
  confirmed: Confirmed[];
  /** Pieces in open production plans, by finished good. */
  inPlans: Map<string, number>;
  brandName: (code?: string | null) => string;
  can: { edit: boolean; logPo: boolean; plan: boolean };
  onLogPo: (partId: string, customerId: string, quantity: number) => void;
  onPlan: (partId: string, month: string, quantity: number) => void;
  /** Open the list on one finished good and month. */
  onOpen: (partCode: string, month: string) => void;
  /** Where the Excel button goes: beside the count, so it takes no line of its own. */
  tools: HTMLElement | null;
}

const n = (v: unknown) => Number(v) || 0;
const fmt = (v: number) => (v ? v.toLocaleString("en-IN") : "");
const monthLabel = (m: string) => format(new Date(`${m}-01T00:00:00`), "MMM yy");
/** What a customer orders beside our models: a board or a pack we build and also use ourselves, or a bought part. */
const GROUPS = ["", "Sub-assembly", "Bought parts"];
const groupOf = (p: GridPart) => (!p.source_type || p.source_type === "FINISHED_GOOD" ? 0 : p.source_type === "PURCHASED" ? 2 : 1);
/** The model a finished good belongs to: its linked model, else the code without the brand. */
const modelOf = (p: GridPart) =>
  groupOf(p) ? p.part_code : p.model?.part_code ?? p.part_code.split("-").slice(0, 2).join("-");

/**
 * Projections as a grid: models down the left, the brands ordered under each model, months across.
 * Each cell is the projected quantity; under it, what is already scheduled ("planned") and what the
 * customer has confirmed ("PO"). A click on a cell changes it.
 */
export function ProjectionGrid({ rows, confirmed, inPlans, brandName, can, onLogPo, onPlan, onOpen, tools }: Props) {
  const { months, models, monthTotal, monthPo, grand } = useMemo(() => {
    type BrandRow = { part: GridPart; customers: Map<string, string>; cells: Record<string, CellItem[]>; po: Record<string, number>; pos: Record<string, Confirmed["po"][]>; total: number; ordered: number };
    const byModel = new Map<string, { code: string; name: string; group: number; brands: Map<string, BrandRow> }>();
    const months = new Set<string>(), monthTotal: Record<string, number> = {}, monthPo: Record<string, number> = {};
    let grand = 0;
    const rowOf = (p: GridPart) => {
      const code = modelOf(p);
      if (!byModel.has(code)) byModel.set(code, { code, name: groupOf(p) ? p.name : p.model?.name ?? "", group: groupOf(p), brands: new Map() });
      const brands = byModel.get(code)!.brands;
      if (!brands.has(p.part_code)) brands.set(p.part_code, { part: p, customers: new Map(), cells: {}, po: {}, pos: {}, total: 0, ordered: 0 });
      return brands.get(p.part_code)!;
    };

    for (const r of rows) {
      if (!r.parts) continue;
      const m = String(r.month).slice(0, 7), b = rowOf(r.parts);
      months.add(m);
      if (r.customers) b.customers.set(r.customers.id, r.customers.name);
      (b.cells[m] ??= []).push({ id: r.id, quantity: n(r.quantity), scheduled: n(r.scheduled_quantity), customer_id: r.customers?.id ?? "", customer: r.customers?.name ?? "" });
      b.total += n(r.quantity);
      monthTotal[m] = (monthTotal[m] ?? 0) + n(r.quantity);
      grand += n(r.quantity);
    }
    for (const c of confirmed) {
      const b = rowOf(c.part);
      months.add(c.month);
      b.customers.set(c.customer.id, c.customer.name);
      b.po[c.month] = (b.po[c.month] ?? 0) + c.quantity;
      b.ordered += c.quantity;
      if (!b.pos[c.month]?.some((x) => x.id === c.po.id)) (b.pos[c.month] ??= []).push(c.po);
      monthPo[c.month] = (monthPo[c.month] ?? 0) + c.quantity;
    }

    const models = [...byModel.values()]
      .sort((a, b) => a.group - b.group || a.code.localeCompare(b.code))
      .map((m) => {
        const brands = [...m.brands.values()].sort((a, b) => brandName(a.part.brand).localeCompare(brandName(b.part.brand)));
        const cells: Record<string, number> = {};
        for (const b of brands) for (const [k, list] of Object.entries(b.cells)) cells[k] = (cells[k] ?? 0) + list.reduce((sum, c) => sum + c.quantity, 0);
        return { ...m, brands, cells, total: brands.reduce((s, b) => s + b.total, 0) };
      });
    return { months: [...months].sort(), models, monthTotal, monthPo, grand };
  }, [rows, confirmed, brandName]);

  if (!models.length) return null;

  const th = "border-b border-border px-3 py-2.5 text-left group-title";
  const num = "px-3 py-2 text-right tabular-nums";

  const sum = (list?: CellItem[]) => (list ?? []).reduce((s, c) => s + c.quantity, 0);
  /** The grid without its total rows: two columns for each month, what is projected and what is confirmed. */
  const sheet = () => models.flatMap((m) => m.brands.map((b) => [m.code, b.part.part_code, b.part.name, m.group ? "" : brandName(b.part.brand), [...b.customers.values()].join(", "),
    ...months.flatMap((x) => [sum(b.cells[x]) || "", b.po[x] || ""]), b.total || "", b.ordered || "", inPlans.get(b.part.id) || ""]));

  return (
    <>
    {tools && createPortal(<ExcelButton name="Projections" header={["Model", "Part code", "Product", "Brand", "Customers", ...months.flatMap((m) => [monthLabel(m), `${monthLabel(m)} PO`]), "Total", "Total PO", "In plans"]} rows={sheet} />, tools)}
    <div className="overflow-x-auto rounded-md border" style={{ width: `min(100%, ${29 + 11 * (months.length + 1)}rem)` }}>
      <table className="table-fixed border-collapse text-sm" style={{ minWidth: `${18 + 6.5 * (months.length + 1)}rem`, width: "100%" }}>
        {/* Names wrap inside their column, the months share the rest: one long name never pushes the figures away. */}
        <colgroup><col className="w-28 sm:w-44" /><col className="w-44 sm:w-72" />{months.map((m) => <col key={m} />)}<col /></colgroup>
        <thead className="bg-surface-2">
          <tr>
            <th className={cn(th, "sticky left-0 z-10 bg-surface-2")}>Model</th>
            <th className={th}>Brand</th>
            {months.map((m) => <th key={m} className={cn(th, "text-right")}>{monthLabel(m)}</th>)}
            <th className={cn(th, "text-right")}>Total</th>
          </tr>
        </thead>
        <tbody>
          {models.map((model, at) => (
            <Fragment key={`${model.group}|${model.code}`}>
              {model.group > 0 && model.group !== models[at - 1]?.group && <tr className="border-b border-border bg-surface-2"><td colSpan={months.length + 3} className="px-3 py-2 group-title"><span className="sticky left-3">{GROUPS[model.group]}</span></td></tr>}
              {model.brands.map((b, i) => (
                <tr key={b.part.part_code} className={cn("border-b border-hairline", i === 0 && "border-t border-border")}>
                  {i === 0 && (
                    <td rowSpan={model.brands.length + (model.brands.length > 1 ? 1 : 0)}
                      className="sticky left-0 z-10 border-r border-hairline bg-card px-3 py-2 align-top">
                      <span className="block whitespace-nowrap font-mono text-sm font-semibold">{model.code}</span>
                      {model.name && <span className="block break-words text-xs text-muted-foreground">{model.name}</span>}
                    </td>
                  )}
                  <td className="px-3 py-2 align-top">
                    <span className="block break-words font-medium">{model.group ? ["", "Sub-assembly", "Bought part"][model.group] : brandName(b.part.brand) || "No brand"}</span>
                    <span className="block break-words text-xs text-muted-foreground" title={[...b.customers.values()].join(", ")}>
                      {model.group ? [...b.customers.values()].join(", ") : <>{b.part.part_code} · {b.part.name}</>}
                    </span>
                  </td>
                  {months.map((m) => (
                    <td key={m} className="px-1 py-1 text-right align-middle tabular-nums">
                      <ProjectionCell part={{ id: b.part.id, code: b.part.part_code, name: b.part.name }} month={m} monthName={monthLabel(m)}
                        items={b.cells[m] ?? []} confirmed={b.po[m] ?? 0} pos={b.pos[m]} alone={model.group > 0} customers={[...b.customers].map(([id, name]): [string, string] => [id, name])}
                        canEdit={can.edit && !model.group} canLogPo={can.logPo && !model.group} canPlan={can.plan && model.group < 2}
                        onLogPo={(customer, qty) => onLogPo(b.part.id, customer, qty)} onPlan={(qty) => onPlan(b.part.id, m, qty)} onList={() => onOpen(b.part.part_code, m)} />
                    </td>
                  ))}
                  <td className={cn(num, "font-semibold")}>
                    {fmt(b.total)}
                    {b.ordered > 0 && <span className="block whitespace-nowrap text-xs font-medium text-success">PO {fmt(b.ordered)}</span>}
                    {(inPlans.get(b.part.id) ?? 0) > 0 && <span className="block whitespace-nowrap text-xs font-normal text-muted-foreground">{fmt(inPlans.get(b.part.id)!)} in plans</span>}
                  </td>
                </tr>
              ))}
              {model.brands.length > 1 && (
                <tr className="border-b border-border bg-muted/30">
                  <td className="px-3 py-1.5 group-title">{model.code} total</td>
                  {months.map((m) => <td key={m} className={cn(num, "py-1.5 font-semibold")}>{fmt(model.cells[m] ?? 0)}</td>)}
                  <td className={cn(num, "py-1.5 font-semibold")}>{fmt(model.total)}</td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-border bg-surface-2 font-semibold">
            <td className="sticky left-0 z-10 bg-surface-2 px-3 py-2">Total</td>
            <td className="px-3 py-2 text-xs font-normal text-muted-foreground">{[["model", "models"], ["sub-assembly", "sub-assembly"], ["bought part", "bought parts"]].map(([one, many], g) => { const k = models.filter((x) => x.group === g).length; return k ? `${k} ${k === 1 ? one : many}` : ""; }).filter(Boolean).join(", ")}</td>
            {months.map((m) => (
              <td key={m} className={num}>
                {fmt(monthTotal[m] ?? 0)}
                {monthPo[m] > 0 && <span className="block whitespace-nowrap text-xs font-medium text-success">PO {fmt(monthPo[m])}</span>}
              </td>
            ))}
            <td className={num}>{fmt(grand)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
    </>
  );
}

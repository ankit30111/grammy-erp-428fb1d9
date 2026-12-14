import { Fragment, useMemo } from "react";
import { format } from "date-fns";
import { cn } from "@/lib/utils";

/** A projection row as read by useProjections (with the part's model embedded). */
type Row = {
  id: string;
  month: string;
  quantity: number | string;
  scheduled_quantity?: number | string | null;
  customers?: { id: string; name: string } | null;
  parts?: {
    id: string; part_code: string; name: string; category?: string | null; brand?: string | null;
    model?: { part_code: string; name: string } | null;
  } | null;
};

interface Props {
  rows: Row[];
  brandName: (code?: string | null) => string;
  /** Open the list on one finished good and month (to edit or delete). */
  onOpen: (partCode: string, month: string) => void;
}

const n = (v: unknown) => Number(v) || 0;
const fmt = (v: number) => (v ? v.toLocaleString("en-IN") : "");
const monthLabel = (m: string) => format(new Date(`${m}-01T00:00:00`), "MMM yy");
/** The model a finished good belongs to: its linked model, else the code without the brand. */
const modelOf = (p: NonNullable<Row["parts"]>) =>
  p.model?.part_code ?? p.part_code.split("-").slice(0, 2).join("-");

/**
 * Projections as a grid: models down the left, the brands ordered under each model, months
 * across. Each cell is the projected quantity; "planned" under it is what is already scheduled.
 */
export function ProjectionGrid({ rows, brandName, onOpen }: Props) {
  const { months, models, monthTotal, grand } = useMemo(() => {
    const months = [...new Set(rows.map((r) => String(r.month).slice(0, 7)))].sort();
    type Cell = { qty: number; planned: number };
    type BrandRow = { partCode: string; partName: string; brand: string; customers: Set<string>; cells: Record<string, Cell>; total: number };
    const byModel = new Map<string, { code: string; name: string; brands: Map<string, BrandRow> }>();
    const monthTotal: Record<string, number> = {};
    let grand = 0;

    for (const r of rows) {
      const p = r.parts;
      if (!p) continue;
      const m = String(r.month).slice(0, 7);
      const code = modelOf(p);
      if (!byModel.has(code)) byModel.set(code, { code, name: p.model?.name ?? "", brands: new Map() });
      const model = byModel.get(code)!;
      if (!model.brands.has(p.part_code)) {
        model.brands.set(p.part_code, { partCode: p.part_code, partName: p.name, brand: p.brand ?? "", customers: new Set(), cells: {}, total: 0 });
      }
      const b = model.brands.get(p.part_code)!;
      if (r.customers?.name) b.customers.add(r.customers.name);
      const c = (b.cells[m] ??= { qty: 0, planned: 0 });
      c.qty += n(r.quantity);
      c.planned += n(r.scheduled_quantity);
      b.total += n(r.quantity);
      monthTotal[m] = (monthTotal[m] ?? 0) + n(r.quantity);
      grand += n(r.quantity);
    }

    const models = [...byModel.values()]
      .sort((a, b) => a.code.localeCompare(b.code))
      .map((m) => {
        const brands = [...m.brands.values()].sort((a, b) => brandName(a.brand).localeCompare(brandName(b.brand)));
        const cells: Record<string, number> = {};
        for (const b of brands) for (const [k, c] of Object.entries(b.cells)) cells[k] = (cells[k] ?? 0) + c.qty;
        return { ...m, brands, cells, total: brands.reduce((s, b) => s + b.total, 0) };
      });
    return { months, models, monthTotal, grand };
  }, [rows, brandName]);

  if (!rows.length) return null;

  const th = "border-b border-border px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground";
  const num = "px-3 py-2 text-right tabular-nums";

  return (
    <div className="overflow-x-auto rounded-md border">
      <table className="w-full min-w-max border-collapse text-sm">
        <thead className="bg-muted/40">
          <tr>
            <th className={cn(th, "sticky left-0 z-10 bg-muted")}>Model</th>
            <th className={th}>Brand</th>
            {months.map((m) => <th key={m} className={cn(th, "text-right")}>{monthLabel(m)}</th>)}
            <th className={cn(th, "text-right")}>Total</th>
          </tr>
        </thead>
        <tbody>
          {models.map((model) => (
            <Fragment key={model.code}>
              {model.brands.map((b, i) => (
                <tr key={b.partCode} className={cn("border-b border-hairline", i === 0 && "border-t border-border")}>
                  {i === 0 && (
                    <td rowSpan={model.brands.length + (model.brands.length > 1 ? 1 : 0)}
                      className="sticky left-0 z-10 border-r border-hairline bg-card px-3 py-2 align-top">
                      <span className="block whitespace-nowrap font-mono text-sm font-semibold">{model.code}</span>
                      {model.name && <span className="block whitespace-nowrap text-xs text-muted-foreground">{model.name}</span>}
                    </td>
                  )}
                  <td className="px-3 py-2">
                    <span className="block whitespace-nowrap font-medium">{brandName(b.brand) || "No brand"}</span>
                    <span className="block whitespace-nowrap text-xs text-muted-foreground" title={[...b.customers].join(", ")}>
                      {b.partCode} · {b.partName}
                    </span>
                  </td>
                  {months.map((m) => {
                    const c = b.cells[m];
                    return (
                      <td key={m} className={num}>
                        {c ? (
                          <button type="button" onClick={() => onOpen(b.partCode, m)}
                            className="rounded px-1 text-right hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            title="Open these projections">
                            <span className="block font-medium">{fmt(c.qty)}</span>
                            {c.planned > 0 && <span className="block text-xs text-muted-foreground">planned {fmt(c.planned)}</span>}
                          </button>
                        ) : <span className="text-muted-foreground/50">—</span>}
                      </td>
                    );
                  })}
                  <td className={cn(num, "font-semibold")}>{fmt(b.total)}</td>
                </tr>
              ))}
              {model.brands.length > 1 && (
                <tr className="border-b border-border bg-muted/30">
                  <td className="px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{model.code} total</td>
                  {months.map((m) => <td key={m} className={cn(num, "py-1.5 font-semibold")}>{fmt(model.cells[m] ?? 0)}</td>)}
                  <td className={cn(num, "py-1.5 font-semibold")}>{fmt(model.total)}</td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-border bg-muted/50 font-semibold">
            <td className="sticky left-0 z-10 bg-muted px-3 py-2">Total</td>
            <td className="px-3 py-2 text-xs font-normal text-muted-foreground">{models.length} model{models.length === 1 ? "" : "s"}</td>
            {months.map((m) => <td key={m} className={num}>{fmt(monthTotal[m] ?? 0)}</td>)}
            <td className={num}>{fmt(grand)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/**
 * The rows in the order a SortHead asks for: sort is the name of the column, with "-" in front when it runs downwards.
 * "" keeps the order the list came in. Numbers inside words count (GRN-9 before GRN-10), rows without a value stay at the end both ways.
 */
export function sortRows<T>(rows: readonly T[], sort: string, value: (row: T, key: string) => string | number | null | undefined): T[] {
  if (!sort) return [...rows];
  const key = sort.replace(/^-/, ""), way = sort.startsWith("-") ? -1 : 1, none = (v: unknown) => v === null || v === undefined || v === "";
  return rows.map((row) => ({ row, v: value(row, key) })).sort((a, b) => none(a.v) || none(b.v) ? Number(none(a.v)) - Number(none(b.v))
    : way * (typeof a.v === "number" && typeof b.v === "number" ? a.v - b.v : String(a.v).localeCompare(String(b.v), "en", { numeric: true }))).map((x) => x.row);
}

// The CRS (Customer Requirement & Specification) of an R&D product, for the connector.
// The field list is a copy of src/lib/crs/crsFields.json; scripts/check-connector.mjs checks that they agree.

export type CrsData = {
  revision: string;
  fields: Record<string, { section: string; parameter: string; type: string; unit: string; pick: string; mandatory: boolean; requiredBy: string; help: string }>;
  lists: Record<string, string[]>;
  sheets: Record<string, [string, number, string][]>;
};
export type Given = { field: string; value?: string | number | boolean | null; remarks?: string | null };
export type Stored = Record<string, { value: string | null; remarks: string | null }>;

/** Filled by the ERP itself when nobody typed a value and it knows the answer. */
export const BY_ERP = ["CRS-DOC-001", "CRS-DOC-002", "CRS-DOC-003", "CRS-DOC-004", "CRS-MOD-001", "CRS-MOD-002", "CRS-MOD-003", "CRS-MOD-004", "CRS-MOD-006", "CRS-CRT-001"];

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9.+]+/g, " ").trim();

/** Same rule as crsTypeForCategory() in the app. */
export function sheetFor(category: string | null | undefined, types: string[]): string | null {
  const c = (category ?? "").trim().toLowerCase();
  if (!c) return null;
  const direct = types.find((t) => t.toLowerCase() === c);
  if (direct) return direct;
  if (/sound\s*bar/.test(c)) return "Soundbar";
  if (/trolley/.test(c)) return "Trolley Speaker";
  if (/tower/.test(c)) return "Tower Speaker";
  if (/party/.test(c)) return "Party Speaker";
  if (/mic/.test(c)) return "Microphone";
  if (/bluetooth|\bbt\b|portable/.test(c)) return "BT Speaker";
  return null;
}

export function fieldsOf(d: CrsData, sheet: string) {
  return d.sheets[sheet].map(([id, , condition]) => ({ id, ...d.fields[id], condition, options: d.fields[id].type === "List" ? d.lists[d.fields[id].pick] ?? [] : [] }));
}

const realDate = (y: number, m: number, d: number) => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d
    ? t.toISOString().slice(0, 10) : null;
};
/** 2026-10-04, or 04-10-2026 / 4/10/2026 the Indian way (day first). */
export function toDate(s: string): string | null {
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return realDate(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  return m ? realDate(+m[3], +m[2], +m[1]) : null;
}

/** Reads what was given against the sheet. One bad field never holds back the others. */
export function readFields(d: CrsData, sheet: string, given: Given[], stored: Stored) {
  const fields = fieldsOf(d, sheet);
  const ready = new Map<string, { id: string; parameter: string; before: string; after: string; remarks: string | null; note?: string }>();
  const problems: { field: string; problem: string; options?: string[] }[] = [];
  let same = 0;
  for (const g of given) {
    const asked = g.field.trim();
    const byName = fields.filter((f) => plain(f.parameter) === plain(asked));
    const f = fields.find((x) => x.id === asked.toUpperCase()) ?? (byName.length === 1 ? byName[0] : undefined);
    if (!f) {
      problems.push({
        field: asked,
        problem: byName.length > 1 ? `More than one field has this name: use its id (${byName.map((x) => `${x.id} in ${x.section}`).join(", ")})`
          : d.fields[asked.toUpperCase()] ? `This field is not on the ${sheet} sheet` : "No such field on this sheet: use the id from get_crs",
      });
      continue;
    }
    const old = stored[f.id];
    let value = g.value === undefined ? old?.value ?? "" : g.value === null ? "" : typeof g.value === "boolean" ? (g.value ? "Yes" : "No") : String(g.value).trim();
    const remarks = g.remarks === undefined ? old?.remarks ?? null : (g.remarks ?? "").trim() || null;
    let note: string | undefined;
    if (value && g.value !== undefined) {
      if (f.options.length) {
        const hit = f.options.find((o) => o.toLowerCase() === value.toLowerCase()) ?? f.options.find((o) => plain(o) === plain(value));
        if (!hit) {
          problems.push({ field: `${f.id} ${f.parameter}`, problem: `"${value}" is not in the list. Choose one of the options${f.options.includes("Other") ? ', or "Other" with the name in remarks' : ", and put any extra detail in remarks"}`, options: f.options });
          continue;
        }
        value = hit;
      } else if (f.type === "Date") {
        const day = toDate(value);
        if (!day) { problems.push({ field: `${f.id} ${f.parameter}`, problem: `"${value}" is not a date. Write it as YYYY-MM-DD` }); continue; }
        value = day;
      } else if ((f.type === "Number" || f.type === "Integer") && !/^-?\d+(\.\d+)?$/.test(value)) {
        note = `kept as text: this field is meant for a plain number${f.unit ? ` in ${f.unit}` : ""}`;
      }
    }
    if (value === (old?.value ?? "") && (remarks ?? "") === (old?.remarks ?? "")) { same++; ready.delete(f.id); continue; }
    ready.set(f.id, { id: f.id, parameter: f.parameter, before: old?.value ?? "", after: value, remarks, note });
  }
  return { ready: [...ready.values()], problems, same };
}

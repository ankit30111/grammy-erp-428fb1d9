// Checks the CRS part of the Claude connector: node scripts/check-connector.mjs
import { readFileSync } from "node:fs";
import { build } from "esbuild";
import assert from "node:assert/strict";

const json = (p) => JSON.parse(readFileSync(p, "utf8"));
const app = json("src/lib/crs/crsFields.json"), copy = json("supabase/functions/erp-mcp/crsFields.json");
assert.deepEqual(copy, app, "The connector's CRS fields differ from the app's: copy src/lib/crs/crsFields.json again");

const out = await build({ entryPoints: ["supabase/functions/erp-mcp/crs.ts"], bundle: true, write: false, format: "esm" });
const { readFields, fieldsOf, sheetFor, toDate, BY_ERP } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
const types = Object.keys(app.sheets);

for (const id of BY_ERP) assert(app.fields[id], id);
const src = readFileSync("src/hooks/useCrs.ts", "utf8");
assert.deepEqual([...new Set(src.match(/CRS-[A-Z]+-\d{3}/g))].sort(), [...BY_ERP].sort(), "BY_ERP differs from erpValues() in useCrs.ts");

assert.equal(sheetFor("Bluetooth speaker", types), "BT Speaker");
assert.equal(sheetFor("PCB", types), null);
assert.equal(toDate("4/10/2026"), "2026-10-04");
assert.equal(toDate("31-02-2026"), null);

// Every field of every sheet takes a value, by its id.
for (const t of types) {
  const f = fieldsOf(app, t);
  const r = readFields(app, t, f.map((x) => ({ field: x.id, value: x.options[0] ?? (x.type === "Date" ? "2026-12-31" : "12") })), {});
  assert.equal(r.problems.length, 0, `${t}: ${JSON.stringify(r.problems[0])}`);
  assert.equal(r.ready.length, f.length);
}
const old = { "CRS-MOD-005": { value: "A", remarks: "keep" }, "CRS-MOD-008": { value: "10", remarks: null } };
const r = readFields(app, "Soundbar", [
  { field: "crs-mod-002", value: "croma" }, { field: "CRS-MOD-002", value: "Sony" }, { field: "Target Launch Date", value: "05-01-2027" },
  { field: "CRS-MOD-005", value: "B" }, { field: "CRS-MOD-008", value: 10 }, { field: "CRS-GEN-002", value: "two" }, { field: "nothing", value: "x" },
], old);
const of = (id) => r.ready.find((x) => x.id === id);
assert.equal(of("CRS-MOD-002").after, "Croma");
assert.equal(of("CRS-MOD-006").after, "2027-01-05");
assert.equal(of("CRS-MOD-005").remarks, "keep");
assert.equal(of("CRS-MOD-008"), undefined);
assert.match(of("CRS-GEN-002").note, /kept as text/);
assert.equal(r.same, 1);
assert.equal(r.problems.length, 2);
const gone = readFields(app, "Soundbar", [{ field: "CRS-MOD-005", value: "", remarks: "" }], old).ready[0];
assert.equal(gone.after, ""); assert.equal(gone.remarks, null);
const sql = readFileSync("supabase/migrations/20261224230000_ask_more_of_the_erp.sql", "utf8"), t = (x) => `'${x.replace(/'/g, "''")}'`;
for (const [id, f] of Object.entries(app.fields)) assert(sql.includes(`(${t(id)}, ${t(f.section)}, ${t(f.parameter)}, ${t(f.unit)})`), `crs_fields in the database differs for ${id}: add a migration`);
console.log("All good");

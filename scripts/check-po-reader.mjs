/** Checks that the PO reader still reads the made-up POs in scripts/po-samples, as PDFs and as tilted scans. */
import fs from "node:fs";
import { build } from "esbuild";

const dir = new URL("./po-samples/", import.meta.url);
const { outputFiles } = await build({ entryPoints: [new URL("../src/lib/po/readPo.ts", import.meta.url).pathname], bundle: true, format: "esm", write: false });
const { readPo } = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));
const WANT = {
  sap: "4500781234 2026-12-05 | 307845 1200 2027-01-15 | 307846 500 2027-01-15",
  perline: "OA/26-27/0113 2026-12-18 | OA-SB80 300 2027-01-10 | OA-SB80 450 2027-01-25 | OA-T1 50 2027-01-25",
  challan: "RTN/26-27/0091 2026-12-18 |  12  |  5 ",
  // "By15/01/2027" without a space, and the due date of the lines is only a copy of the PO date
  glued: "OA/PO-2701-55 2026-12-01 | O-911 1800 2027-01-15 | O-912 1800 2027-01-15",
  words: "OA/PO-2701-55 2026-12-01 | O-911 1800 2027-01-15 | O-912 1800 2027-01-15",
  noprice: "TPX-88121 2026-12-09 |  700 2027-01-20",
};
let bad = 0;
for (const f of fs.readdirSync(dir).sort()) {
  const pages = JSON.parse(fs.readFileSync(new URL(f, dir), "utf8")).map((p) => p.map(([t, x, y, w, h]) => ({ t, x, y, w, h }))), r = readPo(pages, f.includes("scan"), f.startsWith("challan") ? "invoice" : "po");
  const got = [`${r.number} ${r.date}`, ...r.lines.map((l) => `${l.code} ${l.quantity} ${l.due_on}`)].join(" | "), ok = got === WANT[f.split(".")[0]];
  console.log(ok ? "ok   " : "FAIL ", f, ok ? "" : got); bad += !ok;
}
process.exit(bad ? 1 : 0);

/** Checks that a dropped file is recognised for what it is. Made-up papers only. */
import { build } from "esbuild";
import fs from "node:fs";
const at = (p) => new URL(p, import.meta.url).pathname, load = async (f) => import("data:text/javascript;base64," + Buffer.from((await build({ entryPoints: [at(f)], bundle: true, format: "esm", write: false, alias: { "@": at("../src") } })).outputFiles[0].contents).toString("base64"));
const { recognise } = await load("../src/lib/intake/what.ts"), { pageGrid } = await load("../src/lib/intake/toExcel.ts");
const page = (...lines) => [lines.flatMap((l, i) => { let x = 40; return l.split(" ").map((t) => { const w = { t, x, y: 40 + i * 20, w: t.length * 6, h: 10 }; x += w.w + 5; return w; }); })];
const known = { customers: [{ id: "c1", name: "Orbit Audio Pvt. Ltd." }], vendors: [{ id: "v1", name: "Oasis Cables" }, { id: "v2", name: "Grammy Electronics" }] };
const doc = (...l) => ({ pages: page(...l), scan: false }), list = (...rows) => ({ pages: [], scan: false, rows });
const cases = [
  ["po.pdf", doc("Purchase Order", "Buyer: Orbit Audio Pvt. Ltd.", "P.O. No. OA/26-27/0201"), "customer-po"],
  ["bill.pdf", doc("Tax Invoice", "Oasis Cables", "Invoice No. INV/77", "Your PO No. GAPO-12_01"), "invoice", (g) => g.vendor === "v1" && g.orders[0] === "GAPO-12_01"],
  ["dc.pdf", doc("Delivery Challan", "Orbit Audio Pvt. Ltd.", "Challan No. DC/551", "Return of defective pieces for repair"), "challan"],
  ["dc2.pdf", doc("Delivery Challan", "Oasis Cables", "Challan No. 9", "Goods once sold are not taken for return"), "invoice"],
  ["C-055 IQC.pdf", doc("Checklist"), "iqc", (g) => g.codes[0] === "C-055"], ["x.pdf", doc("INCOMING QUALITY INSPECTION REPORT", "Part C-055"), "iqc"], ["PQC E-121.pdf", doc("Checks"), "pqc"], ["OQC.pdf", doc("Checks"), "oqc"],
  ["Y-205 drawing.pdf", doc("Tolerance 0.1"), "drawing", (g) => g.codes[0] === "Y-205"], ["P-044.jpg", { pages: [[]], scan: true }, "image", (g) => g.codes[0] === "P-044"], ["WI TSA 5004.pdf", doc("Fix the woofer"), "instruction"], ["a.pdf", doc("PROCESS FLOW CHART"), "chart"],
  ["p.xlsx", list(["Part Code", "Category", "Part Name"], ["P-1", "P", "x"]), "parts-list"], ["c.xlsx", list(["Customer Code", "Customer Name"]), "customers-list"], ["s.csv", list(["Part Code", "Part Name", "Physical Count"]), "stock-count"],
  ["w.xlsx", list(["", "1", "SPK", "Y-1", "4 Pin 201", "1 2 3 4", "R B W Y", "300", "7/38", "1.2", "Ribbon", "4 Pin 201", "4 3 2 1", "Y W B R"]), null], ["hello.pdf", doc("Good morning"), "unknown"],
];
let bad = 0; const ok = (c, t) => { console.log(c ? "ok   " : "FAIL ", t); bad += !c; };
for (const [name, content, kind, more] of cases) { const g = recognise(name, content, known); if (kind) ok(g.kind === kind && (!more || more(g)), `${name}: ${g.kind}. ${g.why}`); }
const w = (t, x, y) => ({ t, x, y, w: t.length * 6, h: 10 }), grid = pageGrid([w("Item", 40, 0), w("Qty", 200, 0), w("Rate", 300, 0), w("Red", 40, 20), w("cable", 63, 20), w("1,200", 198, 20), w("4.5", 304, 20), w("Total", 40, 40), w("5,400", 300, 40)]);
ok(JSON.stringify(grid) === JSON.stringify([["Item", "Qty", "Rate"], ["Red cable", "1,200", "4.5"], ["Total", "", "5,400"]]), "a printed table becomes rows and columns");
process.exit(bad ? 1 : 0);

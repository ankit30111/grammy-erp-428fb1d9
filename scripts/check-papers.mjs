/**
 * Makes the papers of the ERP from made-up data, takes the text out of the PDFs again and fails when a sign, a date, a
 * currency, a line or a total is wrong, or when text leaves the page or runs into other text.
 *   node scripts/check-papers.mjs           the check
 *   node scripts/check-papers.mjs /tmp/out  the same, and the PDFs are kept there to look at
 */
import fs from "node:fs";
import { build } from "esbuild";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

const src = new URL("../src/", import.meta.url).pathname, out = process.argv[2];
if (out) fs.mkdirSync(out, { recursive: true });

// The ERP's own code runs here; only the database is made up: globalThis.PO, WIRES and PLANT are what it answers.
const stub = {
  "@/integrations/supabase/client": `const answer = (t) => t === "purchase_orders" ? globalThis.PO : t === "plants" ? globalThis.PLANT : null;
    const chain = (t) => new Proxy({}, { get: (_, k) => k === "then" ? undefined : k === "single" || k === "maybeSingle" ? async () => ({ data: answer(t), error: null }) : () => chain(t) });
    export const supabase = { from: chain, storage: { from: () => ({ download: async () => ({ data: null, error: null }) }) } };`,
  "@/hooks/useWires": `export const loadPoWires = async () => globalThis.WIRES ?? [];`,
  "@/components/Wires/WireText": `export const endText = (d, n) => n === 1 ? d.end1 : d.end2, bodyText = (d) => d.body, drawingText = () => "Drawing attached, revision 1";`,
};
const plugin = { name: "erp", setup(b) {
  b.onResolve({ filter: /^@\// }, (a) => stub[a.path] ? { path: a.path, namespace: "stub" } : b.resolve("./" + a.path.slice(2), { resolveDir: src, kind: a.kind }));
  b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: stub[a.path], loader: "js" }));
} };
const entry = `export { purchaseOrderFile } from "@/lib/purchaseOrderPdf"; export * from "@/utils/pdfTemplates"; export { labelsPdf } from "@/lib/labels"; export { idCardsPdf } from "@/lib/employeeIdCard"; export { markSheet } from "@/lib/partSheet";`;
const bundle = await build({ stdin: { contents: entry, resolveDir: src, loader: "ts" }, bundle: true, format: "esm", platform: "browser", write: false, plugins: [plugin], logLevel: "error" });
globalThis.location ??= { origin: "https://erp.example" };
const file = new URL(`../node_modules/.papers-${process.pid}.mjs`, import.meta.url); fs.writeFileSync(file, bundle.outputFiles[0].contents);
let erp; try { erp = await import(file.href); } finally { fs.rmSync(file); }

// ── reading a PDF back ──
async function read(bytes) {
  const doc = await getDocument({ data: new Uint8Array(bytes.slice(0)), verbosity: 0 }).promise, pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n), [, , w, h] = page.view, { items } = await page.getTextContent();
    pages.push({ w, h, items: items.filter((i) => i.str.trim()).map((i) => ({ t: i.str, x: i.transform[4], y: i.transform[5], w: i.width, size: Math.hypot(i.transform[2], i.transform[3]) })) });
  }
  return { pages, text: pages.map((p) => p.items.map((i) => i.t).join(" ")).join(" ").replace(/\s+/g, " ").replace(/μ/g, "µ") };
}
/** Text over the edge of the page, and text printed over other text. */
function crowded({ pages }, edge = 2) {
  const bad = [];
  pages.forEach((p, n) => p.items.forEach((a, i) => {
    if (a.x < edge || a.x + a.w > p.w - edge || a.y < edge || a.y + a.size > p.h) bad.push(`page ${n + 1}: "${a.t}" leaves the page`);
    for (const b of p.items.slice(i + 1)) if (Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.8 && Math.abs(a.y - b.y) < Math.min(a.size, b.size) * 0.8) bad.push(`page ${n + 1}: "${a.t}" runs into "${b.t}"`);
  }));
  return bad;
}
let failed = 0;
const ok = (yes, what, more = "") => { console.log(yes ? "  ok  " : "  FAIL", what, yes ? "" : more); failed += !yes; };
const keep = (name, bytes) => out && fs.writeFileSync(`${out}/${name}.pdf`, Buffer.from(bytes));
const today = [new Date()].map((d) => [String(d.getDate()).padStart(2, "0"), String(d.getMonth() + 1).padStart(2, "0"), d.getFullYear()].join("-"))[0];

// ── made-up data ──
const money = (n) => Math.round(n * 100) / 100;
const line = (part_code, name, quantity, unit_price) => ({ id: part_code, quantity, unit_price, line_total: quantity * unit_price, parts: { part_code, name, uom: "PCS" } });
const order = (items, more = {}) => ({ po_number: "XX/PO/26-27/0042", po_date: "2026-11-03", created_at: "2026-11-05T20:30:00Z", status: "APPROVED", currency: "INR", promised_delivery_date: "2027-01-18", notes: "", vendors: { name: "Sample Plastics", address: "12 Example Road, Sampletown", contact_number: "00000 00000", email: null }, purchase_order_items: items, total_amount: items.reduce((n, i) => n + i.line_total, 0), ...more });
const LONG = "SPEAKER GRILL FRAME ABS BLACK MATT WITH FABRIC, LEFT HAND SIDE, 10KΩ ±5% ≤ 0.5 µF – 45° × 2 (SECOND TOOL)";
const wire = (n) => ({ item_id: "C-001", set_code: "C-001", set_name: "WIRE SET 80W", sets: 500, line_no: n, usage: n % 3 ? "Speaker to board" : "Battery to main board, long one that goes round the cabinet on the left side", wire_code: `Y-${String(n).padStart(3, "0")}`, quantity: 1.5, total: 750, saved_at: "2026-11-05", details: { end1: "2 Pin 2.54 (1 2) Red, Black", end2: "TT 3 mm (1 2)", body: "320 mm, 11/0.16, OD 1.3 mm, PVC" } });
const CASES = {
  "one line": [order([line("P-001", "KNOB", 100, 2.5)])],
  "sixty lines": [order(Array.from({ length: 60 }, (_, i) => line(`P-${String(i + 1).padStart(3, "0")}`, i % 7 ? `PART NUMBER ${i + 1}` : LONG, 1000 + i, 1.25 + i)))],
  "long names, no date": [order([line("PLA-1234A-IN", LONG, 1234567.125, 0.0375), line("P-002", "X".repeat(90), 12, 999999.99)], { promised_delivery_date: null, vendors: { name: "Sample Precision Mouldings and Engineering Plastics Company Private Limited", address: "Plot 1234, Phase II, Example Industrial Estate, Behind the Water Tank, Near Sample Chowk, Sampletown, Example State 000000", contact_number: "00000 00000" }, notes: "Pack 50 in a box. Mark every box with our part code and the PO number, and put the inspection report into the first box of the lot.\nCall before the lorry leaves." })],
  "vendor without address": [order([line("P-001", "KNOB", 100, 2.5)], { promised_delivery_date: null, vendors: { name: "Sample Plastics", address: null, contact_number: null, email: null } })],
  "import in USD": [order([line("K-010", "BLUETOOTH MODULE", 3000, 1.105), line("K-011", "DISPLAY", 3000, 0.4)], { currency: "USD", is_import: true })],
  "import in CNY": [order([line("K-010", "BLUETOOTH MODULE", 3000, 7.9)], { currency: "CNY", is_import: true })],
  "no prices yet": [order([line("P-001", "KNOB", 100, 0)])],
  "wire set": [order([line("C-001", "WIRE SET 80W", 500, 42)]), Array.from({ length: 24 }, (_, i) => wire(i + 1))],
};
for (const [name, [po, wires]] of Object.entries(CASES)) {
  console.log(`Purchase order, ${name}`);
  globalThis.PO = po; globalThis.WIRES = wires;
  const bytes = await (await erp.purchaseOrderFile("x")).arrayBuffer(), pdf = await read(bytes), t = pdf.text, tight = t.replace(/\s/g, ""), sign = po.currency === "INR" ? "₹" : po.currency, items = po.purchase_order_items, priced = po.total_amount > 0; keep(`po ${name}`, bytes);
  const fig = (n) => n.toLocaleString(po.currency === "INR" ? "en-IN" : "en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }), sub = money(po.total_amount), gst = money(sub * 0.18);
  ok(!/[¹\uFFFD\u0000]/.test(t), "no wrong signs", t.match(/.{10}[¹\uFFFD\u0000].{10}/)?.[0]);
  if (priced) ok(tight.includes(`TotalAmount:${sign}${fig(sub)}`) && tight.includes(`GrandTotal:${sign}${fig(sub + gst)}`), `totals in ${sign}`, t);
  else ok(!t.includes("0.00") && !t.includes("Grand Total"), "no price is not printed as 0.00", t);
  if (po.currency !== "INR") ok(!t.includes("₹") && !/\bRs\b/.test(t), "never rupees");
  ok(t.includes(po.promised_delivery_date ? "Expected Delivery: 18-01-2027" : "Expected Delivery: To be agreed"), "the delivery date is the agreed one, or to be agreed", t.match(/Expected Delivery.{20}/)?.[0]);
  ok(t.includes("Order Date: 03-11-2026"), "the date of the order", t.match(/Order Date.{20}/)?.[0]);
  const dates = [...new Set(t.replace(/Generated: \S+/, "").match(/\d{1,4}[-/]\d{1,2}[-/]\d{2,4}/g) ?? [])].filter((d) => !["03-11-2026", "18-01-2027"].includes(d) && !po.po_number.includes(d)); ok(!dates.length && !t.replace(/Generated: \S+/, "").includes(today), "no other date", dates.join());
  ok(!/not available|Unknown|undefined|null|NaN/.test(t), "no placeholders");
  ok(items.every((i, n) => tight.includes(i.parts.part_code) && tight.includes(i.parts.name.replace(/\s/g, "")) && tight.includes(String(i.quantity))), "every line with its whole name and quantity");
  ok(tight.includes((po.notes ?? "").replace(/\s/g, "")) && tight.includes((po.vendors.address ?? "").replace(/\s/g, "")), "the whole note and address");
  ok(["6. This purchase order", "Prepared By", "Approved By", "Purchase Manager"].every((x) => t.includes(x)), "all terms and the lines to sign");
  if (wires) ok(wires.every((w) => t.includes(w.wire_code)), "every wire of the set");
  const c = crowded(pdf); ok(!c.length, `${pdf.pages.length} page(s), nothing cut off or overlapping`, c.slice(0, 4).join("\n        "));
  ok(pdf.pages.every((p, n) => p.items.some((i) => i.t.includes(`Page ${n + 1} of ${pdf.pages.length}`))), "page numbers");
}

{
  console.log("Production voucher");
  const m = (n) => ({ materialCode: `P-${n}`, materialName: n % 5 ? `PART ${n}` : LONG, category: "Plastic", requiredQuantity: 0.1 * 3, dispatchedQuantity: 0.3, currentStock: 12.375, sourceType: n % 2 ? "PURCHASED" : "ASSEMBLED_STOCKED" });
  for (const sent of ["2026-11-05T09:30:00Z", null]) {
    const bytes = await (await erp.generateProductionVoucherPDF({ voucherNumber: "XX/PV/26-27/0007", productName: "SAMPLE PARTY SPEAKER 80 W WITH TWO MICROPHONES AND A VERY LONG NAME", productionQuantity: 3, scheduledDate: sent ? "2026-11-20" : null, dispatchedAt: sent, materials: Array.from({ length: 50 }, (_, i) => m(i + 1)) })).getBlob().arrayBuffer(), pdf = await read(bytes); keep(`voucher ${sent ? "" : "no date"}`, bytes);
    const c = crowded(pdf); ok(!c.length, `${pdf.pages.length} pages, nothing cut off or overlapping`, c.slice(0, 4).join("\n        "));
    ok(!pdf.text.includes("0.30000") && !/\bPartial\b(?! Dispatches)/.test(pdf.text), "0.3 of 0.3 is complete");
    ok(sent ? pdf.text.includes("05-11-2026") && pdf.text.includes("20-11-2026") : !pdf.text.replace(/Generated: \S+/, "").includes(today) && !pdf.text.includes("1970"), "dates as they were");
  }

  console.log("Labels");
  for (const size of ["a4", "roll"]) {
    const bytes = await (await erp.labelsPdf([{ part_code: "R-010", name: "RESISTOR 10KΩ ±5% – 45°", is_ccl: true }, { part_code: "PLA-1234A-IN", name: LONG }, { part_code: "P-003", name: "X".repeat(60) }], size, 9)).arrayBuffer(), pdf = await read(bytes); keep(`labels ${size}`, bytes);
    ok(pdf.text.includes("10KΩ ±5% – 45°"), "ohm, plus-minus, dash and degree", pdf.text.slice(0, 200)); ok(pdf.text.replace(/\s/g, "").includes("X".repeat(60)), "a long word keeps every letter");
    const c = crowded(pdf); ok(!c.length, `${pdf.pages.length} page(s), nothing cut off or overlapping`, c.slice(0, 4).join("\n        "));
  }

  console.log("Employee ID cards");
  const person = { id: "1", employee_code: "XX-0001", first_name: "Sample", last_name: "Person", position: "Operator", department: "Production", hire_date: "2026-04-01", emergency_contact_name: "Second Person", emergency_contact_phone: "00000 00000", address: "House 1, Example Lane", city: "Sampletown", state: "Example State", pincode: "000000" };
  const long = { ...person, id: "2", employee_code: "XX-0002", first_name: "Venkatanarasimharajuvaripeta", last_name: "Subrahmanyam Chandrasekharan", position: "Senior Assistant Manager, Incoming Quality and Reliability", emergency_contact_name: "Venkatanarasimharajuvaripeta Subrahmanyam", address: "House No. 1234/56, Second Floor, Gali Number 7, Behind the Government Senior Secondary School, Near the Old Water Tank, Example Colony Extension" };
  globalThis.PLANT = { address_line1: "Plot 1", address_line2: "Example Estate", city: "Sampletown", state: "Example State", postal_code: "000000", phone: "00000 00000" };
  for (const layout of ["card", "a4"]) {
    const pdf0 = await erp.idCardsPdf([person, long], layout), bytes = await pdf0.doc.output("blob").arrayBuffer(), pdf = await read(bytes), tight = pdf.text.replace(/\s/g, ""); keep(`id ${layout}`, bytes);
    ok(tight.includes((long.first_name + long.last_name).replace(/\s/g, "").toUpperCase()) && tight.includes(long.address.replace(/\s/g, "")), "the whole name and address", tight.slice(0, 900)); ok(pdf.text.includes("01-04-2026"), "the date of joining");
    const c = crowded(pdf, 0); ok(!c.length, "nothing cut off or overlapping", c.slice(0, 4).join("\n        "));
  }

  console.log("Band on an IQC checklist");
  const { PDFDocument } = await import("pdf-lib"), blank = await PDFDocument.create(); blank.addPage([595, 842]);
  const { blob, marked } = await erp.markSheet(new Blob([await blank.save()]), "x.pdf", { code: "R-010", name: "RESISTOR 10KΩ ±5% – 45° ₹", marks: { ccl: true, source: "LOCAL" } }), bytes = await blob.arrayBuffer(), pdf = await read(bytes); keep("band", bytes);
  ok(marked && pdf.text.includes("10K ohm ±5% – 45° Rs."), "ohm, plus-minus, dash and degree", pdf.text);
}
console.log(failed ? `\n${failed} wrong` : "\nAll papers are right"); process.exit(failed ? 1 : 0);

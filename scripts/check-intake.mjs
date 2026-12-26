/** Checks that a dropped file is recognised for what it is. Made-up papers only. */
import { build } from "esbuild";
import fs from "node:fs";
const at = (p) => new URL(p, import.meta.url).pathname, load = async (f) => import("data:text/javascript;base64," + Buffer.from((await build({ entryPoints: [at(f)], bundle: true, format: "esm", write: false, alias: { "@": at("../src") } })).outputFiles[0].contents).toString("base64"));
const { recognise } = await load("../src/lib/intake/what.ts"), { pageGrid } = await load("../src/lib/intake/toExcel.ts");
const page = (...lines) => [lines.flatMap((l, i) => { let x = 40; return l.split(" ").map((t) => { const w = { t, x, y: 40 + i * 20, w: t.length * 6, h: 10 }; x += w.w + 5; return w; }); })];
const known = { customers: [{ id: "c1", name: "Orbit Audio Pvt. Ltd." }], vendors: [{ id: "v1", name: "Oasis Cables" }, { id: "v2", name: "Grammy Electronics" }] };
const doc = (...l) => ({ pages: page(...l), scan: false }), print = (...l) => ({ pages: [l.map((t, i) => ({ t, x: 40, y: 40 + i * 20, w: t.length * 6, h: 10 }))], scan: false }), list = (...rows) => ({ pages: [], scan: false, rows });
const cases = [
  ["po.pdf", doc("Purchase Order", "Buyer: Orbit Audio Pvt. Ltd.", "P.O. No. OA/26-27/0201"), "customer-po"],
  ["bill.pdf", doc("Tax Invoice", "Oasis Cables", "Invoice No. INV/77", "Your PO No. GAPO-12_01"), "invoice", (g) => g.vendor === "v1" && g.orders[0] === "GAPO-12_01"],
  ["dc.pdf", doc("Delivery Challan", "Orbit Audio Pvt. Ltd.", "Challan No. DC/551", "Return of defective pieces for repair"), "challan"],
  ["dc2.pdf", doc("Delivery Challan", "Oasis Cables", "Challan No. 9", "Goods once sold are not taken for return"), "invoice"],
  ["sale.pdf", print("Tax Invoice", "Grammy Electronics", "Invoice No. GE/26-27/118", "Buyer (Bill to)", "Orbit Audio Pvt. Ltd.", "Goods once sold will not be taken back for return"), "our-invoice", (g) => g.customer === "c1" && g.read.number === "GE/26-27/118"],
  ["sale2.jpg", print("INVOICE", "Bill to: Orbit Audio Pvt. Ltd.", "Invoice No: 77", "for Grammy Electronics"), "our-invoice"],
  ["tous.pdf", print("Tax Invoice", "Oasis Cables", "Invoice No. INV/78", "Buyer (Bill to)", "Grammy Electronics", "for Oasis Cables"), "invoice", (g) => g.vendor === "v1"],
  ["tous2.pdf", print("Tax Invoice", "A New Vendor", "Invoice No. 5", "Consignee: Orbit Audio Pvt. Ltd.", "Bill to: Grammy Electronics", "Material for Grammy"), "invoice"],
  ["fromcustomer.pdf", print("Tax Invoice", "Orbit Audio Pvt. Ltd.", "Invoice No. 9", "To, Grammy Electronics"), "invoice"],
  ["C-055 IQC.pdf", doc("Checklist"), "iqc", (g) => g.codes[0] === "C-055"], ["x.pdf", doc("INCOMING QUALITY INSPECTION REPORT", "Part C-055"), "iqc"], ["PQC E-121.pdf", doc("Checks"), "pqc"], ["OQC.pdf", doc("Checks"), "oqc"],
  ["Y-205 drawing.pdf", doc("Tolerance 0.1"), "drawing", (g) => g.codes[0] === "Y-205"], ["P-044.jpg", { pages: [[]], scan: true }, "image", (g) => g.codes[0] === "P-044"], ["WI TSA 5004.pdf", doc("Fix the woofer"), "instruction"], ["a.pdf", doc("PROCESS FLOW CHART"), "chart"],
  ["p.xlsx", list(["Part Code", "Category", "Part Name"], ["P-1", "P", "x"]), "parts-list"], ["c.xlsx", list(["Customer Code", "Customer Name"]), "customers-list"], ["s.csv", list(["Part Code", "Part Name", "Physical Count"]), "stock-count"],
  ["w.xlsx", list(["", "1", "SPK", "Y-1", "4 Pin 201", "1 2 3 4", "R B W Y", "300", "7/38", "1.2", "Ribbon", "4 Pin 201", "4 3 2 1", "Y W B R"]), null], ["hello.pdf", doc("Good morning"), "unknown"],
];
let bad = 0; const ok = (c, t) => { console.log(c ? "ok   " : "FAIL ", t); bad += !c; };
for (const [name, content, kind, more] of cases) { const g = recognise(name, content, known); if (kind) ok(g.kind === kind && (!more || more(g)), `${name}: ${g.kind}. ${g.why}`); }
const w = (t, x, y) => ({ t, x, y, w: t.length * 6, h: 10 }), grid = pageGrid([w("Item", 40, 0), w("Qty", 200, 0), w("Rate", 300, 0), w("Red", 40, 20), w("cable", 63, 20), w("1,200", 198, 20), w("4.5", 304, 20), w("Total", 40, 40), w("5,400", 300, 40)]);
ok(JSON.stringify(grid) === JSON.stringify([["Item", "Qty", "Rate"], ["Red cable", "1,200", "4.5"], ["Total", "", "5,400"]]), "a printed table becomes rows and columns");
// our invoice against its dispatch
const { readVehicle, productsOn, differences } = await load("../src/lib/intake/ourInvoice.ts");
ok(readVehicle("Motor Vehicle No. HR26AB1234 Terms") === "HR 26 AB 1234" && readVehicle("dl 1c ab 1234") === "DL 1 CAB 1234" && readVehicle("22 BH 1234 AA") === "22 BH 1234 AA" && readVehicle("GSTIN 06ABCDE1234F1Z5 PO-12-1234") === "" && readVehicle("HR26AB1234 UP14CD5678") === "", "the vehicle on an invoice; two of them, or a GST number, is none");
const ware = [{ id: "a", part_code: "E-158", name: "PCB NETWORK" }, { id: "b", part_code: "O-076", name: "BATTERY PACK" }, { id: "c", part_code: "JA-006-PH", name: "SPEAKER TAX2504" }], sold = (...l) => ({ lines: l.map(([text, quantity]) => ({ code: "", text, quantity, warn: [] })) }), here = (o) => Object.entries(o).map(([id, quantity]) => ({ part_id: id, code: ware.find((p) => p.id === id).part_code, quantity }));
const differ = (inv, d) => differences(productsOn(sold(...inv), ware), here(d), ware).join("; ");
for (const [inv, d, want, what] of [
  [[["PCB Network (E-158)", 415], ["BATTERY PACK", 321], ["Freight charges", 1]], { a: 415, b: 321 }, "", "the same products and pieces, one by name, freight left out"],
  [[["PCB Network E 158", 400], ["E-158", 15]], { a: 415 }, "", "one product on two lines"],
  [[["E-158", 400]], { a: 415 }, "E-158: 400 on the invoice, 415 here", "other pieces"], [[["E-158", 415], ["O-076", 5]], { a: 415 }, "O-076 is on the invoice, but not on this dispatch", "a product too many"],
  [[["E-158", 415]], { a: 415, b: 3 }, "O-076 is not on the invoice", "a product missing"], [[["Speaker TAX2504 black", 10]], { c: 10 }, "", "by type number"],
  [[["Something else", 10]], { a: 10 }, "", "a name that is not known, but the same pieces: nothing is said"], [[["Something else", 12]], { a: 10 }, "12 pieces on the invoice, 10 here", "a name that is not known, and other pieces"], [[["E-158", 10], ["Something else", 4]], { a: 10 }, "Something else is on the invoice, but not on this dispatch", "all is there, and one more"], [[["Something else", null]], { a: 10 }, "", "nothing readable: nothing is said"]]) { const got = differ(inv, d); ok(got === want, `invoice: ${what}${got === want ? "" : `: ${got}`}`); }
// rows copied from Excel, with and without headings
const { readPasted, isTable, cellsOf } = await load("../src/lib/intake/pasted.ts"), short = (t) => readPasted(cellsOf(t)).map((r) => [r.code, r.quantity, r.price, r.due, r.usage].join("|")).join(" ");
const paste = [
  ["C-055\t1,200\nY-205\t30", "C-055|1200||| Y-205|30|||"], ["1\tGrill\tP-044\t500\n2\tKnob\tP-045\t70", "P-044|500||| P-045|70|||"], ["S.No\tPart Code\tDescription\tRate\tQty\n1\tC-055\tWire set\t24.5\t300", "C-055|300|24.5||"],
  ["Usage\tY Code\tQty\nMic wire\tY-185\t2", "Y-185|2|||Mic wire"], ["SA-901\t75\t12/02/2027", "SA-901|75||2027-02-12|"], ["Part code\tQPS\nE-121\t1", "E-121|1|||"],
];
for (const [t, want] of paste) { const got = short(t); ok(got === want, `pasted: ${want}${got === want ? "" : ` but got ${got}`}`); }
const rp = (t) => readPasted(cellsOf(t)).map((r) => [r.code, r.quantity, r.packing].join("|")).join(" ; ");
for (const [t, want, what] of [["Battery Pack (O-076)\t\"16 x 18+\n1 x 33\"\t321\tPcs\nPCB Network (E-158)\t1\t415\tPcs", "O-076|321|16 x 18+ 1 x 33 ; E-158|415|", "a packing list copied from Excel"], ["\t16 x 18+\t\t\nBattery Pack (O-076)\t\t321\tPcs\n\t1 x 33\t\t\nPCB Network (E-158)\t1\t415\tPcs", "O-076|321|16 x 18+ 1 x 33 ; E-158|415|", "the same from a photo, with the packing over two lines"]]) { const got = rp(t); ok(got === want, `${what}${got === want ? "" : `: ${got}`}`); }
// a printed delivery note: the addresses above must not mix up the columns, and a serial number is never a quantity
const { itemsOf } = await load("../src/lib/intake/items.ts"), put = (rows, shake = 0) => rows.flatMap(([y, ...c]) => c.flatMap(([x, t]) => { let at = x - t.length * 2.6; return t.split(" ").map((v, i) => { const q = { t: v, x: at, y: y + (shake ? ((x + i) % 3 - 1) * shake : 0), w: v.length * 5.2, h: 10 }; at += q.w + 3; return q; }); }));
const above = [[20, [300, "Delivery Note"]], [60, [60, "Invoice No"], [170, ": DN-12"], [330, "Date"], [430, ": 01.02.27"]], [80, [120, "GST Jurisdiction : Sampletown Address"], [440, ": 12, Example Road Industrial Area"]], [100, [150, "Lorry No. : XX-00C-0000 State"], [430, ": Sample State"]]];
const head = [[140, [390, "Total"]], [150, [320, "Number &"], [390, "Quantity"], [460, "Unit Of"]], [160, [40, "S. No."], [200, "Description And Specification"], [320, "Description Of"], [390, "Of Goods"], [460, "Quantity"], [530, "Rate Per Unit"], [620, "Total Value"]], [170, [200, "Of Goods"], [320, "Packages"], [390, "(Net)"]]];
const goods = (price) => [[200, [320, "12 X 24+"]], [206, [40, "1"], [200, "Board Amplifier (E-901)"], [390, "348"], [460, "Pcs"], [530, price ? "10.50" : "-"], [620, price ? "3,654.00" : "-"]], [212, [320, "30 X 2"]], [240, [40, "2"], [200, "Board Network (E-902)"], [320, "1"], [390, "415"], [460, "Pcs"], [530, price ? "2.00" : "-"], [620, price ? "830.00" : "-"]], [274, [40, "3"], [200, "Thinner"], [390, "2"], [460, "Pcs"], [530, price ? "90.00" : "-"], [620, price ? "180.00" : "-"]]];
const foot = [[330, [120, "Receiver Stamp & Signature"], [320, "Total"], [390, "765"], [620, "-"]]], good = '[["E-901","348","12 X 24+ 30 X 2"],["E-902","415",""],["","2",""]]', cut = (i) => JSON.stringify(i?.rows.slice(1).map(([a, , c, , e]) => [a, c, e]));
for (const [what, rows, shake, want] of [["a delivery note", [...above, ...head, ...goods(false), ...foot], 0, good], ["with prices", [...above, ...head, ...goods(true), ...foot], 0, good], ["read from a photo", [...above, ...head, ...goods(false), ...foot], 1.5, good], ["without headings", [...above, ...goods(false), ...foot], 0, good], ["without the total", [...above, ...head, ...goods(true)], 0, good]]) { const i = itemsOf(put(rows, shake)); ok(cut(i) === want, `${what}: codes, quantities and packing${cut(i) === want ? "" : ` but got ${JSON.stringify(i)}`}`); }
{ const wrong = itemsOf(put([...above, ...head, ...goods(false), [330, [320, "Total"], [390, "999"]]])); ok(wrong?.agrees === false && itemsOf(put([...head, ...goods(false), ...foot]))?.agrees === true, "it notices when the lines do not add up to the printed total");
  const none = itemsOf(put([[200, [40, "1"], [200, "Board (E-901)"]], [230, [40, "2"], [200, "Board (E-902)"]], [260, [40, "3"], [200, "Board (E-903)"]]])); ok((none?.rows.slice(1) ?? []).every((r) => r[2] === ""), "without a quantity on the paper it stays empty, not the serial number"); }
ok(!isTable("Please send it today") && !isTable("one line\nanother line") && isTable("a\tb"), "a sentence is not a table");
const { waNumber } = await load("../src/lib/whatsapp.ts"); ok(waNumber("98765 43210") === "919876543210" && waNumber("+86 138 0013 8000") === "8613800138000" && waNumber("0124-4567890") === "" && waNumber("098765-43210") === "919876543210", "numbers for WhatsApp; a landline is not one");
// the whole of a delivery note: no line is lost, and its number, date and vehicle
{ const { listOfPages, listOfRows, isInvoice } = await load("../src/lib/intake/packingList.ts"), { readPo } = await load("../src/lib/po/readPo.ts"), page1 = put([...above, ...head, ...goods(false), ...foot]), l = listOfPages([page1]);
  ok(l.rows.map((r) => `${r.code} ${r.quantity} ${r.packing}`).join("; ") === "E-901 348 12 X 24+ 30 X 2; E-902 415 " && l.loose.length === 1 && l.loose[0].quantity === 2 && l.total === 765 && l.agrees, `every line of it: ${l.rows.map((r) => `${r.code} ${r.quantity}`).join(", ")}, without a code: ${l.loose.map((x) => `${x.text} ${x.quantity}`).join(", ")}, total ${l.total}`);
  const r = readPo([page1], false, "note"); ok(r.number === "DN-12" && r.date === "2027-02-01", `number and date of a delivery note: ${r.number} ${r.date}`); ok(!isInvoice(r.words) && isInvoice("Tax Invoice Delivery Note") && isInvoice("Invoice No 5"), "a delivery note with an invoice number is no invoice");
  const x = listOfRows([["Part Code", "Name", "Qty"], ["E-158", "Board", "10"], ["", "Thinner", "2"], ["E-159", "Board", ""], ["", "Total", "12"]]); ok(x.rows.length === 1 && x.loose.map((y) => y.text).join() === "Thinner,E-159 Board" && x.total === 12 && x.agrees, "the same from Excel"); }
process.exit(bad ? 1 : 0);

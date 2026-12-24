/** The rules of the search boxes (src/lib/find.ts), on made-up names.  node scripts/check-search.mjs */
import { build } from "esbuild";
const { outputFiles } = await build({ entryPoints: ["src/lib/find.ts"], bundle: true, write: false, format: "esm" });
const { find, fits } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString("base64")}`);
const list = ["JA-006 SWISS SPEAKER", "JA-006-PH PARTY SPEAKER 40W", "JS-006 SOUNDBAR 80W", "JA-016 TOWER 60W", "JA-060 TOWER 100W", "SB-012B-PH BAR", "B-181 BOX J6 BATTALION", "E-254 Receiver board", "P-435 RECEIVER COVER",
  "Receive Complaints", "D-036 TAPE Phillips", "V-010 PHILIPS LIGHTING", "E-019 PCB AMPLIFIER", "B-068 BATTERY PACK", "P-334 FRONT GRILL", "TAX 3004/94 CROMA", "GA/PL-2612-01 TAX5004", "V-200 KIRAN 100%", "Skills Matrix", "Scheduled"];
let bad = 0; const see = (q) => find(list, q, (x) => x);
const check = (q, want, not = [], close) => { const r = see(q), ok = want.every((w) => r.rows.some((x) => x.startsWith(w))) && !not.some((w) => r.rows.some((x) => x.startsWith(w))) && (close === undefined || r.close === close);
  console.log(`${ok ? "ok   " : "FAIL "}${q}${ok ? "" : ` > ${JSON.stringify(r)}`}`); if (!ok) bad++; };
check("J6", ["JA-006 ", "JA-006-PH", "JS-006", "B-181"], ["JA-016", "JA-060"], false); check("j06", ["JA-006 "]); check("JA6", ["JA-006 "], ["JS-006"]); check("ja006ph", ["JA-006-PH"], ["JS-006"]); check("aj6", ["JA-006 "], ["JA-016"], true);
check("sb12", ["SB-012B"]); check("sb12b", ["SB-012B"]); check("b181", ["B-181"]); check("tax3004", ["TAX 3004"], [], false); check("txa3004", ["TAX 3004"], [], true); check("2612", ["GA/PL"]);
check("recieve", ["E-254", "P-435", "Receive"], ["D-036"], true); check("receive", ["E-254", "Receive"], [], false); check("reciever cover", ["P-435"], ["E-254"], true); check("filips", ["D-036", "V-010"], [], true); check("phillps", ["D-036"], [], true);
check("speeker", ["JA-006 "], [], true); check("kroma", ["TAX 3004"], [], true); check("aplifier", ["E-019"], [], true); check("battrey", ["B-068"], [], true); check("frnt gril", ["P-334"], [], true); check("phlips", ["V-010"], [], true); check("sounbar", ["JS-006"], [], true);
check("100%", ["V-200"], ["JA-060"]); check("a.b*(", [], ["JA-006"]);
for (const q of ["zzzz", "zzqqxx", "qwxk", "1234", "J7", "box 999"]) { const r = see(q); if (r.rows.length) { bad++; console.log(`FAIL ${q} > ${JSON.stringify(r)}`); } else console.log(`ok   ${q} finds nothing`); }
if (!(see("").rows.length === list.length && fits("JA-006", "J6") === 0.9 && fits("SPEAKER", "speeker") > 0 && fits("SPEAKER", "speeker") < 0.6 && fits("TOWER", "speeker") === 0)) { bad++; console.log("FAIL pick lists"); }
const many = Array.from({ length: 2500 }, (_, i) => `P-${String(i).padStart(3, "0")} ${list[i % list.length]} ${(i * 7919).toString(36).replace(/\d/g, "x")}`), t0 = performance.now(); find(many, "recieve covr", (x) => x);
const ms = performance.now() - t0; console.log(`${ms < 150 ? "ok   " : "FAIL "}2,500 rows in ${ms.toFixed(0)} ms`); if (ms >= 150) bad++;
console.log(bad ? `FAILED: ${bad}` : "All good"); process.exit(bad ? 1 : 0);

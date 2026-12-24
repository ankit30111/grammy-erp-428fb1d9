import { ACTIONS, type Place, PLACES } from "@/components/Search/places";
import { stem } from "./compose";

/** "How do I add a projection", "where do I approve a PO": the page where that is done, not a figure. */
const ASKS = /\b(?:how (?:do|can|to|should|would)|where (?:do|can|should|to|is the (?:page|screen|option|button))|which (?:page|screen|tab)|kaise|kahan se|kaha se|(?:open|go to|take me to)(?: the)?)\b/i;
const FIGURE = /\bhow (?:do|can) (?:i|we) (?:see|know|find|check)\b/i;
const EMPTY = new Set("how do does can to should would i we you the a an my our in on of for is it this that where which page screen tab option button kaise kahan kaha se karu karein kare karna hai hain ka ki ke ko me mein open go take please erp app there someone something one from with and or be make done get want need new add create enter start put log give submit fill change edit see find check know".split(" "));
const SAY: Record<string, string> = { po: "purchase order", pos: "purchase order", approve: "approvals approve", approval: "approvals approve", receive: "receive grn", grn: "grn", upload: "customer po files", forecast: "projections", software: "software", firmware: "software", staff: "employees", employee: "employees", payslip: "payroll", salary: "payroll", inspect: "iqc", inspection: "iqc", container: "containers", short: "shortages", shortage: "shortages", complaint: "complaints", task: "task", sticker: "serial numbers", barcode: "serial numbers", dispatch: "dispatch", count: "stock entry" };
/** Answers a question about the app itself, best first; null when it is not one. */
export function pagesFor(q: string, may: (p: Place) => boolean): Place[] | null {
  if (!ASKS.test(q) || FIGURE.test(q)) return null;
  const words = q.toLowerCase().replace(/[^a-z0-9& ]+/g, " ").split(/\s+/).filter((w) => w && !EMPTY.has(w)).map((w) => [stem(w), ...(SAY[w] ?? SAY[stem(w)] ?? "").split(" ").filter(Boolean).map(stem)]);
  if (!words.length) return null;
  const hit = (text: string, w: string) => text.toLowerCase().split(/[^a-z0-9&]+/).some((x) => x && (stem(x) === w || (w.length > 3 && x.startsWith(w))));
  // "make a purchase order" is the page where one is made, not the list of them
  if (/\b(?:make|create|new|raise|give|place)\b.*\b(?:pos?|purchase orders?)\b/i.test(q)) words.splice(0, words.length, ["create"], ["po"]);
  const scored = [...ACTIONS.map((p) => ({ p, plus: /\b(?:add|new|create|log|receive|make|enter|upload|start|give|assign)\b/i.test(q) ? 1.5 : 0 })), ...PLACES.map((p) => ({ p, plus: 0 }))].filter(({ p }) => may(p))
    .map(({ p, plus }) => { let s = 0, met = 0; for (const alt of words) { const i = alt.findIndex((w) => hit(p.label, w)), j = alt.findIndex((w) => hit(`${p.under ?? ""} ${p.words ?? ""}`, w)); if (i >= 0) { s += i ? 2 : 3; met++; } else if (j >= 0) { s += 1; met++; } } return { p, s: met ? s + plus - p.label.split(" ").length * 0.05 : 0, met }; })
    .filter((x) => x.s >= 2).sort((a, b) => b.met - a.met || b.s - a.s);
  const seen = new Set<string>(); return scored.filter((x) => x.met >= Math.ceil(words.length / 2) && !seen.has(x.p.to) && seen.add(x.p.to)).slice(0, 3).map((x) => x.p);
}

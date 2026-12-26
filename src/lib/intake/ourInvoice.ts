import { itemKey, type KnownCustomer, type KnownPart, matchCustomer, matchPart, matchProducts, type PoLine, type ReadPo } from "@/lib/po/readPo";

/** Our own invoice to a customer: whose it is, the vehicle on it, and whether it says the same as the dispatch. Rules only. */

const US = /\bGRAMMY\b/i, TO = /\b(?:bill(?:ed)?\s*to|invoice\s*to|buyer)\b/i;
/**
 * The customer, when the invoice is certainly ours: billed to that customer, and signed by us or with our name above the buyer.
 * A vendor's invoice is billed to us, so it never fits. Anything less clear gives nothing.
 */
export function ourInvoice(read: ReadPo, customers: KnownCustomer[]): string | undefined {
  if (!/\binvoice\b|bill\s*of\s*supply/i.test(read.words) || !read.billed.length || read.billed.some((b) => US.test(b))) return undefined;
  const others = customers.filter((c) => !US.test(c.name)), id = matchCustomer({ ...read, buyers: read.billed }, others, new Map()); if (!id) return undefined;
  const lines = read.words.split("\n"), above = lines.findIndex((l) => US.test(l)), to = lines.findIndex((l) => TO.test(l));
  return /\bfor\s*:?\s*(?:m\/s\.?\s*)?GRAMMY\b/i.test(read.words) || (above >= 0 && to >= 0 && above < to) ? id : undefined;
}

const STATES = "AN|AP|AR|AS|BR|CG|CH|DD|DL|DN|GA|GJ|HP|HR|JH|JK|KA|KL|LA|LD|MH|ML|MN|MP|MZ|NL|OD|OR|PB|PY|RJ|SK|TG|TN|TR|TS|UK|UP|WB";
const PLATE = new RegExp(`(?<![A-Z0-9/-])(${STATES})[ -]?(\\d{1,2})[ -]?([A-Z](?:[ -]?[A-Z]){0,2})[ -]?(\\d{4})(?![A-Z0-9])`, "g"), BHARAT = /(?<![A-Z0-9/-])(\d{2})[ -]?BH[ -]?(\d{4})[ -]?([A-Z]{1,2})(?![A-Z0-9])/g;
/** The number of the vehicle, "HR 26 AB 1234". Two different ones on the paper: neither is taken. */
export function readVehicle(words: string): string {
  const s = words.toUpperCase(), all = new Set([...[...s.matchAll(PLATE)].map((m) => `${m[1]} ${m[2]} ${m[3].replace(/[ -]/g, "")} ${m[4]}`), ...[...s.matchAll(BHARAT)].map((m) => `${m[1]} BH ${m[2]} ${m[3]}`)]);
  return all.size === 1 ? [...all][0] : "";
}

const CHARGE = /freight|transport|cartage|forwarding|insurance|(?:packing|loading|handling|courier|delivery)\s*(?:charge|cost)|round(?:ed|ing)?\s*off|discount|^\W*(?:output\s*)?[cis]?gst\b|\btcs\b/i;
export interface InvoiceItem { part_id: string; code: string; quantity: number }
/** What the invoice says, by our products. open = lines that could not be told for certain. learned = how this customer writes a product, here = what is on the dispatch. */
export function productsOn(read: ReadPo, products: KnownPart[], learned: Map<string, string> = new Map(), here?: Set<string>) {
  const found = new Map<string, number | null>(), open: PoLine[] = [], byLength = products.slice().sort((a, b) => b.part_code.length - a.part_code.length);
  // the products of the dispatch come first: another one with the same type number does not make it unclear
  const near = products.filter((p) => here?.has(p.id)), typed = (l: PoLine) => (near.length ? matchPart(l, learned, [], near) : null) ?? matchPart(l, learned, [], products);
  const inText = (code: string, text: string) => new RegExp(`(?<![A-Z0-9])${code.toUpperCase().split(/[^A-Z0-9]+/).join("[\\s-]*")}(?![A-Z0-9])`).test(text);
  for (const l of read.lines) {
    if (CHARGE.test(itemKey(l))) continue;
    const text = itemKey(l).toUpperCase(), named = byLength.find((p) => inText(p.part_code, text))?.id ?? typed(l)?.part_id, like = named ? undefined : matchProducts({ ...read, lines: [l] }, products)[0], id = named ?? (like?.sure ? like.part_id : "");
    if (!id) { open.push(l); continue; }
    const before = found.get(id); found.set(id, l.quantity === null || before === null ? null : (before ?? 0) + l.quantity);
  }
  return { found, open };
}
const n = (x: number) => x.toLocaleString("en-IN");
/** Where the invoice clearly says something else than the dispatch. Empty: the same, or it could not be told. */
export function differences(on: ReturnType<typeof productsOn>, items: InvoiceItem[], products: KnownPart[]): string[] {
  const here = new Map<string, number>(), said: string[] = [], code = (id: string) => items.find((i) => i.part_id === id)?.code ?? products.find((p) => p.id === id)?.part_code ?? ""; for (const i of items) here.set(i.part_id, (here.get(i.part_id) ?? 0) + i.quantity);
  if (!here.size) return said;
  for (const [id, q] of on.found) { const h = here.get(id); if (h === undefined) said.push(`${code(id)} is on the invoice, but not on this dispatch`); else if (q !== null && q !== h) said.push(`${code(id)}: ${n(q)} on the invoice, ${n(h)} here`); }
  const left = [...here].filter(([id]) => !on.found.has(id));
  if (!on.open.length) { if (on.found.size) for (const [id] of left) said.push(`${code(id)} is not on the invoice`); }
  else if (on.found.size && !left.length) { for (const l of on.open) if (l.quantity) said.push(`${(l.text || l.code).trim().slice(0, 60)} is on the invoice, but not on this dispatch`); }
  else if (!said.length && left.length && on.open.every((l) => l.quantity !== null)) { const a = on.open.reduce((s, l) => s + l.quantity!, 0), b = left.reduce((s, [, q]) => s + q, 0); if (a !== b) said.push(on.found.size ? `${n(a)} more pieces on the invoice, ${n(b)} here` : `${n(a)} pieces on the invoice, ${n(b)} here`); }
  return said;
}

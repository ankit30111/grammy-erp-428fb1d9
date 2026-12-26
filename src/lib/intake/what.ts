import { matchCustomer, readPo, type KnownCustomer, type ReadPo, type Word } from "@/lib/po/readPo";
import { pageGrid } from "@/lib/intake/grid";
import { itemsOf } from "@/lib/intake/items";
import { readPasted } from "@/lib/intake/pasted";
import { ourInvoice } from "@/lib/intake/ourInvoice";
import { readWireSheet, sheetGrid } from "@/lib/wireSheet";

/**
 * What is this file, and what can be done with it? Rules only, no AI and no service: the words of the file first, its name second.
 * Every answer comes with its reason, and a person can always say that it is something else.
 */
export type Kind = "customer-po" | "our-po" | "invoice" | "our-invoice" | "challan" | "wire-sheet" | "drawing" | "iqc" | "pqc" | "oqc" | "cir" | "image" | "instruction" | "chart" | "parts-list" | "customers-list" | "stock-count" | "part-rows" | "dispatch-rows" | "unknown";
export interface Guess { kind: Kind; sure: boolean; why: string; read?: ReadPo; wires?: number; /** Part codes in the file name, or else in the file. */ codes: string[]; /** Numbers that look like our purchase orders. */ orders: string[]; customer?: string; vendor?: string }
export interface Known { customers: KnownCustomer[]; vendors: { id: string; name: string; gst_number?: string | null }[] }
export interface Content { pages: Word[][]; scan: boolean; rows?: string[][] }

const CODE = /(?<![A-Z0-9])([A-Z]{1,2}-\d{2,4}[A-Z]?(?:-[A-Z]{2})?)(?![A-Z0-9])/g, ORDER = /\b(?:[A-Z]{2,4}\/PO-\d{4}-\d+|[A-Z]{2,4}PO-\d{1,2}_\d+)\b/g;
const all = (s: string, r: RegExp) => [...new Set([...s.toUpperCase().matchAll(r)].map((m) => m[1] ?? m[0]))];
const squash = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]+/g, " ").replace(/\b(PRIVATE|PVT|LIMITED|LTD|LLP|INDIA|CO|COMPANY|M S)\b/g, " ").replace(/\s+/g, " ").trim();
/** The vendor or customer whose GST number or name is on the paper. */
export const vendorOn = (text: string, vendors: Known["vendors"]) => { const flat = text.toUpperCase().replace(/\s/g, ""), byGst = vendors.filter((v) => v.gst_number && v.gst_number.length === 15 && flat.includes(v.gst_number.toUpperCase())); if (byGst.length === 1) return byGst[0]; const doc = ` ${squash(text)} `, named = vendors.filter((v) => squash(v.name).length > 4 && !/^GRAMMY/i.test(v.name) && doc.includes(` ${squash(v.name)} `)); return named.length === 1 ? named[0] : undefined; };

export function recognise(name: string, content: Content, known: Known): Guess {
  const said = name.replace(/\.[a-z0-9]+$/i, "").replace(/[_]+/g, " "), text = content.rows ? content.rows.map((r) => r.join(" ")).join("\n") : content.pages.map((p) => p.map((w) => w.t).join(" ")).join("\n"), both = `${said}\n${text}`;
  const inName = all(said.replace(/\s+/g, " "), CODE), codes = inName.length ? inName : all(text, CODE).slice(0, 5), orders = all(both, ORDER), out = (kind: Kind, sure: boolean, why: string, more: Partial<Guess> = {}): Guess => ({ kind, sure, why, codes, orders, ...more });
  const has = (r: RegExp) => r.test(text), named = (r: RegExp) => r.test(said);

  // lists from Excel: by their headings
  const head = (content.rows ?? []).slice(0, 12).map((r) => r.map((c) => c.trim().toLowerCase()));
  if (head.some((r) => r.includes("part code") && (r.includes("physical count") || r.includes("count")))) return out("stock-count", true, "It has the columns Part Code and Physical Count");
  if (head.some((r) => r.includes("part code") && r.includes("part name") && r.includes("category"))) return out("parts-list", true, "It has the columns of the parts list");
  if (head.some((r) => r.includes("customer code") && r.includes("customer name"))) return out("customers-list", true, "It has the columns of the customer list");

  const wires = content.rows ? readWireSheet(content.rows).wires.length : content.pages.reduce((n, p) => n + readWireSheet(sheetGrid(p)).wires.length, 0);
  if (wires) return out("wire-sheet", true, `It has ${wires} wires with connectors, sequence and colours`, { wires });

  // a packing list of ours: codes with boxes x pieces
  const listed = /tax\s*invoice/i.test(text) ? [] : readPasted(content.rows ?? content.pages.flatMap((p) => itemsOf(p)?.rows ?? pageGrid(p))).filter((r) => r.code && r.quantity !== null), packed = listed.some((r) => r.packing) ? listed : [];
  if (packed.length) return { ...out("dispatch-rows", true, `It has ${packed.length} product${packed.length === 1 ? "" : "s"} with boxes and pieces`), codes: packed.slice(0, 5).map((r) => r.code) };
  if (content.rows) { const rows = readPasted(content.rows).filter((r) => r.code && r.quantity !== null); if (rows.length) return out("part-rows", true, `It has ${rows.length} part code${rows.length === 1 ? "" : "s"} with quantities`); }

  // checklists and drawings come before orders: they can mention a PO
  const check = /check\s*(?:list|sheet)|inspection|\breport\b/i;
  for (const [kind, r] of [["iqc", /\biqc\b|incoming\s+(?:quality|inspection)/i], ["pqc", /\bpqc\b|in[- ]?process\s+(?:quality|inspection)/i], ["oqc", /\boqc\b|outgoing\s+(?:quality|inspection)|pre[- ]?dispatch/i], ["cir", /\bcir\b(?:\s+sheet)?|component\s+inspection\s+report/i]] as [Kind, RegExp][])
    if (named(r) || (has(r) && has(check) && !has(/tax\s*invoice/i))) return out(kind, named(r), named(r) ? `"${said.match(r)![0]}" is in the file name` : `It says "${text.match(r)![0]}"`);
  if (named(/work(?:ing)?\s*instruction|\bwi\b|\bsop\b/i) || has(/work(?:ing)?\s+instruction/i)) return out("instruction", true, "It says work instruction");
  if (named(/work\s*flow|process\s*flow|flow\s*chart/i) || has(/work\s*flow\s*chart|process\s*flow\s*(?:chart|diagram)/i)) return out("chart", true, "It says workflow chart");

  const invoiced = has(/tax\s*invoice|\binvoice\s*(?:no|number|#|date)|delivery\s*challan|\bchallan\s*(?:no|number|date)|e-?way\s*bill|bill\s*of\s*supply/i), ordered = has(/purchase\s*order|\bp\.?\s?o\.?\s*(?:no|number|#|date)/i);
  if (invoiced || ordered) {
    const title = text.slice(0, 400), isOrder = ordered && (!invoiced || /purchase\s*order/i.test(title) && !/tax\s*invoice|challan/i.test(title));
    if (isOrder) { const read = readPo(content.pages, content.scan), customer = matchCustomer(read, known.customers, new Map()) || undefined; return out("customer-po", !!customer || !!read.number, `It says purchase order${read.number ? `, number ${read.number}` : ""}`, { read, customer }); }
    const read = readPo(content.pages, content.scan, "invoice"), sold = ourInvoice(read, known.customers); if (sold) return out("our-invoice", true, `Grammy's own invoice to a customer${read.number ? `, number ${read.number}` : ""}`, { read, customer: sold });
    const vendor = vendorOn(text, known.vendors)?.id, customer = vendor ? undefined : vendorOn(text, known.customers)?.id || matchCustomer(read, known.customers, new Map()) || undefined, back = /return|repair|warranty|defective|faulty|service\s*cent/i.test(text), word = /challan/i.test(title) && !/tax\s*invoice/i.test(title) ? "delivery challan" : "invoice";
    if (!vendor && back && (customer || word === "delivery challan")) return out("challan", !!customer, `A ${word}${customer ? " of a customer" : ""} about ${text.match(/return|repair|warranty|defective|faulty|service\s*cent\w*/i)![0].toLowerCase()}`, { read, customer });
    return out("invoice", !!vendor || !!read.number, `It says ${word}${read.number ? `, number ${read.number}` : ""}`, { read, vendor, customer });
  }
  if (named(/drawing|\bdrg\b|\bspec(?:s|ification)?\b|data\s*sheet|approval\s*sheet/i) || has(/specification\s*sheet|\bdrawing\s*(?:no|number|title)|data\s*sheet|approval\s*sheet|\btolerance\b/i)) return out("drawing", inName.length > 0, "It looks like a drawing or specification sheet");
  const picture = /\.(jpe?g|png)$/i.test(name);
  if (picture && text.replace(/\W/g, "").length < 60) return out("image", inName.length > 0, inName.length ? "A picture with a part code in its name" : "A picture without text");
  if (inName.length) return out(picture ? "image" : "drawing", false, `${inName[0]} is in the file name`);
  return out("unknown", false, text.trim() ? "Nothing in it says what it is for" : "No text could be read in it");
}

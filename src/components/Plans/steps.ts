import { dmy, noPartsList, num, partsBy, partsListLink, Plan, PlanProgress, plural, today, whenOf } from "@/hooks/usePlans";

/** The steps of a plan, in the order they are done, each with the page where it is done. */
export interface Step { key: string; title: string; where: string; to?: string; text: string; state: "done" | "now" | "later"; short: string }

export function planSteps(p: Plan, g?: PlanProgress): Step[] {
  if (!g) return [];
  const q = `plan=${p.id}`, steps: Step[] = [], bare = noPartsList(p), orders = g.po_lines_open + g.pos_to_approve, late = g.po_lines_late > 0;
  if (bare) steps.push({ key: "bom", title: "Add the parts list", where: "Parts, bill of materials", to: partsListLink(p.part_id), state: "now", text: `${p.parts?.part_code} has no parts list yet. Its shortages are worked out as soon as it has one`, short: "Add the parts list" });
  if (p.with_container) {
    const due = p.needed_on <= today();
    steps.push({ key: "container", title: "Container at the factory", where: p.import_container_id ? "GRN, From a packing list" : "On this page", to: p.import_container_id && !p.received_on ? "/grn?mode=container" : undefined, state: p.received_on ? "done" : due ? "now" : "later",
      text: p.received_on ? `Received on ${dmy(p.received_on)}` : `Expected ${p.day_known === false ? "in" : "on"} ${whenOf(p)}`, short: "Receive the container" });
  }
  if (g.not_counted) steps.push({ key: "count", title: "Confirm the old stock", where: "Store, Stock Reconciliation", to: `/store?tab=stock-reconciliation&show=old&${q}`, state: "now",
    text: `${plural(g.not_counted, "part")} not counted yet${g.count_first ? `, ${num(g.count_first)} of them look short until they are counted` : ""}`, short: `Count ${plural(g.count_first || g.not_counted, "part")}` });
  steps.push({ key: "order", title: "Order the parts", where: "Purchase, Material Shortages", to: `/purchase?tab=material-shortages&for=plans&${q}`, state: g.to_order ? "now" : g.count_first || bare ? "later" : "done",
    text: bare ? "Needs the parts list first" : g.to_order ? `${plural(g.to_order, "part")} to order${g.no_source + g.no_vendor ? `, ${num(g.no_source + g.no_vendor)} with no vendor yet` : ""}` : g.count_first ? "Nothing more to order until the old stock is counted" : "Every part is in stock or on a PO", short: `Order ${plural(g.to_order, "part")}` });
  if (g.pos_to_approve) steps.push({ key: "approve", title: "Approve the POs", where: "Approvals, Purchase Orders", to: "/approvals?tab=purchase-orders", state: "now", text: `${plural(g.pos_to_approve, "PO")} waiting for approval`, short: `Approve ${plural(g.pos_to_approve, "PO")}` });
  steps.push({ key: "vendors", title: "Get the parts from vendors", where: "Purchase, Purchase Orders", to: `/purchase?tab=purchase-orders&${q}`, state: g.po_lines_open ? "now" : g.ordered || orders || g.to_order || bare ? "later" : "done",
    text: g.po_lines_open ? `${plural(g.po_lines_open, "PO line")} pending${late ? `, ${num(g.po_lines_late)} late` : `, due by ${dmy(partsBy(p))}`}` : g.ordered ? "Covered by POs that are not linked to this plan" : orders ? "Starts when the POs are approved" : bare ? "Needs the parts list first" : "Nothing is pending", short: `Chase ${plural(g.po_lines_open, "PO line")}` });
  steps.push({ key: "iqc", title: "Check what arrived", where: "Quality Control, IQC", to: "/quality/iqc", state: g.iqc_lines ? "now" : "later", text: g.iqc_lines ? `${plural(g.iqc_lines, "line")} waiting for IQC` : "Nothing is waiting for IQC", short: `IQC for ${plural(g.iqc_lines, "line")}` });
  steps.push({ key: "store", title: "Count it into the store", where: "Store, GRN Receiving", to: "/store?tab=grn-receiving", state: g.count_lines ? "now" : "later", text: g.count_lines ? `${plural(g.count_lines, "line")} accepted, waiting for the store's count` : "Nothing is waiting for the count", short: `Count ${plural(g.count_lines, "line")}` });
  const left = g.to_build ?? Math.max(0, Number(p.quantity) - Number(g.vouchered)), gone = [g.sent && `${num(g.sent)} dispatched`, g.from_ready && `${num(g.from_ready)} ready in stock`].filter(Boolean).join(", "), ready = g.parts > 0 && g.ready === g.parts;
  steps.push({ key: "schedule", title: "Schedule production", where: "Planning, Schedule Production", to: `/planning?tab=schedule&${q}`, state: !left ? "done" : ready || Number(g.vouchered) > 0 ? "now" : "later",
    text: `${gone ? `${gone}. ` : ""}${left ? `${num(left)} still to build` : "Nothing left to build"}, ${num(g.vouchered)} of ${num(p.quantity)} on a voucher${g.to_make ? `. ${plural(g.to_make, "pack")} to make first` : ""}`, short: `Schedule ${num(left)}` });
  steps.push({ key: "build", title: "Build", where: "Production", to: "/production", state: Number(g.passed) >= Number(p.quantity) || (!left && Number(g.passed) >= Number(g.vouchered)) ? "done" : Number(g.vouchered) > 0 ? "now" : "later", text: `${num(g.built)} of ${num(p.quantity)} built, ${num(g.passed)} passed OQC`, short: "Build" });
  steps.push({ key: "dispatch", title: "Dispatch", where: "Sales, Dispatch", to: "/sales?tab=dispatch&new=1", state: g.sent >= Number(p.quantity) ? "done" : Number(g.fg_ready) + g.from_ready > 0 ? "now" : "later", text: `${num(g.sent)} of ${num(p.quantity)} dispatched${Number(g.fg_ready) + g.from_ready > 0 ? `, ${num(Number(g.fg_ready) + g.from_ready)} ready` : ""}`, short: "Dispatch" });
  return steps;
}
/** The one thing to do next. */
export const nextStep = (s: Step[]) => s.find((x) => x.state === "now" && x.key === "order") ?? s.find((x) => x.state === "now");

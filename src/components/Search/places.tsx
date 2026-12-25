import type { ReactElement } from "react";
import { Boxes, Building2, ClipboardList, Container, File, FileCheck2, FileText, Layers, ListTodo, MessageSquare, PackageCheck, User, UserPlus } from "lucide-react";
import { managementItems, navigationItems } from "@/components/Navigation/navigationConfig";

/** A page, or one tab of a page, that the search box can open. */
export interface Place { to: string; label: string; under?: string; icon?: ReactElement; module?: string; adminOnly?: boolean; words?: string }

const pages: Place[] = [...navigationItems, ...managementItems].map((i) => ({ to: i.to, label: i.label, icon: i.icon, module: i.module, adminOnly: i.adminOnly }));

/** Tabs by page: [tab in the address, name, other words people use for it]. */
const TABS: Record<string, [string, string, string?][]> = {
  "/approvals": [["purchase-orders", "Purchase Orders to approve", "po approval"], ["masters", "Parts, BOMs & Vendors to approve"], ["capa-approvals", "CAPAs to approve", "approval"], ["capa-tracking", "CAPA Tracking"]],
  "/purchase": [["material-shortages", "Material Shortages", "parts to order needed"], ["create-po", "Create PO", "new purchase order manual by hand"], ["purchase-orders", "Purchase Orders", "po register list pdf"]],
  "/container-tracking": [["pos", "Import POs"], ["containers", "Containers", "ship eta sea"]],
  "/store": [["production-vouchers", "Production Vouchers", "kit issue"], ["grn-receiving", "GRN Receiving"], ["production-feedback", "Production Feedback"], ["material-requests", "Material Requests"], ["returns", "Returns"], ["inventory", "Inventory", "stock how many"], ["stock-reconciliation", "Stock Reconciliation", "physical count confirm old opening stock"], ["logbook", "LogBook", "stock ledger movements"]],
  "/grn": [["create", "Create GRN", "receive material inward"], ["tracking", "GRN Tracking", "received material"]],
  "/production": [["production-lines", "Production Lines"], ["scheduled", "Scheduled Productions"], ["kit-receipt", "Kit Receipt"], ["completed", "Completed Production"], ["material-requests", "Material Requests from Production"], ["oqc-rejections", "OQC Rejections"]],
  "/quality/iqc": [["pending", "Pending IQC", "incoming inspection"], ["completed", "Completed IQC"], ["line-rejection", "Line Rejection"], ["part-analysis", "Complaint Parts"]],
  "/quality/pqc": [["active", "PQC", "in process inspection line"]],
  "/quality/oqc": [["pending", "Pending OQC", "outgoing inspection"], ["completed", "Completed OQC"]],
  "/quality/capa": [["vendor", "Vendor CAPAs"], ["raised", "Raised Inspection"], ["production", "Production CAPAs"]],
  "/customer-complaints": [["receive", "Receive Complaints"], ["complaints", "Complaints", "repair rework open"], ["receipts", "Complaint Receipts", "ge ga gate"]],
  "/sales": [["spare-dispatch", "Spare Dispatch"], ["regular-dispatch", "Regular Dispatch"]],
  "/management/hr": [["employees", "Employees", "staff people id card"], ["skills", "Skills Matrix"], ["training", "Training"], ["payroll", "Payroll", "salary"], ["performance", "Performance"]],
  "/rnd": [["issues", "R&D Open Issues"], ["ecns", "ECNs", "engineering change"], ["wires", "Wire Maker", "wires wire sets connector harness Y codes C codes"]],
};

/** Pages without a menu entry of their own. */
const MORE: Place[] = [
  { to: "/planning?tab=schedule", label: "Schedule Production", under: "PPC", module: "commerce", words: "voucher line date" },
  { to: "/planning?tab=scheduled", label: "Productions Scheduled", under: "PPC", module: "commerce", words: "voucher calendar" },
  { to: "/dashboard/ppc/serial-numbers", label: "Serial Numbers", under: "PPC", module: "commerce", words: "barcode label" },
  { to: "/purchase-discrepancies", label: "Purchase Discrepancies", under: "Purchase", module: "commerce", words: "short excess" },
  { to: "/rnd/ics?tab=tools", label: "Software tools", under: "R&D", words: "download exe chipset MV Assistant Downloader firmware load flash" },
  { to: "/rnd/ics", label: "IC Library", under: "R&D", module: "rnd", words: "chip amplifier bluetooth" },
];

/** Other words for a page of the menu. */
const ALSO: Record<string, string> = { "/files": "file manager folder documents download software drawings photos upload", "/ask": "question ai assistant chat report analysis dashboard average" };

export const PLACES: Place[] = [
  ...pages.map((p) => ({ ...p, words: ALSO[p.to] })),
  ...Object.entries(TABS).flatMap(([path, tabs]) => {
    const page = pages.find((p) => path === p.to || path.startsWith(`${p.to}/`));
    return tabs.map(([tab, label, words]): Place => ({ to: `${path}?tab=${tab}`, label, words, under: page?.label, icon: page?.icon, module: page?.module, adminOnly: page?.adminOnly }));
  }),
  ...MORE.map((m) => ({ ...m, icon: pages.find((p) => p.label === m.under)?.icon })),
];

/** Work that can be started from the search box. The page itself still checks who may do it. */
export const ACTIONS: Place[] = [
  { to: "/plans?new=1", label: "New production plan", module: "commerce", words: "add" },
  { to: "/customer-pos?new=1", label: "Log a customer PO", module: "commerce", words: "add new confirmed order" },
  { to: "/grn?tab=create", label: "Receive material", module: "store", words: "new grn inward" },
  { to: "/store?tab=logbook&new=1", label: "New stock entry", module: "store", words: "add adjust issue" },
  { to: "/customer-complaints?tab=receive", label: "Receive a complaint", module: "quality", words: "new add" },
  { to: "/my-tasks?new=1", label: "New task", words: "add assign to do" },
  { to: "/management/hr?tab=employees&new=1", label: "Add an employee", module: "hr", words: "new staff" },
];

export const allowed = (p: Place, isAdmin: boolean, canAccessModule: (m: string) => boolean) => (p.adminOnly ? isAdmin : p.module ? canAccessModule(p.module) : true);

/** Every typed word starts a word of the name (or of its other words). Lower is better, -1 is no match. */
export function rankPlace(p: Place, q: string) {
  const name = p.label.toLowerCase(), t = q.trim().toLowerCase();
  if (name === t) return 0;
  const starts = (text: string, w: string) => text.split(/[\s&/,.-]+/).some((x) => x.startsWith(w));
  const all = `${name} ${p.under?.toLowerCase() ?? ""} ${p.words ?? ""}`;
  const typed = t.split(/\s+/);
  if (!typed.every((w) => starts(all, w))) return -1;
  return name.startsWith(t) ? 1 : typed.every((w) => starts(name, w)) ? 2 : 3;
}

/** What a page is found by when nothing is written like the typed words. */
export const placeText = (p: Place) => [p.label, p.under, p.words].filter(Boolean).join(" ");

/** One found record or file, as public.search_everything and public.search_files return it. place 500 and more: only spelt almost like it. */
export interface Hit { kind: string; id: string; code: string | null; title: string | null; note: string | null; place: number }

/** What each kind of record is called and where it opens. */
export const KINDS: Record<string, { name: string; icon: ReactElement; to: (h: Hit) => string }> = {
  part: { name: "Parts", icon: <Layers size={17} />, to: (h) => `/management/parts?open=${h.id}` },
  model: { name: "Models", icon: <Boxes size={17} />, to: (h) => `/models/${encodeURIComponent(h.code ?? "")}` },
  vendor: { name: "Vendors", icon: <Building2 size={17} />, to: (h) => `/vendors?open=${h.id}` },
  customer: { name: "Customers", icon: <UserPlus size={17} />, to: (h) => `/management/customers?open=${h.id}` },
  po: { name: "Purchase orders", icon: <FileText size={17} />, to: (h) => `/purchase?tab=purchase-orders&show=all&open=${h.id}` },
  plan: { name: "Production plans", icon: <ClipboardList size={17} />, to: (h) => `/plans/${h.id}` },
  customer_po: { name: "Customer POs", icon: <FileCheck2 size={17} />, to: (h) => `/customer-pos?open=${h.id}` },
  complaint: { name: "Complaints", icon: <MessageSquare size={17} />, to: (h) => `/customer-complaints?tab=complaints&open=${h.id}` },
  grn: { name: "Goods receipts", icon: <PackageCheck size={17} />, to: (h) => `/grn?tab=tracking&open=${h.id}` },
  container: { name: "Containers", icon: <Container size={17} />, to: (h) => `/container-tracking?tab=containers&open=${h.id}` },
  employee: { name: "Employees", icon: <User size={17} />, to: (h) => `/management/hr?tab=employees&open=${h.id}` },
  file: { name: "Files", icon: <File size={17} />, to: (h) => `/files?open=${h.id}` },
  task: { name: "Tasks", icon: <ListTodo size={17} />, to: (h) => `/my-tasks?open=${h.id}` },
};

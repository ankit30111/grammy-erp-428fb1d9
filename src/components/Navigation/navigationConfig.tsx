
import { FolderOpen, MessageCircleQuestion, Home, Wrench, Calendar, Package, BarChart2, Layers, ClipboardCheck, DollarSign, Users, FileText, UserPlus, Building2, MessageSquare, CheckSquare, Lightbulb, Container, ShieldCheck, Boxes, FileSpreadsheet, ListTodo, CalendarRange, ClipboardList, PackageCheck, FileCheck2 } from "lucide-react";

export interface NavigationItem {
  to: string;
  icon: React.ReactElement;
  label: string;
  group?: string;
  /** Module key required to see this item. Omit for items everyone can see. */
  module?: string;
  /** If true, only admins see this item. */
  adminOnly?: boolean;
}

export const navigationItems: NavigationItem[] = [
  { to: "/dashboard", icon: <Home size={18} />, label: "Dashboard", group: "Overview" },
  { to: "/my-tasks", icon: <ListTodo size={18} />, label: "My Tasks", group: "Overview" },
  { to: "/approvals", icon: <CheckSquare size={18} />, label: "Approvals", group: "Overview", module: "approvals" },
  { to: "/files", icon: <FolderOpen size={18} />, label: "Files", group: "Overview" },
  { to: "/ask", icon: <MessageCircleQuestion size={18} />, label: "Ask the ERP", group: "Overview" },
  // Commerce bundle: purchase + planning + sales + imports
  { to: "/projection", icon: <CalendarRange size={18} />, label: "Projections", group: "Commerce", module: "commerce" },
  { to: "/customer-pos", icon: <FileCheck2 size={18} />, label: "Customer POs", group: "Commerce", module: "commerce" },
  { to: "/plans", icon: <ClipboardList size={18} />, label: "Production Plans", group: "Commerce", module: "commerce" },
  { to: "/dashboard/ppc", icon: <Calendar size={18} />, label: "PPC", group: "Commerce", module: "commerce" },
  { to: "/purchase", icon: <FileText size={18} />, label: "Purchase", group: "Commerce", module: "commerce" },
  { to: "/sales", icon: <DollarSign size={18} />, label: "Sales", group: "Commerce", module: "commerce" },
  { to: "/spare-orders", icon: <Wrench size={18} />, label: "Spare Orders", group: "Commerce", module: "commerce" },
  { to: "/container-tracking", icon: <Container size={18} />, label: "Import Tracking", group: "Commerce", module: "commerce" },
  // Store
  { to: "/store", icon: <Package size={18} />, label: "Store", group: "Store", module: "store" },
  { to: "/grn", icon: <PackageCheck size={18} />, label: "GRN", group: "Store", module: "store" },
  // Production
  { to: "/production", icon: <BarChart2 size={18} />, label: "Production", group: "Production", module: "production" },
  { to: "/finished-goods", icon: <Layers size={18} />, label: "Finished Goods", group: "Production", module: "production" },
  // Quality
  { to: "/quality", icon: <ClipboardCheck size={18} />, label: "Quality Control", group: "Quality", module: "quality" },
  { to: "/customer-complaints", icon: <MessageSquare size={18} />, label: "Customer Complaints", group: "Quality", module: "quality" },
  // R&D
  { to: "/rnd", icon: <Lightbulb size={18} />, label: "R&D", group: "R&D", module: "rnd" },
];

// Parts, customers and vendors are open to everyone to look up. Who may add or
// change them is decided by department (Management, R&D) in the database, and
// the pages hide the buttons for everyone else. Plants and users stay admin-only.
export const managementItems: NavigationItem[] = [
  { to: "/management/parts", icon: <Layers size={18} />, label: "Parts", group: "Management" },
  { to: "/models", icon: <Boxes size={18} />, label: "Models", group: "Management" },
  { to: "/management/customers", icon: <UserPlus size={18} />, label: "Customers", group: "Management" },
  { to: "/vendors", icon: <Building2 size={18} />, label: "Vendors", group: "Management" },
  { to: "/management/import-export", icon: <FileSpreadsheet size={18} />, label: "Import / Export", group: "Management" },
  { to: "/management/plants", icon: <Building2 size={18} />, label: "Plants", group: "Management", adminOnly: true },
  { to: "/management/hr", icon: <Users size={18} />, label: "Human Resources", group: "Management", module: "hr" },
  { to: "/management/access-control", icon: <ShieldCheck size={18} />, label: "Users & Access", group: "Management", adminOnly: true },
  { to: "/management/system-check", icon: <CheckSquare size={18} />, label: "System Map", group: "Management", adminOnly: true },
];

/** Pages without their own menu entry belong to the entry they are opened from. */
const BELONGS_TO: Record<string, string> = { "/planning": "/dashboard/ppc", "/purchase-discrepancies": "/purchase" };

/** The menu entry a link leads to: "/quality/iqc?tab=pending" belongs to "/quality". */
export function menuPathOf(link: string): string | undefined {
  const path = link.split(/[?#]/)[0];
  const at = BELONGS_TO[path] ?? path;
  return [...navigationItems, ...managementItems].map((i) => i.to)
    .filter((to) => at === to || at.startsWith(`${to}/`))
    .sort((a, b) => b.length - a.length)[0];
}

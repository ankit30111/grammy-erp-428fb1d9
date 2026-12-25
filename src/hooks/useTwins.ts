import { useQueries, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

/** Is this entered already? The database compares (20261226100000_no_doubles.sql). */
const db = supabase as any, call = async (fn: string, args: Record<string, unknown>) => { const { data, error } = await db.rpc(fn, args); if (error) throw error; return data; };
/** "GE/PO-2701-59" and "ge po 2701 59" are one number. The same rule as doc_key() in the database. */
export const docKey = (s?: string | null) => (s ?? "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
export interface PoTwin { po_id: string; po_number: string; po_date: string; status: string; parts: string; whole: boolean; before: boolean }
export interface NewOrder { vendor: string; plan: string | null; items: { part_id: string; quantity: number }[]; except?: string }
const twins = (o: NewOrder) => ({ queryKey: ["plan-shortages", "twins", o], enabled: !!o.vendor && o.items.length > 0, staleTime: 10_000, queryFn: () => call("po_twins", { p_vendor: o.vendor, p_items: o.items, p_plan: o.plan, p_except: o.except ?? null }) as Promise<PoTwin[]> });
export const usePoTwins = (orders: NewOrder[]) => useQueries({ queries: orders.map(twins) }).map((q) => (q.data ?? []) as PoTwin[]);
export const useCustomerPoTwins = (customer: string, lines: { part_id: string; quantity: number; due_on: string }[], except?: string) =>
  useQuery({ queryKey: ["customer-pos", "twins", customer, lines, except], enabled: !!customer && lines.length > 0, queryFn: () => call("customer_po_twins", { p_customer: customer, p_lines: lines, p_except: except ?? null }) as Promise<{ po_id: string; po_number: string; po_date: string }[]> });
export const useInvoiceTwins = (vendor: string, invoice: string, po?: string) =>
  useQuery({ queryKey: ["grn", "invoice-twins", vendor, docKey(invoice), po], enabled: !!vendor && docKey(invoice).length > 0, queryFn: () => call("invoice_twins", { p_vendor: vendor, p_invoice: invoice, p_po: po || null }) as Promise<{ grn_id: string; grn_number: string; received_date: string; po_number: string | null; same_po: boolean }[]> });

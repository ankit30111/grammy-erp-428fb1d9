import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { type PastedRow, readPasted } from "@/lib/intake/pasted";

type Take = (rows: PastedRow[], cells: string[][]) => void;
const owners: { take: Take }[] = [];
/** The list that is open right now gets what is pasted; the one opened last comes first. */
export const pastedToList = (cells: string[][]) => { const o = owners[owners.length - 1]; if (!o) return false; o.take(readPasted(cells), cells); return true; };
/** Rows copied from Excel and pasted anywhere on the page land in this list. */
export function usePasted(take: Take, on = true) {
  const act = useRef(take); act.current = take;
  useEffect(() => { if (!on) return; const o = { take: (r: PastedRow[], c: string[][]) => act.current(r, c) }; owners.push(o); return () => { owners.splice(owners.indexOf(o), 1); }; }, [on]);
}

export interface CodedPart { id: string; part_code: string; name: string; uom: string | null; unit_price: number | null; currency: string | null; sourcing_type: string | null; source_type: string | null; part_vendors: { vendor_id: string; is_primary: boolean | null }[] }
/** The parts behind the pasted codes: active and approved ones. */
export async function partsOf(rows: PastedRow[]) {
  const codes = [...new Set(rows.map((r) => r.code).filter(Boolean))], found = new Map<string, CodedPart>();
  for (let i = 0; i < codes.length; i += 200) {
    const { data, error } = await (supabase as any).from("parts").select("id, part_code, name, uom, unit_price, currency, sourcing_type, source_type, part_vendors ( vendor_id, is_primary )").in("part_code", codes.slice(i, i + 200)).eq("is_active", true).eq("approval_status", "APPROVED");
    if (error) throw error; for (const p of data ?? []) found.set(p.part_code.toUpperCase(), p);
  }
  return found;
}
/** What came in, and by name what did not. */
export function tellPasted(n: number, missed: string[], what = "row") {
  const left = [...new Set(missed)].filter(Boolean), more = left.length ? `Not found: ${left.slice(0, 6).join(", ")}${left.length > 6 ? ` and ${left.length - 6} more` : ""}` : undefined, said = `${n} ${what}${n === 1 ? "" : "s"} filled in`;
  if (!n) toast.error("Nothing could be filled in", { description: more ?? "The rows need a part code and a quantity" }); else if (more) toast.warning(said, { description: more, duration: 9000 }); else toast.success(said);
}

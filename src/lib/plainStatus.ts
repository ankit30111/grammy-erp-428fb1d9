/** Short names that stay in capitals. */
const KEEP = new Set(["IQC", "OQC", "PQC", "CAPA", "RCA", "GRN", "PO", "POS", "QR", "BOM", "ECN", "CRS", "DC", "FG", "SA", "QA", "QC", "HR", "PPC", "OK", "NA", "ID", "IC", "ICS", "PCB", "GE", "GA", "BIS", "NCR", "AQL", "CBM", "USD", "INR", "EOL", "MP", "DVT", "EVT", "PVT"]);

/**
 * A status as the database writes it ("PENDING_APPROVAL", "OQC_PASSED") as a person would write it
 * ("Pending approval", "OQC passed"). Codes, numbers and ordinary text are left as they are.
 */
export function plainStatus(s: string): string {
  // "active", "on_leave": the same, stored in small letters.
  if (/^[a-z]{3,}([ _][a-z]+){0,3}$/.test(s)) return s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, " ");
  if (!/^[A-Z]{2,}([ _/&-]+[A-Z]{2,})*$/.test(s.trim()) || (s.trim().length < 4 && !/[ _]/.test(s))) return s;
  const words = s.trim().split(/[ _]+/).map((w) => (KEEP.has(w) ? w : w.toLowerCase()));
  const text = words.join(" ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

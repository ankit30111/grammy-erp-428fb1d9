/** A number as WhatsApp wants it. Ten digits are an Indian mobile number; with + or 00 the country is there already. */
export function waNumber(raw?: string | null): string {
  const s = (raw ?? "").split(/[,;/]|\bor\b/i)[0].trim(), d = s.replace(/\D/g, "");
  if (s.startsWith("+")) return d.length >= 8 ? d : ""; if (d.startsWith("00")) return d.slice(2);
  const n = d.replace(/^0+/, ""); return n.length === 10 && /^[6-9]/.test(n) ? `91${n}` : n.length === 12 && n.startsWith("91") ? n : n.length === 11 && n.startsWith("1") ? `86${n}` : "";
}
/** Opens the chat with the message written. The person sends it. Without a number WhatsApp asks for the contact. */
export const waLink = (number: string, text: string) => `https://wa.me/${number}?text=${encodeURIComponent(text)}`;

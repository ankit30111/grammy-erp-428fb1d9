import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Copy, MessageCircle, Share2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Option, Pick } from "@/components/Plans/fields";
import { supabase } from "@/integrations/supabase/client";
import { purchaseOrderFile } from "@/lib/purchaseOrderPdf";
import { waLink, waNumber } from "@/lib/whatsapp";

/** A message to the vendor of a PO, written and ready. The person looks at it and sends it from WhatsApp. */
export function VendorMessage({ po, vendorId, vendor, title, text, withPdf, onClose }: { po: string; vendorId: string; vendor: string; title: string; text: string; /** The PO itself can go along, from a phone. */ withPdf?: boolean; onClose: () => void }) {
  const [msg, setMsg] = useState(text), [who, setWho] = useState(""), [busy, setBusy] = useState(false);
  const { data: people = [], isLoading } = useQuery({ queryKey: ["vendors", "whatsapp", vendorId], queryFn: async () => {
    const { data, error } = await (supabase as any).from("vendors").select("contact_person_name, contact_number, vendor_contacts ( name, phone )").eq("id", vendorId).maybeSingle(); if (error) throw error;
    const all = [{ name: data?.contact_person_name, phone: data?.contact_number }, ...(data?.vendor_contacts ?? [])].map((c: any) => ({ name: c.name || vendor, phone: String(c.phone ?? ""), number: waNumber(c.phone) })).filter((c) => c.number);
    return all.filter((c, i) => all.findIndex((x) => x.number === c.number) === i);
  } });
  const to = who || people[0]?.number || "", canShare = withPdf && typeof navigator.canShare === "function" && matchMedia("(pointer: coarse)").matches;
  const share = async () => { setBusy(true); try { const file = await purchaseOrderFile(po); if (navigator.canShare({ files: [file] })) await navigator.share({ files: [file], text: msg }); else toast.error("This phone cannot share the file. Download the PDF instead."); } catch (e: any) { if (e?.name !== "AbortError") toast.error(e?.message ?? "The file could not be shared"); } setBusy(false); };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent className="max-h-[94vh] max-w-lg overflow-y-auto" data-vendor-message>
      <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{isLoading ? vendor : people.length ? `Opens the chat with the message written. You send it.${withPdf ? " Attach the PDF there." : ""}` : `No mobile number is kept for ${vendor}. WhatsApp lets you choose the contact. Add the number under Vendors for the next time.`}</DialogDescription></DialogHeader>
      {people.length > 0 && <Pick label="Send to" value={to} onChange={setWho} options={people.map((p): Option => [p.number, `${p.name}, ${p.phone}`])} />}
      <Textarea aria-label="Message" rows={Math.min(14, msg.split("\n").length + 2)} value={msg} onChange={(e) => setMsg(e.target.value)} />
      <DialogFooter className="gap-2"><Button variant="outline" onClick={() => navigator.clipboard.writeText(msg).then(() => toast.success("Copied"), () => toast.error("Select the text and copy it"))}><Copy className="h-4 w-4" /> Copy</Button>
        {canShare && <Button variant="outline" disabled={busy} onClick={share}><Share2 className="h-4 w-4" /> {busy ? "Making the PDF…" : "Share with the PDF"}</Button>}
        <Button asChild><a href={waLink(to, msg)} target="_blank" rel="noopener noreferrer" onClick={() => setTimeout(onClose, 300)}><MessageCircle className="h-4 w-4" /> Open WhatsApp</a></Button></DialogFooter>
    </DialogContent></Dialog>
  );
}

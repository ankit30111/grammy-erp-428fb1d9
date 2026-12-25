import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { partOfScan } from "@/lib/labels";

/** Reads a QR code out of a video picture: with the browser's own reader where there is one, else with jsQR. */
async function reader(): Promise<(v: HTMLVideoElement) => Promise<string | null>> {
  const B = (window as any).BarcodeDetector; if (B) try { if ((await B.getSupportedFormats()).includes("qr_code")) { const d = new B({ formats: ["qr_code"] }); return async (v) => (await d.detect(v))[0]?.rawValue ?? null; } } catch { /* the other one then */ }
  const { default: jsQR } = await import("jsqr"), c = document.createElement("canvas"), g = c.getContext("2d", { willReadFrequently: true })!;
  return async (v) => { const f = Math.min(1, 720 / Math.max(v.videoWidth, v.videoHeight)); c.width = Math.round(v.videoWidth * f); c.height = Math.round(v.videoHeight * f); if (!c.width) return null; g.drawImage(v, 0, 0, c.width, c.height); return jsQR(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height)?.data || null; };
}

/** Point the camera at a label and the part opens. The code can be typed as well. */
export function Scanner({ onClose }: { onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null), nav = useNavigate(), [problem, setProblem] = useState(""), [typed, setTyped] = useState("");
  const open = (text: string) => { const code = partOfScan(text); if (!code) return false; navigator.vibrate?.(60); onClose(); nav(`/p/${encodeURIComponent(code)}`); return true; };
  const act = useRef(open); act.current = open;
  useEffect(() => {
    let live = true, stream: MediaStream | undefined, other = "";
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser has no camera");
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 } } }); if (!live) return stream.getTracks().forEach((t) => t.stop());
        const v = video.current!; v.srcObject = stream; await v.play(); const read = await reader();
        while (live) { const text = await read(v).catch(() => null); if (text && live) { if (act.current(text)) return; if (text !== other) { other = text; toast.error("That is not one of our labels"); } } await new Promise((r) => setTimeout(r, 180)); }
      } catch (e: any) { if (live) setProblem(e?.name === "NotAllowedError" ? "The camera is not allowed. Allow it for this page in the browser, or type the code." : e?.name === "NotFoundError" ? "No camera was found. Type the code." : `${e?.message ?? "The camera could not be opened"}. Type the code.`); }
    })();
    return () => { live = false; stream?.getTracks().forEach((t) => t.stop()); };
  }, []);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent className="max-w-md" data-scanner>
      <DialogHeader><DialogTitle>Scan a label</DialogTitle><DialogDescription>{problem || "Hold the camera over the QR code of a part."}</DialogDescription></DialogHeader>
      {!problem && <div className="relative overflow-hidden rounded-lg bg-black"><video ref={video} muted playsInline className="aspect-square w-full object-cover" /><span aria-hidden className="pointer-events-none absolute inset-[18%] rounded-xl border-2 border-white/80" /></div>}
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (typed.trim() && !open(typed)) toast.error("A part code looks like E-121"); }}><Input aria-label="Part code" placeholder="Or type the part code" autoCapitalize="characters" value={typed} onChange={(e) => setTyped(e.target.value)} /><Button type="submit" variant="outline" disabled={!typed.trim()}>Open</Button></form>
    </DialogContent></Dialog>
  );
}

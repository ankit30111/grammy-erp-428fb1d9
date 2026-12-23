import { useEffect } from "react";
import { toast } from "sonner";

const EVERY_MS = 10 * 60_000;
const bundle = (html: string) => html.match(/assets\/index-[\w-]+\.js/)?.[0];

/**
 * The ERP is updated often, and a tab that has been open since morning still runs the old version.
 * Coming back to such a tab shows one message with a Refresh button.
 */
export function useNewVersion() {
  useEffect(() => {
    if (!import.meta.env.PROD) return;
    const mine = bundle([...document.scripts].map((s) => s.src).join(" "));
    let last = Date.now(), told = false;
    const look = async () => {
      if (told || !mine || document.visibilityState !== "visible" || Date.now() - last < EVERY_MS) return;
      last = Date.now();
      try {
        const now = bundle(await (await fetch("/", { cache: "no-store" })).text());
        if (!now || now === mine) return;
        told = true;
        toast.info("The ERP has been updated", { description: "Refresh to get the new version.", duration: Infinity, action: { label: "Refresh", onClick: () => window.location.reload() } });
      } catch { /* offline: ask again later */ }
    };
    const timer = window.setInterval(look, 60_000);
    document.addEventListener("visibilitychange", look);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", look); };
  }, []);
}

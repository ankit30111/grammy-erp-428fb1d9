/** The ERP as an app on the phone: public/sw.js and public/manifest.webmanifest, the Android app in /android. */
export function startPhoneApp() {
  if (!("serviceWorker" in navigator) || !import.meta.env.PROD) return;
  window.addEventListener("load", () => { navigator.serviceWorker.register("/sw.js").catch(() => undefined); });
}

/** Files that another app shared with the ERP, each one once. They wait until somebody is signed in. */
export async function takeShared(): Promise<File[]> {
  if (!("caches" in window) || !(await caches.has("erp-shared").catch(() => false))) return [];
  const c = await caches.open("erp-shared"), out: File[] = [];
  for (const r of await c.keys()) {
    const got = await c.match(r); if (!(await c.delete(r)) || !got) continue; // another open window was quicker
    const sent = Number(new URL(r.url).pathname.match(/(\d+)-/)?.[1] ?? 0); if (Date.now() - sent > 86_400_000) continue;
    const name = decodeURIComponent(got.headers.get("X-Name") ?? "Shared file"); out.push(new File([await got.blob()], name, { type: got.headers.get("Content-Type") ?? "" }));
  }
  return out;
}

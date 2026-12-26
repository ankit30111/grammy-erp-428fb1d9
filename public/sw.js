// Kept small on purpose. It never stores pages, code or figures of the ERP, so nobody works with an old version or old numbers.
// 1. A file shared from another app (WhatsApp, Gmail, Files) waits here until the ERP takes it.  2. Without internet: a clear page.
const PAGE = "erp-offline-1", SHARED = "erp-shared";
self.addEventListener("install", (e) => { e.waitUntil(caches.open(PAGE).then((c) => c.addAll(["/offline.html", "/icon-192.png"])).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x.startsWith("erp-offline-") && x !== PAGE).map((x) => caches.delete(x)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url); if (url.origin !== location.origin) return;
  if (e.request.method === "POST" && url.pathname === "/share") return e.respondWith((async () => {
    try {
      const files = (await e.request.formData()).getAll("files").filter((f) => f instanceof File && f.size), c = await caches.open(SHARED);
      await Promise.all(files.map((f, i) => c.put(`/shared/${Date.now()}-${i}`, new Response(f, { headers: { "Content-Type": f.type || "application/octet-stream", "X-Name": encodeURIComponent(f.name || "Shared file") } }))));
    } catch { /* the ERP opens all the same */ }
    return Response.redirect("/dashboard", 303);
  })());
  if (e.request.mode === "navigate") return e.respondWith(fetch(e.request).catch(async () => (await caches.match("/offline.html")) || Response.error()));
  if (url.pathname === "/icon-192.png") e.respondWith(fetch(e.request).catch(async () => (await caches.match("/icon-192.png")) || Response.error()));
});

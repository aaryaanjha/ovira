// Service worker for the installable OVIRA Admin and OVIRA Staff apps.
// Privacy rule: it never stores enquiries, staff data or any admin page. Only the site's
// versioned script, style and icon files are cached, so the app opens quickly, and a plain
// "You're offline" page is shown when there is no connection.
const version = "ovira-admin-v2";
const offlineUrl = "/admin-app/offline.html";

self.addEventListener("install", event => {
  event.waitUntil(caches.open(version).then(cache => cache.addAll([offlineUrl, "/admin-app/icon-192.png"])).then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(key => key !== version).map(key => caches.delete(key))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Admin pages always come from the network (they carry personal data); offline page if that fails.
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(() => caches.match(offlineUrl)));
    return;
  }
  // Build files never change once published, so they are safe to keep.
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/admin-app/")) {
    event.respondWith(caches.open(version).then(async cache => {
      const cached = await cache.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok) cache.put(request, response.clone());
      return response;
    }));
  }
  // Everything else, including /api/, goes straight to the network and is never stored.
});

// A client filled in the form. The push itself is empty (lib/push.mjs), so this fixed sentence is all
// a locked screen ever shows.
self.addEventListener("push", event => {
  event.waitUntil(self.registration.showNotification("New enquiry", {
    body: "A client filled in the form on the website. Open the portal and call them.",
    icon: "/admin-app/icon-192.png", tag: "new-enquiry", renotify: true,
  }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: "window" }).then(windows => {
    const open = windows.find(client => client.url.startsWith(self.registration.scope));
    return open ? open.focus() : self.clients.openWindow(self.registration.scope);
  }));
});

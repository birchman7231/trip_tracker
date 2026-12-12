// Notifications, imported into the service worker (see astro.config.mjs → importScripts).
// The payload arrives encrypted from our own server; the browser decrypts it.
self.addEventListener('push', (event) => {
  let d = {};
  try {
    d = event.data ? event.data.json() : {};
  } catch {}
  // iPhone requires every push to show a notification, so always show one.
  event.waitUntil(
    self.registration.showNotification(d.title || 'Reis', {
      body: d.body || 'Teha nimekirjas on uus asi',
      tag: d.tag,
      icon: '/app-icons/icon-192.png',
      data: { url: d.url || '/teha/', open: d.open !== false },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  // Release notes ("Uuendus") are read-only: tapping just dismisses them.
  if (event.notification.data && event.notification.data.open === false) return;
  const url = new URL((event.notification.data && event.notification.data.url) || '/teha/', self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const win = list.find((c) => 'focus' in c);
      if (win) return win.focus().then((c) => (c && 'navigate' in c ? c.navigate(url) : c));
      return self.clients.openWindow(url);
    }),
  );
});

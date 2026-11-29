/* Obsidian Vault notifications. Shows pushes from the Vault's server and opens the right page when tapped.
   No caching: the app always loads fresh from the website, the same as on a computer. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { title: 'Vault', body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Vault', {
    body: d.body || '', tag: d.tag || undefined, data: { url: d.url || '' },
    icon: 'icons/icon-192.png', badge: 'icons/icon-192.png'
  }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const hash = (e.notification.data || {}).url || '';
  const target = new URL('./' + hash, self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const open = list.find(c => c.url.startsWith(self.registration.scope));
    if (open) { open.postMessage({ type: 'open', hash }); return open.focus(); }
    return self.clients.openWindow(target);
  }));
});

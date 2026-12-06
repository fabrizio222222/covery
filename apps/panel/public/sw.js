/* COVERY · Service Worker del panel: avisos de pedidos nuevos (Web Push).
 *
 * El servidor (Edge Function push-dispatch) envía un JSON cifrado:
 *   { title, body, url, tag }
 * Este worker solo muestra la notificación y, al tocarla, abre o enfoca el
 * panel en una ruta interna. No guarda datos ni cachea páginas.
 */

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

/** Solo rutas internas del panel (nunca una URL de otro sitio). */
function safePath(url) {
  return typeof url === 'string' && /^\/(?!\/)[A-Za-z0-9/_-]*$/.test(url) ? url : '/merchant';
}

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = typeof data.title === 'string' && data.title ? data.title.slice(0, 120) : 'Nuevo pedido';
  const body = typeof data.body === 'string' ? data.body.slice(0, 300) : 'Tenés un pedido nuevo en el panel.';
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag: typeof data.tag === 'string' ? data.tag : undefined,
      // Un pedido nuevo no debe desaparecer solo: queda hasta que el comercio lo vea.
      requireInteraction: true,
      renotify: typeof data.tag === 'string',
      lang: 'es-AR',
      data: { url: safePath(data.url) },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const path = safePath(event.notification.data && event.notification.data.url);
  event.waitUntil(
    (async () => {
      const target = new URL(path, self.location.origin).href;
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of windows) {
        if (new URL(client.url).origin === self.location.origin) {
          await client.focus();
          if ('navigate' in client) await client.navigate(target);
          return;
        }
      }
      await self.clients.openWindow(target);
    })(),
  );
});

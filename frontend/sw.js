/* KindBite service worker: shows phone alerts (Web Push) and opens the app when one is tapped.
 *
 * It runs in the background, even when KindBite is closed. It does NOT cache pages and it does
 * not store any data. Its only jobs are:
 *   1. "push"              - the server sent an alert  -> show it
 *   2. "notificationclick" - the person tapped it      -> open or focus KindBite on the right page
 *
 * Every push MUST show a visible notification (browsers require this for Web Push),
 * so the handler always calls showNotification().
 */
'use strict';

const ICON = '/icons/icon-192.png';
const BADGE = '/icons/badge-96.png';
const TABS = ['donor', 'ngo', 'volunteer', 'admin'];

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

/** Alert text is shown as plain text only. Control characters are removed and the length is limited. */
function plain(text, max) {
  return String(text == null ? '' : text)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { body: event.data ? plain(event.data.text(), 140) : '' };
  }
  const tab = TABS.includes(data.tab) ? data.tab : '';
  const kind = plain(data.kind, 30);
  const title = plain(data.title, 60) || 'KindBite';
  const options = {
    body: plain(data.body, 140) || 'You have a new update on KindBite.',
    icon: ICON,
    badge: BADGE,
    tag: plain(data.tag, 40) || 'kindbite', // a newer alert about the same donation replaces the older one
    renotify: true, // ...but still makes the phone alert again
    lang: 'en',
    data: { tab, kind },
  };
  event.waitUntil(
    (async () => {
      await self.registration.showNotification(title, options);
      // If KindBite is open in a tab right now, tell it so the bell updates immediately.
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      windows.forEach((w) => w.postMessage({ type: 'kb-push', tab, kind }));
    })()
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const info = event.notification.data || {};
  const tab = TABS.includes(info.tab) ? info.tab : '';
  // The address is built here, never copied from the alert, so an alert can only open KindBite itself.
  const target = '/?push=1' + (tab ? '&tab=' + tab : '');
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const w of windows) {
        try {
          if (new URL(w.url).origin === self.location.origin) {
            await w.focus();
            w.postMessage({ type: 'kb-open', tab, kind: info.kind || '' });
            return;
          }
        } catch (e) {
          /* this window cannot be focused: try the next one */
        }
      }
      try {
        if (self.clients.openWindow) await self.clients.openWindow(target);
      } catch (e) {
        /* the browser refused to open a window: nothing more we can do */
      }
    })()
  );
});

// >>> VIDEXPULSE PUSH SDK START
let videxpulsePwaCacheCfg = null;
const VIDEXPULSE_PWA_CACHE = 'videxpulse-pwa-runtime-v1';

function videxpulseWildcardToRegex(pattern) {
  const escaped = String(pattern || '').replace(/[.+?^$()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp('^' + escaped + '$', 'i');
}

function videxpulseIsExcluded(urlStr, patterns = []) {
  return patterns.some((pat) => {
    try {
      return videxpulseWildcardToRegex(pat).test(urlStr);
    } catch {
      return false;
    }
  });
}

self.addEventListener('message', (event) => {
  if (event.data?.type === 'VIDEXPULSE_PWA_CONFIG' && event.data.pwa?.cacheConfig) {
    videxpulsePwaCacheCfg = event.data.pwa.cacheConfig;
    if (videxpulsePwaCacheCfg.enabled) {
      const urls = [
        videxpulsePwaCacheCfg.offlinePrimaryUrl,
        videxpulsePwaCacheCfg.offlineFallbackUrl,
        ...(videxpulsePwaCacheCfg.precacheUrls || [])
      ].filter(Boolean);
      if (urls.length > 0) {
        caches.open(VIDEXPULSE_PWA_CACHE).then((c) => c.addAll(urls).catch(() => {}));
      }
    }
  }
});

self.addEventListener('fetch', (event) => {
  if (!videxpulsePwaCacheCfg?.enabled) return;
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const excludes = videxpulsePwaCacheCfg.excludePatterns || [];
  if (url.pathname.startsWith('/api/') || videxpulseIsExcluded(req.url, excludes) || videxpulseIsExcluded(url.pathname, excludes)) {
    return;
  }

  const fallbackUrl = videxpulsePwaCacheCfg.offlineFallbackUrl || '/';
  if (videxpulsePwaCacheCfg.strategy === 'cache-first') {
    event.respondWith(
      caches.match(req).then((cached) => cached || fetch(req).then((res) => {
        if (res && res.status === 200) {
          const clone = res.clone();
          caches.open(VIDEXPULSE_PWA_CACHE).then((c) => c.put(req, clone));
        }
        return res;
      }).catch(() => caches.match(fallbackUrl)))
    );
    return;
  }

  event.respondWith(
    fetch(req).then((res) => {
      if (res && res.status === 200) {
        const clone = res.clone();
        caches.open(VIDEXPULSE_PWA_CACHE).then((c) => c.put(req, clone));
      }
      return res;
    }).catch(() => caches.match(req).then((cached) => cached || caches.match(fallbackUrl)))
  );
});

self.addEventListener('push', (event) => {
  const payload = event.data ? event.data.json() : {};
  const notif = payload.notification || payload;
  const title = notif.title || payload.title || 'Notification';
  const body = notif.body || payload.body || '';
  const icon = notif.icon || notif.image || payload.imageUrl || undefined;
  const clickUrl = payload.fcmOptions?.link || notif.click_action || payload.data?.clickUrl || payload.clickUrl || '/';

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon,
      data: { ...payload, clickUrl }
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification?.data || {};
  const extra = data.data && typeof data.data === 'object' ? data.data : data;
  const targetUrl = data.clickUrl || extra.clickUrl || '/';
  const trackingClickUrl = extra.trackingClickUrl || data.trackingClickUrl || '';
  const notificationId = extra.notificationId || data.notificationId || '';
  const appId = extra.appId || data.appId || '';
  const deviceId = extra.deviceId || data.deviceId || '';

  const tasks = [];
  if (trackingClickUrl && notificationId) {
    tasks.push(
      fetch(trackingClickUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          appId,
          notificationId,
          deviceId,
          platform: 'web',
          clickUrl: targetUrl
        }),
        keepalive: true
      }).catch(() => {})
    );
  }
  tasks.push(self.clients.openWindow(targetUrl));
  event.waitUntil(Promise.all(tasks));
});
// <<< VIDEXPULSE PUSH SDK END

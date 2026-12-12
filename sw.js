/* プロジェクトURL 
https://github.com/tomoIss/workManage-WebFront
*/
const CACHE_PREFIX = 'kadai-kanri-'; 
const CACHE_NAME = CACHE_PREFIX + 'v3.4';

const urlsToCache = [
  './',
  './index.html',
  './manifest.json',
  './css/style.css',
  './js/api.js',
  './js/app.js',
  './js/storage.js',
  './js/utils.js',
  './js/modal.js',
  './js/push.js',
  './js/pull-refresh.js',
  './js/pager.js',
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js',
  // ※ もし新しく js/push.js 等を作る場合はここにも './js/push.js' を追加してください
  './icon/icon-192.jpg',
  './icon/icon-512.jpg'
];

self.addEventListener('install', (event) => {
  // 新しいService Workerを待機させず即座に有効化する（通知対応の反映を早めるため）
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(urlsToCache);
    })
  );
});

self.addEventListener('fetch', (event) => {
  // 拡張機能などの http/https 以外のリクエストはキャッシュ処理から除外
  if (!event.request.url.startsWith('http')) return;

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (event.request.method === 'GET' && response.ok) {
          const responseClone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, responseClone));
        }
        return response;
      })
      .catch(() => {
        return caches.open(CACHE_NAME).then((cache) => {
          return cache.match(event.request);
        });
      })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all([
      // 古いキャッシュを削除
      caches.keys().then((cacheNames) => {
        return Promise.all(
          cacheNames.map((cacheName) => {
            if (cacheName.startsWith(CACHE_PREFIX) && !cacheName.includes('-dev-') && cacheName !== CACHE_NAME) {
              return caches.delete(cacheName);
            }
          })
        );
      }),
      // 開いているタブにも即座に新しいService Workerを適用する
      self.clients.claim()
    ])
  );
});

// ==========================================
// ★ 追加：プッシュ通知を受信した時の処理
// ==========================================
self.addEventListener('push', (event) => {
  let data = {};
  if (event.data) {
    try {
      data = event.data.json();
    } catch (e) {
      // DevToolsのPushボタン等から普通の文字だけ送られた場合の対策
      data = { title: '課題管理のジョ〜', body: event.data.text() };
    }
  }

  const title = data.title || '課題管理のジョ〜';
  const options = {
    body: data.body || '新しいお知らせがあります',
    icon: './icon/icon-192.jpg', // manifest.json のアイコンに合わせました
    data: {
      url: data.url || './index.html'
    }
  };

  // iOS対策：必ず waitUntil の中で showNotification を呼ぶ
  event.waitUntil(self.registration.showNotification(title, options));
});

// ==========================================
// ★通知がタップされた時の処理
// ==========================================
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const rawUrl = event.notification.data?.url || './index.html';
  const targetUrl = new URL(rawUrl, self.registration.scope).href;

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          if ('navigate' in client && client.url !== targetUrl) {
            client.navigate(targetUrl);
          }
          return client.focus();
        }
      }
      return clients.openWindow(targetUrl);
    })
  );
});

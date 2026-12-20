/* オフライン用: アプリ本体をキャッシュ。更新したら VERSION を上げる */
const VERSION = 'bolcalq-v33';
const FILES = ['./', 'donchan.png','index.html', 'style.css', 'engine.js', 'numpad.js', 'manual.html', 'LICENSE.txt', 'master.json', 'app.js', 'nyar.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', (e) => {
  // 新しい版は待機させ、画面の「更新」で切り替える
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)));
});
self.addEventListener('message', (e) => { if (e.data === 'SKIP_WAITING') self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// ネットワーク優先(更新を拾いやすく)、失敗したらキャッシュ
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  // 規格データの更新確認(?_=付き)や他サイトへの通信はキャッシュを通さない
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.searchParams.has('_')) return;
  e.respondWith(fetch(e.request).then((res) => {
    const copy = res.clone();
    caches.open(VERSION).then((c) => c.put(e.request, copy));
    return res;
  }).catch(() => caches.match(e.request).then((r) => r || caches.match('index.html'))));
});

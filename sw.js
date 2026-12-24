// ============================================
// Service Worker - تسيير المدرسة
// يتحدّث تلقائياً: الصفحات والسكربتات تُجلب من الشبكة أولاً (مع نسخة احتياطية للعمل دون إنترنت)
// غيّر VERSION عند كل إصدار لتنظيف الذاكرة المؤقتة القديمة
// ============================================
const VERSION = '2026-12-24.1';
const CACHE = 'school-' + VERSION;
const SHELL = ['./', 'index.html', 'styles.css', 'theme.js', 'config.js', 'security.js', 'auth.js', 'dashboard.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // لا يفشل التثبيت إن غاب ملف واحد
    await Promise.all(SHELL.map((u) => cache.add(new Request(u, { cache: 'reload' })).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

function fetchFresh(req, ms) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  // no-cache: يتحقق من الخادم حتى لو ظنّ المتصفح أن النسخة ما زالت صالحة (GitHub Pages يخزّن 10 دقائق)
  return fetch(req.url, { cache: 'no-cache', credentials: 'same-origin', signal: ctrl.signal }).finally(() => clearTimeout(timer));
}

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetchFresh(req, 6000);
    if (res && res.ok) cache.put(req, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    const path = new URL(req.url).pathname;
    if (req.mode === 'navigate' && (path.endsWith('/') || path.endsWith('/index.html'))) {
      const shell = await cache.match('index.html');
      if (shell) return shell;
    }
    throw err;
  }
}

async function staleWhileRevalidate(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  const net = fetch(req).then((res) => { if (res && res.ok) cache.put(req, res.clone()); return res; }).catch(() => null);
  return hit || (await net) || Response.error();
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Supabase وCDN: لا نتدخل أبداً
  const isCode = req.mode === 'navigate' || ['document', 'script', 'style', 'manifest'].includes(req.destination) ||
    /\.(html|js|css|json|webmanifest)$/.test(url.pathname) || url.pathname.endsWith('/');
  event.respondWith(isCode ? networkFirst(req) : staleWhileRevalidate(req));
});

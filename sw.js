// PWA Service Worker：
//   - /vendor/（Three.js + 17.6MB MediaPipe WASM/模型）与 /textures/ 采用 Cache-First 持久化缓存，二次开启 0ms 秒开
//   - HTML / JS / CSS 应用外壳采用 Network-First + 离线回退，保证零构建更新即时生效且断网可离线访问
const SHELL_CACHE = 'ssg-shell-v1';
const ASSET_CACHE = 'ssg-assets-v1';
const KEEP_CACHES = new Set([SHELL_CACHE, ASSET_CACHE]);

const PRECACHE_URLS = [
    './',
    './index.html',
    './style.css',
    './i18n.js',
    './ui.js',
    './main.js',
    './gesture.js',
    './gesture-core.js',
    './manifest.webmanifest',
    './assets/icon.svg',
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches
            .open(SHELL_CACHE)
            .then((cache) => cache.addAll(PRECACHE_URLS).catch(() => {}))
            .then(() => self.skipWaiting()),
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches
            .keys()
            .then((keys) => Promise.all(keys.filter((key) => !KEEP_CACHES.has(key)).map((key) => caches.delete(key))))
            .then(() => self.clients.claim()),
    );
});

function isImmutableAsset(pathname) {
    return pathname.includes('/vendor/') || pathname.includes('/textures/') || pathname.endsWith('/assets/icon.svg');
}

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (!req || req.method !== 'GET') return;

    let url;
    try {
        url = new URL(req.url);
    } catch (e) {
        return;
    }
    if (url.origin !== self.location.origin) return;

    if (isImmutableAsset(url.pathname)) {
        event.respondWith(
            caches.open(ASSET_CACHE).then(async (cache) => {
                const cached = await cache.match(req);
                if (cached) return cached;
                const response = await fetch(req);
                if (response && response.ok) {
                    cache.put(req, response.clone()).catch(() => {});
                }
                return response;
            }),
        );
        return;
    }

    event.respondWith(
        fetch(req)
            .then((response) => {
                if (response && response.ok) {
                    const copy = response.clone();
                    caches
                        .open(SHELL_CACHE)
                        .then((cache) => cache.put(req, copy))
                        .catch(() => {});
                }
                return response;
            })
            .catch(async () => {
                const cached = await caches.match(req);
                if (cached) return cached;
                if (req.mode === 'navigate') {
                    const fallback = await caches.match('./index.html');
                    if (fallback) return fallback;
                }
                throw new Error('Offline and not in cache');
            }),
    );
});

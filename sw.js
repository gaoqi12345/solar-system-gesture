// PWA Service Worker（物理三桶隔离 + 完整离线依赖闭环 + 3M 弱网超时保护）：
//   1) ssg-mediapipe-v1：仅 /vendor/mediapipe/（~7.5MB br WASM + 模型），永久 Cache-First，跨业务发版永不误删
//   2) ssg-static-v2：/vendor/three/、/textures/、/assets/，采用 Stale-While-Revalidate 秒开兼顾静默更新
//   3) ssg-shell-v3：HTML / CSS / JS 应用外壳，采用 Network-First（3500ms 超时回退）+ 导航归一化 './index.html'
const SHELL_CACHE = 'ssg-shell-v3';
const STATIC_CACHE = 'ssg-static-v2';
const MEDIAPIPE_CACHE = 'ssg-mediapipe-v1';
const KEEP_CACHES = new Set([SHELL_CACHE, STATIC_CACHE, MEDIAPIPE_CACHE]);
const SHELL_FETCH_TIMEOUT_MS = 3500;
const NORMALIZED_INDEX_URL = new URL('./index.html', self.location.href).href;

const PRECACHE_URLS = [
    './index.html',
    './style.css',
    './i18n.js',
    './ui.js',
    './main.js',
    './gesture.js',
    './gesture-core.js',
    './manifest.webmanifest',
    './assets/icon.svg',
    './vendor/three/three.module.min.js',
    './vendor/three/addons/controls/OrbitControls.js',
    './vendor/three/addons/controls/FlyControls.js',
    './js/animate.js',
    './js/api.js',
    './js/assets.js',
    './js/asteroids.js',
    './js/audio.js',
    './js/data.js',
    './js/ephemeris.js',
    './js/focus-ring.js',
    './js/focus.js',
    './js/gesture-control.js',
    './js/gesture-worker.js',
    './js/gyro-control.js',
    './js/input.js',
    './js/labels.js',
    './js/lights.js',
    './js/orbits.js',
    './js/panels.js',
    './js/planets.js',
    './js/stars.js',
    './js/state.js',
    './js/sun.js',
    './js/time.js',
    './js/tours.js',
    './js/utils.js',
];

function isMediaPipeAsset(pathname) {
    return pathname.includes('/vendor/mediapipe/');
}

function isStaticAsset(pathname) {
    return (
        pathname.includes('/vendor/three/') ||
        pathname.includes('/textures/') ||
        pathname.includes('/assets/')
    );
}

function canCacheResponse(req, response) {
    return Boolean(
        response &&
        response.status === 200 &&
        (!req || !req.headers || !req.headers.has('range')),
    );
}

self.addEventListener('install', (event) => {
    event.waitUntil(
        Promise.all([caches.open(SHELL_CACHE), caches.open(STATIC_CACHE)])
            .then(([shellCache, staticCache]) =>
                Promise.allSettled(
                    PRECACHE_URLS.map(async (relUrl) => {
                        const resolved = new URL(relUrl, self.location.href);
                        const req = new Request(resolved.href, {method: 'GET'});
                        const response = await fetch(req);
                        if (!canCacheResponse(req, response)) return;
                        const targetCache = isStaticAsset(resolved.pathname) ? staticCache : shellCache;
                        await targetCache.put(resolved.href, response);
                    }),
                ),
            )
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

    // 1) MediaPipe 大二进制（WASM / .task 模型）：独立桶永久 Cache-First
    if (isMediaPipeAsset(url.pathname)) {
        event.respondWith(
            caches.open(MEDIAPIPE_CACHE).then(async (cache) => {
                const cached = await cache.match(req, {ignoreSearch: true});
                if (cached) return cached;
                const response = await fetch(req);
                if (canCacheResponse(req, response)) {
                    cache.put(req, response.clone()).catch(() => {});
                }
                return response;
            }),
        );
        return;
    }

    // 2) Three.js / 行星纹理 / 图标资源：Stale-While-Revalidate
    if (isStaticAsset(url.pathname)) {
        event.respondWith(
            caches.open(STATIC_CACHE).then(async (cache) => {
                const cached = await cache.match(req, {ignoreSearch: true});
                const networkUpdate = fetch(req).then((response) => {
                    if (canCacheResponse(req, response)) {
                        cache.put(req, response.clone()).catch(() => {});
                    }
                    return response;
                });
                if (cached) {
                    event.waitUntil(networkUpdate.catch(() => {}));
                    return cached;
                }
                return networkUpdate;
            }),
        );
        return;
    }

    // 3) 应用外壳（HTML / CSS / JS / manifest）：Network-First + 3500ms 弱网超时回退
    const isNavigate = req.mode === 'navigate';
    const cacheKey = isNavigate ? NORMALIZED_INDEX_URL : new URL(url.pathname, self.location.origin).href;

    event.respondWith(
        caches.open(SHELL_CACHE).then(async (cache) => {
            const networkPromise = fetch(req).then((response) => {
                if (canCacheResponse(req, response)) {
                    cache.put(cacheKey, response.clone()).catch(() => {});
                }
                return response;
            });

            const fallbackLookup = async () => {
                const matched = await cache.match(cacheKey, {ignoreSearch: true});
                if (matched) return matched;
                if (isNavigate) {
                    const indexFallback = await cache.match(NORMALIZED_INDEX_URL, {ignoreSearch: true});
                    if (indexFallback) return indexFallback;
                }
                return null;
            };

            let timeoutId = null;
            const timeoutPromise = new Promise((resolve) => {
                timeoutId = setTimeout(() => resolve({timedOut: true}), SHELL_FETCH_TIMEOUT_MS);
            });

            try {
                const winner = await Promise.race([
                    networkPromise.then((response) => ({timedOut: false, response})),
                    timeoutPromise,
                ]);
                if (timeoutId !== null) clearTimeout(timeoutId);

                if (!winner.timedOut) {
                    return winner.response;
                }

                // 超过 3500ms 仍未响应：若本地已有外壳缓存则立即秒回退，后台继续静默刷新缓存
                const cached = await fallbackLookup();
                if (cached) {
                    event.waitUntil(networkPromise.catch(() => {}));
                    return cached;
                }
                return await networkPromise;
            } catch (err) {
                if (timeoutId !== null) clearTimeout(timeoutId);
                const cached = await fallbackLookup();
                if (cached) return cached;
                throw new Error('Offline and not in cache');
            }
        }),
    );
});

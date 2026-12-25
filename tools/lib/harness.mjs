// 冒烟测试共享工具：静态服务器 + 无头浏览器 + 日志采集 + 页面状态读取
// 依赖：playwright（npm install 安装的唯一开发依赖；优先使用 playwright-core，二者兼容）
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

let cachedChromium = null;
async function loadChromium() {
    if (cachedChromium) return cachedChromium;
    try {
        cachedChromium = (await import('playwright-core')).chromium;
    } catch {
        cachedChromium = (await import('playwright')).chromium;
    }
    return cachedChromium;
}

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.wasm': 'application/wasm',
    '.task': 'application/octet-stream',
    '.json': 'application/json; charset=utf-8',
    '.webmanifest': 'application/manifest+json; charset=utf-8'
};

// 启动一个只读静态服务器（默认随机端口），用于本地冒烟测试与开发预览
export async function startServer(root = ROOT, { port = 0 } = {}) {
    const resolvedRoot = path.resolve(root);
    const server = http.createServer((req, res) => {
        let pathname;
        try {
            pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
        } catch {
            res.writeHead(400);
            res.end('400');
            return;
        }
        const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
        const target = path.resolve(resolvedRoot, rel);
        if (target !== resolvedRoot && !target.startsWith(resolvedRoot + path.sep)) {
            res.writeHead(403);
            res.end('403');
            return;
        }
        fs.readFile(target, (err, data) => {
            if (err) {
                res.writeHead(404);
                res.end('404');
                return;
            }
            res.writeHead(200, { 'Content-Type': MIME[path.extname(target).toLowerCase()] || 'application/octet-stream' });
            res.end(data);
        });
    });
    await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
    const { port: actualPort } = server.address();
    return {
        url: `http://127.0.0.1:${actualPort}`,
        port: actualPort,
        close: () => new Promise((resolve) => server.close(resolve))
    };
}

// 启动无头浏览器：默认使用系统 Chrome，可用 SSG_CHANNEL=chromium 切换到 Chromium
// 假摄像头 + 软件 WebGL：不会访问真实摄像头，也不需要 GPU
export async function launchBrowser() {
    const chromium = await loadChromium();
    return chromium.launch({
        channel: process.env.SSG_CHANNEL || 'chrome',
        headless: true,
        args: [
            '--use-fake-device-for-media-stream',
            '--use-fake-ui-for-media-stream',
            '--autoplay-policy=no-user-gesture-required',
            '--enable-unsafe-swiftshader'
        ]
    });
}

// MediaPipe / TFLite 的已知无害日志（不同版本以 error 级别输出）
const BENIGN_CONSOLE = [/Created TensorFlow Lite XNNPACK delegate/i, /TFLite.*delegate/i];

// 打开页面并采集控制台错误 / 页面异常 / 请求失败；同时把关键事件收集到 window.__ssgEvents
export async function openPage(browser, { viewport = { width: 1280, height: 720 }, isMobile = false, hasTouch = false, deviceScaleFactor = 1 } = {}) {
    const context = await browser.newContext({ permissions: ['camera'], viewport, isMobile, hasTouch, deviceScaleFactor });
    await context.addInitScript(() => {
        // 冒烟脚本默认中文：避免无头环境 navigator.language=en-US 影响既有中文断言（?lang= 仍然优先）
        try {
            if (!localStorage.getItem('ssg-lang')) localStorage.setItem('ssg-lang', 'zh');
        } catch (error) { /* 忽略 */ }
        window.__ssgEvents = [];
        const names = ['ssg-gesture-state', 'ssg-time-state', 'ssg-load-progress', 'ssg-load-done', 'ssg-quality-state', 'ssg-scale-state', 'ssg-lang-state', 'ssg-cruise-state', 'ssg-focus-state', 'ssg-tour-state', 'ssg-compare-state', 'ssg-audio-state', 'ssg-gyro-state', 'ssg-fly-state'];
        for (const name of names) {
            window.addEventListener(name, (event) => window.__ssgEvents.push({ type: name, detail: event.detail }));
        }
    });
    const page = await context.newPage();
    const logs = { consoleErrors: [], pageErrors: [], failed: [], warnings: [] };
    page.on('console', (message) => {
        if (message.type() !== 'error') {
            if (message.type() === 'warning') logs.warnings.push(message.text());
            return;
        }
        const text = message.text();
        if (BENIGN_CONSOLE.some((pattern) => pattern.test(text))) return;
        logs.consoleErrors.push(text);
    });
    page.on('pageerror', (error) => logs.pageErrors.push(String(error)));
    page.on('requestfailed', (request) => logs.failed.push(`${request.url()} :: ${request.failure()?.errorText}`));
    return {
        context,
        page,
        logs,
        // 关闭前显式停止摄像头轨道：连续多场景时避免假摄像头设备被上一个上下文占用
        close: async () => {
            try {
                await page.evaluate(() => {
                    const video = document.getElementById('gesture-video');
                    const stream = video && video.srcObject;
                    if (stream && stream.getTracks) stream.getTracks().forEach((track) => track.stop());
                });
            } catch (error) { /* 页面可能已关闭 */ }
            await context.close();
        }
    };
}

// 读取页面关键状态（与 app 的 window.SSG / gestureState / __ssgDebug 契约一致）
export function readState(page) {
    return page.evaluate(() => {
        const g = window.gestureState;
        const d = window.__ssgDebug;
        const byId = (id) => document.getElementById(id);
        const text = (id) => byId(id)?.textContent ?? null;
        const visible = (id) => {
            const element = byId(id);
            if (!element) return null;
            const style = getComputedStyle(element);
            return style.display !== 'none' && style.visibility !== 'hidden';
        };
        const vec = () => new THREE.Vector3();
        const ring = d ? d.scene.children.find((o) => o.geometry && o.geometry.type === 'RingGeometry'
            && o.material && o.material.color && o.material.color.getHex() === 0x66ccff) : null;
        const jupiter = d?.planets?.[4];
        return {
            gesture: g ? {
                ready: g.ready, enabled: g.enabled, hands: g.hands, gestureType: g.gestureType,
                seq: g.seq, detectMs: Number(g.detectMs) || 0, confidence: Number(g.confidence) || 0,
                classifier: g.classifier || null, modelCategory: g.modelCategory || null
            } : null,
            cruise: window.SSG?.cruise?.isEnabled?.() ?? null,
            fullscreen: document.fullscreenElement !== null,
            textureTier: window.SSG?.texture?.tier ?? null,
            textureUrls: (() => {
                try {
                    return performance.getEntriesByType('resource')
                        .map((entry) => entry.name)
                        .filter((name) => name.includes('/textures/'))
                        .map((name) => new URL(name).pathname);
                } catch (error) {
                    return null;
                }
            })(),
            ssgGesture: window.ssgGesture ? { enabled: window.ssgGesture.isEnabled(), ready: window.ssgGesture.isReady() } : null,
            videoStreaming: !!byId('gesture-video')?.srcObject,
            status: text('gesture-status'),
            statusVisible: visible('gesture-status'),
            hudLabel: text('gesture-hud-label'),
            hudIcon: text('gesture-hud-icon'),
            loading: { visible: visible('loading'), text: text('loading-text'), raw: byId('loading')?.textContent?.slice(0, 80) ?? null },
            fps: text('fps'),
            time: window.SSG?.time ? window.SSG.time.getState() : null,
            scale: window.SSG?.scale ? window.SSG.scale.getMode() : null,
            earthAngle: d?.planets?.[2]?.pivot?.rotation.y ?? null,
            jupiter: jupiter ? { size: Number(jupiter.planet.scale.x.toFixed(2)), x: Number(jupiter.planet.position.x.toFixed(2)) } : null,
            moons: d?.planets?.map((item) => ({
                name: item.data?.name,
                size: Number(item.planet.scale.x.toFixed(3)),
                moons: (item.moons || []).map((moon) => ({
                    name: moon.name,
                    ratio: Number(moon.ratio),
                    orbit: Number(moon.orbitRadius),
                    period: Number(moon.periodSec),
                    meshScale: Number(moon.mesh.scale.x.toFixed(4)),
                    rotation: Number(moon.pivot.rotation.y.toFixed(4))
                }))
            })) ?? null,
            camJupiterDist: d ? d.camera.position.distanceTo(d.planets[4].planet.getWorldPosition(vec())) : null,
            camEarthDist: d ? d.camera.position.distanceTo(d.planets[2].planet.getWorldPosition(vec())) : null,
            targetEarthDist: d ? d.controls.target.distanceTo(d.planets[2].planet.getWorldPosition(vec())) : null,
            targetLen: d ? d.controls.target.length() : null,
            starHash: (() => {
                if (!d) return null;
                const points = d.scene.children.find(
                    (child) => child.type === 'Points' && child.geometry?.attributes?.position
                );
                const array = points?.geometry?.attributes?.position?.array;
                if (!array) return null;
                let hash = 0;
                for (let i = 0; i < 36; i++) hash = (hash * 31 + Math.round(array[i] * 1000000)) % 1000000007;
                return hash;
            })(),
            planetAngles: d ? d.planets.map((item) => Number(item.pivot.rotation.y.toFixed(6))) : null,
            // 自转轴（在世界惯性坐标系中）：正确实现下应恒指天极，不随公转或自转进动
            planetPoles: d
                ? d.planets.map((item) => {
                      const poleWorld = item.planet.localToWorld(new THREE.Vector3(0, 1, 0));
                      const originWorld = item.planet.getWorldPosition(new THREE.Vector3());
                      const pole = poleWorld.sub(originWorld).normalize();
                      return { x: +pole.x.toFixed(4), y: +pole.y.toFixed(4), z: +pole.z.toFixed(4) };
                  })
                : null,
        cameraPos: d ? { x: Number(d.camera.position.x.toFixed(2)), y: Number(d.camera.position.y.toFixed(2)), z: Number(d.camera.position.z.toFixed(2)) } : null,
            planetInfo: (() => {
                const panel = document.getElementById('planet-info');
                if (!panel || panel.style.display === 'none') return null;
                return document.getElementById('planet-info-name')?.textContent ?? '';
            })(),
            earthLabel: d ? {
                scale: Number(d.planets[2].label.scale.x.toFixed(3)),
                opacity: Number(Number(d.planets[2].label.material.opacity).toFixed(3)),
                visible: d.planets[2].label.visible
            } : null,
            ghost: d && d.flareGhosts && d.flareGhosts[0] ? {
                opacity: Number(Number(d.flareGhosts[0].material.opacity).toFixed(3)),
                visible: d.flareGhosts[0].visible
            } : null,
            dateText: document.getElementById('sim-date')?.textContent ?? null,
            dateTitle: document.getElementById('sim-date')?.getAttribute('title') ?? null,
            reverseActive: document.getElementById('time-reverse')?.classList.contains('is-active') ?? null,
            activeSpeed: document.querySelector('[data-speed].is-active')?.dataset.speed ?? null,
            lang: document.documentElement.lang,
            langButton: document.getElementById('lang-toggle')?.textContent ?? null,
            pauseText: document.getElementById('time-pause')?.textContent ?? null,
            infoTitle: document.getElementById('info')?.querySelector('h2')?.textContent ?? null,
            panelDetails: document.getElementById('planet-info-details')?.textContent ?? null,
            labelText: d?.planets?.[2]?.label?.userData?.text ?? null,
            ringVisible: ring ? ring.visible : null,
            els: {
                controls: !!byId('controls'), toggle: !!byId('gesture-toggle'), pause: !!byId('time-pause'),
                speed: !!byId('time-speed'), bar: !!byId('loading-bar'), hud: !!byId('gesture-hud'),
                scaleToggle: !!byId('scale-toggle'),
                cruise: !!byId('cruise-toggle'), screenshot: !!byId('screenshot-toggle'), fullscreen: !!byId('fullscreen-toggle'),
                speeds: Array.from(document.querySelectorAll('[data-speed]')).map((b) => b.dataset.speed),
                scales: Array.from(document.querySelectorAll('[data-scale]')).map((b) => b.dataset.scale)
            },
            localStorage: (() => {
                try { return { gesture: localStorage.getItem('ssg-gesture'), scale: localStorage.getItem('ssg-scale') }; }
                catch { return null; }
            })(),
            events: (window.__ssgEvents || []).slice(-80)
        };
    });
}

// 模拟页面可见性切换（无头环境下用属性覆盖 + 事件派发即可驱动应用的 visibilitychange 逻辑）
export function setHidden(page, hidden) {
    return page.evaluate((value) => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => value });
        document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
}

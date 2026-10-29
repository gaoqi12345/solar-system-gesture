#!/usr/bin/env node
// 浏览器冒烟测试：加载/时间控制/自动取景/手势开关/比例档/后台暂停/上下文恢复
//
// 用法：
//   node tools/smoke.mjs            快速档（约 60~90 秒）
//   node tools/smoke.mjs --long     追加"后台 60 秒释放摄像头 → 自动重连"场景（约 +70 秒）
// 环境变量：
//   SSG_CHANNEL=chromium            使用已安装的 Chromium（默认系统 Chrome）
import fs from 'node:fs';
import { startServer, launchBrowser, openPage, readState, setHidden } from './lib/harness.mjs';

const LONG = process.argv.includes('--long');
const checks = [];
const pageErrors = [];

function check(name, ok, detail = '') {
    const passed = !!ok;
    checks.push({ name, passed, detail });
    console.log(`${passed ? '  [ok]  ' : '  [FAIL]'} ${name}${detail ? `  [${detail}]` : ''}`);
}

function section(title) {
    console.log(`\n=== ${title} ===`);
}

const within = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
const approx = (value, target, tolerance) => within(value, target - tolerance, target + tolerance);

async function waitFor(page, predicate, { timeout = 25000, interval = 300 } = {}) {
    const deadline = Date.now() + timeout;
    let last = null;
    while (Date.now() < deadline) {
        last = await readState(page);
        if (predicate(last)) return last;
        await page.waitForTimeout(interval);
    }
    return last;
}

async function measureAngleRate(page, ms) {
    const before = await readState(page);
    await page.waitForTimeout(ms);
    const after = await readState(page);
    return (after.earthAngle - before.earthAngle) / (ms / 1000);
}

async function runScenario(name, fn, url = '/?debug=1&gesture=1', pageOptions = {}) {
    const { context, page, logs, close } = await openPage(browser, pageOptions);
    try {
        await page.goto(server.url + url, { waitUntil: 'load', timeout: 30000 });
        await fn(page, logs);
    } catch (error) {
        check(`${name}：场景执行`, false, String(error).slice(0, 160));
    } finally {
        pageErrors.push(
            ...logs.consoleErrors.map((t) => `[console:${name}] ${t}`),
            ...logs.pageErrors.map((t) => `[page:${name}] ${t}`)
        );
        await close();
    }
}

const server = await startServer();
const browser = await launchBrowser();

// ---------- 1. 加载与 UI 存在性 ----------
section('加载与 UI');
await runScenario('load', async (page) => {
    await waitFor(page, (s) => s.gesture && s.gesture.ready, { timeout: 30000 });
    // ui.js 会在 load-done 后短暂显示“完成”约 650ms 再隐藏，这里等它真正隐藏
    const state = await waitFor(
        page,
        (s) => s.events.some((e) => e.type === 'ssg-load-done') && s.loading.visible === false,
        { timeout: 25000 }
    );
    check('模型就绪', state.gesture?.ready === true);
    check('默认使用官方手势模型', state.gesture?.classifier === 'model', String(state.gesture?.classifier));
    check('加载完成事件', state.events.some((e) => e.type === 'ssg-load-done'));
    check('进度事件 ≥ 1', state.events.filter((e) => e.type === 'ssg-load-progress').length >= 1);
    check('加载层已隐藏', state.loading.visible === false);
    check('控制条/开关/暂停/速度/进度条元素齐全', state.els.controls && state.els.toggle && state.els.pause && state.els.speed && state.els.bar);
    check('速度档位 5 档', state.els.speeds.join(',') === '0.25,0.5,1,2,5', state.els.speeds.join(','));
    check('手势 HUD 元素存在', state.els.hud === true);
    check('debug 模式保留调试状态栏（HUD 有内容时不隐藏）', state.statusVisible === true, `visible=${state.statusVisible}`);
});

// ---------- 1b. 纹理 LOD ----------
section('纹理 LOD');
const textureFailed = (logs) => logs.failed.filter((line) => line.includes('/textures/'));
await runScenario(
    'textureDefault',
    async (page, logs) => {
        const state = await waitFor(
            page,
            (s) => s.textureTier !== null && s.events.some((e) => e.type === 'ssg-load-done'),
            { timeout: 30000 }
        );
        const urls = state.textureUrls || [];
        check('默认 1K WebP 纹理', state.textureTier === '1k', String(state.textureTier));
        check(
            '默认纹理全部走 textures/1k/*.webp',
            urls.length >= 11 && urls.every((url) => url.startsWith('/textures/1k/') && url.endsWith('.webp')),
            `${urls.length}:${urls[0] || '-'}`
        );
        check('纹理无加载失败', textureFailed(logs).length === 0, textureFailed(logs)[0] || '');
    },
    '/?nogesture=1&debug=1'
);
await runScenario(
    'textureForce2k',
    async (page) => {
        const state = await waitFor(
            page,
            (s) => s.textureTier !== null && s.events.some((e) => e.type === 'ssg-load-done'),
            { timeout: 30000 }
        );
        const urls = state.textureUrls || [];
        check('?tex=2k 强制 2K 纹理', state.textureTier === '2k' && urls.length >= 11, `${state.textureTier}:${urls.length}`);
        check('?tex=2k 请求全部在 textures/2k_', urls.every((url) => url.includes('/textures/2k_')), urls[0] || '-');
    },
    '/?nogesture=1&debug=1&tex=2k'
);
await runScenario(
    'textureMobile',
    async (page, logs) => {
        const state = await waitFor(
            page,
            (s) => s.textureTier !== null && s.events.some((e) => e.type === 'ssg-load-done'),
            { timeout: 30000 }
        );
        const urls = state.textureUrls || [];
        check('移动端默认 512 纹理', state.textureTier === '512', String(state.textureTier));
        check(
            '移动端纹理全部在 textures/512/*.webp',
            urls.length >= 11 && urls.every((url) => url.startsWith('/textures/512/') && url.endsWith('.webp')),
            `${urls.length}:${urls[0] || '-'}`
        );
        check('移动端纹理无 404', textureFailed(logs).length === 0, textureFailed(logs)[0] || '');
    },
    '/?nogesture=1&debug=1',
    { viewport: { width: 932, height: 430 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }
);

// ---------- 1c. 首屏预算 / 手势按需加载 ----------
section('首屏加载');
await runScenario(
    'firstLoad',
    async (page, logs) => {
        const state = await waitFor(page, (s) => s.events.some((e) => e.type === 'ssg-load-done'), {
            timeout: 30000,
        });
        const perf = await page.evaluate(() => {
            const entries = performance.getEntriesByType('resource');
            const names = entries.map((entry) => entry.name);
            return {
                bytes: entries.reduce((sum, entry) => sum + (entry.transferSize || 0), 0),
                model: names.some((name) => name.includes('gesture_recognizer.task')),
                wasm: names.some((name) => name.includes('.wasm')),
                visionBundle: names.some((name) => name.includes('vision_bundle')),
            };
        });
        check('首次访问不自动启用手势', state.gesture?.enabled === false && state.videoStreaming === false);
        check('首次访问不下载模型/wasm/视觉运行时', !perf.model && !perf.wasm && !perf.visionBundle,
            `model=${perf.model} wasm=${perf.wasm} bundle=${perf.visionBundle}`);
        check('首屏传输 ≤ 2MB', perf.bytes <= 2 * 1024 * 1024, `${(perf.bytes / 1024 / 1024).toFixed(2)}MB`);
        check('首屏无请求失败', logs.failed.length === 0, logs.failed[0] || '');
    },
    '/?debug=1'
);
await runScenario(
    'lazyEnable',
    async (page) => {
        await waitFor(page, (s) => s.events.some((e) => e.type === 'ssg-load-done'), { timeout: 30000 });
        const before = await readState(page);
        check('启用前未请求摄像头', before.videoStreaming === false);
        check('启用前模型未就绪', before.gesture?.ready === false);
        await page.click('#gesture-toggle');
        const after = await waitFor(page, (s) => s.gesture?.ready === true && s.ssgGesture?.enabled === true, {
            timeout: 30000,
        });
        check('点击后按需加载模型并开启', after?.gesture?.ready === true && after?.ssgGesture?.enabled === true);
        check('按需加载后写入偏好', after?.localStorage?.gesture === 'on', String(after?.localStorage?.gesture));
    },
    '/?debug=1'
);

// ---------- 2. 时间控制 ----------
section('时间控制');
await runScenario('time', async (page) => {
    await waitFor(page, (s) => s.gesture && s.gesture.ready, { timeout: 30000 });
    await page.waitForTimeout(1500);
    const rateNormal = await measureAngleRate(page, 3000);

    await page.click('#time-pause');
    await page.waitForTimeout(400);
    const ratePaused = await measureAngleRate(page, 2000);
    check('暂停后公转停止', Math.abs(ratePaused) < 0.02, `rate=${ratePaused.toFixed(4)}`);

    await page.click('#time-pause');
    await page.waitForTimeout(300);
    const speedButton = await page.$('[data-speed="2"]');
    if (speedButton) await speedButton.click();
    else await page.evaluate(() => window.SSG?.time?.setSpeed(2));
    await page.waitForTimeout(400);
    const rate2x = await measureAngleRate(page, 3000);
    check('2× 档接近两倍速', within(rate2x / rateNormal, 1.5, 2.5), `normal=${rateNormal.toFixed(3)} 2x=${rate2x.toFixed(3)}`);

    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('Space');
    await page.waitForTimeout(300);
    const pausedByKey = (await readState(page)).time?.paused === true;
    await page.keyboard.press('Space');
    await page.waitForTimeout(300);
    const resumedByKey = (await readState(page)).time?.paused === false;
    check('空格键暂停/继续', pausedByKey && resumedByKey);
});

// ---------- 3. 自动取景与复位 ----------
section('自动取景');
await runScenario('focus', async (page) => {
    await waitFor(page, (s) => s.gesture && s.gesture.ready, { timeout: 30000 });
    const ok = await page.evaluate(() => window.SSG?.camera?.focusByName?.('Earth') ?? null);
    check('focusByName 返回 true', ok === true);
    await page.waitForTimeout(4000);
    const focused = await readState(page);
    check('相机距离收敛到 半径×5', approx(focused.camEarthDist, 50, 8), `dist=${focused.camEarthDist?.toFixed(1)}`);
    check('注视点跟随目标', within(focused.targetEarthDist, 0, 6), `targetDist=${focused.targetEarthDist?.toFixed(1)}`);
    check('高亮环可见', focused.ringVisible === true);

    // 关闭信息面板应解除聚焦跟随，但保留当前机位（先暂停时间，排除行星公转带来的跟随位移）
    await page.evaluate(() => window.SSG.time.setPaused(true));
    await page.waitForTimeout(300);
    const beforeClose = await readState(page);
    await page.click('#planet-info-close');
    await page.waitForTimeout(600);
    const dismissed = await readState(page);
    check('关闭面板后隐藏信息', dismissed.planetInfo === null);
    check('关闭面板后解除聚焦环', dismissed.ringVisible === false);
    const cameraShift = Math.hypot(
        dismissed.cameraPos.x - beforeClose.cameraPos.x,
        dismissed.cameraPos.y - beforeClose.cameraPos.y,
        dismissed.cameraPos.z - beforeClose.cameraPos.z
    );
    check('关闭面板保留当前机位', cameraShift < 0.5, `shift=${cameraShift.toFixed(3)}`);

    await page.evaluate(() => window.SSG.camera.resetView());
    await page.waitForTimeout(3000);
    const reset = await readState(page);
    check('复位后注视点回到太阳', within(reset.targetLen, 0, 2), `len=${reset.targetLen?.toFixed(2)}`);
    check('复位后高亮环隐藏', reset.ringVisible === false);
});

// ---------- 3b. 可分享深链（?focus=&paused=） ----------
section('深链');
await runScenario(
    'deepLink',
    async (page, logs) => {
        const state = await waitFor(page, (s) => s.planetInfo === '地球' && s.time?.paused === true, {
            timeout: 30000,
        });
        await page.waitForTimeout(3500);
        const focused = await readState(page);
        check('?focus=Earth 自动取景', focused.planetInfo === '地球' && approx(focused.camEarthDist, 50, 12),
            `${focused.planetInfo} dist=${focused.camEarthDist?.toFixed(1)}`);
        check('?paused=1 初始暂停', focused.time?.paused === true);
        check('深链聚焦环可见', focused.ringVisible === true);
        check('深链页面无请求失败', logs.failed.length === 0, logs.failed[0] || '');
    },
    '/?focus=Earth&paused=1&debug=1&gesture=1'
);

// ---------- 3c. 巡航 / 截图 / 全屏 ----------
section('视图工具');
await runScenario(
    'viewTools',
    async (page) => {
        const loaded = await waitFor(page, (s) => s.cruise !== null && s.events.some((e) => e.type === 'ssg-load-done'), {
            timeout: 30000,
        });
        check('巡航/截图/全屏按钮齐全', loaded.els.cruise && loaded.els.screenshot && loaded.els.fullscreen);
        check('?cruise=1 自动开启巡航', loaded.cruise === true, String(loaded.cruise));
        const autoRotate = await page.evaluate(() => window.__ssgDebug.controls.autoRotate);
        check('巡航启用自动环绕', autoRotate === true);
        await page.waitForTimeout(800);
        const first = await readState(page);
        check('巡航首个目标是太阳', first.planetInfo === '太阳', String(first.planetInfo));

        const [download] = await Promise.all([
            page.waitForEvent('download', { timeout: 15000 }),
            page.click('#screenshot-toggle'),
        ]);
        const downloadPath = await download.path();
        const bytes = fs.readFileSync(downloadPath);
        const isPng = bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a';
        check('截图下载有效 PNG', isPng && bytes.length > 20000,
            `${download.suggestedFilename()} ${Math.round(bytes.length / 1024)}KB`);

        await page.click('#cruise-toggle');
        await page.waitForTimeout(300);
        const off = await readState(page);
        check('关闭巡航', off.cruise === false && (await page.evaluate(() => window.__ssgDebug.controls.autoRotate)) === false);

        await page.evaluate(() => document.activeElement?.blur());
        await page.keyboard.press('c');
        await page.waitForTimeout(300);
        const onKey = await readState(page);
        check('C 键切换巡航', onKey.cruise === true, String(onKey.cruise));
        if (LONG) {
            await page.waitForTimeout(10500);
            const next = await readState(page);
            check('巡航 10 秒后切换到下一目标（水星）', next.planetInfo === '水星', String(next.planetInfo));
        }

        const supported = await page.evaluate(() => document.fullscreenEnabled);
        check('浏览器支持全屏 API', supported === true);
        if (supported) {
            await page.click('#fullscreen-toggle');
            await page.waitForTimeout(600);
            check('全屏按钮进入全屏', (await readState(page)).fullscreen === true);
            await page.click('#fullscreen-toggle');
            await page.waitForTimeout(600);
            check('全屏按钮退出全屏', (await readState(page)).fullscreen === false);
        }
    },
    '/?cruise=1&nogesture=1&debug=1'
);

// ---------- 4. 手势开关（隐私）----------
section('手势开关');
await runScenario('gestureToggle', async (page) => {
    await waitFor(page, (s) => s.gesture && s.gesture.ready, { timeout: 30000 });
    const running = await readState(page);
    const seqA = running.gesture.seq;
    await page.waitForTimeout(1500);
    const seqB = (await readState(page)).gesture.seq;
    check('检测循环在运行（seq 递增）', seqB > seqA, `${seqA}→${seqB}`);

    await page.click('#gesture-toggle');
    await page.waitForTimeout(1500);
    const off = await readState(page);
    check('关闭后摄像头轨道已释放', off.videoStreaming === false);
    check('关闭后 ssgGesture 报告未运行', off.ssgGesture?.enabled === false);

    await page.click('#gesture-toggle');
    const on = await waitFor(page, (s) => s.ssgGesture?.enabled === true && s.videoStreaming === true, { timeout: 20000 });
    check('重新启用后摄像头恢复', on?.videoStreaming === true && on?.ssgGesture?.enabled === true);
    check('偏好写入 localStorage', on?.localStorage?.gesture === 'on', String(on?.localStorage?.gesture));
});

// ---------- 5. 行星比例档 ----------
section('行星比例');
await runScenario('scale-real', async (page) => {
    await page.evaluate(() => window.SSG.camera.resetView());
    await page.waitForTimeout(2500);
    const state = await readState(page);
    check('URL 参数 ?scale=real 生效', state.scale === 'real', String(state.scale));
    check('木星真实档体积 ≈27', approx(state.jupiter?.size, 27.3, 3), `size=${state.jupiter?.size}`);
    check('木星真实档距离 ≈160', approx(state.jupiter?.x, 159.7, 10), `x=${state.jupiter?.x}`);
}, '/?debug=1&scale=real');

await runScenario('scale-toggle', async (page) => {
    await waitFor(page, (s) => s.gesture && s.gesture.ready, { timeout: 30000 });
    const realBtn = await page.$('[data-scale="real"]');
    const stylizedBtn = await page.$('[data-scale="stylized"]');
    check('比例切换按钮存在', !!realBtn && !!stylizedBtn);
    if (realBtn) {
        await realBtn.click();
        await page.waitForTimeout(2500);
        const real = await readState(page);
        check('切到真实档后木星缩小/变远', real.jupiter && approx(real.jupiter.size, 27.3, 3) && approx(real.jupiter.x, 159.7, 10),
            `size=${real.jupiter?.size} x=${real.jupiter?.x}`);
        check('派发 ssg-scale-state 事件', real.events.some((e) => e.type === 'ssg-scale-state' && e.detail?.mode === 'real'));
        check('比例偏好写入 localStorage', real.localStorage?.scale === 'real', String(real.localStorage?.scale));
    }
    if (stylizedBtn) {
        await stylizedBtn.click();
        await page.waitForTimeout(2500);
        const stylized = await readState(page);
        check('切回示意档恢复原尺寸/位置', stylized.jupiter && approx(stylized.jupiter.size, 10, 0.8) && approx(stylized.jupiter.x, 200, 9),
            `size=${stylized.jupiter?.size} x=${stylized.jupiter?.x}`);
    }
});

// ---------- 6. 卫星系统 ----------
section('卫星系统');
await runScenario('moons', async (page) => {
    await waitFor(page, (s) => s.gesture && s.gesture.ready, { timeout: 30000 });
    const state = await readState(page);
    const byName = Object.fromEntries((state.moons || []).map((planet) => [planet.name, planet]));
    const expected = { Mercury: 0, Venus: 0, Earth: 1, Mars: 2, Jupiter: 4, Saturn: 1, Uranus: 0, Neptune: 1 };
    const counts = Object.entries(expected).map(([name, n]) => `${name}=${byName[name]?.moons?.length ?? '?'}/${n}`);
    check('卫星数量分布正确（共 9 颗）', Object.entries(expected).every(([name, n]) => (byName[name]?.moons?.length ?? -1) === n), counts.join(' '));

    const bandFor = (size) => Math.max(4.0, Math.min(4.6, 50 / size));
    let orbitOk = true;
    let periodOk = true;
    const detail = [];
    for (const planet of state.moons || []) {
        const moons = planet.moons || [];
        if (!moons.length) continue;
        const hi = bandFor(planet.size);
        for (let i = 0; i < moons.length; i++) {
            const moon = moons[i];
            const inBand = moon.orbit >= 1.95 && moon.orbit <= hi + 0.02;
            const ordered = i === 0 || moon.orbit > moons[i - 1].orbit;
            if (!inBand || !ordered) {
                orbitOk = false;
                detail.push(`${planet.name}/${moon.name}=${moon.orbit}(hi=${hi.toFixed(2)})`);
            }
            const abs = Math.abs(moon.period);
            // 内快外慢：索引增大（更外层）周期应更长；相位符号只影响方向（海卫一逆行）
            if (!(abs >= 6 && abs <= 90) || (i > 0 && !(abs > Math.abs(moons[i - 1].period)))) periodOk = false;
        }
    }
    check('轨道在局部带内且严格递增', orbitOk, detail.join(' '));
    check('周期 6~90s 且内快外慢', periodOk);

    const moon = byName.Earth?.moons?.[0];
    check('月球尺寸比例接近真实（0.267±0.02）', !!moon && Math.abs(moon.ratio - 0.267) <= 0.02, `ratio=${moon?.ratio}`);
    const titan = byName.Saturn?.moons?.[0];
    check('土卫六在土星环之外（>1.5R）', !!titan && titan.orbit > 1.5, `orbit=${titan?.orbit}`);
    const triton = byName.Neptune?.moons?.[0];
    check('海卫一为逆行（负周期）', !!triton && triton.period < 0, `period=${triton?.period}`);
    check('卫星尺寸比例均在下限~上限内（0.10~0.30）', (state.moons || []).every((planet) => (planet.moons || []).every((m) => m.ratio >= 0.099 && m.ratio <= 0.301)));

    // 比例档切换后轨道带/保序仍成立（带随母星显示半径变化）
    await page.evaluate(() => window.SSG.scale.setMode('real'));
    await page.waitForTimeout(3500);
    const real = await readState(page);
    const systems = (real.moons || []).filter((planet) => (planet.moons || []).length > 0);
    const realOk = systems.length === 5 && systems.every((planet) => {
        const hi = bandFor(planet.size);
        return (planet.moons || []).every((m, i, arr) => m.orbit >= 1.95 && m.orbit <= hi + 0.02 && (i === 0 || m.orbit > arr[i - 1].orbit));
    });
    check('真实档下轨道带与保序仍成立', realOk, systems.map((planet) => `${planet.name}(R=${planet.size})`).join(' '));
    await page.evaluate(() => window.SSG.scale.setMode('stylized'));
});

// ---------- 7. 卫星公转（角度随时间推进、内快外慢、海卫一逆行） ----------
section('卫星公转');
await runScenario('moonMotion', async (page) => {
    await waitFor(page, (s) => s.gesture && s.gesture.ready, { timeout: 30000 });
    const before = await readState(page);
    await page.waitForTimeout(3000);
    const after = await readState(page);
    const jupiterMoons = (state) => (state.moons || []).find((planet) => planet.name === 'Jupiter')?.moons || [];
    const b = jupiterMoons(before);
    const a = jupiterMoons(after);
    const deltas = a.map((moon, index) => moon.rotation - b[index].rotation);
    check('木星系 4 颗卫星均在公转', deltas.length === 4 && deltas.every((d) => d > 0.005), deltas.map((d) => d.toFixed(3)).join('/'));
    check('内圈角速度 > 外圈', deltas.every((d, i) => i === 0 || d < deltas[i - 1]), deltas.map((d) => d.toFixed(3)).join('/'));
    const tritonBefore = (before.moons || []).find((planet) => planet.name === 'Neptune')?.moons?.[0];
    const tritonAfter = (after.moons || []).find((planet) => planet.name === 'Neptune')?.moons?.[0];
    check('海卫一逆行（角度减小）', tritonBefore && tritonAfter && tritonAfter.rotation < tritonBefore.rotation,
        `${tritonBefore?.rotation} → ${tritonAfter?.rotation}`);
});

// ---------- 8. 手势 HUD 映射（用测试替身驱动 ui.js 的映射逻辑） ----------
section('手势 HUD 映射');
await runScenario('hudMapping', async (page) => {
    await waitFor(page, (s) => s.gesture && s.gesture.ready, { timeout: 30000 });
    // 先确认非 debug 页面在 HUD 活跃时会隐藏状态栏
    const hideCheck = await (async () => {
        const other = await browser.newContext({ permissions: ['camera'], viewport: { width: 1280, height: 720 } });
        const otherPage = await other.newPage();
        await otherPage.goto(`${server.url}/?gesture=1`, { waitUntil: 'load', timeout: 30000 });
        await otherPage.waitForTimeout(9000);
        const visible = await otherPage.evaluate(() => {
            const element = document.getElementById('gesture-status');
            return element ? getComputedStyle(element).display !== 'none' : null;
        });
        await other.close();
        return visible;
    })();
    check('非 debug 下 HUD 活跃时隐藏状态栏', hideCheck === false);

    // 关闭真实检测循环，避免它覆盖测试数据；然后用测试替身让 HUD 认为手势在运行
    await page.evaluate(() => {
        if (window.ssgGesture && window.ssgGesture.isEnabled()) window.ssgGesture.disable();
    });
    await page.waitForTimeout(600);
    await page.evaluate(() => {
        window.ssgGesture.isEnabled = () => true;
        const g = window.gestureState;
        g.ready = true;
    });
    const cases = [
        { hands: 1, type: 'point', label: '前进' },
        { hands: 1, type: 'fist', label: '后退' },
        { hands: 1, type: 'open', label: '旋转' },
        { hands: 1, type: 'two', label: '查看信息' },
        { hands: 1, type: 'pinch', label: '选择行星' },
        { hands: 1, type: 'thumbsUp', label: '重置视图' },
        { hands: 1, type: 'unknown', label: '识别中' },
        { hands: 2, type: 'unknown', label: '双手缩放' },
        { hands: 0, type: 'unknown', label: '未检测到手' }
    ];
    const bad = [];
    for (const item of cases) {
        await page.evaluate((payload) => {
            const g = window.gestureState;
            g.ready = true;
            g.enabled = payload.hands > 0;
            g.hands = payload.hands;
            g.gestureType = payload.type;
        }, item);
        await page.waitForTimeout(250);
        const label = await page.evaluate(() => document.getElementById('gesture-hud-label')?.textContent ?? '');
        if (!label.includes(item.label)) bad.push(`${item.type}/${item.hands}→${label}`);
    }
    check('8 种状态映射正确', bad.length === 0, bad.join(' '));
});

// ---------- 9. 捏合选择（main.js 沿触发路径，用假 gestureState 驱动） ----------
section('捏合选择');
await runScenario('pinchSelect', async (page) => {
    await waitFor(page, (s) => s.gesture && s.gesture.ready, { timeout: 30000 });
    // 先聚焦地球（确定性目标），再手动隐藏信息面板，验证捏合能重新选中它
    await page.evaluate(() => window.SSG.camera.focusByName('Earth'));
    await page.waitForTimeout(3500);
    await page.evaluate(() => { document.getElementById('planet-info').style.display = 'none'; });
    const before = await readState(page);
    check('初始未显示信息面板', before.planetInfo === null, String(before.planetInfo));
    // 首帧只对齐信号（不触发动作），先喂一个普通样本
    await page.evaluate(() => {
        const g = window.gestureState;
        g.ready = true;
        g.enabled = true;
        g.hands = 1;
        g.gestureType = 'point';
        g.dtMs = 33;
        g.seq = g.seq + 1;
    });
    await page.waitForTimeout(300);
    await page.evaluate(() => {
        const g = window.gestureState;
        g.ready = true;
        g.enabled = true;
        g.hands = 1;
        g.gestureType = 'pinch';
        g.pinch = true;
        g.confidence = 0.9;
        g.dtMs = 33;
        g.seq = g.seq + 1;
    });
    await page.waitForTimeout(1200);
    const after = await readState(page);
    check('捏合沿触发选中前方目标（地球）并显示信息', after.planetInfo === '地球', String(after.planetInfo));
    await page.evaluate(() => { window.gestureState.enabled = false; });
    await page.waitForTimeout(300);
}, '/?nogesture=1&debug=1');

// ---------- 10. 快捷键 [ ] R G ----------
section('快捷键');
await runScenario('shortcuts', async (page) => {
    await waitFor(page, (s) => s.gesture && s.gesture.ready, { timeout: 30000 });
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press(']');
    await page.waitForTimeout(250);
    const speed2 = (await readState(page)).time?.speed;
    await page.keyboard.press(']');
    await page.waitForTimeout(250);
    const speed5 = (await readState(page)).time?.speed;
    await page.keyboard.press('[');
    await page.waitForTimeout(250);
    const speedBack = (await readState(page)).time?.speed;
    check('] 加速到 2×/5×、[ 回落到 2×', speed2 === 2 && speed5 === 5 && speedBack === 2, `${speed2}/${speed5}/${speedBack}`);

    await page.evaluate(() => window.SSG.camera.focusByName('Earth'));
    await page.waitForTimeout(1200);
    await page.keyboard.press('r');
    await page.waitForTimeout(2500);
    const targetLen = (await readState(page)).targetLen;
    check('R 回到太阳（注视点归零）', within(targetLen, 0, 2), `len=${targetLen}`);

    await page.evaluate(() => window.SSG.camera.focusByName('Earth'));
    await page.waitForTimeout(1200);
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(1000);
    const nextPlanet = await readState(page);
    check('→ 切换到下一个行星（火星）', nextPlanet.planetInfo === '火星', String(nextPlanet.planetInfo));

    await page.keyboard.press('Escape');
    await page.waitForTimeout(2500);
    const escaped = await readState(page);
    check('Esc 退出聚焦回太阳', within(escaped.targetLen, 0, 2) && escaped.planetInfo === null,
        `len=${escaped.targetLen} info=${escaped.planetInfo}`);

    await page.keyboard.press('g');
    const enabled = await waitFor(page, (s) => s.ssgGesture?.enabled === true, { timeout: 25000 });
    await page.keyboard.press('g');
    await page.waitForTimeout(800);
    const disabled = await readState(page);
    check('G 切换手势开关', enabled?.ssgGesture?.enabled === true && disabled.ssgGesture?.enabled === false);
    check('键盘启用不写入偏好（?nogesture=1）', disabled.localStorage?.gesture === null, String(disabled.localStorage?.gesture));
}, '/?nogesture=1&debug=1');

// ---------- 11. 真实档 × 聚焦（期望距离随显示半径变化） ----------
section('真实档聚焦');
await runScenario('scaleFocus', async (page) => {
    await waitFor(page, (s) => s.gesture && s.gesture.ready, { timeout: 30000 });
    await page.waitForTimeout(1500);
    await page.evaluate(() => window.SSG.camera.focusByName('Jupiter'));
    await page.waitForTimeout(5000);
    const state = await readState(page);
    check('真实档聚焦木星距离 ≈ 27.3×5', approx(state.camJupiterDist, 136.5, 14), `dist=${state.camJupiterDist?.toFixed(1)}`);
}, '/?scale=real&debug=1');

// ---------- 12. 时间倒放与模拟日期 ----------
section('时间倒放与模拟日期');
await runScenario('reverse', async (page) => {
    await waitFor(page, (s) => s.gesture && s.gesture.ready, { timeout: 30000 });
    await page.evaluate(() => window.SSG.time.setSpeed(1));
    await page.waitForTimeout(1200);
    const forwardRate = await measureAngleRate(page, 2500);
    const before = await readState(page);

    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press('x');
    await page.waitForTimeout(400);
    const reversed = await readState(page);
    const reverseRate = await measureAngleRate(page, 2500);
    const after = await readState(page);

    check('X 切换倒放（速度为负）', reversed.time?.speed < 0, `speed=${reversed.time?.speed}`);
    check('倒放按钮高亮', reversed.reverseActive === true);
    check('倒放时速度档位按绝对值高亮', reversed.activeSpeed === '1', String(reversed.activeSpeed));
    check('倒放后公转反向', reverseRate < -0.05, `fwd=${forwardRate.toFixed(3)} rev=${reverseRate.toFixed(3)}`);
    check('模拟日期随倒放回退', Number(after.time?.simDays) < Number(before.time?.simDays),
        `${Number(before.time?.simDays).toFixed(2)} → ${Number(after.time?.simDays).toFixed(2)}`);
    check('日期文本格式正确', /^\d{4}-\d{2}-\d{2}$/.test(after.dateText || ''), String(after.dateText));

    await page.evaluate(() => window.SSG.time.setSpeed(5));
    await page.waitForTimeout(300);
    const fastA = await readState(page);
    await page.waitForTimeout(2500);
    const fastB = await readState(page);
    const dateA = fastA.dateText;
    const dateB = fastB.dateText;
    const simDeltaDays = Number(fastB.time?.simDays) - Number(fastA.time?.simDays);
    check('5× 下模拟日期推进', dateA !== dateB, `${dateA} → ${dateB}`);
    // 2.5 秒 × 5 倍速 × (365.25 天 / 1000 模拟秒) ≈ 4.57 天（防止换算系数写错量级）
    check('模拟日期推进速率正确（2.5s@5× ≈ 4.6 天）', simDeltaDays >= 3.0 && simDeltaDays <= 6.5,
        `Δ=${simDeltaDays.toFixed(2)} 天`);
    await page.evaluate(() => window.SSG.time.setSpeed(1));
});

// ---------- 13. 行星标签 LOD ----------
section('行星标签 LOD');
await runScenario('labelLod', async (page) => {
    await waitFor(page, (s) => s.gesture && s.gesture.ready, { timeout: 30000 });
    await page.evaluate(() => window.SSG.camera.focusByName('Earth'));
    await page.waitForTimeout(4000);
    const near = await readState(page);
    check('近距离标签缩小到下限附近', near.earthLabel && near.earthLabel.scale >= 3.4 && near.earthLabel.scale <= 6,
        `scale=${near.earthLabel?.scale}`);

    await page.evaluate(() => {
        const debug = window.__ssgDebug;
        debug.controls.dispatchEvent({ type: 'start' }); // 清除聚焦跟随
        const offset = debug.camera.position.clone().sub(debug.controls.target);
        debug.camera.position.copy(debug.controls.target).add(offset.multiplyScalar(5));
    });
    await page.waitForTimeout(900);
    const far = await readState(page);
    check('远距离标签变大且不超上限', far.earthLabel && far.earthLabel.scale > near.earthLabel.scale && far.earthLabel.scale <= 34.1,
        `scale=${far.earthLabel?.scale}`);
    check('标签透明度合法', far.earthLabel && far.earthLabel.opacity >= 0 && far.earthLabel.opacity <= 1,
        `opacity=${far.earthLabel?.opacity}`);
});

// ---------- 14. 镜头光晕边缘淡出 ----------
section('光晕边缘淡出');
await runScenario('flareEdge', async (page) => {
    await page.waitForTimeout(3000);
    const centered = await readState(page);
    check('太阳居中时光晕满强度可见', centered.ghost && centered.ghost.visible === true && centered.ghost.opacity >= 0.9,
        `opacity=${centered.ghost?.opacity}`);

    await page.evaluate(() => {
        const debug = window.__ssgDebug;
        debug.controls.target.set(42, 0, 0);
        debug.camera.position.set(0, 0, 60);
    });
    await page.waitForTimeout(1200);
    const nearEdge = await readState(page);
    check('太阳接近屏幕边缘时光晕淡出', nearEdge.ghost && nearEdge.ghost.visible === true
        && nearEdge.ghost.opacity > 0.1 && nearEdge.ghost.opacity < 0.95, `opacity=${nearEdge.ghost?.opacity}`);

    await page.evaluate(() => {
        const debug = window.__ssgDebug;
        debug.controls.target.set(90, 0, 0);
        debug.camera.position.set(0, 0, 60);
    });
    await page.waitForTimeout(1200);
    const offScreen = await readState(page);
    check('太阳移出画面后光晕隐藏', offScreen.ghost && offScreen.ghost.visible === false && offScreen.ghost.opacity <= 0.05,
        `visible=${offScreen.ghost?.visible} opacity=${offScreen.ghost?.opacity}`);
});

// ---------- 15. 手势扩展：👍 重置 / 滑动切换行星 / 双手旋转调速 ----------
section('手势扩展');
await runScenario('gestureExtras', async (page) => {
    await waitFor(page, (s) => s.gesture && s.gesture.ready, { timeout: 30000 });
    const setGesture = (patch) => page.evaluate((payload) => {
        const g = window.gestureState;
        Object.assign(g, { ready: true, enabled: true, hands: 1, dtMs: 33, confidence: 0.9 }, payload);
        g.seq = g.seq + 1;
    }, patch);

    // 首帧对齐（不触发动作）
    await page.evaluate(() => window.SSG.camera.focusByName('Earth'));
    await page.waitForTimeout(2500);
    await setGesture({ gestureType: 'point', swipe: 0, dial: 0 });
    await page.waitForTimeout(400);
    const primed = await readState(page);
    check('首帧只对齐、不触发滑动', primed.planetInfo === '地球', String(primed.planetInfo));

    // 滑动切换：left → 下一个（火星）
    await setGesture({ gestureType: 'point', swipe: 1, swipeDir: 'left' });
    await page.waitForTimeout(900);
    const next1 = await readState(page);
    check('向左滑动切换到下一个行星', next1.planetInfo === '火星', String(next1.planetInfo));
    // right → 上一个（地球）
    await setGesture({ gestureType: 'point', swipe: 2, swipeDir: 'right' });
    await page.waitForTimeout(900);
    const prev1 = await readState(page);
    check('向右滑动切换到上一个行星', prev1.planetInfo === '地球', String(prev1.planetInfo));

    // 双手旋转调速：1 → 2 → 1
    const beforeSpeed = (await readState(page)).time?.speed;
    await setGesture({ hands: 2, gestureType: 'unknown', dial: 1, dialStep: 1 });
    await page.waitForTimeout(500);
    const faster = (await readState(page)).time?.speed;
    await setGesture({ hands: 2, gestureType: 'unknown', dial: 2, dialStep: -1 });
    await page.waitForTimeout(500);
    const slower = (await readState(page)).time?.speed;
    check('双手旋转按档位调速（+1 → 2×，-1 → 1×）', beforeSpeed === 1 && faster === 2 && slower === 1,
        `${beforeSpeed} → ${faster} → ${slower}`);

    // 👍 重置视图
    await page.evaluate(() => window.SSG.camera.focusByName('Jupiter'));
    await page.waitForTimeout(2000);
    await setGesture({ hands: 1, gestureType: 'thumbsUp' });
    await page.waitForTimeout(400);
    // 手势模式会接管相机；松手（禁用）后聚焦目标才会被 lerp 到太阳
    await page.evaluate(() => { window.gestureState.enabled = false; });
    await page.waitForTimeout(1600);
    const reset = await readState(page);
    check('竖拇指重置视图（注视点回到太阳）', within(reset.targetLen, 0, 2) && reset.planetInfo === null,
        `len=${reset.targetLen} info=${reset.planetInfo}`);
}, '/?nogesture=1&debug=1');

// ---------- 16. 点击卫星查看信息 ----------
section('卫星点击');
await runScenario('moonClick', async (page) => {
    await waitFor(page, (s) => s.gesture && s.gesture.ready, { timeout: 30000 });
    await page.evaluate(() => window.SSG.camera.focusByName('Jupiter'));
    await page.waitForTimeout(3200);
    // 用页面内射线自检：找到"射线确实命中该卫星"的角位，再按其屏幕坐标点击
    const target = await page.evaluate(() => {
        const debug = window.__ssgDebug;
        const jupiter = debug.planets[4];
        const moon = jupiter.moons[0];
        const raycaster = new THREE.Raycaster();
        const meshes = [];
        debug.planets.forEach((planet) => {
            meshes.push(planet.planet);
            (planet.moons || []).forEach((item) => meshes.push(item.mesh));
        });
        if (debug.sun) meshes.push(debug.sun);
        const names = new Map();
        debug.planets.forEach((planet) => {
            names.set(planet.planet, planet.data?.name || 'planet');
            (planet.moons || []).forEach((item) => names.set(item.mesh, item.name));
        });
        if (debug.sun) names.set(debug.sun, 'Sun');
        for (let i = 0; i < 48; i++) {
            moon.pivot.rotation.y = (i / 48) * Math.PI * 2;
            moon.pivot.updateWorldMatrix(true, true);
            const projected = moon.mesh.getWorldPosition(new THREE.Vector3()).project(debug.camera);
            if (projected.z > 1 || Math.abs(projected.x) > 0.92 || Math.abs(projected.y) > 0.92) continue;
            // 该像素的最上层元素必须是 canvas（避免点到打开的信息面板/控制条等 UI）
            const px = (projected.x + 1) / 2 * window.innerWidth;
            const py = (1 - projected.y) / 2 * window.innerHeight;
            const topElement = document.elementFromPoint(px, py);
            if (!topElement || topElement.tagName !== 'CANVAS') continue;
            raycaster.setFromCamera({ x: projected.x, y: projected.y }, debug.camera);
            const hits = raycaster.intersectObjects(meshes);
            if (hits.length && hits[0].object === moon.mesh) {
                window.SSG.time.setPaused(true); // 冻结仿真，保证点击时卫星仍在原位
                return { x: projected.x, y: projected.y, angle: moon.pivot.rotation.y, px: px, py: py };
            }
        }
        return null;
    });
    if (!target) {
        check('找到可点击的卫星屏幕位置', false, '48 个角位均未通过射线自检');
    } else {
        const viewport = page.viewportSize();
        const clickX = (target.x + 1) / 2 * viewport.width;
        const clickY = (1 - target.y) / 2 * viewport.height;
        await page.mouse.click(clickX, clickY);
        await page.waitForTimeout(1200);
        const state = await readState(page);
        // 失败时给出同一位置的射线命中诊断
        let hitDetail = '';
        if (state.planetInfo !== '木卫一') {
            hitDetail = await page.evaluate((ndc) => {
                const debug = window.__ssgDebug;
                const raycaster = new THREE.Raycaster();
                const meshes = [];
                const names = new Map();
                debug.planets.forEach((planet) => {
                    meshes.push(planet.planet);
                    names.set(planet.planet, planet.data?.name || 'planet');
                    (planet.moons || []).forEach((item) => { meshes.push(item.mesh); names.set(item.mesh, item.name); });
                });
                if (debug.sun) { meshes.push(debug.sun); names.set(debug.sun, 'Sun'); }
                raycaster.setFromCamera({ x: ndc.x, y: ndc.y }, debug.camera);
                const hits = raycaster.intersectObjects(meshes);
                return hits.slice(0, 3).map((hit) => names.get(hit.object) || '?').join('>') || 'no-hit';
            }, target);
        }
        check('点击卫星显示其信息面板', state.planetInfo === '木卫一',
            `${state.planetInfo} @ ${clickX.toFixed(0)},${clickY.toFixed(0)}${hitDetail ? ` 射线=${hitDetail}` : ''}`);
    }
    await page.evaluate(() => window.SSG.time.setPaused(false));
});

// ---------- 17. 移动端触屏 ----------
section('移动端触屏');
{
    const context = await browser.newContext({ permissions: ['camera'], viewport: { width: 390, height: 844 }, hasTouch: true });
    const page = await context.newPage();
    const logs = { consoleErrors: [], pageErrors: [] };
    page.on('console', (message) => {
        if (message.type() !== 'error') return;
        const text = message.text();
        // MediaPipe / TFLite 的无害日志（不同版本以 error 级别输出）
        if (/Created TensorFlow Lite XNNPACK delegate|TFLite.*delegate/i.test(text)) return;
        logs.consoleErrors.push(text);
    });
    page.on('pageerror', (error) => logs.pageErrors.push(String(error)));
    try {
        await page.goto(`${server.url}/?debug=1`, { waitUntil: 'load', timeout: 30000 });
        await page.waitForTimeout(9000);
        const coarse = await page.evaluate(() => window.matchMedia('(pointer: coarse)').matches);
        const sizes = await page.evaluate(() => ({
            pause: document.getElementById('time-pause').getBoundingClientRect().height,
            toggle: document.getElementById('gesture-toggle').getBoundingClientRect().height,
            touchAction: getComputedStyle(document.querySelector('#container canvas')).touchAction
        }));
        check('画布禁用浏览器默认触摸手势（touch-action:none）', sizes.touchAction === 'none', sizes.touchAction);
        check('触屏媒体查询生效且按钮热区 ≥40px', coarse === true && sizes.pause >= 39 && sizes.toggle >= 39,
            `coarse=${coarse} pause=${sizes.pause.toFixed(1)} toggle=${sizes.toggle.toFixed(1)}`);

        const beforeDrag = await readState(page);
        const client = await context.newCDPSession(page);
        await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 200, y: 420 }] });
        for (let i = 1; i <= 8; i++) {
            await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 200 + i * 10, y: 420 + i * 3 }] });
            await page.waitForTimeout(30);
        }
        await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await page.waitForTimeout(600);
        const afterDrag = await readState(page);
        const moved = beforeDrag.cameraPos && afterDrag.cameraPos
            && (Math.abs(afterDrag.cameraPos.x - beforeDrag.cameraPos.x) > 0.01
                || Math.abs(afterDrag.cameraPos.y - beforeDrag.cameraPos.y) > 0.01
                || Math.abs(afterDrag.cameraPos.z - beforeDrag.cameraPos.z) > 0.01);
        check('触摸拖拽可旋转相机', moved === true,
            `${JSON.stringify(beforeDrag.cameraPos)} → ${JSON.stringify(afterDrag.cameraPos)}`);

        await page.evaluate(() => window.SSG.camera.focusByName('Earth'));
        await page.waitForTimeout(2500);
        const closeBox = await page.evaluate(() => {
            const button = document.getElementById('planet-info-close');
            const rect = button.getBoundingClientRect();
            return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2, visible: rect.width > 0 };
        });
        if (closeBox.visible) {
            await page.touchscreen.tap(closeBox.x, closeBox.y);
            await page.waitForTimeout(600);
        }
        const closed = await readState(page);
        check('移动端点击关闭按钮可隐藏信息面板', closed.planetInfo === null, String(closed.planetInfo));
        check('移动端无控制台/页面错误', logs.consoleErrors.length === 0 && logs.pageErrors.length === 0,
            [...logs.consoleErrors, ...logs.pageErrors].slice(0, 3).join(' | '));
    } catch (error) {
        check('移动端触屏场景执行', false, String(error).slice(0, 160));
    } finally {
        try {
            await page.evaluate(() => {
                const video = document.getElementById('gesture-video');
                const stream = video && video.srcObject;
                if (stream && stream.getTracks) stream.getTracks().forEach((track) => track.stop());
            });
        } catch (error) { /* ignore */ }
        await context.close();
    }
}

// ---------- 18. i18n（英文界面 + 语言切换） ----------
section('i18n');
await runScenario('i18n', async (page) => {
    await waitFor(page, (s) => s.gesture && s.gesture.ready, { timeout: 30000 });
    // 等首帧检测样本到来，状态栏从 Ready 变为“无手”提示
    const en = await waitFor(page, (s) => /No hands/.test(s.status || ''), { timeout: 15000 });
    check('?lang=en 生效', en.lang === 'en', String(en.lang));
    check('标题为英文', en.infoTitle === 'Solar System', String(en.infoTitle));
    check('暂停按钮为英文', /Pause/.test(en.pauseText || ''), String(en.pauseText));
    check('模拟日期 tooltip 为英文', /Simulated date/.test(en.dateTitle || ''), String(en.dateTitle));
    check('行星标签重绘为英文', en.labelText === 'Earth', String(en.labelText));
    check('手势状态为英文', /No hands/.test(en.status || ''), String(en.status));

    await page.evaluate(() => window.SSG.camera.focusByName('Earth'));
    await page.waitForTimeout(2500);
    const panel = await readState(page);
    check('信息面板为英文', panel.planetInfo === 'Earth' && /Equatorial radius/.test(panel.panelDetails || ''),
        `${panel.planetInfo} | ${(panel.panelDetails || '').slice(0, 30)}`);
    check('无字典键泄漏', !/\b(info|gesture|hud|controls|unit)\.[a-zA-Z]/.test(panel.panelDetails || ''));

    // 英文界面不应残留任何中文（语言按钮本身显示“中文”属预期，排除）
    const cjkLeak = await page.evaluate(() => {
        const leaks = [];
        ['info', 'controls', 'gesture-help', 'gesture-panel'].forEach((id) => {
            const element = document.getElementById(id);
            if (!element) return;
            const clone = element.cloneNode(true);
            const toggle = clone.querySelector('#lang-toggle');
            if (toggle) toggle.remove();
            const text = (clone.textContent || '').replace(/\s+/g, ' ').trim();
            const match = text.match(/[\u4e00-\u9fff][^|]*/);
            if (match) leaks.push(`${id}: ${match[0].slice(0, 24)}`);
        });
        return leaks;
    });
    check('英文界面无中文残留', cjkLeak.length === 0, cjkLeak.join(' | '));

    await page.click('#lang-toggle');
    await page.waitForTimeout(900);
    const zh = await readState(page);
    check('切回中文（标题/标签/面板同步）', zh.lang === 'zh-CN' && zh.infoTitle === '太阳系' && zh.labelText === '地球' && zh.planetInfo === '地球',
        `${zh.lang} | ${zh.infoTitle} | ${zh.labelText} | ${zh.planetInfo}`);
    check('语言按钮显示可切换语言', (zh.langButton || '').trim().length > 0, String(zh.langButton));
    check('语言切换事件派发', zh.events.some((e) => e.type === 'ssg-lang-state'));
}, '/?lang=en&debug=1&gesture=1');

// ---------- 19. 确定性 seed（视觉回归基础） ----------
section('确定性 seed');
await runScenario(
    'seed',
    async (page) => {
        const loadAndRead = async (url) => {
            await page.goto(`${server.url}${url}`, { waitUntil: 'load', timeout: 30000 });
            await waitFor(page, (s) => s.starHash !== null, { timeout: 30000 });
            await page.waitForTimeout(500);
            return readState(page);
        };
        const seededA = await loadAndRead('/?seed=7&nogesture=1&debug=1');
        const seededB = await loadAndRead('/?seed=7&nogesture=1&debug=1');
        check('相同 seed：星空分布一致', seededA.starHash === seededB.starHash, `${seededA.starHash} vs ${seededB.starHash}`);
        const plainA = await loadAndRead('/?nogesture=1&debug=1');
        const plainB = await loadAndRead('/?nogesture=1&debug=1');
        check('无 seed：随机分布不同', plainA.starHash !== plainB.starHash, `${plainA.starHash} vs ${plainB.starHash}`);
    },
    '/?nogesture=1&debug=1'
);

// ---------- 20. 性能预算（宽松阈值，捕捉灾难性回归） ----------
section('性能预算');
await runScenario('perf', async (page) => {
    await waitFor(page, (s) => s.gesture && s.gesture.ready, { timeout: 30000 });
    await page.waitForTimeout(4000);
    const state = await readState(page);
    const fps = Number(String(state.fps || '').replace(/[^0-9.]/g, '')) || 0;
    check('帧率 ≥ 25（软件渲染环境）', fps >= 25, `fps=${fps}`);
    check('单帧检测耗时 ≤ 20ms', (state.gesture?.detectMs ?? 99) <= 20, `detectMs=${state.gesture?.detectMs}`);
});

// ---------- 21. 自转轴稳定性（倾斜组） ----------
section('自转轴');
await runScenario('tilt', async (page) => {
    await waitFor(page, (s) => s.gesture && s.gesture.ready, { timeout: 30000 });
    await page.waitForTimeout(1500);
    const before = await readState(page);
    await page.waitForTimeout(2500);
    const after = await readState(page);
    let worst = 1;
    let worstName = '';
    for (let i = 0; i < before.planetPoles.length; i++) {
        const a = before.planetPoles[i];
        const b = after.planetPoles[i];
        const dot = a.x * b.x + a.y * b.y + a.z * b.z;
        if (dot < worst) {
            worst = dot;
            worstName = (before.moons?.[i]?.name) || String(i);
        }
    }
    check('极点不随自转进动（倾斜组生效）', worst > 0.999, `min dot=${worst.toFixed(6)} ${worstName}`);
    const uranus = before.planetPoles[6];
    check('天王星轴向 ≈98°（|y| 很小）', uranus && Math.abs(uranus.y) < 0.25, `pole.y=${uranus?.y}`);
});

// ---------- 22. 后台暂停/恢复 ----------
section('后台暂停');
await runScenario('visibility', async (page) => {
    await waitFor(page, (s) => s.gesture && s.gesture.ready, { timeout: 30000 });
    await page.waitForTimeout(1500);
    await setHidden(page, true);
    await page.waitForTimeout(500);
    const hiddenA = await readState(page);
    await page.waitForTimeout(2500);
    const hiddenB = await readState(page);
    check('后台时检测冻结（seq 不变）', hiddenB.gesture.seq - hiddenA.gesture.seq <= 1, `${hiddenA.gesture.seq}→${hiddenB.gesture.seq}`);
    check('后台时手势状态清零', hiddenB.gesture.enabled === false && hiddenB.gesture.hands === 0);
    check('后台短时间内摄像头保留', hiddenB.videoStreaming === true);

    await setHidden(page, false);
    await page.waitForTimeout(3000);
    const resumed = await readState(page);
    check('返回前台后检测恢复', resumed.gesture.seq - hiddenB.gesture.seq > 5, `seq +${resumed.gesture.seq - hiddenB.gesture.seq}`);
});

// ---------- 7. WebGL 上下文丢失/恢复 ----------
section('上下文恢复');
await runScenario('contextLoss', async (page) => {
    await page.waitForTimeout(3000);
    await page.evaluate(() => {
        document.querySelector('#container canvas').dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    });
    await page.waitForTimeout(700);
    const lost = await readState(page);
    check('丢失时显示提示', lost.loading.visible === true && (lost.loading.raw || '').includes('图形上下文丢失'), String(lost.loading.raw).slice(0, 40));
    await page.evaluate(() => {
        document.querySelector('#container canvas').dispatchEvent(new Event('webglcontextrestored', { cancelable: true }));
    });
    await page.waitForTimeout(2500);
    const recovered = await readState(page);
    check('恢复后提示隐藏', recovered.loading.visible === false);
    check('恢复后仍在渲染（FPS 更新）', /FPS: \d+/.test(recovered.fps || ''), String(recovered.fps));
}, '/?nogesture=1&debug=1');

// ---------- 8.（--long）后台 60 秒释放摄像头 → 自动重连 ----------
if (LONG) {
    section('后台 60 秒释放摄像头（长档）');
    await runScenario('visibilityRelease', async (page) => {
        await waitFor(page, (s) => s.gesture && s.gesture.ready, { timeout: 30000 });
        await setHidden(page, true);
        await page.waitForTimeout(62000);
        const released = await readState(page);
        check('长后台后释放摄像头', released.videoStreaming === false && released.ssgGesture?.enabled === false);
        await setHidden(page, false);
        const restored = await waitFor(page, (s) => s.ssgGesture?.enabled === true && s.videoStreaming === true, { timeout: 20000 });
        check('返回前台自动重连', restored?.videoStreaming === true && restored?.ssgGesture?.enabled === true);
        check('自动重连不写入偏好', restored?.localStorage?.gesture === null, String(restored?.localStorage?.gesture));
    });
}

// ---------- 汇总 ----------
await browser.close();
await server.close();

const failed = checks.filter((c) => !c.passed);
console.log('\n=== 全局错误 ===');
if (pageErrors.length === 0) {
    console.log('  [ok]  无控制台错误 / 页面异常');
} else {
    for (const message of [...new Set(pageErrors)].slice(0, 12)) console.log(`  [FAIL] ${message}`);
}
console.log(`\n结果：${checks.length - failed.length}/${checks.length} 通过（${LONG ? '长档' : '快速档'}）`);
if (failed.length > 0) {
    console.log('失败项：');
    for (const item of failed) console.log(`  [FAIL] ${item.name} ${item.detail}`);
}
process.exit(failed.length > 0 || pageErrors.length > 0 ? 1 : 0);

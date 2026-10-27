#!/usr/bin/env node
// 浏览器冒烟测试：加载/时间控制/自动取景/手势开关/比例档/后台暂停/上下文恢复
//
// 用法：
//   node tools/smoke.mjs            快速档（约 60~90 秒）
//   node tools/smoke.mjs --long     追加"后台 60 秒释放摄像头 → 自动重连"场景（约 +70 秒）
// 环境变量：
//   SSG_CHANNEL=chromium            使用已安装的 Chromium（CI 默认系统 Chrome）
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

async function runScenario(name, fn, url = '/?debug=1') {
    const { context, page, logs } = await openPage(browser);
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
        await context.close();
    }
}

const server = await startServer();
const browser = await launchBrowser();

// ---------- 1. 加载与 UI 存在性 ----------
section('加载与 UI');
await runScenario('load', async (page) => {
    await waitFor(page, (s) => s.gesture && s.gesture.ready, { timeout: 30000 });
    const state = await waitFor(page, (s) => s.events.some((e) => e.type === 'ssg-load-done'), { timeout: 20000 });
    check('模型就绪', state.gesture?.ready === true);
    check('加载完成事件', state.events.some((e) => e.type === 'ssg-load-done'));
    check('进度事件 ≥ 1', state.events.filter((e) => e.type === 'ssg-load-progress').length >= 1);
    check('加载层已隐藏', state.loading.visible === false);
    check('控制条/开关/暂停/速度/进度条元素齐全', state.els.controls && state.els.toggle && state.els.pause && state.els.speed && state.els.bar);
    check('速度档位 5 档', state.els.speeds.join(',') === '0.25,0.5,1,2,5', state.els.speeds.join(','));
    check('手势 HUD 元素存在', state.els.hud === true);
});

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

    await page.evaluate(() => window.SSG.camera.resetView());
    await page.waitForTimeout(3000);
    const reset = await readState(page);
    check('复位后注视点回到太阳', within(reset.targetLen, 0, 2), `len=${reset.targetLen?.toFixed(2)}`);
    check('复位后高亮环隐藏', reset.ringVisible === false);
});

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

// ---------- 7. 后台暂停/恢复 ----------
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

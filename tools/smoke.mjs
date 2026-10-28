#!/usr/bin/env node
// 浏览器冒烟测试：加载/时间控制/自动取景/手势开关/比例档/后台暂停/上下文恢复
//
// 用法：
//   node tools/smoke.mjs            快速档（约 60~90 秒）
//   node tools/smoke.mjs --long     追加"后台 60 秒释放摄像头 → 自动重连"场景（约 +70 秒）
// 环境变量：
//   SSG_CHANNEL=chromium            使用已安装的 Chromium（默认系统 Chrome）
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
    check('debug 模式保留调试状态栏（HUD 有内容时不隐藏）', state.statusVisible === true, `visible=${state.statusVisible}`);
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
        await otherPage.goto(`${server.url}/`, { waitUntil: 'load', timeout: 30000 });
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

// ---------- 15. 后台暂停/恢复 ----------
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

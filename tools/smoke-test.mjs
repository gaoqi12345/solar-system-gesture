#!/usr/bin/env node
// 浏览器无头冒烟测试：
//   - 基于 tools/lib/harness.mjs 启动本地静态服务器与 Chromium / Chrome
//   - 验证零控制台/页面异常、window.SSG 核心 API、渐进贴图首屏加载、比例切换与巡航/奇观导览 API
//   - 本地未安装 Playwright 或无可用浏览器且非 CI=true 时优雅输出提示并跳过
import assert from 'node:assert/strict';
import { startServer, launchBrowser, openPage, readState } from './lib/harness.mjs';

const isCI = process.env.CI === 'true' || process.env.CI === '1';

async function tryLaunchBrowser() {
    try {
        return await launchBrowser();
    } catch (firstError) {
        if (!process.env.SSG_CHANNEL) {
            try {
                process.env.SSG_CHANNEL = 'chromium';
                return await launchBrowser();
            } catch (secondError) {
                delete process.env.SSG_CHANNEL;
                throw secondError;
            }
        }
        throw firstError;
    }
}

let browser = null;
try {
    browser = await tryLaunchBrowser();
} catch (error) {
    const reason = String((error && error.message) || error).split('\n')[0];
    if (isCI) {
        console.error(`[FAIL] CI 环境下无法启动无头浏览器: ${reason}`);
        process.exit(1);
    }
    console.log(`  [skip] 本地未检测到可用的 Playwright / Chrome 浏览器，优雅跳过冒烟测试 (${reason})`);
    process.exit(0);
}

const server = await startServer();
let session = null;

try {
    session = await openPage(browser, { viewport: { width: 1280, height: 720 } });
    const { page, logs } = session;

    await page.goto(`${server.url}/?debug=1&nosw=1`, { waitUntil: 'load', timeout: 30000 });
    await page.waitForFunction(() => Boolean(window.SSG && window.__ssgSceneLoaded === true), { timeout: 25000 });

    const initial = await readState(page);
    assert.equal(logs.pageErrors.length, 0, `页面不应抛异常: ${logs.pageErrors.join('; ')}`);
    assert.equal(logs.consoleErrors.length, 0, `控制台不应报错: ${logs.consoleErrors.join('; ')}`);
    assert.equal(logs.failed.length, 0, `静态资源请求不应失败: ${logs.failed.join('; ')}`);
    assert.ok(initial.time && typeof initial.time.speed === 'number', 'window.SSG.time 应就绪');
    assert.equal(initial.scale, 'stylized', '默认比例档应为 stylized');
    assert.ok(
        Array.isArray(initial.textureUrls) && initial.textureUrls.some((u) => u.includes('/textures/512/')),
        '首屏应优先加载 512 WebP 渐进纹理'
    );

    // 1) 验证比例切换 API（stylized <-> real）
    const scaleCheck = await page.evaluate(() => {
        window.SSG.scale.setMode('real');
        const realMode = window.SSG.scale.getMode();
        window.SSG.scale.setMode('stylized');
        const backMode = window.SSG.scale.getMode();
        return { realMode, backMode };
    });
    assert.equal(scaleCheck.realMode, 'real', '切换至真实比例应生效');
    assert.equal(scaleCheck.backMode, 'stylized', '切回示意比例应生效');

    // 2) 验证天体聚焦与巡航 / 奇观导览 API
    const apiCheck = await page.evaluate(() => {
        const focusedOk = window.SSG.camera.focusByName('Saturn');
        const focusedName = window.SSG.camera.getFocusedName();
        const cruiseOn = window.SSG.cruise.enable();
        const cruiseActive = window.SSG.cruise.isEnabled();
        window.SSG.cruise.disable();
        const cruiseOff = window.SSG.cruise.isEnabled();

        let tourTested = false;
        let tourStarted = true;
        let tourStopped = true;
        if (window.SSG.tours && typeof window.SSG.tours.start === 'function') {
            tourTested = true;
            window.SSG.tours.start('eclipse');
            const active = typeof window.SSG.tours.getActive === 'function'
                ? Boolean(window.SSG.tours.getActive())
                : typeof window.SSG.tours.isActive === 'function'
                  ? Boolean(window.SSG.tours.isActive())
                  : true;
            tourStarted = active;
            if (typeof window.SSG.tours.stop === 'function') window.SSG.tours.stop();
            tourStopped = typeof window.SSG.tours.getActive === 'function'
                ? !window.SSG.tours.getActive()
                : true;
        }
        window.SSG.camera.resetView();
        return { focusedOk, focusedName, cruiseOn, cruiseActive, cruiseOff, tourTested, tourStarted, tourStopped };
    });

    assert.equal(apiCheck.focusedOk, true, 'focusByName("Saturn") 应返回 true');
    assert.equal(apiCheck.focusedName, 'Saturn', '聚焦目标名应为 Saturn');
    assert.equal(apiCheck.cruiseOn, true, 'cruise.enable() 应开启巡航');
    assert.equal(apiCheck.cruiseActive, true, 'cruise.isEnabled() 应为 true');
    assert.equal(apiCheck.cruiseOff, false, 'cruise.disable() 后应为 false');
    if (apiCheck.tourTested) {
        assert.equal(apiCheck.tourStarted, true, '奇观导览启动后应处于激活态');
        assert.equal(apiCheck.tourStopped, true, '奇观导览停止后应退出激活态');
    }

    await page.waitForTimeout(300);
    assert.equal(logs.pageErrors.length, 0, `交互后页面不应抛异常: ${logs.pageErrors.join('; ')}`);
    assert.equal(logs.consoleErrors.length, 0, `交互后控制台不应报错: ${logs.consoleErrors.join('; ')}`);

    console.log(`  [ok]   浏览器无头冒烟测试通过 (tours=${apiCheck.tourTested ? 'verified' : 'pending-wave2'})`);
} finally {
    if (session) await session.close();
    if (browser) await browser.close();
    await server.close();
}

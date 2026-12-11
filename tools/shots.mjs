#!/usr/bin/env node
// 截图工具：输出到 tools/output/
//   desktop.png     桌面（手势速查展开）
//   mobile.png      移动端 390×844
//   loading.png     加载中（延迟纹理以捕获进度态）
//   scale-real.png  真实比例档（拉远机位以完整展示整个系统）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer, launchBrowser, openPage } from './lib/harness.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUTPUT = path.join(ROOT, 'tools', 'output');
fs.mkdirSync(OUTPUT, { recursive: true });

const server = await startServer();
const browser = await launchBrowser();

// 桌面（展开手势速查）
{
    const { context, page, close } = await openPage(browser, { viewport: { width: 1440, height: 900 } });
    await page.goto(`${server.url}/`, { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(8000);
    await page.click('#gesture-help-toggle').catch(() => { });
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUTPUT, 'desktop.png') });
    await close();
}

// 英文界面（桌面，用于核对长文案布局）
{
    const { context, page, close } = await openPage(browser, { viewport: { width: 1440, height: 900 } });
    await page.goto(`${server.url}/?lang=en`, { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(8000);
    await page.click('#gesture-help-toggle').catch(() => { });
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUTPUT, 'desktop-en.png') });
    await close();
}

// 移动端
{
    const { context, page, close } = await openPage(browser, { viewport: { width: 390, height: 844 } });
    await page.goto(`${server.url}/`, { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(8000);
    await page.screenshot({ path: path.join(OUTPUT, 'mobile.png') });
    await close();
}

// 加载中（延迟两个纹理，捕获进度条中间态；兼容 512/1k WebP 与 2k JPEG）
{
    const { context, page, close } = await openPage(browser);
    await context.route('**/textures/**/*neptune*', async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 9000));
        route.continue();
    });
    await context.route('**/textures/**/*uranus*', async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 5000));
        route.continue();
    });
    page.goto(`${server.url}/`, { waitUntil: 'load', timeout: 30000 }).catch(() => { });
    await page.waitForTimeout(6000);
    await page.screenshot({ path: path.join(OUTPUT, 'loading.png') });
    await close();
}

// 真实比例档（?scale=real）：自动拉远机位，直到最外轨道完整落入画面（NDC 自检）
{
    const { context, page, close } = await openPage(browser, { viewport: { width: 1600, height: 1000 } });
    await page.goto(`${server.url}/?debug=1&scale=real`, { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(9000);
    // 文档图：隐藏调试模式下的状态栏（其内容已由手势 HUD 呈现）
    await page.addStyleTag({ content: '#gesture-status { display: none !important; }' });
    const fit = await page.evaluate(() => {
        window.SSG.camera.resetView();
        const debug = window.__ssgDebug;
        const outer = Math.max(...debug.planets.map((item) => item.realDistance));
        const base = debug.camera.position.clone().sub(debug.controls.target);
        const candidates = [2.2, 2.6, 3.0, 3.4, 3.8, 4.2, 4.6, 5.0, 5.6];
        for (const factor of candidates) {
            debug.camera.position.copy(debug.controls.target).add(base.clone().multiplyScalar(factor));
            debug.camera.lookAt(debug.controls.target);
            debug.camera.updateMatrixWorld(true);
            let fits = true;
            for (let i = 0; i < 24; i++) {
                const angle = (i / 24) * Math.PI * 2;
                const point = new THREE.Vector3(Math.cos(angle) * outer, 0, Math.sin(angle) * outer);
                point.project(debug.camera);
                if (Math.abs(point.x) > 0.94 || Math.abs(point.y) > 0.94 || point.z > 1) {
                    fits = false;
                    break;
                }
            }
            if (fits) return { factor, outer };
        }
        return { factor: candidates[candidates.length - 1], outer };
    });
    console.log(`  真实档机位系数 ${fit.factor}（外轨半径 ${fit.outer.toFixed(1)}）`);
    await page.waitForTimeout(2500);
    await page.screenshot({ path: path.join(OUTPUT, 'scale-real.png') });
    await close();
}

// 卫星特写（聚焦木星；清掉聚焦高亮环，并固定四颗卫星角位以便示意）
{
    const { context, page, close } = await openPage(browser, { viewport: { width: 1600, height: 1000 } });
    await page.goto(`${server.url}/?debug=1`, { waitUntil: 'load', timeout: 30000 });
    await page.waitForTimeout(9000);
    await page.addStyleTag({ content: '#gesture-status { display: none !important; }' });
    await page.evaluate(() => {
        window.SSG.camera.focusByName('Jupiter');
    });
    await page.waitForTimeout(3000);
    await page.evaluate(() => {
        const debug = window.__ssgDebug;
        // 拉近到能同时看到四条卫星轨道
        const offset = debug.camera.position.clone().sub(debug.controls.target);
        debug.camera.position.copy(debug.controls.target).add(offset.multiplyScalar(1.75));
        // 清掉聚焦状态（隐藏高亮环、停止跟随），不影响当前机位
        debug.controls.dispatchEvent({ type: 'start' });
        // 固定卫星角位，避免某颗恰好被木星遮住
        const moons = debug.planets[4].moons || [];
        const angles = [0.35, 1.95, 3.45, 5.05];
        moons.forEach((moon, index) => {
            moon.pivot.rotation.y = angles[index] ?? index * 1.5;
        });
    });
    await page.waitForTimeout(900);
    await page.screenshot({ path: path.join(OUTPUT, 'moons.png') });
    await close();
}

await browser.close();
await server.close();
console.log(`截图已保存到 ${OUTPUT}`);

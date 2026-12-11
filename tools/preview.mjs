#!/usr/bin/env node
// 重新生成 README 头图 / og:image：assets/preview.png
// （聚焦地球展示高亮环与信息面板；隐藏演示用 UI 外壳）
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer, launchBrowser, openPage } from './lib/harness.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUTPUT = path.join(ROOT, 'assets', 'preview.png');

const server = await startServer();
const browser = await launchBrowser();
const { context, page, close } = await openPage(browser, { viewport: { width: 1600, height: 1000 } });

await page.goto(`${server.url}/?debug=1`, { waitUntil: 'load', timeout: 30000 });
await page.waitForTimeout(9000);
await page.evaluate(() => window.SSG.camera.focusByName('Earth'));
await page.waitForTimeout(3500);
await page.addStyleTag({
    content: '#gesture-panel, #gesture-help, #top-right-tools, #controls, #fps, .shortcut-hint { display: none !important; }'
});
await page.waitForTimeout(300);
await page.screenshot({ path: OUTPUT, type: 'png' });

await close();
await browser.close();
await server.close();
console.log(`已生成: ${OUTPUT}`);

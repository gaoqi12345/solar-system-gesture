// E2E 视觉基线：截图 canvas（不含 DOM 覆盖层）并做像素对比。
//
// 用法：
//   node tools/visual-baseline.mjs            # 生成/更新基线（tools/baseline/*.png）
//   node tools/visual-baseline.mjs --check    # 与基线对比，超出容差则退出码 1
//   node tools/visual-baseline.mjs --check --max-changed=0.01 --max-mean=2
//
// 确定性来源：
//   - ?seed=7 固定星空/轨道粒子随机数；?scale=stylized 固定行星尺寸
//   - 暂停模拟时间后冻结 requestAnimationFrame，手动设置行星/卫星角度与相机
//   - 隐藏镜头光晕（屏幕空间 lerp 平滑，跨帧收敛不适合逐像素对比）
//   - pixelRatio=1 + 固定视口 1280x720，与 deviceScaleFactor 无关
import fs from 'node:fs';
import path from 'node:path';
import { startServer, launchBrowser, openPage, readState, ROOT } from './lib/harness.mjs';

const BASELINE_DIR = path.join(ROOT, 'tools', 'baseline');
const VIEWPORT = { width: 1280, height: 720 };
const PAGE_URL = '/?seed=7&nogesture=1&debug=1&lang=zh&scale=stylized&noadapt=1&tex=1k';

const args = process.argv.slice(2);
const CHECK = args.includes('--check');
const flag = (name, fallback) => {
    const hit = args.find((arg) => arg.startsWith(`--${name}=`));
    return hit ? Number(hit.split('=')[1]) : fallback;
};
const MAX_CHANGED = flag('max-changed', 0.01); // 允许变化的像素占比（文字/AA 有少量亚像素抖动）
const MAX_MEAN = flag('max-mean', 1.0); // 全图平均通道差（0~255）
const PIXEL_THRESHOLD = flag('pixel-threshold', 16); // 单像素任一通道差超过该值算"变化"

const VIEWS = [
    {
        name: 'overview',
        // 全景：相机固定，行星/卫星角度固定
        setup: { camera: [0, 150, 430], target: [0, 0, 0] },
    },
    {
        name: 'earth',
        setup: { focus: 'Earth', offset: [26, 14, 30], scaleRadius: 5 },
    },
    {
        name: 'saturn',
        setup: { focus: 'Saturn', offset: [48, 20, 56], scaleRadius: 5 },
    },
];

function waitForState(page, predicate, timeout = 30000) {
    return (async () => {
        const started = Date.now();
        let last = null;
        while (Date.now() - started < timeout) {
            last = await readState(page);
            if (predicate(last)) return last;
            await page.waitForTimeout(150);
        }
        return last;
    })();
}

async function captureViews(page) {
    // 1) 冻结动画循环：替换 rAF 后，最后一帧执行完不再调度
    await page.evaluate(() => {
        window.requestAnimationFrame = () => 0;
    });
    await page.waitForTimeout(150);

    // 2) 固定画布像素比与尺寸
    await page.evaluate((viewport) => {
        const d = window.__ssgDebug;
        d.renderer.setPixelRatio(1);
        d.renderer.setSize(viewport.width, viewport.height);
    }, VIEWPORT);

    const shots = [];
    for (const view of VIEWS) {
        const dataUrl = await page.evaluate(({ view, viewport }) => {
            const d = window.__ssgDebug;
            const THREE = window.THREE;
            window.SSG.time.setPaused(true);
            window.SSG.camera.resetView();

            // 固定行星/卫星姿态（暂停后这些值不再变化）
            d.planets.forEach((item, index) => {
                item.pivot.rotation.y = 0.4 + index * 0.55;
                item.planet.rotation.y = 0.2 + index * 0.3;
                if (item.clouds) item.clouds.rotation.y = 0.1 * index;
                item.moons.forEach((moon, moonIndex) => {
                    moon.pivot.rotation.y = 0.5 + moonIndex * 0.8;
                });
            });
            if (d.sun) d.sun.rotation.y = 0.3;

            // 光晕是屏幕空间平滑插值，逐像素对比不稳定 -> 关闭
            d.flareSprites.forEach((entry) => {
                entry.sprite.visible = false;
            });

            let target;
            let cameraPos;
            if (view.setup.focus) {
                const index = d.planets.findIndex((item) => item.data.name === view.setup.focus);
                const planet = d.planets[index];
                target = planet.planet.getWorldPosition(new THREE.Vector3());
                const radius = Math.max(planet.planet.getWorldScale(new THREE.Vector3()).x, 0.001);
                const distance = radius * view.setup.scaleRadius;
                const offset = new THREE.Vector3(...view.setup.offset).normalize().multiplyScalar(distance);
                cameraPos = target.clone().add(offset);
            } else {
                target = new THREE.Vector3(...view.setup.target);
                cameraPos = new THREE.Vector3(...view.setup.camera);
            }

            d.controls.enabled = false;
            d.controls.target.copy(target);
            d.camera.position.copy(cameraPos);
            d.camera.lookAt(target);
            d.camera.updateMatrixWorld(true);

            // 标签按距离计算尺寸/透明度（正常在 animate 中每帧更新，冻结后手动同步一次）
            d.planets.forEach((item) => {
                const labelWorld = item.label.getWorldPosition(new THREE.Vector3());
                const labelDistance = d.camera.position.distanceTo(labelWorld);
                const size = Math.min(34, Math.max(3.5, labelDistance * 0.06));
                item.label.scale.set(size, size * 0.25, 1);
                const alpha =
                    Math.min(1, Math.max(0, (labelDistance - 25) / 20)) *
                    Math.min(1, Math.max(0, (1200 - labelDistance) / 400));
                item.label.material.opacity = alpha;
                item.label.visible = alpha > 0.02;
            });

            d.renderer.render(d.scene, d.camera);
            // 直接读取 WebGL canvas（不含 DOM 控制条等覆盖层），避免 UI 改版污染视觉基线
            return d.renderer.domElement.toDataURL('image/png');
        }, { view, viewport: VIEWPORT });

        const base64 = String(dataUrl || '').split(',')[1] || '';
        const buffer = Buffer.from(base64, 'base64');
        if (!buffer.length) throw new Error(`截图失败: ${view.name}`);
        shots.push({ name: view.name, buffer });
        console.log(`  captured ${view.name}.png (${Math.round(buffer.length / 1024)} KB)`);
    }
    return shots;
}

async function diffPages(page, baselineBuffer, currentBuffer, threshold) {
    const stats = await page.evaluate(
        async ({ a, b, threshold: cut }) => {
            const load = (base64) =>
                new Promise((resolve, reject) => {
                    const image = new Image();
                    image.onload = () => resolve(image);
                    image.onerror = () => reject(new Error('image decode failed'));
                    image.src = 'data:image/png;base64,' + base64;
                });
            const [left, right] = await Promise.all([load(a), load(b)]);
            if (left.width !== right.width || left.height !== right.height) {
                return { sizeMismatch: true, left: [left.width, left.height], right: [right.width, right.height] };
            }
            const width = left.width;
            const height = left.height;
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            ctx.drawImage(left, 0, 0);
            const pixelsA = ctx.getImageData(0, 0, width, height).data;
            ctx.clearRect(0, 0, width, height);
            ctx.drawImage(right, 0, 0);
            const pixelsB = ctx.getImageData(0, 0, width, height).data;

            let sum = 0;
            let max = 0;
            let changed = 0;
            for (let i = 0; i < pixelsA.length; i += 4) {
                const dr = Math.abs(pixelsA[i] - pixelsB[i]);
                const dg = Math.abs(pixelsA[i + 1] - pixelsB[i + 1]);
                const db = Math.abs(pixelsA[i + 2] - pixelsB[i + 2]);
                const pixelMax = Math.max(dr, dg, db);
                sum += (dr + dg + db) / 3;
                if (pixelMax > max) max = pixelMax;
                if (pixelMax > cut) changed++;
            }
            const pixels = width * height;
            return { mean: sum / pixels, max, changedRatio: changed / pixels, pixels };
        },
        {
            a: baselineBuffer.toString('base64'),
            b: currentBuffer.toString('base64'),
            threshold,
        }
    );
    return stats;
}

const server = await startServer();
const browser = await launchBrowser();
const { context, page, logs, close } = await openPage(browser, { viewport: VIEWPORT, deviceScaleFactor: 1 });

try {
    await page.goto(server.url + PAGE_URL, { waitUntil: 'load', timeout: 30000 });
    const loaded = await waitForState(
        page,
        (state) => state.textureTier !== null && state.events.some((event) => event.type === 'ssg-load-done'),
        30000
    );
    if (!loaded?.textureTier) throw new Error('页面未完成加载');
    await page.waitForTimeout(500); // earthNight 等异步纹理

    const shots = await captureViews(page);

    if (!CHECK) {
        fs.mkdirSync(BASELINE_DIR, { recursive: true });
        for (const shot of shots) fs.writeFileSync(path.join(BASELINE_DIR, `${shot.name}.png`), shot.buffer);
        fs.writeFileSync(
            path.join(BASELINE_DIR, 'meta.json'),
            JSON.stringify(
                {
                    seed: 7,
                    viewport: VIEWPORT,
                    url: PAGE_URL,
                    views: VIEWS.map((view) => view.name),
                },
                null,
                2
            ) + '\n'
        );
        console.log(`\n基线已更新：${path.relative(ROOT, BASELINE_DIR)}（${shots.length} 张）`);
        process.exitCode = 0;
    } else {
        const diffPage = await context.newPage();
        let failed = 0;
        for (const shot of shots) {
            const baselinePath = path.join(BASELINE_DIR, `${shot.name}.png`);
            if (!fs.existsSync(baselinePath)) {
                console.error(`[FAIL] ${shot.name}: 缺少基线文件（先运行 node tools/visual-baseline.mjs）`);
                failed++;
                continue;
            }
            const stats = await diffPages(diffPage, fs.readFileSync(baselinePath), shot.buffer, PIXEL_THRESHOLD);
            if (stats.sizeMismatch) {
                console.error(`[FAIL] ${shot.name}: 尺寸不一致 ${stats.left} != ${stats.right}`);
                failed++;
                continue;
            }
            const changedPct = (stats.changedRatio * 100).toFixed(3);
            const ok = stats.changedRatio <= MAX_CHANGED && stats.mean <= MAX_MEAN;
            if (ok) {
                console.log(
                    `[ok]   ${shot.name}: 变化像素 ${changedPct}%（阈值 ${(MAX_CHANGED * 100).toFixed(2)}%），平均差 ${stats.mean.toFixed(3)}`
                );
            } else {
                console.error(
                    `[FAIL] ${shot.name}: 变化像素 ${changedPct}%（阈值 ${(MAX_CHANGED * 100).toFixed(2)}%），平均差 ${stats.mean.toFixed(3)}（阈值 ${MAX_MEAN}），最大差 ${stats.max}`
                );
                failed++;
            }
        }
        await diffPage.close();
        if (failed > 0) {
            console.error(`\n视觉基线：${shots.length - failed}/${shots.length} 通过`);
            process.exitCode = 1;
        } else {
            console.log(`\n视觉基线：${shots.length}/${shots.length} 通过`);
        }
    }

    const pageErrors = [...logs.consoleErrors, ...logs.pageErrors];
    if (pageErrors.length > 0) {
        console.error('页面错误：\n' + pageErrors.map((line) => '  ' + line).join('\n'));
        process.exitCode = 1;
    }
} finally {
    await close();
    await browser.close();
    await server.close();
}

// 生成 WebP 纹理档位：textures/1k/*.webp（1024 宽）与 textures/512/*.webp（512 宽）
//
// 用法：node tools/gen-textures.mjs [--quality=0.82]
// 依赖：playwright（与冒烟测试相同）；用 Chromium 的 WebP 编码器，无需额外原生依赖。
// 源图：textures/2k_*.jpg（2048x1024，Solar System Scope，CC BY 4.0）。
import fs from 'node:fs';
import path from 'node:path';
import { chromium, ROOT } from './lib/harness.mjs';

const args = process.argv.slice(2);
const qualityArg = args.find((arg) => arg.startsWith('--quality='));
const QUALITY = qualityArg ? Number(qualityArg.split('=')[1]) : 0.82;

const TEXTURES = path.join(ROOT, 'textures');
const TIERS = [
    { dir: '1k', width: 1024 },
    { dir: '512', width: 512 },
];

const sources = fs.readdirSync(TEXTURES).filter((name) => /^2k_.+\.jpg$/i.test(name));
if (sources.length === 0) {
    console.error('未找到 textures/2k_*.jpg 源图');
    process.exit(1);
}

const browser = await chromium.launch({ channel: process.env.SSG_CHANNEL || 'chrome', headless: true });
const page = await browser.newPage();

let total = 0;
try {
    for (const tier of TIERS) {
        const dir = path.join(TEXTURES, tier.dir);
        fs.mkdirSync(dir, { recursive: true });
        // 清理旧档位文件（此前 1k 目录放的是 JPEG）
        for (const name of fs.readdirSync(dir)) {
            if (name !== '.gitkeep') fs.rmSync(path.join(dir, name), { force: true });
        }

        for (const source of sources) {
            const base = source.replace(/^2k_/i, '').replace(/\.jpg$/i, '');
            const input = fs.readFileSync(path.join(TEXTURES, source)).toString('base64');
            const encoded = await page.evaluate(
                async ({ base64, targetWidth, quality }) => {
                    // 个别源图 JPEG 尾部截断（浏览器 <img> 可容错解码，createImageBitmap 不行），统一走 Image
                    const image = new Image();
                    await new Promise((resolve, reject) => {
                        image.onload = resolve;
                        image.onerror = () => reject(new Error('image decode failed'));
                        image.src = 'data:image/jpeg;base64,' + base64;
                    });
                    const height = Math.max(1, Math.round((image.height * targetWidth) / image.width));
                    const canvas = new OffscreenCanvas(targetWidth, height);
                    const context = canvas.getContext('2d');
                    context.imageSmoothingEnabled = true;
                    context.imageSmoothingQuality = 'high';
                    context.drawImage(image, 0, 0, targetWidth, height);
                    const output = await canvas.convertToBlob({ type: 'image/webp', quality });
                    const bytes = new Uint8Array(await output.arrayBuffer());
                    let binary = '';
                    const chunk = 0x8000;
                    for (let i = 0; i < bytes.length; i += chunk) {
                        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
                    }
                    return { base64: btoa(binary), width: targetWidth, height };
                },
                { base64: input, targetWidth: tier.width, quality: QUALITY }
            );
            const outputPath = path.join(dir, `${base}.webp`);
            fs.writeFileSync(outputPath, Buffer.from(encoded.base64, 'base64'));
            const size = fs.statSync(outputPath).size;
            total += size;
            console.log(
                `  ${tier.dir}/${base}.webp  ${encoded.width}x${encoded.height}  ${(size / 1024).toFixed(0)} KB`
            );
        }
    }
} finally {
    await browser.close();
}

console.log(`\nWebP 合计 ${(total / 1024 / 1024).toFixed(2)} MB（quality=${QUALITY}）`);

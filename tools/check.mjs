#!/usr/bin/env node
// 全部前端 JS 语法检查：复制为 .mjs 后交给 node --check（同时兼容经典脚本与 ES 模块）
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILES = [
    'main.js', 'gesture.js', 'gesture-core.js', 'ui.js', 'i18n.js',
    'tools/smoke.mjs', 'tools/shots.mjs', 'tools/preview.mjs', 'tools/serve.mjs', 'tools/check.mjs', 'tools/lib/harness.mjs',
    'tools/visual-baseline.mjs', 'tools/gen-textures.mjs'
];
// 自动覆盖 js/ 下的拆分模块（存在时）
try {
    const jsDir = path.join(ROOT, 'js');
    if (fs.existsSync(jsDir)) {
        const modules = fs.readdirSync(jsDir).filter((name) => name.endsWith('.js')).sort();
        for (const name of modules) FILES.push(`js/${name}`);
    }
} catch (error) { /* ignore */ }

let failed = 0;
for (const file of FILES) {
    const source = path.join(ROOT, file);
    if (!fs.existsSync(source)) {
        console.log(`  - 跳过（不存在）: ${file}`);
        continue;
    }
    const temp = path.join(os.tmpdir(), `ssg-check-${file.replace(/[\\/]/g, '-').replace(/\.(mjs|js)$/, '')}.mjs`);
    // 去掉可能的 BOM（Windows 编辑器容易带上），避免 node --check 误报
    fs.writeFileSync(temp, fs.readFileSync(source, 'utf8').replace(/^\uFEFF/, ''));
    try {
        execFileSync(process.execPath, ['--check', temp], { stdio: 'pipe' });
        console.log(`  [ok]   ${file}`);
    } catch (error) {
        failed++;
        console.log(`  [FAIL] ${file}`);
        console.log(String(error.stderr || error.message));
    } finally {
        fs.rmSync(temp, { force: true });
    }
}
process.exit(failed ? 1 : 0);

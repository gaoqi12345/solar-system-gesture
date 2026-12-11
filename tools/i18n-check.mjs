#!/usr/bin/env node
// i18n 键覆盖检查：
//   1) 扫描 index.html 的 data-i18n / data-i18n-html / data-i18n-title
//   2) 扫描 JS 中以已知命名空间开头的字面量键（t('...') 与直接返回的键）
//   3) 校验 zh / en 字典是否齐全、两语言键集合是否一致
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PREFIXES = ['app', 'loading', 'info', 'controls', 'date', 'nav', 'planet', 'help', 'planetinfo', 'hud', 'gesture', 'error', 'sun', 'type', 'unit', 'misc'];

function readText(rel) {
    return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function parseDict() {
    const source = readText('i18n.js');
    const dict = { zh: new Set(), en: new Set() };
    for (const lang of ['zh', 'en']) {
        const start = source.indexOf(`\n        ${lang}: {`);
        if (start < 0) throw new Error(`未找到 ${lang} 字典`);
        const end = source.indexOf('\n        }', start + 1);
        const block = source.slice(start, end < 0 ? undefined : end);
        const re = /'([A-Za-z][A-Za-z0-9_.]+)'\s*:/g;
        let match;
        while ((match = re.exec(block))) dict[lang].add(match[1]);
    }
    return dict;
}

function collectUsedKeys() {
    const used = new Set();
    const html = readText('index.html');
    const attrRe = /data-i18n(?:-html|-title|-aria-label)?="([^"]+)"/g;
    let match;
    while ((match = attrRe.exec(html))) used.add(match[1]);

    const jsFiles = ['ui.js', 'gesture.js', 'main.js'];
    const i18nSource = readText('i18n.js');
    const applyIdx = i18nSource.indexOf('function applyStatic()');
    if (applyIdx >= 0) {
        const tail = i18nSource.slice(applyIdx);
        const tailRe = /t\('([A-Za-z][A-Za-z0-9_.]+)'\)/g;
        let tm;
        while ((tm = tailRe.exec(tail))) used.add(tm[1]);
    }
    const jsDir = path.join(ROOT, 'js');
    if (fs.existsSync(jsDir)) {
        for (const name of fs.readdirSync(jsDir)) if (name.endsWith('.js')) jsFiles.push(`js/${name}`);
    }
    const prefixGroup = PREFIXES.join('|');
    const stringRe = new RegExp(`'((?:${prefixGroup})\\.[A-Za-z0-9_.]+)'`, 'g');
    for (const file of jsFiles) {
        const source = readText(file);
        let keyMatch;
        while ((keyMatch = stringRe.exec(source))) used.add(keyMatch[1]);
    }
    return used;
}

const dict = parseDict();
const used = collectUsedKeys();
const missingZh = [...used].filter((key) => !dict.zh.has(key)).sort();
const missingEn = [...used].filter((key) => !dict.en.has(key)).sort();
const onlyZh = [...dict.zh].filter((key) => !dict.en.has(key)).sort();
const onlyEn = [...dict.en].filter((key) => !dict.zh.has(key)).sort();
const unused = [...dict.zh].filter((key) => !used.has(key)).sort();

console.log(`字典键：zh ${dict.zh.size} / en ${dict.en.size}；使用中的键：${used.size}`);
let failed = false;
for (const [label, list] of [
    ['zh 缺失', missingZh],
    ['en 缺失', missingEn],
    ['仅 zh 有', onlyZh],
    ['仅 en 有', onlyEn],
    ['未使用键', unused],
]) {
    if (list.length === 0) {
        console.log(`  [ok]   ${label}：0`);
    } else {
        failed = true;
        console.log(`  [FAIL] ${label}：${list.length}`);
        for (const key of list.slice(0, 20)) console.log(`         - ${key}`);
    }
}
process.exit(failed ? 1 : 0);

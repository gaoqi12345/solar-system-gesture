#!/usr/bin/env node
// 前端与工具链 JS 静态检查：
//   1) 复制为 .mjs 后交给 node --check 校验全部文件语法（兼容经典脚本与 ES 模块）
//   2) 校验本地 ES 模块（前端脚本 + tools/*.mjs）之间的命名导入/导出契约是否一致
//   3) 扫描前端脚本中未声明的自由标识符（防止漏 import 导致运行时 ReferenceError）
//   4) 校验从 main.js / gesture.js 可达的前端本地 .js 模块均已列入 sw.js PRECACHE_URLS
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FRONTEND_FILES = ['main.js', 'gesture.js', 'gesture-core.js', 'ui.js', 'i18n.js', 'sw.js'];
const TOOL_FILES = [
    'tools/shots.mjs', 'tools/preview.mjs', 'tools/serve.mjs', 'tools/check.mjs',
    'tools/i18n-check.mjs', 'tools/lib/harness.mjs', 'tools/gen-textures.mjs', 'tools/smoke-test.mjs'
];
// 并行开发期允许尚未落盘的可选新模块（一旦文件落盘即纳入严格语法、契约与 SW 预缓存校验）
const PARALLEL_WAVE_MODULES = new Set([
    'js/ephemeris.js',
    'js/tours.js',
    'js/audio.js',
    'js/gyro-control.js'
]);

try {
    const jsDir = path.join(ROOT, 'js');
    if (fs.existsSync(jsDir)) {
        const modules = fs.readdirSync(jsDir).filter((name) => name.endsWith('.js')).sort();
        for (const name of modules) {
            FRONTEND_FILES.push(`js/${name}`);
        }
    }
    for (const pendingRel of PARALLEL_WAVE_MODULES) {
        if (!FRONTEND_FILES.includes(pendingRel) && fs.existsSync(path.join(ROOT, pendingRel))) {
            FRONTEND_FILES.push(pendingRel);
        }
    }
} catch (error) { /* ignore */ }

const FILES = [...FRONTEND_FILES, ...TOOL_FILES];

const KEYWORDS = new Set([
    'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default',
    'delete', 'do', 'else', 'export', 'extends', 'false', 'finally', 'for', 'from', 'function',
    'if', 'import', 'in', 'instanceof', 'let', 'new', 'null', 'of', 'return', 'static', 'super',
    'switch', 'this', 'throw', 'true', 'try', 'typeof', 'undefined', 'var', 'void', 'while',
    'with', 'yield', 'async', 'as', 'get', 'set'
]);

const BROWSER_GLOBALS = new Set([
    'window', 'self', 'document', 'navigator', 'location', 'localStorage', 'sessionStorage',
    'performance', 'console', 'screen', 'history', 'crypto', 'CSS',
    'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback',
    'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'queueMicrotask', 'structuredClone',
    'URL', 'URLSearchParams', 'CustomEvent', 'Event', 'AbortController', 'AbortSignal',
    'Request', 'Response', 'Headers', 'ReadableStream', 'TextEncoder', 'TextDecoder',
    'ResizeObserver', 'MutationObserver', 'IntersectionObserver',
    'AudioContext', 'webkitAudioContext', 'DeviceOrientationEvent', 'DeviceMotionEvent',
    'HTMLElement', 'Element', 'SVGElement', 'Node', 'ClipboardItem',
    'Image', 'OffscreenCanvas', 'Blob', 'Worker', 'createImageBitmap', 'caches', 'fetch', 'importScripts',
    'Float32Array', 'Uint8Array', 'Int32Array', 'Uint16Array', 'ArrayBuffer', 'DataView',
    'Math', 'Number', 'String', 'Boolean', 'Object', 'Array', 'Set', 'Map', 'WeakMap', 'WeakSet',
    'Promise', 'Date', 'Error', 'TypeError', 'RangeError', 'SyntaxError', 'RegExp', 'JSON', 'Symbol', 'Intl',
    'NaN', 'Infinity', 'isFinite', 'isNaN', 'parseFloat', 'parseInt',
    'decodeURIComponent', 'encodeURIComponent', 'btoa', 'atob', 'getComputedStyle',
    'arguments', 'globalThis'
]);

// 仅剥离注释（保留字符串字面量，供静态模块路径提取与依赖图遍历使用）
function stripComments(source) {
    let out = '';
    let i = 0;
    const n = source.length;
    while (i < n) {
        const ch = source[i];
        const next = source[i + 1];
        if (ch === '/' && next === '/') {
            while (i < n && source[i] !== '\n') i++;
            continue;
        }
        if (ch === '/' && next === '*') {
            i += 2;
            while (i < n && !(source[i] === '*' && source[i + 1] === '/')) {
                if (source[i] === '\n') out += '\n';
                i++;
            }
            i += 2;
            continue;
        }
        if (ch === '\'' || ch === '"' || ch === '`') {
            const quote = ch;
            out += ch;
            i++;
            while (i < n && source[i] !== quote) {
                if (source[i] === '\\') {
                    out += source.slice(i, i + 2);
                    i += 2;
                    continue;
                }
                out += source[i++];
            }
            if (i < n) out += source[i++];
            continue;
        }
        out += ch;
        i++;
    }
    return out;
}

// 将源码清洗为仅保留代码结构与换行（剥离注释、字符串字面量、正则与模板静态文本，保留模板 ${...} 表达式）
function stripNonCode(source) {
    let out = '';
    let i = 0;
    const n = source.length;
    const stack = []; // 模板字符串内 ${...} 的花括号深度栈
    let lastSig = '';

    const canStartRegex = () => !lastSig || '([{:;,=!?&|+-*%^~<>'.includes(lastSig);

    while (i < n) {
        const ch = source[i];
        const next = source[i + 1];

        if (ch === '/' && next === '/') {
            while (i < n && source[i] !== '\n') i++;
            continue;
        }
        if (ch === '/' && next === '*') {
            i += 2;
            while (i < n && !(source[i] === '*' && source[i + 1] === '/')) {
                if (source[i] === '\n') out += '\n';
                i++;
            }
            i += 2;
            continue;
        }
        if (ch === '\'' || ch === '"') {
            const quote = ch;
            out += '""';
            lastSig = '"';
            i++;
            while (i < n && source[i] !== quote) {
                if (source[i] === '\\') {
                    if (source[i + 1] === '\n') out += '\n';
                    i += 2;
                    continue;
                }
                if (source[i] === '\n') out += '\n';
                i++;
            }
            i++;
            continue;
        }
        if (ch === '`') {
            out += '""';
            lastSig = '"';
            i++;
            while (i < n && source[i] !== '`') {
                if (source[i] === '\\') {
                    if (source[i + 1] === '\n') out += '\n';
                    i += 2;
                    continue;
                }
                if (source[i] === '$' && source[i + 1] === '{') {
                    out += '+(';
                    lastSig = '(';
                    stack.push(0);
                    i += 2;
                    break;
                }
                if (source[i] === '\n') out += '\n';
                i++;
            }
            if (source[i] === '`') i++;
            continue;
        }
        if (stack.length > 0 && ch === '{') {
            stack[stack.length - 1]++;
            out += ch;
            lastSig = ch;
            i++;
            continue;
        }
        if (stack.length > 0 && ch === '}') {
            if (stack[stack.length - 1] === 0) {
                stack.pop();
                out += ')+""';
                lastSig = '"';
                i++;
                while (i < n && source[i] !== '`') {
                    if (source[i] === '\\') {
                        if (source[i + 1] === '\n') out += '\n';
                        i += 2;
                        continue;
                    }
                    if (source[i] === '$' && source[i + 1] === '{') {
                        out += '+(';
                        lastSig = '(';
                        stack.push(0);
                        i += 2;
                        break;
                    }
                    if (source[i] === '\n') out += '\n';
                    i++;
                }
                if (source[i] === '`') i++;
                continue;
            }
            stack[stack.length - 1]--;
        }
        if (ch === '/' && canStartRegex()) {
            out += '0';
            lastSig = '0';
            i++;
            let inClass = false;
            while (i < n) {
                if (source[i] === '\\') {
                    i += 2;
                    continue;
                }
                if (source[i] === '[') inClass = true;
                else if (source[i] === ']') inClass = false;
                else if (source[i] === '/' && !inClass) {
                    i++;
                    while (i < n && /[a-z]/i.test(source[i])) i++;
                    break;
                } else if (source[i] === '\n') {
                    out += '\n';
                    break;
                }
                i++;
            }
            continue;
        }
        out += ch;
        if (!/\s/.test(ch)) lastSig = ch;
        i++;
    }
    return out;
}

function collectExports(source) {
    const cleaned = stripNonCode(source);
    const exported = new Set();
    let m;
    const blockRe = /\bexport\s*\{([^}]+)\}/g;
    while ((m = blockRe.exec(cleaned))) {
        for (const part of m[1].split(',')) {
            const tokens = part.trim().split(/\s+as\s+/);
            const name = (tokens[1] || tokens[0] || '').trim();
            if (name) exported.add(name);
        }
    }
    const declRe = /\bexport\s+(?:async\s+)?(?:function|class|const|let|var)\s+([A-Za-z_$][\w$]*)/g;
    while ((m = declRe.exec(cleaned))) exported.add(m[1]);
    return exported;
}

function extractParamNames(paramChunk, outSet) {
    let depth = 0;
    let skippingDefault = false;
    let filtered = '';
    for (let i = 0; i < paramChunk.length; i++) {
        const c = paramChunk[i];
        if (c === '(' || c === '[' || c === '{') {
            if (!skippingDefault) filtered += c;
            depth++;
        } else if (c === ')' || c === ']' || c === '}') {
            depth--;
            if (!skippingDefault) filtered += c;
        } else if (c === '=' && depth === 0) {
            skippingDefault = true;
        } else if (c === ',' && depth === 0) {
            skippingDefault = false;
            filtered += ',';
        } else if (!skippingDefault) {
            filtered += c;
        }
    }
    const withoutKeys = filtered.replace(/\b([A-Za-z_$][\w$]*)\s*:/g, '');
    const idRe = /\b([A-Za-z_$][\w$]*)\b/g;
    let m;
    while ((m = idRe.exec(withoutKeys))) {
        if (!KEYWORDS.has(m[1])) outSet.add(m[1]);
    }
}

function collectDeclaredIdentifiers(rawSource, cleaned) {
    const declared = new Set([...KEYWORDS, ...BROWSER_GLOBALS]);
    let m;

    // 1) import 绑定
    const nsImportRe = /\bimport\s+\*\s+as\s+([A-Za-z_$][\w$]*)/g;
    while ((m = nsImportRe.exec(rawSource))) declared.add(m[1]);

    const namedImportRe = /\bimport\s*\{([^}]+)\}\s*from/g;
    while ((m = namedImportRe.exec(rawSource))) {
        for (const item of m[1].split(',')) {
            const parts = item.trim().split(/\s+as\s+/);
            const local = (parts[1] || parts[0] || '').trim();
            if (local) declared.add(local);
        }
    }

    // 2) function / class / 类与对象方法 / catch 声明与形参
    const fnRe = /\bfunction\s*([A-Za-z_$][\w$]*)?\s*\(([^)]*)\)/g;
    while ((m = fnRe.exec(cleaned))) {
        if (m[1]) declared.add(m[1]);
        extractParamNames(m[2], declared);
    }

    const methodRe = /(?:^|[;\n{,])\s*(?:async\s+|static\s+|get\s+|set\s+)*([A-Za-z_$][\w$]*)\s*\(([^)]*)\)\s*\{/g;
    while ((m = methodRe.exec(cleaned))) {
        if (!KEYWORDS.has(m[1])) {
            if (m[1] !== 'constructor') declared.add(m[1]);
            extractParamNames(m[2], declared);
        }
    }

    const classRe = /\bclass\s+([A-Za-z_$][\w$]*)/g;
    while ((m = classRe.exec(cleaned))) declared.add(m[1]);

    const catchRe = /\bcatch\s*\(([^)]*)\)/g;
    while ((m = catchRe.exec(cleaned))) extractParamNames(m[1], declared);

    // 3) 箭头函数形参：(a, b) => 与 x =>
    const arrowParenRe = /\(([^()]*)\)\s*=>/g;
    while ((m = arrowParenRe.exec(cleaned))) extractParamNames(m[1], declared);

    const arrowSingleRe = /\b([A-Za-z_$][\w$]*)\s*=>/g;
    while ((m = arrowSingleRe.exec(cleaned))) declared.add(m[1]);

    // 4) var / let / const 声明（支持多变量逗号分隔与数组/对象解构）
    const varStmtRe = /\b(?:var|let|const)\s+([^;]+?)(?=[;\n]|$|\b(?:of|in)\b)/g;
    while ((m = varStmtRe.exec(cleaned))) {
        extractParamNames(m[1], declared);
    }

    return declared;
}

function findUndeclaredIdentifiers(file) {
    const raw = fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/^\uFEFF/, '');
    const cleaned = stripNonCode(raw);
    const declared = collectDeclaredIdentifiers(raw, cleaned);

    const scanTarget = cleaned
        .replace(/\bimport\s+[^;\n]+[;\n]?/g, (s) => '\n'.repeat((s.match(/\n/g) || []).length))
        .replace(/\bexport\s*\{[^}]*\}/g, (s) => '\n'.repeat((s.match(/\n/g) || []).length));

    const lines = scanTarget.split('\n');
    const issues = [];
    const tokenRe = /(\.\s*)?\b([A-Za-z_$][\w$]*)\b(\s*:)?/g;

    for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
        const line = lines[lineIdx];
        tokenRe.lastIndex = 0;
        let m;
        while ((m = tokenRe.exec(line))) {
            const isPropAccess = Boolean(m[1]);
            const name = m[2];
            const hasColon = Boolean(m[3]);
            if (isPropAccess) continue;
            if (/^\d/.test(name)) continue;
            if (hasColon) {
                const prefix = line.slice(0, m.index).trimEnd();
                if (!prefix.endsWith('?')) continue;
            }
            const after = line.slice(m.index + m[0].length).trimStart();
            const before = line.slice(0, m.index).trimEnd();
            if (!before && after.startsWith('(') && /\{\s*$/.test(line)) continue;

            if (!declared.has(name)) {
                issues.push({ line: lineIdx + 1, name });
            }
        }
    }
    return issues;
}

function toPosixRel(absPath) {
    return path.relative(ROOT, absPath).replace(/\\/g, '/');
}

function checkModuleImports(files) {
    const exportCache = new Map();
    const getExports = (absPath) => {
        if (!exportCache.has(absPath)) {
            exportCache.set(absPath, collectExports(fs.readFileSync(absPath, 'utf8')));
        }
        return exportCache.get(absPath);
    };

    const errors = [];
    const importRe = /\bimport\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"]/g;
    for (const file of files) {
        const absFile = path.join(ROOT, file);
        if (!fs.existsSync(absFile)) continue;
        const raw = stripComments(fs.readFileSync(absFile, 'utf8'));
        importRe.lastIndex = 0;
        let m;
        while ((m = importRe.exec(raw))) {
            const spec = m[2];
            if (!spec.startsWith('.')) continue;
            const targetAbs = path.resolve(path.dirname(absFile), spec);
            const targetRel = toPosixRel(targetAbs);
            if (!fs.existsSync(targetAbs)) {
                if (PARALLEL_WAVE_MODULES.has(targetRel)) continue;
                errors.push(`${file}: 导入目标不存在 ${spec}`);
                continue;
            }
            const targetExports = getExports(targetAbs);
            for (const part of m[1].split(',')) {
                const imported = part.trim().split(/\s+as\s+/)[0].trim();
                if (imported && !targetExports.has(imported)) {
                    errors.push(`${file}: 模块 ${spec} 未导出 '${imported}'`);
                }
            }
        }
    }
    return errors;
}

// 校验从 main.js / gesture.js 可达的全部前端本地 .js 模块（含 Worker）均已列入 sw.js PRECACHE_URLS
function checkSwPrecacheCoverage() {
    const swPath = path.join(ROOT, 'sw.js');
    if (!fs.existsSync(swPath)) return ['sw.js 不存在'];
    const swSource = stripComments(fs.readFileSync(swPath, 'utf8'));
    const blockMatch = /PRECACHE_URLS\s*=\s*\[([\s\S]*?)\]/.exec(swSource);
    if (!blockMatch) return ['sw.js 未声明 PRECACHE_URLS 数组'];

    const precacheSet = new Set();
    for (const m of blockMatch[1].matchAll(/['"]([^'"]+)['"]/g)) {
        const rawUrl = m[1].trim();
        if (!rawUrl || rawUrl === './') continue;
        const rel = toPosixRel(path.resolve(ROOT, rawUrl));
        precacheSet.add(rel);
    }

    const visited = new Set();
    const queue = ['main.js', 'gesture.js'];
    const depPatterns = [
        /\bimport\s+(?:[^'"]+?\s+from\s+)?['"]([^'"]+)['"]/g,
        /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
        /\bnew\s+Worker\s*\(\s*['"]([^'"]+)['"]/g,
    ];

    while (queue.length > 0) {
        const currentRel = queue.shift();
        if (visited.has(currentRel)) continue;
        visited.add(currentRel);

        const currentAbs = path.join(ROOT, currentRel);
        if (!fs.existsSync(currentAbs)) continue;
        const source = stripComments(fs.readFileSync(currentAbs, 'utf8'));

        for (const pattern of depPatterns) {
            pattern.lastIndex = 0;
            let m;
            while ((m = pattern.exec(source))) {
                const spec = m[1];
                if (!spec.startsWith('.')) continue;
                const resolvedAbs = path.resolve(path.dirname(currentAbs), spec);
                const resolvedRel = toPosixRel(resolvedAbs);
                if (!resolvedRel.endsWith('.js')) continue;
                if (resolvedRel.startsWith('vendor/mediapipe/')) continue;
                if (!visited.has(resolvedRel)) queue.push(resolvedRel);
            }
        }
    }

    const errors = [];
    for (const rel of [...visited].sort()) {
        if (!fs.existsSync(path.join(ROOT, rel)) && PARALLEL_WAVE_MODULES.has(rel)) continue;
        if (!precacheSet.has(rel)) {
            errors.push(`从前端入口可达的模块 '${rel}' 未列入 sw.js PRECACHE_URLS`);
        }
    }
    return errors;
}

let failed = 0;
let checkedCount = 0;
for (const file of FILES) {
    const source = path.join(ROOT, file);
    if (!fs.existsSync(source)) {
        console.log(`  - 跳过（不存在）: ${file}`);
        continue;
    }
    checkedCount++;
    const temp = path.join(os.tmpdir(), `ssg-check-${file.replace(/[\\/]/g, '-').replace(/\.(mjs|js)$/, '')}.mjs`);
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

const contractTargets = [...FRONTEND_FILES, ...TOOL_FILES].filter((f) => fs.existsSync(path.join(ROOT, f)));
const importErrors = checkModuleImports(contractTargets);
if (importErrors.length > 0) {
    failed += importErrors.length;
    for (const err of importErrors) console.log(`  [FAIL] 导入契约: ${err}`);
} else {
    console.log(`  [ok]   ES 模块导入/导出契约 (${contractTargets.length} 个前端与工具脚本)`);
}

const existingFrontend = FRONTEND_FILES.filter((f) => fs.existsSync(path.join(ROOT, f)));
let undeclaredCount = 0;
for (const file of existingFrontend) {
    const issues = findUndeclaredIdentifiers(file);
    if (issues.length > 0) {
        failed += issues.length;
        undeclaredCount += issues.length;
        for (const issue of issues) {
            console.log(`  [FAIL] ${file}:${issue.line} 未声明的标识符 '${issue.name}'`);
        }
    }
}
if (undeclaredCount === 0) {
    console.log(`  [ok]   前端未声明标识符扫描 (${existingFrontend.length} 个前端脚本)`);
}

const swPrecacheErrors = checkSwPrecacheCoverage();
if (swPrecacheErrors.length > 0) {
    failed += swPrecacheErrors.length;
    for (const err of swPrecacheErrors) console.log(`  [FAIL] SW 预缓存契约: ${err}`);
} else {
    console.log(`  [ok]   SW 预缓存可达模块覆盖检查 (checked ${checkedCount} files)`);
}

process.exit(failed ? 1 : 0);

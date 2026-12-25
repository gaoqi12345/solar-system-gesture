#!/usr/bin/env node
// 前端与工具链 JS 静态检查：
//   1) 复制为 .mjs 后交给 node --check 校验全部文件语法（兼容经典脚本与 ES 模块）
//   2) 校验本地 ES 模块之间的命名导入/导出契约是否一致
//   3) 扫描前端脚本中未声明的自由标识符（防止漏 import 导致运行时 ReferenceError）
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILES = [
    'main.js', 'gesture.js', 'gesture-core.js', 'ui.js', 'i18n.js', 'sw.js',
    'tools/shots.mjs', 'tools/preview.mjs', 'tools/serve.mjs', 'tools/check.mjs',
    'tools/i18n-check.mjs', 'tools/lib/harness.mjs', 'tools/gen-textures.mjs'
];
const FRONTEND_FILES = ['main.js', 'gesture.js', 'gesture-core.js', 'ui.js', 'i18n.js', 'sw.js'];

try {
    const jsDir = path.join(ROOT, 'js');
    if (fs.existsSync(jsDir)) {
        const modules = fs.readdirSync(jsDir).filter((name) => name.endsWith('.js')).sort();
        for (const name of modules) {
            const rel = `js/${name}`;
            FILES.push(rel);
            FRONTEND_FILES.push(rel);
        }
    }
} catch (error) { /* ignore */ }

const KEYWORDS = new Set([
    'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default',
    'delete', 'do', 'else', 'export', 'extends', 'false', 'finally', 'for', 'from', 'function',
    'if', 'import', 'in', 'instanceof', 'let', 'new', 'null', 'of', 'return', 'static', 'super',
    'switch', 'this', 'throw', 'true', 'try', 'typeof', 'undefined', 'var', 'void', 'while',
    'with', 'yield', 'async', 'as', 'get', 'set'
]);

const BROWSER_GLOBALS = new Set([
    'window', 'self', 'document', 'navigator', 'location', 'localStorage', 'performance', 'console',
    'requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'clearTimeout',
    'setInterval', 'clearInterval', 'URL', 'URLSearchParams', 'CustomEvent', 'Event', 'AbortController',
    'Image', 'OffscreenCanvas', 'Blob', 'Worker', 'createImageBitmap', 'caches', 'fetch', 'importScripts',
    'Float32Array', 'Uint8Array', 'Int32Array',
    'Math', 'Number', 'String', 'Boolean', 'Object', 'Array', 'Set', 'Map', 'WeakMap',
    'Promise', 'Date', 'Error', 'TypeError', 'RangeError', 'RegExp', 'JSON', 'Symbol',
    'NaN', 'Infinity', 'isFinite', 'isNaN', 'parseFloat', 'parseInt',
    'decodeURIComponent', 'encodeURIComponent', 'btoa', 'atob', 'getComputedStyle',
    'arguments', 'globalThis'
]);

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
    // 去掉默认值表达式（= ... 到顶层逗号为止），提取形参与解构绑定名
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
    // 去掉对象解构属性键 { key: alias } 中的 key:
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

    // 移除 export { a as b } / import 语句本身，避免把外部导出别名误判为自由变量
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
                // 区分对象字面量属性键 `{ key: val }` 与三元表达式 `cond ? a : b`
                const prefix = line.slice(0, m.index).trimEnd();
                if (!prefix.endsWith('?')) continue;
            }
            // 类方法定义行 `methodName(args) {`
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
        const raw = fs.readFileSync(absFile, 'utf8');
        importRe.lastIndex = 0;
        let m;
        while ((m = importRe.exec(raw))) {
            const spec = m[2];
            if (!spec.startsWith('.')) continue;
            const targetAbs = path.resolve(path.dirname(absFile), spec);
            if (!fs.existsSync(targetAbs)) {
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

let failed = 0;
for (const file of FILES) {
    const source = path.join(ROOT, file);
    if (!fs.existsSync(source)) {
        console.log(`  - 跳过（不存在）: ${file}`);
        continue;
    }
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

const importErrors = checkModuleImports(FRONTEND_FILES);
if (importErrors.length > 0) {
    failed += importErrors.length;
    for (const err of importErrors) console.log(`  [FAIL] 导入契约: ${err}`);
} else {
    console.log(`  [ok]   ES 模块导入/导出契约 (${FRONTEND_FILES.length} 个前端脚本)`);
}

let undeclaredCount = 0;
for (const file of FRONTEND_FILES) {
    if (!fs.existsSync(path.join(ROOT, file))) continue;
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
    console.log(`  [ok]   前端未声明标识符扫描 (${FRONTEND_FILES.length} 个前端脚本)`);
}

process.exit(failed ? 1 : 0);

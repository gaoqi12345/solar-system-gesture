import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from '../vendor/three/three.module.min.js';
import { simClockToDays } from '../js/utils.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('index.html defines all DOM IDs queried by frontend scripts', () => {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const htmlIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));

    const files = [
        'main.js',
        'ui.js',
        'gesture.js',
        ...fs.readdirSync(path.join(ROOT, 'js')).filter((f) => f.endsWith('.js')).map((f) => `js/${f}`),
    ];

    const queriedIds = new Set();
    for (const rel of files) {
        const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
        for (const m of src.matchAll(/getElementById\(\s*['"]([^'"]+)['"]\s*\)/g)) {
            queriedIds.add(m[1]);
        }
        if (rel === 'ui.js') {
            for (const m of src.matchAll(/(?<![.\w$])get\(\s*['"]([^'"]+)['"]\s*\)/g)) {
                queriedIds.add(m[1]);
            }
        }
    }

    assert.ok(queriedIds.size >= 20, 'should discover frontend DOM IDs');
    for (const id of queriedIds) {
        assert.ok(htmlIds.has(id), `DOM id="${id}" queried in JS must exist in index.html`);
    }
});

test('Earth night-lights shader hook matches Three.js r165 MeshStandardMaterial chunks', () => {
    const std = THREE.ShaderLib.standard;
    assert.ok(std.vertexShader.includes('#include <common>'));
    assert.ok(std.vertexShader.includes('#include <project_vertex>'));
    assert.ok(std.fragmentShader.includes('#include <common>'));
    assert.ok(std.fragmentShader.includes('#include <emissivemap_fragment>'));

    // Verify planet-nav targets in index.html cover Sun + all 8 planets
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const targets = [...html.matchAll(/data-target="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(targets, [
        'Sun',
        'Mercury',
        'Venus',
        'Earth',
        'Mars',
        'Jupiter',
        'Saturn',
        'Uranus',
        'Neptune',
    ]);
});

test('Earth orbital period matches SIM_SECONDS_PER_YEAR calendar rate', async () => {
    // Provide minimal window stub for js/data.js URL parameter reader in Node
    globalThis.window = globalThis.window || { location: { search: '' } };
    const { PLANETS, SIM_SECONDS_PER_YEAR } = await import('../js/data.js');

    assert.equal(SIM_SECONDS_PER_YEAR, 60);
    const earth = PLANETS.find((p) => p.name === 'Earth');
    assert.ok(earth && earth.real.periodY === 1.0);

    // 1 Earth orbit at 1x takes SIM_SECONDS_PER_YEAR seconds -> advances simClock by 1 Earth year (365.25 days)
    assert.equal(simClockToDays(SIM_SECONDS_PER_YEAR * 1000, SIM_SECONDS_PER_YEAR), 365.25);

    // Inner-to-outer Keplerian angular velocity must strictly decrease in both stylized and real modes
    const stylizedSpeeds = PLANETS.map((p) => {
        const py = p.real.periodY;
        const years = py <= 2 ? py : 2 * Math.pow(py / 2, 0.58);
        return (2 * Math.PI) / (years * SIM_SECONDS_PER_YEAR);
    });
    const realSpeeds = PLANETS.map((p) => (2 * Math.PI) / (p.real.periodY * SIM_SECONDS_PER_YEAR));

    for (let i = 1; i < PLANETS.length; i++) {
        assert.ok(
            stylizedSpeeds[i] < stylizedSpeeds[i - 1],
            `stylized speed of ${PLANETS[i].name} must be slower than ${PLANETS[i - 1].name}`,
        );
        assert.ok(
            realSpeeds[i] < realSpeeds[i - 1],
            `real speed of ${PLANETS[i].name} must be slower than ${PLANETS[i - 1].name}`,
        );
    }
});

test('PWA manifest and Service Worker precache paths are valid on disk', () => {
    const manifestPath = path.join(ROOT, 'manifest.webmanifest');
    assert.ok(fs.existsSync(manifestPath), 'manifest.webmanifest must exist');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    assert.equal(manifest.display, 'standalone');
    assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 1);
    for (const icon of manifest.icons) {
        const iconAbs = path.resolve(ROOT, icon.src);
        assert.ok(fs.existsSync(iconAbs), `manifest icon ${icon.src} must exist`);
    }

    const swSource = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const blockMatch = /PRECACHE_URLS\s*=\s*\[([\s\S]*?)\]/.exec(swSource);
    assert.ok(blockMatch, 'sw.js should declare PRECACHE_URLS');
    const urls = [...blockMatch[1].matchAll(/['"]([^'"]+)['"]/g)].map((m) => m[1]);
    assert.ok(urls.length >= 6);
    for (const rel of urls) {
        if (rel === './') continue;
        const abs = path.resolve(ROOT, rel);
        assert.ok(fs.existsSync(abs), `sw.js precache asset ${rel} must exist`);
    }
});

test('MediaPipe streaming progress expected byte sizes match vendored WASM and model binaries', () => {
    const wasmSize = fs.statSync(path.join(ROOT, 'vendor/mediapipe/package/wasm/vision_wasm_internal.wasm')).size;
    const modelSize = fs.statSync(path.join(ROOT, 'vendor/mediapipe/gesture_recognizer.task')).size;

    for (const rel of ['js/gesture-worker.js', 'gesture.js']) {
        const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
        const wm = /WASM_EXPECTED_BYTES\s*=\s*(\d+)/.exec(src);
        const mm = /MODEL_EXPECTED_BYTES\s*=\s*(\d+)/.exec(src);
        assert.ok(wm && Number(wm[1]) === wasmSize, `${rel} WASM_EXPECTED_BYTES must equal ${wasmSize}`);
        assert.ok(mm && Number(mm[1]) === modelSize, `${rel} MODEL_EXPECTED_BYTES must equal ${modelSize}`);
    }
});

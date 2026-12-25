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

test('Fist drag camera projection follows hand direction by default and reverses under ?invert=1', async () => {
    const { toScreenNorm, parseInvertParam, computeOrbitStep } = await import('../gesture-core.js');

    const target = new THREE.Vector3(0, 0, 0);
    const startPos = new THREE.Vector3(0, 0, 100);
    const frontSurfacePoint = new THREE.Vector3(0, 0, 10); // Point on planet surface facing camera

    // Simulate fist moving RIGHT and UP in the mirrored webcam preview
    const startNorm = toScreenNorm(0.55, 0.55, true);
    const endNorm = toScreenNorm(0.50, 0.50, true);
    const dx = endNorm.x - startNorm.x;
    const dy = endNorm.y - startNorm.y;

    function projectAfterStep(search) {
        const step = computeOrbitStep(startPos.clone().sub(target), dx, dy, {
            rotSens: 3.8,
            invert: parseInvertParam(search),
        });
        const cam = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 3000);
        cam.position.set(step.x, step.y, step.z);
        cam.lookAt(target);
        cam.updateMatrixWorld(true);
        cam.updateProjectionMatrix();
        return frontSurfacePoint.clone().project(cam);
    }

    // Default (?invert omitted / ?invert=0): planet front surface moves RIGHT (+ndc.x) and UP (+ndc.y) with the fist
    const defaultNdc = projectAfterStep('');
    assert.ok(defaultNdc.x > 0, `default rightward fist drag should move scene right (+ndc.x), got ${defaultNdc.x}`);
    assert.ok(defaultNdc.y > 0, `default upward fist drag should move scene up (+ndc.y), got ${defaultNdc.y}`);

    const zeroInvertNdc = projectAfterStep('?invert=0');
    assert.equal(zeroInvertNdc.x, defaultNdc.x);
    assert.equal(zeroInvertNdc.y, defaultNdc.y);

    // Legacy joystick (?invert=1 / ?invert=true): opposite screen motion on both axes
    const invertedNdc = projectAfterStep('?invert=1');
    assert.ok(invertedNdc.x < 0, `?invert=1 rightward fist move should move scene left (-ndc.x), got ${invertedNdc.x}`);
    assert.ok(invertedNdc.y < 0, `?invert=1 upward fist move should move scene down (-ndc.y), got ${invertedNdc.y}`);

    const trueInvertNdc = projectAfterStep('?invert=true');
    assert.equal(trueInvertNdc.x, invertedNdc.x);
    assert.equal(trueInvertNdc.y, invertedNdc.y);
});

test('Service Worker PRECACHE_URLS covers the complete reachable ES module dependency graph', () => {
    const swSource = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const blockMatch = /PRECACHE_URLS\s*=\s*\[([\s\S]*?)\]/.exec(swSource);
    assert.ok(blockMatch, 'sw.js must declare PRECACHE_URLS');
    const precacheSet = new Set(
        [...blockMatch[1].matchAll(/['"]([^'"]+)['"]/g)]
            .map((m) => m[1].replace(/^\.\//, ''))
            .filter(Boolean),
    );

    const visited = new Set();
    const queue = ['main.js', 'gesture.js', 'js/gesture-worker.js', 'ui.js', 'i18n.js'];
    const importRe = /(?:from|import)\s*\(?\s*['"](\.[^'"]+\.m?js)['"]/g;

    while (queue.length > 0) {
        const rel = queue.shift();
        if (visited.has(rel)) continue;
        visited.add(rel);
        const abs = path.join(ROOT, rel);
        assert.ok(fs.existsSync(abs), `reachable module ${rel} must exist on disk`);
        if (!rel.startsWith('vendor/mediapipe/')) {
            assert.ok(precacheSet.has(rel), `reachable module '${rel}' must be listed in sw.js PRECACHE_URLS`);
        }
        const src = fs.readFileSync(abs, 'utf8');
        for (const m of src.matchAll(importRe)) {
            const targetAbs = path.resolve(path.dirname(abs), m[1]);
            const targetRel = path.relative(ROOT, targetAbs).replace(/\\/g, '/');
            if (!visited.has(targetRel)) queue.push(targetRel);
        }
    }
    assert.ok(visited.size >= 24, `expected >= 24 reachable frontend scripts, found ${visited.size}`);
});

test('Share deep-link query round-trip, URL scale isolation, and Wave 1/2 module contracts', async () => {
    const { buildShareQuery, SPEED_PRESETS, formatEarthComparison } = await import('../js/utils.js');
    const { solveKepler, getAllHeliocentricStates } = await import('../js/ephemeris.js');
    const audioMod = await import('../js/audio.js');
    const gyroMod = await import('../js/gyro-control.js');

    // 1) Share URL query encodes moon/comet focus, epoch t, ofs/cam, tour precedence, and explicit scale/lang
    const qMoon = buildShareQuery({
        focus: 'Europa',
        scale: 'real',
        paused: true,
        speed: 20,
        epochMs: 1767225600000,
        ofs: [12.34, 5.6, -18.91],
        lang: 'zh',
    });
    const pMoon = new URLSearchParams(qMoon);
    assert.equal(pMoon.get('focus'), 'Europa');
    assert.equal(pMoon.get('scale'), 'real');
    assert.equal(pMoon.get('paused'), '1');
    assert.equal(pMoon.get('speed_x'), '20');
    assert.equal(pMoon.get('t'), '1767225600');
    assert.equal(pMoon.get('ofs'), '12.3,5.6,-18.9');
    assert.equal(pMoon.get('lang'), 'zh');

    const qTour = buildShareQuery({
        tour: 'voyager2',
        cruise: true,
        focus: 'Saturn',
        scale: 'stylized',
        lang: 'en',
    });
    const pTour = new URLSearchParams(qTour);
    assert.equal(pTour.get('tour'), 'voyager2');
    assert.equal(pTour.get('cruise'), null);
    assert.equal(pTour.get('focus'), null);
    assert.equal(pTour.get('scale'), 'stylized');
    assert.equal(pTour.get('lang'), 'en');

    // 2) URL ?scale=real must not overwrite receiver localStorage preference
    let storedWrites = 0;
    const prevWin = globalThis.window;
    const prevLoc = globalThis.location;
    const prevStorage = globalThis.localStorage;
    try {
        const mockStorage = {
            getItem: () => 'stylized',
            setItem: () => {
                storedWrites++;
            },
        };
        globalThis.localStorage = mockStorage;
        globalThis.window = { location: { search: '?scale=real' }, localStorage: mockStorage };
        const { PLANETS, EXTRA_BODIES, getInitialScaleMode } = await import('../js/data.js');
        assert.equal(getInitialScaleMode(), 'real');
        assert.equal(storedWrites, 0, 'getInitialScaleMode must not persist URL ?scale= into localStorage');

        // Venus retrograde fix: world-frame Y angular velocity must be negative (< 0)
        const venus = PLANETS.find((p) => p.name === 'Venus');
        assert.ok(venus && venus.rotationSpeed * Math.cos(venus.tilt) < 0, 'Venus spin must be truly retrograde');
        assert.deepEqual(EXTRA_BODIES.map((b) => b.name), ['Pluto', 'Halley']);
    } finally {
        globalThis.window = prevWin;
        if (prevLoc !== undefined) globalThis.location = prevLoc;
        if (prevStorage !== undefined) globalThis.localStorage = prevStorage;
    }

    // 3) Ephemeris, speed presets, Earth comparison, audio & gyro contracts
    assert.ok(SPEED_PRESETS.includes(60) && SPEED_PRESETS.includes(-60));
    const cmp = formatEarthComparison(69911);
    assert.equal(cmp.radiusRatio, '11.0');
    assert.equal(cmp.volumeRatio, '1,321');

    const E = solveKepler(0.8, 0.967);
    assert.ok(Math.abs(E - 0.967 * Math.sin(E) - 0.8) < 1e-10);
    const states = getAllHeliocentricStates(Date.UTC(2026, 0, 1));
    assert.ok(states.Earth && states.Pluto && states.Halley);

    assert.equal(typeof audioMod.isAudioEnabled, 'function');
    assert.equal(typeof audioMod.playChime, 'function');
    assert.equal(audioMod.isAudioEnabled(), false);
    assert.equal(typeof gyroMod.isGyroSupported, 'function');
    assert.equal(typeof gyroMod.consumeGyroDelta, 'function');
});

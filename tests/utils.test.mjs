import test from 'node:test';
import assert from 'node:assert/strict';
import {
    SPEED_PRESETS,
    clampNum,
    dampFactor,
    resolveTextureTier,
    buildQualityLevels,
    nextSpeedPreset,
    getMoonOrbitRadius,
    formatEarthTimes,
    formatMoonPeriod,
    simClockToDays,
    buildShareQuery,
    computeSunOcclusion,
} from '../js/utils.js';

test('clampNum bounds values', () => {
    assert.equal(clampNum(-2, 0, 5), 0);
    assert.equal(clampNum(3, 0, 5), 3);
    assert.equal(clampNum(8, 0, 5), 5);
});

test('dampFactor is frame-rate invariant across split time steps', () => {
    assert.equal(dampFactor(8, 0), 0);
    assert.equal(dampFactor(8, -0.1), 0);
    assert.equal(dampFactor(0, 0.016), 0);

    // Two half-steps of exponential damping equal one full step exactly: 1 - (1 - fHalf)^2 === fFull
    const fHalf = dampFactor(8, 1 / 120);
    const fFull = dampFactor(8, 1 / 60);
    const combined = 1 - (1 - fHalf) * (1 - fHalf);
    assert.ok(Math.abs(combined - fFull) < 1e-12);
});

test('buildShareQuery produces minimal canonical deep-link parameters', () => {
    assert.equal(buildShareQuery({ scale: 'stylized', paused: false, speed: 1 }), '');
    assert.equal(
        buildShareQuery({ focus: 'Saturn', scale: 'real', paused: true, speed: -2, lang: 'en' }),
        'focus=Saturn&scale=real&paused=1&speed_x=-2&lang=en',
    );
    // Cruise takes precedence over static focus in shared URLs
    assert.equal(
        buildShareQuery({ focus: 'Earth', cruise: true, scale: 'stylized', paused: false, speed: 1 }),
        'cruise=1',
    );
});

test('resolveTextureTier picks 512 WebP on mobile/iOS without falling back to 2k JPEG', () => {
    assert.equal(resolveTextureTier({ coarse: true, memory: 8 }), '512');
    assert.equal(resolveTextureTier({ coarse: false, narrowTouch: true, memory: 8 }), '512');
    assert.equal(resolveTextureTier({ coarse: false, memory: 2 }), '512');
    assert.equal(resolveTextureTier({ coarse: false, memory: 8 }), '1k');
    assert.equal(resolveTextureTier({ override: '2k', coarse: true, memory: 2 }), '2k');
    assert.equal(resolveTextureTier({ override: '1k', coarse: true }), '1k');
    assert.equal(resolveTextureTier({ override: 'invalid', coarse: false, memory: 8 }), '1k');
});

test('buildQualityLevels is strictly decreasing and never upgrades DPR', () => {
    assert.deepEqual(buildQualityLevels(2), [2, 1.5, 1]);
    assert.deepEqual(buildQualityLevels(3), [2, 1.5, 1]);
    assert.deepEqual(buildQualityLevels(1.5), [1.5, 1, 0.75]);
    assert.deepEqual(buildQualityLevels(1.25), [1.25, 1, 0.75]);
    assert.deepEqual(buildQualityLevels(1), [1, 0.75]);
    assert.deepEqual(buildQualityLevels(0.75), [0.75]);
    assert.deepEqual(buildQualityLevels(NaN), [1, 0.75]);
    for (const dpr of [0.5, 1, 1.25, 1.5, 2, 3]) {
        const levels = buildQualityLevels(dpr);
        assert.ok(levels.length >= 1);
        for (let i = 1; i < levels.length; i++) {
            assert.ok(levels[i] < levels[i - 1], `levels for dpr=${dpr} must decrease`);
        }
    }
});

test('nextSpeedPreset steps across forward and reverse presets symmetrically', () => {
    assert.ok(SPEED_PRESETS.includes(-0.5));
    assert.equal(nextSpeedPreset(1, 1), 2);
    assert.equal(nextSpeedPreset(1, -1), 0.5);
    assert.equal(nextSpeedPreset(0.25, -1), -0.25);
    assert.equal(nextSpeedPreset(-0.25, -1), -0.5);
    assert.equal(nextSpeedPreset(-0.5, -1), -1);
    assert.equal(nextSpeedPreset(-2, 1), -1);
    assert.equal(nextSpeedPreset(-5, -1), null);
    assert.equal(nextSpeedPreset(5, 1), null);
    assert.equal(nextSpeedPreset(1, 0), null);
});

test('getMoonOrbitRadius stays outside planet surface and preserves order', () => {
    const single = getMoonOrbitRadius(10, 1, 0);
    assert.ok(single > 2.0 && single <= 4.6);

    const four = [0, 1, 2, 3].map((i) => getMoonOrbitRadius(27, 4, i));
    assert.equal(four[0], 2.0);
    assert.equal(four[3], 4.0);
    for (let i = 1; i < four.length; i++) {
        assert.ok(four[i] > four[i - 1]);
    }
});

test('formatEarthTimes computes volume ratio accurately', () => {
    assert.equal(formatEarthTimes(6371), '1.0');
    assert.equal(formatEarthTimes(3390), '0.15');
    assert.equal(formatEarthTimes(69911), '1,321');
});

test('formatMoonPeriod handles short, long, and retrograde moons', () => {
    const zh = { 'unit.hours': '小时', 'unit.days': '天', 'info.retrograde': '逆行' };
    const en = { 'unit.hours': 'h', 'unit.days': 'days', 'info.retrograde': 'retrograde' };
    const tZh = (k) => zh[k];
    const tEn = (k) => en[k];

    assert.equal(formatMoonPeriod(0.319, tZh, 'zh'), '7.7 小时');
    assert.equal(formatMoonPeriod(27.32, tEn, 'en'), '27.32 days');
    assert.equal(formatMoonPeriod(-5.877, tZh, 'zh'), '5.877 天（逆行）');
    assert.equal(formatMoonPeriod(-5.877, tEn, 'en'), '5.877 days (retrograde)');
});

test('simClockToDays converts simulation milliseconds to Earth days', () => {
    assert.equal(simClockToDays(1000 * 1000, 1000), 365.25);
    assert.equal(simClockToDays(-500 * 1000, 1000), -182.625);
    assert.equal(simClockToDays(60 * 1000, 60), 365.25);
});

test('computeSunOcclusion models total eclipse, annular transit, partial eclipse, and non-occluding bodies', () => {
    // Camera at (0, 0, 100), Sun at (0, 0, 0) with radius 20 -> sunAng = 0.2
    // 1) Planet far off-axis: no occlusion
    assert.equal(computeSunOcclusion(0, 0, 100, 20, 80, 0, 50, 10), 1);
    // 2) Planet behind the Sun (z = -50): no occlusion
    assert.equal(computeSunOcclusion(0, 0, 100, 20, 0, 0, -50, 15), 1);
    // 3) Planet behind the camera (z = 150): no occlusion
    assert.equal(computeSunOcclusion(0, 0, 100, 20, 0, 0, 150, 15), 1);
    // 4) Close planet directly in front of Sun (z = 70, dist from cam = 30, radius = 10 -> planetAng = 0.333 > sunAng 0.2): total eclipse
    assert.equal(computeSunOcclusion(0, 0, 100, 20, 0, 0, 70, 10), 0);
    // 5) Small planet transiting center of Sun (z = 20, dist from cam = 80, radius = 8 -> planetAng = 0.1 < sunAng 0.2): annular transit (cover = 0.25 -> vis = 0.75)
    assert.ok(Math.abs(computeSunOcclusion(0, 0, 100, 20, 0, 0, 20, 8) - 0.75) < 1e-6);
    // 6) Partial eclipse at limb lies strictly between 0 and 1
    const partial = computeSunOcclusion(0, 0, 100, 20, 9, 0, 70, 10);
    assert.ok(partial > 0 && partial < 1, `expected partial visibility in (0,1), got ${partial}`);
});

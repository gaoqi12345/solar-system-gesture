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
    formatEarthComparison,
    formatMoonPeriod,
    simClockToDays,
    buildShareQuery,
    computeSunOcclusion,
} from '../js/utils.js';
import {
    J2000_MS,
    solveKepler,
    getHeliocentricState,
    getAllHeliocentricStates,
} from '../js/ephemeris.js';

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

test('buildShareQuery explicitly preserves scale/lang and supports epoch t, cam, ofs, and tour', () => {
    assert.equal(buildShareQuery({ scale: 'stylized', paused: false, speed: 1 }), 'scale=stylized');
    assert.equal(
        buildShareQuery({ scale: 'stylized', paused: false, speed: 1, lang: 'zh' }),
        'scale=stylized&lang=zh',
    );
    assert.equal(
        buildShareQuery({ focus: 'Saturn', scale: 'real', paused: true, speed: -2, lang: 'en' }),
        'focus=Saturn&scale=real&paused=1&speed_x=-2&lang=en',
    );
    // Cruise takes precedence over static focus in shared URLs
    assert.equal(
        buildShareQuery({ focus: 'Earth', cruise: true, scale: 'stylized', paused: false, speed: 1 }),
        'cruise=1&scale=stylized',
    );
    // Tour takes precedence over cruise/focus and serializes t, ofs, cam to 1 decimal place
    assert.equal(
        buildShareQuery({
            tour: 'voyager2',
            cruise: true,
            focus: 'Jupiter',
            scale: 'real',
            paused: true,
            speed: 20,
            t: 240883200.4,
            ofs: [12.34, -5.67, 30.01],
            cam: [100.24, 50.0, -150.48, 0, -0.01, 10.55],
            lang: 'zh',
        }),
        'tour=voyager2&scale=real&paused=1&speed_x=20&t=240883200&ofs=12.3,-5.7,30.0&cam=100.2,50.0,-150.5,0.0,0.0,10.6&lang=zh',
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

test('nextSpeedPreset steps across expanded forward and reverse presets up to 60x', () => {
    for (const tier of [0.5, 1, 2, 5, 20, 60]) {
        assert.ok(SPEED_PRESETS.includes(tier), `SPEED_PRESETS should include ${tier}`);
        assert.ok(SPEED_PRESETS.includes(-tier), `SPEED_PRESETS should include -${tier}`);
    }
    assert.equal(nextSpeedPreset(1, 1), 2);
    assert.equal(nextSpeedPreset(1, -1), 0.5);
    assert.equal(nextSpeedPreset(0.5, -1), -0.5);
    assert.equal(nextSpeedPreset(-0.5, -1), -1);
    assert.equal(nextSpeedPreset(5, 1), 20);
    assert.equal(nextSpeedPreset(20, 1), 60);
    assert.equal(nextSpeedPreset(60, 1), null);
    assert.equal(nextSpeedPreset(-60, -1), null);
    assert.equal(nextSpeedPreset(1, 0), null);
});

test('getMoonOrbitRadius stays outside planet surface, preserves order, and respects Hill-sphere cap', () => {
    const single = getMoonOrbitRadius(10, 1, 0);
    assert.ok(single > 2.0 && single <= 4.6);

    const four = [0, 1, 2, 3].map((i) => getMoonOrbitRadius(27, 4, i));
    assert.equal(four[0], 2.0);
    assert.equal(four[3], 4.0);
    for (let i = 1; i < four.length; i++) {
        assert.ok(four[i] > four[i - 1]);
    }

    // Hill-sphere cap keeps world moon orbit strictly <= maxWorldRadius
    const maxWorld = 60;
    const capped = [0, 1, 2, 3].map((i) => getMoonOrbitRadius(27.35, 4, i, maxWorld));
    assert.ok(capped[0] >= 1.45);
    assert.ok(capped[3] * 27.35 <= maxWorld + 1e-9);
    for (let i = 1; i < capped.length; i++) {
        assert.ok(capped[i] > capped[i - 1]);
    }
});

test('formatEarthTimes and formatEarthComparison compute radius and volume ratios accurately', () => {
    assert.equal(formatEarthTimes(6371), '1.0');
    assert.equal(formatEarthTimes(3390), '0.15');
    assert.equal(formatEarthTimes(69911), '1,321');

    assert.deepEqual(formatEarthComparison(6371), { radiusRatio: '1.0', volumeRatio: '1.0' });
    assert.deepEqual(formatEarthComparison(3390), { radiusRatio: '0.53', volumeRatio: '0.15' });
    assert.deepEqual(formatEarthComparison(69911), { radiusRatio: '11.0', volumeRatio: '1,321' });
    assert.deepEqual(formatEarthComparison(696340), { radiusRatio: '109', volumeRatio: '1,305,693' });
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
    assert.equal(computeSunOcclusion(0, 0, 100, 20, 80, 0, 50, 10), 1);
    assert.equal(computeSunOcclusion(0, 0, 100, 20, 0, 0, -50, 15), 1);
    assert.equal(computeSunOcclusion(0, 0, 100, 20, 0, 0, 150, 15), 1);
    assert.equal(computeSunOcclusion(0, 0, 100, 20, 0, 0, 70, 10), 0);
    assert.ok(Math.abs(computeSunOcclusion(0, 0, 100, 20, 0, 0, 20, 8) - 0.75) < 1e-6);
    const partial = computeSunOcclusion(0, 0, 100, 20, 9, 0, 70, 10);
    assert.ok(partial > 0 && partial < 1, `expected partial visibility in (0,1), got ${partial}`);
});

test('ephemeris solveKepler and getHeliocentricState converge for all 8 planets, Pluto, and Halley (e=0.967)', () => {
    for (const e of [0, 0.0167, 0.2056, 0.2488, 0.967, 0.995]) {
        for (const M of [-3.1, -1.2, -0.05, 0, 0.02, 0.8, 2.9]) {
            const E = solveKepler(M, e);
            const residual = Math.abs(E - e * Math.sin(E) - M);
            assert.ok(residual < 1e-11, `Kepler residual too large for e=${e}, M=${M}: ${residual}`);
        }
    }

    // At J2000.0 (2000-01-01 12:00 UTC), Earth is near perihelion (~0.983 AU, ecliptic longitude ~100 deg)
    const earthJ2000 = getHeliocentricState('Earth', J2000_MS);
    assert.ok(earthJ2000.rAU > 0.98 && earthJ2000.rAU < 0.986);
    const earthDeg = (earthJ2000.lonRad * 180) / Math.PI;
    assert.ok(earthDeg > 98 && earthDeg < 103, `expected Earth J2000 lon ~100 deg, got ${earthDeg}`);

    // Halley 1986 perihelion (1986-02-09): rAU ≈ 0.5885 AU; aphelion (~2023.8): rAU ≈ 35.1 AU
    const halleyPeri = getHeliocentricState('Halley', Date.UTC(1986, 1, 9));
    assert.ok(halleyPeri.rAU > 0.58 && halleyPeri.rAU < 0.61, `expected Halley perihelion ~0.59 AU, got ${halleyPeri.rAU}`);
    const halleyAph = getHeliocentricState('Halley', Date.UTC(2023, 11, 1));
    assert.ok(halleyAph.rAU > 34.5 && halleyAph.rAU < 35.5, `expected Halley aphelion ~35.1 AU, got ${halleyAph.rAU}`);

    const all = getAllHeliocentricStates(Date.now());
    for (const name of ['Mercury', 'Venus', 'Earth', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto', 'Halley']) {
        assert.ok(all[name] && Number.isFinite(all[name].lonRad) && all[name].rAU > 0.2);
    }
});

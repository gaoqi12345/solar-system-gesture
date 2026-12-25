import test from 'node:test';
import assert from 'node:assert/strict';
import {
    clamp,
    CurlTracker,
    classifyGesture,
    OneEuroFilter,
    PairMatcher,
    TypeStabilizer,
    PinchTracker,
    SwipeDetector,
    DialDetector,
    mapModelGesture,
    CategoryGate,
    hybridClassify,
    AutoRange,
    palmFacing,
    adaptiveMoveSpeed,
    pointerBallistics,
    handScale2D,
    toScreenNorm,
    parseInvertParam,
    computeOrbitStep
} from '../gesture-core.js';

function makeHand({ curled = [], pinch = false, palmX = 0.5 } = {}) {
    const lm = Array.from({ length: 21 }, () => ({ x: palmX, y: 0.7, z: 0 }));
    lm[0] = { x: palmX, y: 0.95, z: 0 };
    const mcps = [5, 9, 13, 17];
    const tips = [8, 12, 16, 20];
    for (let i = 0; i < 4; i++) {
        lm[mcps[i]] = { x: palmX, y: 0.70, z: 0 };
        lm[tips[i]] = curled.includes(i)
            ? { x: palmX, y: 0.76, z: 0 }
            : { x: palmX, y: 0.42, z: 0 };
    }
    lm[4] = pinch
        ? { x: palmX + 0.05, y: 0.42, z: 0 }
        : { x: palmX - 0.20, y: 0.60, z: 0 };
    return lm;
}

test('clamp bounds values', () => {
    assert.equal(clamp(-1, 0, 1), 0);
    assert.equal(clamp(2, 0, 1), 1);
    assert.equal(clamp(0.5, 0, 1), 0.5);
});

test('OneEuroFilter converges without NaN and beta reacts faster', () => {
    const slow = new OneEuroFilter({ freq: 30, minCutOff: 0.5, beta: 0 });
    const fast = new OneEuroFilter({ freq: 30, minCutOff: 0.5, beta: 2 });
    let slowValue = 0;
    let fastValue = 0;
    for (let i = 0; i < 120; i++) {
        slowValue = slow.filter(1, i * 33);
        fastValue = fast.filter(1, i * 33);
        assert.equal(Number.isNaN(slowValue), false);
        assert.equal(Number.isNaN(fastValue), false);
    }
    assert.ok(Math.abs(slowValue - 1) < 0.01);
    assert.ok(Math.abs(fastValue - 1) < 0.01);
    const slowStep = new OneEuroFilter({ minCutOff: 0.1, beta: 0 });
    const fastStep = new OneEuroFilter({ minCutOff: 0.1, beta: 4 });
    slowStep.filter(0, 0);
    fastStep.filter(0, 0);
    assert.ok(fastStep.filter(1, 33) > slowStep.filter(1, 33));
});

test('CurlTracker uses hysteresis', () => {
    const tracker = new CurlTracker();
    const hand = makeHand({ curled: [0] });
    tracker.update(hand);
    assert.equal(tracker.curls[0], true);
    for (const ratioY of [0.76, 0.80, 0.84]) {
        hand[8].y = 0.70 + ratioY * 0.25;
        assert.equal(tracker.update(hand).curls[0], true);
    }
    hand[8].y = 0.42;
    assert.equal(tracker.update(hand).curls[0], false);
});

test('classifyGesture recognizes six types', () => {
    const lm = makeHand();
    assert.equal(classifyGesture(lm, [false, false, false, false], false), 'open');
    lm[4] = { x: 0.52, y: 0.70, z: 0 };
    assert.equal(classifyGesture(lm, [true, true, true, true], false), 'fist');
    assert.equal(classifyGesture(lm, [false, true, true, true], false), 'point');
    assert.equal(classifyGesture(lm, [false, false, true, true], false), 'two');
    assert.equal(classifyGesture(lm, [false, false, false, false], true), 'pinch');
    assert.equal(classifyGesture(lm, [true, false, false, true], false), 'unknown');
});

test('classifyGesture distinguishes thumbs up from a closed fist', () => {
    const thumbsUp = makeHand({ curled: [0, 1, 2, 3] });
    thumbsUp[4] = { x: 0.5, y: 0.20, z: 0 };
    assert.equal(classifyGesture(thumbsUp, [true, true, true, true], false), 'thumbsUp');

    const fist = makeHand({ curled: [0, 1, 2, 3] });
    fist[4] = { x: 0.52, y: 0.70, z: 0 };
    assert.equal(classifyGesture(fist, [true, true, true, true], false), 'fist');
});

test('SwipeDetector detects one right swipe and observes cooldown', () => {
    const detector = new SwipeDetector();
    const results = [];
    for (let i = 0; i <= 6; i++) results.push(detector.update(i * 0.05, 0, i * 33));
    assert.equal(results.filter((result) => result.dir === 1).length, 1);
    for (let i = 7; i <= 12; i++) detector.update(0.3 + (i - 7) * 0.05, 0, i * 33);
    assert.equal(detector.update(0.7, 0, 400).dir, 0);
});

test('SwipeDetector rejects vertical and slow movement', () => {
    const vertical = new SwipeDetector();
    for (let i = 0; i <= 8; i++) assert.equal(vertical.update(0, i * 0.05, i * 33).dir, 0);

    const slow = new SwipeDetector();
    for (let i = 0; i <= 300; i++) assert.equal(slow.update(i * 0.1 / 300, 0, i * 33).dir, 0);
});

test('DialDetector accumulates rotation and ignores jumps', () => {
    const detector = new DialDetector();
    assert.equal(detector.update(0, 0).step, 0);
    assert.equal(detector.update(0.20, 80).step, 0);
    assert.equal(detector.update(0.42, 160).step, 0);
    assert.equal(detector.update(0.65, 240).step, 1);
    assert.equal(detector.update(0.45, 560).step, 0);
    assert.equal(detector.update(0.20, 640).step, 0);
    assert.equal(detector.update(0, 720).step, -1);
    assert.equal(detector.update(-0.25, 800).step, 0);

    const jump = new DialDetector();
    jump.update(0, 0);
    assert.equal(jump.update(1.2, 100).step, 0);
    assert.equal(jump.update(1.3, 200).step, 0);
});

test('DialDetector observes step cooldown', () => {
    const detector = new DialDetector();
    detector.update(0, 0);
    assert.equal(detector.update(0.30, 100).step, 0);
    assert.equal(detector.update(0.65, 300).step, 1);
    assert.equal(detector.update(1.05, 500).step, 0);
    assert.equal(detector.update(1.25, 550).step, 0);
});

test('PinchTracker uses normalized distance and hysteresis', () => {
    const tracker = new PinchTracker();
    const hand = makeHand({ pinch: true });
    assert.equal(tracker.update(hand).pinch, true);
    hand[4].x = 0.5 - 0.10;
    assert.equal(tracker.update(hand).pinch, true);
    hand[4].x = 0.0;
    assert.equal(tracker.update(hand).pinch, false);
});

test('TypeStabilizer observes time thresholds', () => {
    const stabilizer = new TypeStabilizer({ default: 100, open: 100, fist: 80 });
    assert.equal(stabilizer.update('open', 0), 'unknown');
    assert.equal(stabilizer.update('open', 99), 'unknown');
    assert.equal(stabilizer.update('open', 100), 'open');
    assert.equal(stabilizer.update('fist', 101), 'open');
    assert.equal(stabilizer.update('fist', 180), 'open');
    assert.equal(stabilizer.update('fist', 181), 'fist');
});

test('PairMatcher keeps identity when detection order flips', () => {
    const matcher = new PairMatcher();
    const first = [makeHand({ palmX: 0.2 }), makeHand({ palmX: 0.8 })];
    assert.deepEqual(matcher.match(first), { left: 0, right: 1 });
    const flipped = [makeHand({ palmX: 0.79 }), makeHand({ palmX: 0.21 })];
    assert.deepEqual(matcher.match(flipped), { left: 1, right: 0 });
});

test('mapModelGesture maps official MediaPipe categories', () => {
    assert.equal(mapModelGesture('Closed_Fist'), 'fist');
    assert.equal(mapModelGesture('Open_Palm'), 'open');
    assert.equal(mapModelGesture('Pointing_Up'), 'point');
    assert.equal(mapModelGesture('Victory'), 'two');
    assert.equal(mapModelGesture('Thumb_Up'), 'thumbsUp');
    assert.equal(mapModelGesture('ILoveYou'), 'retreat');
    assert.equal(mapModelGesture('None'), 'unknown');
    assert.equal(mapModelGesture('Thumb_Down'), 'unknown');
    assert.equal(mapModelGesture('Unknown_Thing'), 'unknown');
    assert.equal(mapModelGesture(undefined), 'unknown');
});

test('CategoryGate uses enter/exit hysteresis', () => {
    const gate = new CategoryGate({ enter: 0.6, exit: 0.45 });
    assert.equal(gate.update('fist', 0.7), 'fist');
    assert.equal(gate.update('fist', 0.5), 'fist');
    assert.equal(gate.update('fist', 0.4), 'unknown');
    assert.equal(gate.update('open', 0.55), 'unknown');
    assert.equal(gate.update('open', 0.62), 'open');
    gate.update('unknown', 0.99);
    assert.equal(gate.current, 'unknown');
    gate.reset();
    assert.equal(gate.current, 'unknown');
});

test('CategoryGate tolerates brief unknown jitter frames when unknownTolerance is set', () => {
    const gate = new CategoryGate({
        enter: 0.5,
        exit: 0.35,
        unknownTolerance: 2,
        enterByType: { two: 0.62, thumbsUp: 0.62 }
    });
    assert.equal(gate.update('fist', 0.52), 'fist');
    // 1~2 frames of brief None/unknown jitter should NOT drop the active fist drag
    assert.equal(gate.update('unknown', 0), 'fist');
    assert.equal(gate.update('unknown', 0), 'fist');
    // 3rd consecutive unknown clears cleanly
    assert.equal(gate.update('unknown', 0), 'unknown');

    // Discrete gestures require higher enterByType threshold (0.62)
    assert.equal(gate.update('two', 0.55), 'unknown');
    assert.equal(gate.update('two', 0.64), 'two');
});

test('hybridClassify falls back to geometric curls only for clear continuous gestures', () => {
    const fistHand = makeHand({ curled: [0, 1, 2, 3] });
    fistHand[4] = { x: 0.52, y: 0.70, z: 0 };
    // Model confident -> keep model result
    const fromModel = hybridClassify(fistHand, [true, true, true, true], 'Closed_Fist', 0.82);
    assert.equal(fromModel.type, 'fist');
    assert.equal(fromModel.source, 'model');

    // Model returns None on clear hand -> geometric fallback detects continuous fist/point
    const geoFist = hybridClassify(fistHand, [true, true, true, true], 'None', 0.1, { handPresence: 0.9 });
    assert.equal(geoFist.type, 'fist');
    assert.equal(geoFist.source, 'geo');
    assert.ok(geoFist.score >= 0.5);

    const pointHand = makeHand({ curled: [1, 2, 3] });
    const geoPoint = hybridClassify(pointHand, [false, true, true, true], 'None', 0.2, { handPresence: 0.85 });
    assert.equal(geoPoint.type, 'point');
    assert.equal(geoPoint.source, 'geo');

    // Low hand presence (< 0.75) or discrete gesture ('two') must NOT trigger geometric fallback false positives
    const blurryFist = hybridClassify(fistHand, [true, true, true, true], 'None', 0.1, { handPresence: 0.55 });
    assert.equal(blurryFist.type, 'unknown');

    const victoryHand = makeHand({ curled: [2, 3] });
    const geoTwoBlocked = hybridClassify(victoryHand, [false, false, true, true], 'None', 0.2, { handPresence: 0.95 });
    assert.equal(geoTwoBlocked.type, 'unknown');
});
function makePalm(index, pinky, wrist = { x: 0.5, y: 0.9, z: 0 }) {
    const lm = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
    lm[0] = wrist;
    lm[5] = index;
    lm[17] = pinky;
    return lm;
}

test('AutoRange amplifies narrow motion and damps wide motion', () => {
    const narrow = new AutoRange({ size: 40, warmup: 10 });
    let amp = 1;
    for (let i = 0; i < 40; i++) amp = narrow.update(0.5 + Math.sin(i) * 0.05);
    assert.ok(amp > 2 && amp <= 2.5, `narrow amp=${amp}`);

    const wide = new AutoRange({ size: 40, warmup: 10 });
    for (let i = 0; i < 40; i++) amp = wide.update(0.5 + Math.sin(i) * 0.6);
    assert.ok(amp < 0.6 && amp >= 0.5, `wide amp=${amp}`);

    const warm = new AutoRange({ warmup: 10 });
    assert.equal(warm.update(0.5), 1);

    // minMove prevents stationary frames from collapsing the calibrated wide range
    const steadyGuard = new AutoRange({ size: 30, warmup: 10, maxAmp: 1.6, minMove: 0.005 });
    let activeAmp = 1;
    for (let i = 0; i < 30; i++) activeAmp = steadyGuard.update(Math.sin(i * 0.4) * 0.5);
    assert.ok(activeAmp < 0.8, `expected wide motion amp < 0.8, got ${activeAmp}`);
    const lastPos = Math.sin(29 * 0.4) * 0.5;
    let restingAmp = activeAmp;
    for (let j = 0; j < 100; j++) restingAmp = steadyGuard.update(lastPos + 0.001);
    assert.equal(restingAmp, activeAmp, 'holding hand still must not collapse AutoRange span');
});

test('palmFacing distinguishes facing vs edge-on palm', () => {
    const facing = makePalm({ x: 0.4, y: 0.7, z: 0 }, { x: 0.6, y: 0.7, z: 0 });
    assert.ok(palmFacing(facing) > 0.99, `facing=${palmFacing(facing)}`);
    const edge = makePalm({ x: 0.45, y: 0.7, z: 0.05 }, { x: 0.45, y: 0.7, z: -0.05 });
    assert.ok(palmFacing(edge) < 0.2, `edge=${palmFacing(edge)}`);
});

test('adaptiveMoveSpeed scales with distance and hold time', () => {
    assert.equal(adaptiveMoveSpeed(0, 0), 30);
    assert.equal(adaptiveMoveSpeed(200, 0), 30);
    assert.ok(Math.abs(adaptiveMoveSpeed(500, 0) - 60) < 1e-6);
    assert.equal(adaptiveMoveSpeed(5000, 0), 90);
    assert.equal(adaptiveMoveSpeed(500, 2), 120);
    assert.equal(adaptiveMoveSpeed(500, 99), 120);
    assert.equal(adaptiveMoveSpeed(500, 0, 2), 120);
    assert.equal(adaptiveMoveSpeed(NaN, NaN), 30);
});

test('SwipeDetector enforces minimum speed', () => {
    const slow = new SwipeDetector({ windowMs: 600 });
    let slowDir = 0;
    for (let i = 0; i <= 16; i++) slowDir = slowDir || slow.update(i * 0.016, 0, i * 33).dir;
    assert.equal(slowDir, 0);

    const fast = new SwipeDetector({ windowMs: 600 });
    let fastDir = 0;
    for (let i = 0; i <= 8; i++) fastDir = fastDir || fast.update(i * 0.03, 0, i * 33).dir;
    assert.equal(fastDir, 1);
});

test('toScreenNorm maps mirrored front-camera landmarks so rightward and upward moves yield positive deltas', () => {
    assert.deepEqual(toScreenNorm(1.0, 1.0, true), { x: -1, y: -1 });
    assert.deepEqual(toScreenNorm(0.5, 0.5, true), { x: 0, y: 0 });
    assert.deepEqual(toScreenNorm(0.0, 0.0, true), { x: 1, y: 1 });
    assert.deepEqual(toScreenNorm(0.75, 0.25, false), { x: 0.5, y: 0.5 });
    assert.deepEqual(toScreenNorm(NaN, undefined, true), { x: 0, y: 0 });

    // In mirrored preview, hand moving right reduces raw sensor palm.x (0.65 -> 0.45) and moving up reduces palm.y
    const p0 = toScreenNorm(0.65, 0.65, true);
    const p1 = toScreenNorm(0.45, 0.45, true);
    assert.ok(p1.x - p0.x > 0, `expected deltaX > 0 on rightward mirror motion, got ${p1.x - p0.x}`);
    assert.ok(p1.y - p0.y > 0, `expected deltaY > 0 on upward motion, got ${p1.y - p0.y}`);
    assert.ok(Math.abs((p1.x - p0.x) - 0.4) < 1e-12);
    assert.ok(Math.abs((p1.y - p0.y) - 0.4) < 1e-12);
});

test('parseInvertParam accepts 1 and true while defaulting to grab-drag false', () => {
    assert.equal(parseInvertParam(''), false);
    assert.equal(parseInvertParam(null), false);
    assert.equal(parseInvertParam(undefined), false);
    assert.equal(parseInvertParam('?sens=3.8'), false);
    assert.equal(parseInvertParam('?invert=0'), false);
    assert.equal(parseInvertParam('?invert=false'), false);
    assert.equal(parseInvertParam('?invert='), false);
    assert.equal(parseInvertParam('?invert=2'), false);

    assert.equal(parseInvertParam('?invert=1'), true);
    assert.equal(parseInvertParam('?invert=true'), true);
    assert.equal(parseInvertParam('?invert=TRUE'), true);
    assert.equal(parseInvertParam('?sens=4&invert= 1 '), true);
    assert.equal(parseInvertParam(new URLSearchParams('invert=true')), true);
});

test('computeOrbitStep aligns default fist drag with OrbitControls and reproduces legacy joystick when invert=true', () => {
    const startOffset = { x: 0, y: 0, z: 100 }; // theta = 0, phi = PI / 2
    const p0 = toScreenNorm(0.55, 0.55, true);
    const pRightUp = toScreenNorm(0.50, 0.50, true);
    const dx = pRightUp.x - p0.x; // +0.10 (fist pulled right in mirrored preview)
    const dy = pRightUp.y - p0.y; // +0.10 (fist pulled up in preview)

    // 1) Default grab-and-drag (invert = false): right -> theta decreases; up -> phi increases
    const grabRight = computeOrbitStep(startOffset, dx, 0, { rotSens: 3.8, invert: false });
    assert.ok(grabRight && grabRight.theta < 0, `expected theta < 0 on rightward grab, got ${grabRight?.theta}`);
    assert.ok(grabRight.x < 0);
    assert.ok(Math.abs(Math.hypot(grabRight.x, grabRight.y, grabRight.z) - 100) < 1e-9);

    const grabLeft = computeOrbitStep(startOffset, -dx, 0, { rotSens: 3.8, invert: false });
    assert.ok(grabLeft && grabLeft.theta > 0, `expected theta > 0 on leftward grab, got ${grabLeft?.theta}`);

    const grabUp = computeOrbitStep(startOffset, 0, dy, { rotSens: 3.8, invert: false });
    assert.ok(grabUp && grabUp.phi > Math.PI / 2, `expected phi > PI/2 on upward grab, got ${grabUp?.phi}`);
    assert.ok(grabUp.y < 0);

    const grabDown = computeOrbitStep(startOffset, 0, -dy, { rotSens: 3.8, invert: false });
    assert.ok(grabDown && grabDown.phi < Math.PI / 2, `expected phi < PI/2 on downward grab, got ${grabDown?.phi}`);

    // 2) ?invert=1 legacy joystick (invert = true): exact match to old unmirrored formula on both axes
    const inv = computeOrbitStep(startOffset, dx, dy, { rotSens: 3.8, invert: true });
    const legacyDx = (0.50 * 2 - 1) - (0.55 * 2 - 1); // -0.10 in old unmirrored sensor space
    const legacyDy = (-(0.50 * 2 - 1)) - (-(0.55 * 2 - 1)); // +0.10
    const expectedLegacyTheta = 0 - legacyDx * 3.8; // +0.38 (theta increases)
    const expectedLegacyPhi = Math.PI / 2 - legacyDy * 3.8; // PI/2 - 0.38 (phi decreases)

    assert.ok(inv && inv.theta > 0, 'invert=true rightward move must increase theta');
    assert.ok(inv.phi < Math.PI / 2, 'invert=true upward move must decrease phi');
    assert.ok(Math.abs(inv.theta - expectedLegacyTheta) < 1e-12);
    assert.ok(Math.abs(inv.phi - expectedLegacyPhi) < 1e-12);

    // 3) Safety & boundary guards
    assert.equal(computeOrbitStep({ x: 0, y: 0, z: 0.005 }, 0.1, 0.1), null);
    assert.equal(computeOrbitStep(startOffset, NaN, 0.1), null);
    const poleClamped = computeOrbitStep(startOffset, 0, 0.16, { rotSens: 20, invert: false });
    assert.equal(poleClamped.phi, Math.PI - 0.01);
});

test('retreat (ILoveYou) passes CategoryGate default 0.58 threshold, fast 75ms TypeStabilizer, and geometric fallback', () => {
    const gate = new CategoryGate({ enter: 0.5, exit: 0.35 });
    // Default enterByType.retreat is 0.58: 0.54 must be rejected, 0.60 accepted
    assert.equal(gate.update('retreat', 0.54), 'unknown');
    assert.equal(gate.update('retreat', 0.60), 'retreat');

    const stab = new TypeStabilizer();
    assert.equal(stab.update('retreat', 0), 'unknown');
    assert.equal(stab.update('retreat', 74), 'unknown');
    assert.equal(stab.update('retreat', 75), 'retreat');

    // Geometric ILoveYou: index & pinky open, middle & ring curled, thumb extended
    const ilyHand = makeHand({ curled: [1, 2] });
    assert.equal(classifyGesture(ilyHand, [false, true, true, false], false), 'retreat');
    const geoRetreat = hybridClassify(ilyHand, [false, true, true, false], 'None', 0.1, { handPresence: 0.88 });
    assert.equal(geoRetreat.type, 'retreat');
    assert.equal(geoRetreat.source, 'geo');
});

test('adaptiveMoveSpeed decelerates smoothly down to 4 near planet surface and stops at clearance <= 0', () => {
    // Backward compatibility when clearance is omitted
    assert.equal(adaptiveMoveSpeed(200, 0, 1), 30);
    // Far clearance keeps full speed
    assert.equal(adaptiveMoveSpeed(200, 0, 1, 150), 30);
    // Approaching surface decelerates smoothly down to minimum 4 units/sec
    const mid = adaptiveMoveSpeed(200, 0, 1, 20);
    assert.ok(mid < 30 && mid > 4, `expected smooth braking speed between 4 and 30, got ${mid}`);
    assert.equal(adaptiveMoveSpeed(200, 0, 1, 3), 4);
    assert.equal(adaptiveMoveSpeed(200, 2, 1, 1), 4);
    // Zero or negative clearance blocks forward clipping
    assert.equal(adaptiveMoveSpeed(200, 2, 1, 0), 0);
    assert.equal(adaptiveMoveSpeed(200, 2, 1, -5), 0);
});

test('DialDetector decays stale jitter over time and suppresses dial steps during radial zoom', () => {
    const dial = new DialDetector();
    dial.update(0, 0);
    dial.update(0.40, 80); // Accumulates +0.40 rad (< 0.60 threshold)

    // 1.5s of slow micro-jitter or idle gap decays accumulated angle close to 0
    for (let i = 1; i <= 25; i++) {
        assert.equal(dial.update(0.40 + (i % 2) * 0.004, 80 + i * 60, 0).step, 0);
    }
    // A subsequent 0.32 rad turn would have crossed 0.60 without decay, now safely below 0.60
    assert.equal(dial.update(0.72, 1700, 0).step, 0);

    // Rapid radial zoom (radialRate = 4.5 s^-1) dominates accidental wrist tilt (0.22 rad / 0.08s = 2.75 rad/s)
    const zoomDial = new DialDetector();
    zoomDial.update(0, 0);
    for (let i = 1; i <= 6; i++) {
        assert.equal(zoomDial.update(i * 0.20, i * 80, 4.5).step, 0);
    }
});

test('pointerBallistics damps slow fine aiming (~0.6x) and boosts fast sweeps (~1.3x)', () => {
    assert.equal(pointerBallistics(0), 0.6);
    assert.equal(pointerBallistics(NaN), 0.6);
    assert.equal(pointerBallistics(0.08), 0.6);
    const mid = pointerBallistics(0.95);
    assert.ok(mid > 0.85 && mid < 1.05, `expected mid-speed gain near 0.95, got ${mid}`);
    assert.equal(pointerBallistics(2.2), 1.3);
    assert.ok(pointerBallistics(0.4) < pointerBallistics(1.2));

    const hand = makeHand();
    hand[0].z = 0.8; // Large monocular z noise must not affect handScale2D
    assert.ok(Math.abs(handScale2D(hand) - 0.25) < 1e-9);
});

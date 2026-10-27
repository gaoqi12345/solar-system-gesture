import test from 'node:test';
import assert from 'node:assert/strict';
import {
    clamp,
    CurlTracker,
    classifyGesture,
    OneEuroFilter,
    PairMatcher,
    TypeStabilizer,
    PinchTracker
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
    assert.equal(classifyGesture(lm, [true, true, true, true], false), 'fist');
    assert.equal(classifyGesture(lm, [false, true, true, true], false), 'point');
    assert.equal(classifyGesture(lm, [false, false, true, true], false), 'two');
    assert.equal(classifyGesture(lm, [false, false, false, false], true), 'pinch');
    assert.equal(classifyGesture(lm, [true, false, false, true], false), 'unknown');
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

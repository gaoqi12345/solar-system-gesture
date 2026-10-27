// 手势识别的纯逻辑模块，不依赖浏览器环境。

export const IDX = {
    WRIST: 0,
    THUMB_TIP: 4,
    INDEX_TIP: 8,
    MIDDLE_MCP: 9,
    MIDDLE_TIP: 12,
    RING_TIP: 16,
    PINKY_TIP: 20,
    PALM: 9
};

export const HAND_CONNECTIONS = [
    [0, 1], [1, 2], [2, 3], [3, 4],
    [0, 5], [5, 6], [6, 7], [7, 8],
    [5, 9], [9, 10], [10, 11], [11, 12],
    [9, 13], [13, 14], [14, 15], [15, 16],
    [13, 17], [17, 18], [18, 19], [19, 20],
    [0, 17]
];

export function dist3(a, b) {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    const dz = (a.z || 0) - (b.z || 0);
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

export function handScale(lm) {
    return Math.max(0.001, dist3(lm[IDX.WRIST], lm[IDX.MIDDLE_MCP]));
}

export function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
}

function alphaFor(cutoff, te) {
    return 1 / (1 + (1 / (2 * Math.PI * cutoff)) / te);
}

export class OneEuroFilter {
    constructor({ freq = 30, minCutOff = 1.0, beta = 0.01, dCutOff = 1.0 } = {}) {
        this.freq = freq;
        this.minCutOff = minCutOff;
        this.beta = beta;
        this.dCutOff = dCutOff;
        this.reset();
    }

    filter(x, timestampMs) {
        const value = Number.isFinite(x) ? x : 0;
        let te = 1 / this.freq;
        if (this.lastT !== null && Number.isFinite(timestampMs)) {
            te = (timestampMs - this.lastT) / 1000;
        }
        te = clamp(Number.isFinite(te) ? te : 1 / this.freq, 1 / 240, 0.5);
        if (this.lastX === null) {
            this.lastX = value;
            this.lastDx = 0;
            this.lastT = Number.isFinite(timestampMs) ? timestampMs : null;
            return value;
        }

        const dx = (value - this.lastX) / te;
        const dAlpha = alphaFor(this.dCutOff, te);
        const dxHat = dAlpha * dx + (1 - dAlpha) * this.lastDx;
        const cutoff = this.minCutOff + this.beta * Math.abs(dxHat);
        const result = alphaFor(cutoff, te) * value +
            (1 - alphaFor(cutoff, te)) * this.lastX;
        this.lastX = result;
        this.lastDx = dxHat;
        this.lastT = Number.isFinite(timestampMs) ? timestampMs : null;
        return result;
    }

    reset() {
        this.lastX = null;
        this.lastDx = 0;
        this.lastT = null;
    }
}

const CURL_FINGERS = [
    [IDX.INDEX_TIP, 5],
    [IDX.MIDDLE_TIP, IDX.MIDDLE_MCP],
    [IDX.RING_TIP, 13],
    [IDX.PINKY_TIP, 17]
];

export class CurlTracker {
    constructor(thresholds = {}) {
        const defaults = {
            index: [0.75, 0.90],
            middle: [0.75, 0.90],
            ring: [0.73, 0.88],
            pinky: [0.65, 0.85]
        };
        this.thresholds = { ...defaults, ...thresholds };
        this.reset();
    }

    update(lm) {
        const names = ['index', 'middle', 'ring', 'pinky'];
        const curls = [];
        const ratios = [];
        for (let i = 0; i < CURL_FINGERS.length; i++) {
            const [tip, mcp] = CURL_FINGERS[i];
            const denominator = dist3(lm[mcp], lm[IDX.WRIST]);
            const ratio = denominator < 0.001 ? 0 : dist3(lm[tip], lm[mcp]) / denominator;
            ratios.push(ratio);
            const [enter, exit] = this.thresholds[names[i]];
            if (ratio < enter) {
                this.curls[i] = true;
            } else if (ratio > exit) {
                this.curls[i] = false;
            }
            curls.push(this.curls[i]);
        }
        return { curls, ratios };
    }

    reset() {
        this.curls = [false, false, false, false];
    }
}

export class PinchTracker {
    constructor([enter = 0.35, exit = 0.50] = []) {
        this.enter = enter;
        this.exit = exit;
        this.reset();
    }

    update(lm) {
        const ratio = dist3(lm[IDX.THUMB_TIP], lm[IDX.INDEX_TIP]) / handScale(lm);
        if (ratio < this.enter) {
            this.pinch = true;
        } else if (ratio > this.exit) {
            this.pinch = false;
        }
        return { pinch: this.pinch, ratio };
    }

    reset() {
        this.pinch = false;
    }
}

export function classifyGesture(lm, curls, pinch) {
    if (pinch) return 'pinch';
    const curled = curls.filter(Boolean).length;
    if (curled === 0) return 'open';
    if (curled >= 3 && curls[0]) return 'fist';
    if (curled >= 3) return 'point';
    if (curled === 2 && !curls[0] && !curls[1]) return 'two';
    return 'unknown';
}

export class TypeStabilizer {
    constructor(holds = {}) {
        this.holds = {
            default: 100,
            fist: 80,
            point: 80,
            two: 120,
            open: 80,
            unknown: 60,
            ...holds
        };
        this.reset();
    }

    update(type, nowMs) {
        const now = Number.isFinite(nowMs) ? nowMs : 0;
        if (type !== this.pending) {
            this.pending = type;
            this.pendingSince = now;
        }
        const hold = this.holds[type] ?? this.holds.default;
        if (type !== this.stable && now - this.pendingSince >= hold) {
            this.stable = type;
        }
        return this.stable;
    }

    reset() {
        this.pending = 'unknown';
        this.pendingSince = null;
        this.stable = 'unknown';
    }
}

function palmOf(hand) {
    const palm = hand[IDX.PALM];
    return { x: palm.x, y: palm.y, z: palm.z || 0 };
}

function distanceTo(a, b) {
    return a ? dist3(a, b) : 0;
}

export class PairMatcher {
    constructor() {
        this.reset();
    }

    match(hands, handedness) {
        if (!hands || hands.length < 2) return null;
        const candidates = [[0, 1], [1, 0]];
        let best = null;
        let bestCost = Infinity;
        for (const [left, right] of candidates) {
            let cost = 0;
            let terms = 0;
            if (this.leftPalm) {
                cost += distanceTo(this.leftPalm, palmOf(hands[left]));
                terms++;
            }
            if (this.rightPalm) {
                cost += distanceTo(this.rightPalm, palmOf(hands[right]));
                terms++;
            }
            if (terms && cost < bestCost) {
                bestCost = cost;
                best = { left, right };
            }
        }
        if (!best) {
            let leftHint = -1;
            let rightHint = -1;
            for (let i = 0; i < 2; i++) {
                const label = handedness?.[i]?.[0]?.categoryName || handedness?.[i]?.categoryName;
                if (label === 'Left') leftHint = i;
                if (label === 'Right') rightHint = i;
            }
            best = leftHint >= 0 && rightHint >= 0
                ? { left: leftHint, right: rightHint }
                : { left: 0, right: 1 };
        }
        this.leftPalm = palmOf(hands[best.left]);
        this.rightPalm = palmOf(hands[best.right]);
        return best;
    }

    reset() {
        this.leftPalm = null;
        this.rightPalm = null;
    }
}

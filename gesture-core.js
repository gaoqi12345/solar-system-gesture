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

export function dist2(a, b) {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    return Math.sqrt(dx * dx + dy * dy);
}

export function handScale(lm) {
    return Math.max(0.001, dist3(lm[IDX.WRIST], lm[IDX.MIDDLE_MCP]));
}

export function handScale2D(lm) {
    return Math.max(0.001, dist2(lm[IDX.WRIST], lm[IDX.MIDDLE_MCP]));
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
    const thumbReach = dist3(lm[IDX.THUMB_TIP], lm[5]) / handScale(lm);
    if (curled >= 3 && curls[0] && thumbReach > 0.85 &&
        lm[IDX.THUMB_TIP].y < lm[2].y - 0.04) return 'thumbsUp';
    if (curled >= 3 && curls[0]) return 'fist';
    if (curled >= 3) return 'point';
    if (curled === 2 && !curls[0] && curls[1] && curls[2] && !curls[3] && thumbReach > 0.75) return 'retreat';
    if (curled === 2 && !curls[0] && !curls[1]) return 'two';
    return 'unknown';
}

export class TypeStabilizer {
    constructor(holds = {}) {
        this.holds = {
            default: 100,
            fist: 80,
            point: 80,
            retreat: 75,
            two: 120,
            open: 80,
            thumbsUp: 200,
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

export class SwipeDetector {
    constructor({ minDx = 0.22, maxDyRatio = 0.55, windowMs = 320, cooldownMs = 900, minSpeed = 0.8 } = {}) {
        this.minDx = minDx;
        this.maxDyRatio = maxDyRatio;
        this.windowMs = windowMs;
        this.cooldownMs = cooldownMs;
        this.minSpeed = minSpeed; // 屏幕宽度/秒：过滤"慢速大位移"（例如缓慢平移手掌）
        this.reset();
    }

    update(x, y, nowMs) {
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(nowMs)) return { dir: 0 };
        this.samples.push({ x, y, time: nowMs });
        while (this.samples.length && nowMs - this.samples[0].time > this.windowMs) this.samples.shift();
        if (this.samples.length < 2) return { dir: 0 };
        const first = this.samples[0];
        const span = nowMs - first.time;
        const dx = x - first.x;
        const dy = y - first.y;
        const speed = span > 0 ? Math.abs(dx) / (span / 1000) : 0;
        const cooldownReady = this.lastTrigger === null || nowMs - this.lastTrigger >= this.cooldownMs;
        if (span >= 60 && Math.abs(dx) >= this.minDx &&
            Math.abs(dy) <= Math.abs(dx) * this.maxDyRatio && speed >= this.minSpeed && cooldownReady) {
            const dir = dx > 0 ? 1 : -1;
            this.samples = [];
            this.lastTrigger = nowMs;
            return { dir };
        }
        return { dir: 0 };
    }

    reset() {
        this.samples = [];
        this.lastTrigger = null;
    }
}

export class DialDetector {
    constructor(options = {}) {
        const opts = options || {};
        this.stepRad = Number.isFinite(opts.stepRad) ? opts.stepRad : 0.6;
        this.cooldownMs = Number.isFinite(opts.cooldownMs) ? opts.cooldownMs : 280;
        this.maxDeltaRad = Number.isFinite(opts.maxDeltaRad) ? opts.maxDeltaRad : 0.5;
        this.decayTauMs = Number.isFinite(opts.decayTauMs) && opts.decayTauMs > 0 ? opts.decayTauMs : 600;
        this.radialDominance = Number.isFinite(opts.radialDominance) ? opts.radialDominance : 1.25;
        this.reset();
    }

    update(angleRad, nowMs, radialRate = 0) {
        if (!Number.isFinite(angleRad) || !Number.isFinite(nowMs)) return { step: 0 };
        if (this.prev === null) {
            this.prev = angleRad;
            this.prevTime = nowMs;
            return { step: 0 };
        }
        const dt = this.prevTime !== null ? Math.max(0, nowMs - this.prevTime) : 0;
        this.prevTime = nowMs;
        let delta = angleRad - this.prev;
        // 屏幕空间角度（y 向下）按最短弧归一，角度增大代表屏幕顺时针。
        while (delta > Math.PI) delta -= Math.PI * 2;
        while (delta <= -Math.PI) delta += Math.PI * 2;
        this.prev = angleRad;
        if (Math.abs(delta) > this.maxDeltaRad) return { step: 0 };

        const dtSec = dt > 0 ? dt / 1000 : 1 / 30;
        const angRate = Math.abs(delta) / dtSec;
        const radSpeed = Number.isFinite(radialRate) && radialRate > 0 ? radialRate : 0;
        const radialSuppressed = radSpeed > 0.35 && radSpeed > angRate * this.radialDominance;

        // 慢速抖动、停顿间隙或开合缩放主导时按指数衰减清空残余累计角，防止双手缩放误触发倍速/倒放
        if (dt > 0 && (radialSuppressed || angRate < 0.8 || dt >= 250)) {
            this.acc *= Math.exp(-dt / this.decayTauMs);
        }
        if (radialSuppressed) {
            return { step: 0 };
        }

        this.acc += delta;
        const cooldownReady = this.lastStep === null || nowMs - this.lastStep >= this.cooldownMs;
        if (Math.abs(this.acc) >= this.stepRad && cooldownReady) {
            const step = this.acc > 0 ? 1 : -1;
            this.acc -= step * this.stepRad;
            this.lastStep = nowMs;
            return { step };
        }
        return { step: 0 };
    }

    reset() {
        this.prev = null;
        this.prevTime = null;
        this.acc = 0;
        this.lastStep = null;
    }
}

// ========== 官方手势模型（MediaPipe GestureRecognizer）适配 ==========
// 模型类别见 MediaPipe 文档：None / Closed_Fist / Open_Palm / Pointing_Up / Thumb_Down / Thumb_Up / Victory / ILoveYou
const MODEL_GESTURE_MAP = {
    Closed_Fist: 'fist',
    Open_Palm: 'open',
    Pointing_Up: 'point',
    Victory: 'two',
    Thumb_Up: 'thumbsUp',
    Thumb_Down: 'unknown',
    ILoveYou: 'retreat',
    None: 'unknown',
};

export function mapModelGesture(categoryName) {
    return MODEL_GESTURE_MAP[categoryName] || 'unknown';
}

// 类别分数滞回：同一类别低于 exit 则回到 unknown；切换类别需达到 enter（支持按手势覆盖 enterByType）；
// unknownTolerance > 0 时容忍短暂 1~2 帧 None 抖动，避免手势过程中瞬间掉帧重置
export class CategoryGate {
    constructor(options = {}) {
        const opts = options || {};
        this.enter = Number.isFinite(opts.enter) ? opts.enter : 0.6;
        this.exit = Number.isFinite(opts.exit) ? opts.exit : 0.45;
        this.unknownTolerance = Math.max(0, Number(opts.unknownTolerance) || 0);
        const defaultEnterByType = { retreat: 0.58 };
        this.enterByType = opts.enterByType && typeof opts.enterByType === 'object'
            ? { ...defaultEnterByType, ...opts.enterByType }
            : defaultEnterByType;
        this.current = 'unknown';
        this.score = 0;
        this.unknownStreak = 0;
    }

    update(type, score) {
        const value = Number.isFinite(score) ? score : 0;
        if (type === 'unknown') {
            if (this.current !== 'unknown' && this.unknownStreak < this.unknownTolerance) {
                this.unknownStreak++;
                this.score = value;
                return this.current;
            }
            // 模型明确"无手势"且超出宽容帧数后清空，避免旧手势卡住
            this.current = 'unknown';
            this.unknownStreak = 0;
            this.score = value;
            return this.current;
        }
        this.unknownStreak = 0;
        if (type === this.current) {
            if (value < this.exit) this.current = 'unknown';
        } else {
            const needed = Number.isFinite(this.enterByType[type]) ? this.enterByType[type] : this.enter;
            if (value >= needed) this.current = type;
        }
        this.score = value;
        return this.current;
    }

    reset() {
        this.current = 'unknown';
        this.score = 0;
        this.unknownStreak = 0;
    }
}

const DEFAULT_GEO_FALLBACKS = new Set(['fist', 'open', 'point', 'retreat']);

// 混合手势分类：优先采用官方模型类别；当手部存在置信度充足（>= minHandPresence）且模型返回 None/低分时，
// 仅对连续操控手势（fist / open / point）启用几何弯曲兜底，防止暗光或半程动作误触发离散切星/重置
export function hybridClassify(lm, curls, categoryName, score, options = {}) {
    const opts = typeof options === 'number' ? { fallbackThreshold: options } : (options || {});
    const fallbackThreshold = Number.isFinite(opts.fallbackThreshold) ? opts.fallbackThreshold : 0.5;
    const handPresence = Number.isFinite(opts.handPresence) ? opts.handPresence : 1;
    const minHandPresence = Number.isFinite(opts.minHandPresence) ? opts.minHandPresence : 0.75;
    const allowed = opts.allowedFallbacks ? new Set(opts.allowedFallbacks) : DEFAULT_GEO_FALLBACKS;

    const modelType = mapModelGesture(categoryName);
    const modelScore = Number.isFinite(score) ? score : 0;
    if (modelType !== 'unknown' && modelScore >= fallbackThreshold) {
        return { type: modelType, score: modelScore, source: 'model' };
    }
    if (handPresence >= minHandPresence) {
        const geoType = classifyGesture(lm, curls, false);
        if (geoType !== 'unknown' && allowed.has(geoType)) {
            return { type: geoType, score: Math.max(modelScore, 0.56), source: 'geo' };
        }
    }
    return { type: modelType, score: modelScore, source: 'model' };
}

// ========== 自适应辅助 ==========
// 掌心活动范围自适应：滑动窗口的 5%~95% 分位估计用户实际摆动幅度，
// 输出增量放大系数（窄范围放大、大范围缩小）；minMove > 0 时忽略静止帧，防止停手后窗口坍缩放大抖动
export class AutoRange {
    constructor({ size = 60, minSpan = 0.2, refSpan = 0.5, minAmp = 0.5, maxAmp = 2.5, warmup = 15, minMove = 0 } = {}) {
        this.size = size;
        this.minSpan = minSpan;
        this.refSpan = refSpan;
        this.minAmp = minAmp;
        this.maxAmp = maxAmp;
        this.warmup = warmup;
        this.minMove = Math.max(0, Number(minMove) || 0);
        this.reset();
    }

    update(x) {
        if (Number.isFinite(x)) {
            const movedEnough =
                this.lastSample === null ||
                this.minMove === 0 ||
                Math.abs(x - this.lastSample) >= this.minMove;
            if (movedEnough) {
                this.lastSample = x;
                this.samples.push(x);
                if (this.samples.length > this.size) this.samples.shift();
            }
        }
        if (this.samples.length < this.warmup) {
            this.amp = 1;
            return this.amp;
        }
        const sorted = this.samples.slice().sort((a, b) => a - b);
        const pick = (p) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)))];
        const span = Math.max(this.minSpan, pick(0.95) - pick(0.05));
        this.amp = clamp(this.refSpan / span, this.minAmp, this.maxAmp);
        return this.amp;
    }

    reset() {
        this.samples = [];
        this.amp = 1;
        this.lastSample = null;
    }
}

// 掌心朝向：返回|法线 z 分量|，越接近 1 表示掌面正对镜头（旋转最可靠）
export function palmFacing(lm) {
    const wrist = lm[IDX.WRIST];
    const indexMcp = lm[5];
    const pinkyMcp = lm[17];
    const ax = indexMcp.x - wrist.x;
    const ay = indexMcp.y - wrist.y;
    const az = (indexMcp.z || 0) - (wrist.z || 0);
    const bx = pinkyMcp.x - wrist.x;
    const by = pinkyMcp.y - wrist.y;
    const bz = (pinkyMcp.z || 0) - (wrist.z || 0);
    const nx = ay * bz - az * by;
    const ny = az * bx - ax * bz;
    const nz = ax * by - ay * bx;
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (len < 1e-6) return 0;
    return Math.abs(nz) / len;
}

// 前进/后退速度：距离越远越快（30~90 单位/秒），持续按住最多再提升 1 倍（holdSec 0~2 秒）
// 当传入第 4 参数 clearance（距天体表面净距）时：靠近表面平滑减速至最低 4 单位/秒，clearance <= 0 返回 0 防穿模
export function adaptiveMoveSpeed(distance, holdSec, speedScale = 1, clearance = undefined) {
    const base = clamp(0.12 * (Number.isFinite(distance) ? distance : 0), 30, 90);
    const hold = clamp(Number.isFinite(holdSec) ? holdSec : 0, 0, 2);
    const scale = Number.isFinite(speedScale) && speedScale > 0 ? speedScale : 1;
    const fullSpeed = base * scale * (1 + hold / 2);
    if (clearance === undefined || clearance === null || !Number.isFinite(clearance)) {
        return fullSpeed;
    }
    if (clearance <= 0) return 0;
    const nearCap = Math.max(4 * scale, clearance * 0.6 * scale);
    return Math.min(fullSpeed, nearCap);
}

// 慢速微调降敏与快速挥拳加速曲线（Pointer Ballistics）：
// 慢速精细对准（如日食遮挡微调）自动降敏至 ~0.6× 抑制 AutoRange 过冲，快速挥拳平滑升至 ~1.3×
export function pointerBallistics(speed, options = {}) {
    const opts = options || {};
    const minGain = Number.isFinite(opts.minGain) ? opts.minGain : 0.6;
    const maxGain = Number.isFinite(opts.maxGain) ? opts.maxGain : 1.3;
    const loSpeed = Number.isFinite(opts.loSpeed) ? opts.loSpeed : 0.12;
    const hiSpeed = Number.isFinite(opts.hiSpeed) && opts.hiSpeed > loSpeed ? opts.hiSpeed : 1.8;
    const v = Number.isFinite(speed) && speed > 0 ? speed : 0;
    const t = clamp((v - loSpeed) / (hiSpeed - loSpeed), 0, 1);
    const smooth = t * t * (3 - 2 * t);
    return minGain + (maxGain - minGain) * smooth;
}

// 将摄像头关键点归一化坐标 [0, 1]×[0, 1] 转换为屏幕空间 [-1, 1]×[-1, 1]：
// 前置摄像头镜像预览（mirrored = true）下，手在镜像画面向右移 x 增大（-1 → +1），向上移 y 增大（-1 → +1）
export function toScreenNorm(x, y, mirrored = true) {
    const nx = Number.isFinite(x) ? x : 0.5;
    const ny = Number.isFinite(y) ? y : 0.5;
    return {
        x: mirrored ? 1 - nx * 2 : nx * 2 - 1,
        y: 1 - ny * 2
    };
}

// 解析 ?invert=1 / ?invert=true 参数（默认 false 对齐鼠标抓球拖拽方向；true 还原旧版摇杆方向）
export function parseInvertParam(search) {
    if (!search) return false;
    const params = search instanceof URLSearchParams
        ? search
        : (typeof search === 'string' ? new URLSearchParams(search) : null);
    if (!params) return false;
    const raw = params.get('invert');
    if (raw === null) return false;
    const normalized = raw.trim().toLowerCase();
    return normalized === '1' || normalized === 'true';
}

// 握拳球坐标旋转单步计算：
// 输入屏幕镜像空间增量（dx > 0 向右，dy > 0 向上）与相对注视点向量 offset = targetPos - targetLook；
// 默认（invert = false）对齐 OrbitControls 抓球拖拽：向右拉 theta 减小（宇宙随手右转），向上拉 phi 增大（宇宙随手上转）；
// invert = true（?invert=1|true）精确还原旧版摇杆方向：向右移 theta 增大，向上移 phi 减小。
export function computeOrbitStep(offset, dx, dy, options = {}) {
    if (!offset || !Number.isFinite(dx) || !Number.isFinite(dy)) return null;
    const ox = Number(offset.x);
    const oy = Number(offset.y);
    const oz = Number(offset.z);
    if (!Number.isFinite(ox) || !Number.isFinite(oy) || !Number.isFinite(oz)) return null;
    const radius = Math.sqrt(ox * ox + oy * oy + oz * oz);
    if (radius < 0.01) return null;

    const opts = options || {};
    const sens = Number.isFinite(opts.rotSens) ? opts.rotSens : 3.8;
    const dir = opts.invert ? -1 : 1;
    const clampedDx = clamp(dx, -0.16, 0.16);
    const clampedDy = clamp(dy, -0.16, 0.16);

    let theta = Math.atan2(ox, oz);
    let phi = Math.acos(clamp(oy / radius, -1, 1));

    theta -= dir * clampedDx * sens;
    phi += dir * clampedDy * sens;
    phi = clamp(phi, 0.01, Math.PI - 0.01);

    return {
        x: radius * Math.sin(phi) * Math.sin(theta),
        y: radius * Math.cos(phi),
        z: radius * Math.sin(phi) * Math.cos(theta),
        theta,
        phi
    };
}

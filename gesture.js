// 手势识别模块：MediaPipe GestureRecognizer（关键点 + 官方手势类别/分数），手势状态由纯逻辑模块处理。
// MediaPipe 运行时（vision_bundle + wasm + 模型，约 17.8MB）仅在用户启用手势时动态加载。
import * as Core from './gesture-core.js';

const WASM_URL = './vendor/mediapipe/package/wasm';
const WASM_LOADER_URL = './vendor/mediapipe/package/wasm/vision_wasm_internal.js';
const WASM_BINARY_URL = './vendor/mediapipe/package/wasm/vision_wasm_internal.wasm';
const GESTURE_MODEL_URL = './vendor/mediapipe/gesture_recognizer.task';
const WASM_EXPECTED_BYTES = 9423986;
const MODEL_EXPECTED_BYTES = 8373440;
const TOTAL_EXPECTED_BYTES = WASM_EXPECTED_BYTES + MODEL_EXPECTED_BYTES;
const params = new URLSearchParams(location.search);
const enabledByUrl = params.get('nogesture') !== '1';
const forceByUrl = params.get('gesture') === '1';
const forceCpu = params.get('cpu') === '1';
const allowWorker =
    params.get('worker') !== '0' &&
    typeof Worker === 'function' &&
    typeof createImageBitmap === 'function' &&
    typeof OffscreenCanvas !== 'undefined';
const debugMode = params.get('debug') === '1';
const intervalMs = positiveNumber(params.get('interval'), 36);
const minCutOff = positiveNumber(params.get('mincutoff'), 0.6);
const beta = nonNegativeNumber(params.get('beta'), 2.0);
const edgeThreshold = nonNegativeNumber(params.get('edge'), 0.9);
const isCoarsePointer = (() => {
    try {
        return Boolean(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    } catch (e) {
        return false;
    }
})();
const resolution = parseResolution(params.get('res') || (isCoarsePointer ? '480x360' : '640x480'));

const holdOverride = params.has('hold') ? nonNegativeNumber(params.get('hold'), 75) : null;
const holds = holdOverride === null
    ? {
        default: 75,
        fist: 75,
        open: 75,
        point: 75,
        retreat: 75,
        two: 130,
        thumbsUp: 180,
        unknown: 55
    }
    : {
        default: holdOverride,
        fist: holdOverride,
        point: holdOverride,
        retreat: holdOverride,
        two: holdOverride,
        open: holdOverride,
        thumbsUp: holdOverride,
        unknown: holdOverride
    };

function positiveNumber(value, fallback) {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? number : fallback;
}

function nonNegativeNumber(value, fallback) {
    const number = Number(value);
    return Number.isFinite(number) && number >= 0 ? number : fallback;
}

function parseResolution(value) {
    const match = /^\s*(\d+)\s*x\s*(\d+)\s*$/i.exec(value);
    if (!match) return isCoarsePointer ? { width: 480, height: 360 } : { width: 640, height: 480 };
    return { width: Math.max(1, Number(match[1])), height: Math.max(1, Number(match[2])) };
}

function round2(v) {
    return Math.round(v * 100) / 100;
}

const autoRangeOut = { x: 1, y: 1 };

window.gestureState = {
    ready: false,
    enabled: false,
    hands: 0,
    isFist: false,
    gestureType: 'unknown',
    palmX: 0,
    palmY: 0,
    pinchDistance: 0,
    edge: false,
    lowLight: false,
    retainSession: false,
    twoStepDir: 1,
    palmFront: 1,
    autoRange: null,
    seq: 0,
    dtMs: 0,
    deltaX: 0,
    deltaY: 0,
    pinch: false,
    swipe: 0,
    swipeDir: null,
    dial: 0,
    dialStep: 0,
    confidence: 0,
    detectMs: 0,
    detectFps: 0,
    classifier: 'model',
    backend: 'none',
    modelCategory: null,
    debug: null
};

let video = null;
let canvas = null;
let ctx = null;
let statusEl = null;
let gestureRecognizer = null;
let gestureWorker = null;
let pendingInitWorker = null;
let mainLoadAbortController = null;
let loadProgressPercent = null;
let workerInFlight = 0;
let workerIdleTimer = null;
let lastMainTimestamp = 0;
let modelPromise = null;
let running = false;
let frameCallbackHandle = null;
let animationFrameHandle = null;
let enablePromise = null;
let enableRequestId = 0;
let pausedForVisibility = false;   // 页面切到后台时暂停检测（保留摄像头）
let releasedForVisibility = false; // 后台超过阈值后已释放摄像头（隐私/省电）
let visibilityTimer = null;
let effectiveInterval = intervalMs; // 自适应检测间隔（ms），运行时按空闲态、渲染帧率与推理耗时调整
let renderFpsLow = false;
let lastDetectAt = 0;
let lastVideoMediaTime = -1;
let lastSampleAt = null;
let consecutiveErrors = 0;
let lastStatus = '';
let lastStatusKey = null;
let lastStatusVars = null;
let confirmedHands = 0;
let pendingHands = 0;
let pendingHandsCount = 0;
const previousPalmObj = { x: 0, y: 0 };
let hasPreviousPalm = false;
let previousHands = 0;
let prevFilteredPinch = 0;
let noHandSince = null;
let idleSinceMs = null;
let lastSingleHandLabel = null;
const lastSingleNormObj = { x: 0, y: 0 };
let hasLastSingleNorm = false;
let lastSwipeLeftAt = -9999;
let lastSwipeRightAt = -9999;

// 16×12 极低开销环境亮度采样器（每 2 秒采样一次估算环境暗光）
let lightCanvas = null;
let lightCtx = null;
let lastLightCheckAt = 0;

const NO_HAND_GRACE_MS = 150;       // 第一层运动急停宽容：150ms 内冻结位移但保持手势追踪不断连
const SESSION_RETAIN_MS = 1800;     // 第二层会话保活窗口：1800ms 内保留 AutoRange 标定与 retainSession 标志
const IDLE_THROTTLE_AFTER_MS = 2500;// 无手超过 2.5s 自动降频至 ~7 FPS 低功耗守候
const IDLE_INTERVAL_MS = 140;
const LOW_FPS_INTERVAL_MS = 55;
const WORKER_IDLE_DISPOSE_MS = 60000;
const MICRO_DEADZONE = 0.0015;      // 归一化微死区：彻底消除静止悬空时的呼吸微抖
const SINGLE_HAND_JUMP_LIMIT = 0.35;

const palmXFilter = new Core.OneEuroFilter({ freq: 28, minCutOff, beta });
const palmYFilter = new Core.OneEuroFilter({ freq: 28, minCutOff, beta });
const pinchFilter = new Core.OneEuroFilter({ freq: 28, minCutOff: 0.8, beta: 0.4 });
const curlTracker = new Core.CurlTracker();
const typeStabilizer = new Core.TypeStabilizer(holds);
const pairMatcher = new Core.PairMatcher();
const dialDetector = new Core.DialDetector();
const swipeDetector = new Core.SwipeDetector({ minDx: 0.18, windowMs: 340, cooldownMs: 750, minSpeed: 0.65 });
const categoryGate = new Core.CategoryGate({
    enter: 0.5,
    exit: 0.35,
    unknownTolerance: 2,
    enterByType: { retreat: 0.58, two: 0.62, thumbsUp: 0.62 }
});
const autoRangeX = new Core.AutoRange({ maxAmp: 1.6, minMove: 0.005 });
const autoRangeY = new Core.AutoRange({ maxAmp: 1.6, minMove: 0.005 });
let prevEdge = false;

const selectedHandsBuf = [null, null];
const selectedHandednessBuf = [null, null];
const selectedGesturesBuf = [null, null];
const selectedView = { hands: [], handedness: [], gestures: [] };

function setStatus(key, vars) {
    lastStatusKey = key;
    lastStatusVars = vars || null;
    if (!statusEl) return;
    let text;
    if (key === '__retreat__') {
        const dynKey = ['gesture', 'retreat'].join('.');
        const i18n = window.SSG_I18N;
        const candidate = i18n && typeof i18n.t === 'function' ? i18n.t(dynKey) : dynKey;
        if (candidate && candidate !== dynKey) {
            text = candidate;
        } else {
            const isEn = i18n && typeof i18n.getLang === 'function' && i18n.getLang() === 'en';
            text = isEn ? '🤟 Retreat → backward' : '🤟 单手后退 → 沿视线拉远';
        }
    } else {
        text = window.SSG_I18N.t(key, vars);
    }
    if (!debugMode && text === lastStatus) return;
    lastStatus = text;
    statusEl.textContent = text;
}

window.addEventListener('ssg-lang-state', function () {
    if (lastStatusKey) setStatus(lastStatusKey, lastStatusVars);
});

// 把常见摄像头/模型错误翻译成可操作的提示（便于用户自行排查）
function describeCameraError(error) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        return 'gesture.errorHttps';
    }
    const name = error && error.name ? error.name : '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        return 'gesture.errorPermission';
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        return 'gesture.errorNotFound';
    }
    if (name === 'NotReadableError' || name === 'TrackStartError') {
        return 'gesture.errorBusy';
    }
    if (name === 'OverconstrainedError') {
        return 'gesture.errorResolution';
    }
    return 'gesture.errorGeneric';
}

function dispatchGestureState(reason, extra = {}) {
    window.dispatchEvent(new CustomEvent('ssg-gesture-state', {
        detail: {
            enabled: running,
            reason,
            loading: Boolean(enablePromise) && !running,
            streaming: Boolean(video && video.srcObject),
            progress: loadProgressPercent,
            ...extra
        }
    }));
}

function ensureElements() {
    statusEl = statusEl || document.getElementById('gesture-status');
    video = video || document.getElementById('gesture-video');
    canvas = canvas || document.getElementById('gesture-canvas');
    ctx = canvas ? canvas.getContext('2d') : null;
    if (canvas && (canvas.width > 240 || !canvas.width)) canvas.width = 240;
    if (canvas && (canvas.height > 180 || !canvas.height)) canvas.height = 180;
}

function resetDisabledState() {
    const st = window.gestureState;
    st.ready = Boolean(gestureRecognizer || gestureWorker);
    st.enabled = false;
    st.hands = 0;
    st.isFist = false;
    st.gestureType = 'unknown';
    st.palmX = 0;
    st.palmY = 0;
    st.pinchDistance = 0;
    st.edge = false;
    st.lowLight = false;
    st.retainSession = false;
    st.twoStepDir = 1;
    st.dtMs = 0;
    st.deltaX = 0;
    st.deltaY = 0;
    st.pinch = false;
    st.swipe = 0;
    st.swipeDir = null;
    st.dial = 0;
    st.dialStep = 0;
    st.confidence = 0;
    st.detectMs = 0;
    st.detectFps = 0;
    st.modelCategory = null;
    st.palmFront = 1;
    st.autoRange = null;
    st.debug = null;
    st.seq++;
}

function stopCamera() {
    const stream = video?.srcObject;
    if (stream?.getTracks) {
        for (const track of stream.getTracks()) track.stop();
    }
    if (video) video.srcObject = null;
}

function cancelDetection() {
    if (frameCallbackHandle !== null && video && typeof video.cancelVideoFrameCallback === 'function') {
        video.cancelVideoFrameCallback(frameCallbackHandle);
    }
    frameCallbackHandle = null;
    if (animationFrameHandle !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(animationFrameHandle);
    }
    animationFrameHandle = null;
}

function clearWorkerIdleTimer() {
    if (workerIdleTimer !== null) {
        clearTimeout(workerIdleTimer);
        workerIdleTimer = null;
    }
}

function disposeGestureEngine() {
    clearWorkerIdleTimer();
    abortPendingModelLoad();
    if (gestureWorker) {
        try { gestureWorker.postMessage({ type: 'dispose' }); } catch (e) { /* ignore */ }
        try { gestureWorker.terminate(); } catch (e) { /* ignore */ }
        gestureWorker = null;
    }
    if (gestureRecognizer) {
        try {
            if (typeof gestureRecognizer.close === 'function') gestureRecognizer.close();
        } catch (e) { /* ignore */ }
        gestureRecognizer = null;
    }
    workerInFlight = 0;
    modelPromise = null;
    window.gestureState.ready = false;
    window.gestureState.backend = 'none';
}

function scheduleIdleDispose(delayMs = WORKER_IDLE_DISPOSE_MS) {
    clearWorkerIdleTimer();
    if (!gestureWorker && !gestureRecognizer) return;
    workerIdleTimer = setTimeout(() => {
        workerIdleTimer = null;
        if (!running && !enablePromise) {
            disposeGestureEngine();
        }
    }, delayMs);
}

function storedPreference() {
    try {
        return localStorage.getItem('ssg-gesture');
    } catch (error) {
        console.warn('读取手势开关偏好失败:', error);
        return null;
    }
}

function savePreference(value) {
    if (!enabledByUrl) return;
    try {
        localStorage.setItem('ssg-gesture', value);
    } catch (error) {
        console.warn('保存手势开关偏好失败:', error);
    }
}

function resetStrokeTracking() {
    palmXFilter.reset();
    palmYFilter.reset();
    pinchFilter.reset();
    curlTracker.reset();
    typeStabilizer.reset();
    pairMatcher.reset();
    dialDetector.reset();
    swipeDetector.reset();
    categoryGate.reset();
    prevEdge = false;
    hasPreviousPalm = false;
    previousHands = 0;
    prevFilteredPinch = 0;
    lastSingleHandLabel = null;
    hasLastSingleNorm = false;
}

function resetTracking() {
    resetStrokeTracking();
    autoRangeX.reset();
    autoRangeY.reset();
    noHandSince = null;
    idleSinceMs = null;
}

function handConfidence(handedness, index) {
    const categories = handedness?.[index];
    if (!categories || !categories.length) return 0;
    let sum = 0;
    let valid = 0;
    for (let i = 0; i < categories.length; i++) {
        const score = Number(categories[i].score);
        if (Number.isFinite(score)) {
            sum += score;
            valid++;
        }
    }
    return valid ? sum / valid : 0;
}

function averageConfidence(handedness, count) {
    if (!count) return 0;
    let total = 0;
    for (let i = 0; i < count; i++) total += handConfidence(handedness, i);
    return total / count;
}

function statusFor(type, hands) {
    if (hands === 2) return 'gesture.twoHands';
    if (type === 'fist') return 'gesture.fist';
    if (type === 'open') return 'gesture.open';
    if (type === 'point') return 'gesture.point';
    if (type === 'retreat') return '__retreat__';
    if (type === 'two') return 'gesture.two';
    if (type === 'thumbsUp') return 'gesture.thumbsUp';
    return 'gesture.unknown';
}

// 前景主控手筛选：双检出时若次手尺度远小于前景主手（<0.55，如旁观者）或处于边缘/低置信度（<0.65），自动过滤次手
function selectEffectiveHands(rawHands, rawHandedness, rawGestures) {
    if (!rawHands || rawHands.length === 0) {
        selectedView.hands.length = 0;
        selectedView.handedness.length = 0;
        selectedView.gestures.length = 0;
        return selectedView;
    }
    if (rawHands.length === 1) {
        selectedHandsBuf[0] = rawHands[0];
        selectedHandednessBuf[0] = rawHandedness ? rawHandedness[0] : null;
        selectedGesturesBuf[0] = rawGestures ? rawGestures[0] : null;
        selectedView.hands = selectedHandsBuf.slice(0, 1);
        selectedView.handedness = selectedHandednessBuf.slice(0, 1);
        selectedView.gestures = selectedGesturesBuf.slice(0, 1);
        return selectedView;
    }

    let priIdx = 0;
    let priScale = Core.handScale(rawHands[0]);
    for (let i = 1; i < rawHands.length; i++) {
        const sc = Core.handScale(rawHands[i]);
        if (sc > priScale) {
            priScale = sc;
            priIdx = i;
        }
    }

    let secIdx = -1;
    let bestSecScale = 0;
    for (let i = 0; i < rawHands.length; i++) {
        if (i === priIdx) continue;
        const lm = rawHands[i];
        const sc = Core.handScale(lm);
        const conf = handConfidence(rawHandedness, i);
        const palm = lm[Core.IDX.PALM];
        const norm = Core.toScreenNorm(palm.x, palm.y, true);
        const nearOuterEdge = Math.abs(norm.x) > 0.92 || Math.abs(norm.y) > 0.92;
        if (sc >= priScale * 0.55 && conf >= 0.65 && !nearOuterEdge && sc > bestSecScale) {
            bestSecScale = sc;
            secIdx = i;
        }
    }

    if (secIdx < 0) {
        selectedHandsBuf[0] = rawHands[priIdx];
        selectedHandednessBuf[0] = rawHandedness ? rawHandedness[priIdx] : null;
        selectedGesturesBuf[0] = rawGestures ? rawGestures[priIdx] : null;
        selectedView.hands = selectedHandsBuf.slice(0, 1);
        selectedView.handedness = selectedHandednessBuf.slice(0, 1);
        selectedView.gestures = selectedGesturesBuf.slice(0, 1);
        return selectedView;
    }

    const first = Math.min(priIdx, secIdx);
    const second = Math.max(priIdx, secIdx);
    selectedHandsBuf[0] = rawHands[first];
    selectedHandsBuf[1] = rawHands[second];
    selectedHandednessBuf[0] = rawHandedness ? rawHandedness[first] : null;
    selectedHandednessBuf[1] = rawHandedness ? rawHandedness[second] : null;
    selectedGesturesBuf[0] = rawGestures ? rawGestures[first] : null;
    selectedGesturesBuf[1] = rawGestures ? rawGestures[second] : null;
    selectedView.hands = selectedHandsBuf;
    selectedView.handedness = selectedHandednessBuf;
    selectedView.gestures = selectedGesturesBuf;
    return selectedView;
}

function resetOutputForNoHand(st, retainCalibration) {
    st.enabled = false;
    st.hands = 0;
    st.gestureType = 'unknown';
    st.isFist = false;
    st.palmX = 0;
    st.palmY = 0;
    st.pinchDistance = 0;
    st.edge = false;
    st.retainSession = Boolean(retainCalibration);
    st.deltaX = 0;
    st.deltaY = 0;
    st.pinch = false;
    st.confidence = 0;
    st.modelCategory = null;
    st.palmFront = 1;
    if (!retainCalibration) {
        st.autoRange = null;
        autoRangeX.reset();
        autoRangeY.reset();
    }
    st.debug = debugMode ? { curls: [false, false, false, false], ratios: [0, 0, 0, 0], rawX: 0, rawY: 0 } : null;
    resetStrokeTracking();
    confirmedHands = 0;
    pendingHands = 0;
    pendingHandsCount = 0;
    setStatus('gesture.noHands');
}

function updateHandCount(rawCount) {
    const count = Math.min(2, rawCount);
    if (count === 0) {
        confirmedHands = 0;
        pendingHands = 0;
        pendingHandsCount = 0;
        return { confirmed: 0, waiting: false };
    }
    if (confirmedHands === 0) {
        confirmedHands = count;
        return { confirmed: count, waiting: false };
    }
    if (count === confirmedHands) {
        pendingHands = 0;
        pendingHandsCount = 0;
        return { confirmed: confirmedHands, waiting: false };
    }
    if (pendingHands === count) pendingHandsCount++;
    else {
        pendingHands = count;
        pendingHandsCount = 1;
    }
    if (pendingHandsCount < 2) return { confirmed: confirmedHands, waiting: true };
    confirmedHands = count;
    pendingHands = 0;
    pendingHandsCount = 0;
    resetStrokeTracking();
    return { confirmed: confirmedHands, waiting: false };
}

function sampleLowLight(nowMs) {
    if (!video || video.readyState < 2 || nowMs - lastLightCheckAt < 2000) return;
    lastLightCheckAt = nowMs;
    try {
        if (!lightCanvas) {
            lightCanvas = document.createElement('canvas');
            lightCanvas.width = 16;
            lightCanvas.height = 12;
            lightCtx = lightCanvas.getContext('2d', { willReadFrequently: true });
        }
        if (!lightCtx) return;
        lightCtx.drawImage(video, 0, 0, 16, 12);
        const data = lightCtx.getImageData(0, 0, 16, 12).data;
        let sum = 0;
        const pixels = data.length >> 2;
        for (let i = 0; i < data.length; i += 4) {
            sum += data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
        }
        const avgLuma = pixels > 0 ? sum / pixels : 128;
        const st = window.gestureState;
        if (!st.lowLight && avgLuma < 42) st.lowLight = true;
        else if (st.lowLight && avgLuma > 52) st.lowLight = false;
    } catch (e) {
        // 忽略受限流像素读取异常
    }
}

function processResults(rawHands, rawHandedness, nowMs, detectionElapsed, rawGestures) {
    const st = window.gestureState;
    const previousSampleAt = lastSampleAt;
    lastSampleAt = nowMs;
    st.seq++;
    st.dtMs = previousSampleAt === null
        ? Core.clamp(intervalMs, 10, 200)
        : Core.clamp(nowMs - previousSampleAt, 10, 200);
    if (detectionElapsed !== null) {
        st.detectMs = st.detectMs ? st.detectMs * 0.8 + detectionElapsed * 0.2 : detectionElapsed;
    }
    if (previousSampleAt !== null) {
        const sampleRate = 1000 / Math.max(1, nowMs - previousSampleAt);
        st.detectFps = st.detectFps ? st.detectFps * 0.8 + sampleRate * 0.2 : sampleRate;
    }

    const filtered = selectEffectiveHands(rawHands, rawHandedness, rawGestures);
    const hands = filtered.hands;
    const handedness = filtered.handedness;
    const gestures = filtered.gestures;

    if (!hands.length) {
        if (idleSinceMs === null) idleSinceMs = nowMs;
        if (noHandSince === null) noHandSince = nowMs;
        const missingMs = nowMs - noHandSince;
        // 第一层（150ms）：运动急停但保留滤波器与分类器状态，过滤挥手单帧模糊
        if (confirmedHands > 0 && missingMs < NO_HAND_GRACE_MS) {
            st.deltaX = 0;
            st.deltaY = 0;
            return;
        }
        // 第二层（150ms ~ 1800ms）：退出激活输出但保留 AutoRange 幅度标定与 retainSession 标志
        const retainCalibration = missingMs < SESSION_RETAIN_MS;
        if (confirmedHands > 0 || st.enabled || (st.retainSession && !retainCalibration)) {
            updateHandCount(0);
            resetOutputForNoHand(st, retainCalibration);
        }
        return;
    }

    noHandSince = null;
    idleSinceMs = null;
    st.retainSession = true;

    const countState = updateHandCount(hands.length);
    if (countState.waiting) {
        st.deltaX = 0;
        st.deltaY = 0;
        st.pinchDistance = 0;
        st.pinch = false;
        st.debug = debugMode ? st.debug : null;
        return;
    }

    const count = countState.confirmed;
    st.enabled = true;
    st.hands = count;
    st.confidence = averageConfidence(handedness, count);
    let rawX = 0;
    let rawY = 0;
    let rawPinchDistance = 0;
    let curls = null;
    let ratios = null;
    let pair = null;
    let vTiltX = 0;

    if (count === 1) {
        const lm = hands[0];
        const palm = lm[Core.IDX.PALM];
        const norm = Core.toScreenNorm(palm.x, palm.y, true);
        rawX = norm.x;
        rawY = norm.y;

        // 单手左右手切换或单帧跨屏跳变（>0.35）时自动重置滤波器与前帧基准，消除换手甩镜头
        const handLabel = handedness?.[0]?.[0]?.categoryName || null;
        const labelFlipped = Boolean(lastSingleHandLabel && handLabel && handLabel !== lastSingleHandLabel);
        const jumped = hasLastSingleNorm && Math.hypot(rawX - lastSingleNormObj.x, rawY - lastSingleNormObj.y) > SINGLE_HAND_JUMP_LIMIT;
        if (labelFlipped || jumped) {
            palmXFilter.reset();
            palmYFilter.reset();
            hasPreviousPalm = false;
        }
        lastSingleHandLabel = handLabel;
        lastSingleNormObj.x = rawX;
        lastSingleNormObj.y = rawY;
        hasLastSingleNorm = true;

        const curlResult = curlTracker.update(lm);
        curls = curlResult.curls;
        ratios = curlResult.ratios;
        const categories = Array.isArray(gestures) ? gestures[0] || [] : [];
        let best = null;
        for (let ci = 0; ci < categories.length; ci++) {
            const item = categories[ci];
            if (!best || (Number(item.score) || 0) > (Number(best.score) || 0)) best = item;
        }
        const category = best && best.categoryName ? best.categoryName : 'None';
        const score = best ? Number(best.score) || 0 : 0;
        const handConf = handConfidence(handedness, 0);
        const hybrid = Core.hybridClassify(lm, curls, category, score, {
            fallbackThreshold: 0.5,
            handPresence: handConf,
            minHandPresence: 0.75
        });
        const type = categoryGate.update(hybrid.type, hybrid.score);
        st.confidence = hybrid.score;
        st.modelCategory = hybrid.source === 'geo' ? `geo:${hybrid.type}` : category;
        st.gestureType = typeStabilizer.update(type, nowMs);
        st.pinch = false;
        st.pinchDistance = 0;

        // 计算镜像空间内食指/中指指尖中心相对手腕的水平倾角，辅助 ✌️ 左右双向切星
        const tipMidMirroredX = 1 - (lm[Core.IDX.INDEX_TIP].x + lm[Core.IDX.MIDDLE_TIP].x);
        const wristMirroredX = 1 - lm[Core.IDX.WRIST].x * 2;
        vTiltX = (tipMidMirroredX - wristMirroredX) / Math.max(0.05, Core.handScale2D(lm) * 2);
    } else {
        hasLastSingleNorm = false;
        lastSingleHandLabel = null;
        pair = pairMatcher.match(hands, handedness);
        if (pair) {
            const leftPalm = hands[pair.left][Core.IDX.PALM];
            const rightPalm = hands[pair.right][Core.IDX.PALM];
            const norm = Core.toScreenNorm((leftPalm.x + rightPalm.x) * 0.5, (leftPalm.y + rightPalm.y) * 0.5, true);
            rawX = norm.x;
            rawY = norm.y;
            // 双手间距改用 2D 屏幕距离，彻底剔除单目 z 深度噪点
            const scale2D = (Core.handScale2D(hands[pair.left]) + Core.handScale2D(hands[pair.right])) * 0.5;
            rawPinchDistance = Core.dist2(leftPalm, rightPalm) / scale2D;
        }
        st.gestureType = 'unknown';
        st.isFist = false;
        st.pinch = false;
        st.modelCategory = null;
    }

    const filteredX = palmXFilter.filter(rawX, nowMs);
    const filteredY = palmYFilter.filter(rawY, nowMs);
    const filteredPinch = count === 2 ? pinchFilter.filter(rawPinchDistance, nowMs) : 0;

    // 仅在单手握拳施力期更新各向同性量程样本，避免张掌大幅回程污染抓转增益或 X/Y 各向异性畸变
    let ampX = autoRangeX.amp || 1;
    let ampY = autoRangeY.amp || 1;
    if (count === 1 && st.gestureType === 'fist') {
        ampX = autoRangeX.update(filteredX);
        ampY = autoRangeY.update(filteredY);
    }
    const isoAmp = (ampX + ampY) * 0.5;

    let rawDeltaX = previousHands === count && hasPreviousPalm ? filteredX - previousPalmObj.x : 0;
    let rawDeltaY = previousHands === count && hasPreviousPalm ? filteredY - previousPalmObj.y : 0;
    if (Math.abs(rawDeltaX) < MICRO_DEADZONE) rawDeltaX = 0;
    if (Math.abs(rawDeltaY) < MICRO_DEADZONE) rawDeltaY = 0;

    // 叠加慢速微调降敏与快移加速曲线（Pointer Ballistics）
    const dtSec = Math.max(0.01, st.dtMs / 1000);
    const palmSpeed = Math.hypot(rawDeltaX, rawDeltaY) / dtSec;
    const gain = isoAmp * Core.pointerBallistics(palmSpeed);

    if (count === 1) {
        const swipe = swipeDetector.update(filteredX, filteredY, nowMs);
        if (swipe.dir !== 0) {
            st.swipe = (st.swipe || 0) + 1;
            st.swipeDir = swipe.dir;
            if (swipe.dir < 0) lastSwipeLeftAt = nowMs;
            else lastSwipeRightAt = nowMs;
        }
        if (nowMs - lastSwipeLeftAt < 420 && lastSwipeLeftAt > lastSwipeRightAt) {
            st.twoStepDir = -1;
        } else if (nowMs - lastSwipeRightAt < 420) {
            st.twoStepDir = 1;
        } else {
            st.twoStepDir = vTiltX < -0.22 ? -1 : 1;
        }
    }

    st.palmX = filteredX;
    st.palmY = filteredY;
    st.pinchDistance = filteredPinch;
    st.isFist = st.gestureType === 'fist';
    st.edge = Math.abs(filteredX) > edgeThreshold || Math.abs(filteredY) > edgeThreshold;
    const facing = count === 1 ? Core.palmFacing(hands[0]) : 1;
    st.palmFront = round2(facing);
    autoRangeOut.x = round2(isoAmp);
    autoRangeOut.y = autoRangeOut.x;
    st.autoRange = autoRangeOut;

    const leaveEdge = prevEdge && !st.edge;
    prevEdge = st.edge;
    const rotationBlocked = st.edge || leaveEdge;
    st.deltaX = rotationBlocked ? 0 : Core.clamp(rawDeltaX * gain, -0.2, 0.2);
    st.deltaY = rotationBlocked ? 0 : Core.clamp(rawDeltaY * gain, -0.2, 0.2);

    previousPalmObj.x = filteredX;
    previousPalmObj.y = filteredY;
    hasPreviousPalm = true;
    previousHands = count;

    if (count === 2 && pair) {
        const leftPalm = hands[pair.left][Core.IDX.PALM];
        const rightPalm = hands[pair.right][Core.IDX.PALM];
        const radialRate = prevFilteredPinch > 0.05
            ? Math.abs(filteredPinch - prevFilteredPinch) / prevFilteredPinch / dtSec
            : 0;
        prevFilteredPinch = filteredPinch;
        // 使用屏幕空间角度：x 取负做镜像，角度增大即屏幕顺时针。
        const angle = Math.atan2(rightPalm.y - leftPalm.y, -(rightPalm.x - leftPalm.x));
        const dial = dialDetector.update(angle, nowMs, radialRate);
        if (dial.step) {
            st.dial = (st.dial || 0) + 1;
            st.dialStep = dial.step;
        }
    } else {
        prevFilteredPinch = 0;
    }

    if (debugMode) {
        const dbgCurls = curls || [false, false, false, false];
        st.debug = { curls: dbgCurls, ratios: ratios || [0, 0, 0, 0], rawX, rawY, category: st.modelCategory, front: st.palmFront, amp: st.autoRange };
        setStatus(`${st.gestureType}|${count}|${st.confidence.toFixed(2)}|${st.detectFps.toFixed(1)}fps/${st.detectMs.toFixed(1)}ms/itv${effectiveInterval}ms|${st.backend}|${dbgCurls.map((v) => v ? '1' : '0').join('')}|${st.modelCategory}`);
    } else {
        st.debug = null;
        setStatus(statusFor(st.gestureType, count));
    }
}

// 2D 骨架画布上限锁定 240×180，减少 ~86% 像素填充开销
function syncCanvasSize() {
    if (!canvas || !video) return;
    const vw = video.videoWidth || 640;
    const vh = video.videoHeight || 480;
    const scale = Math.min(1, 240 / vw, 180 / vh);
    const tw = Math.max(1, Math.round(vw * scale));
    const th = Math.max(1, Math.round(vh * scale));
    if (canvas.width !== tw || canvas.height !== th) {
        canvas.width = tw;
        canvas.height = th;
    }
}

function resolveSkeletonColor(st) {
    if (st.edge) return '#ff6b6b';
    if (st.hands === 2) return '#7ce7ff';
    const type = st.gestureType;
    if (type === 'fist' || type === 'point' || type === 'retreat') return '#ffd27b';
    if (type === 'two' || type === 'thumbsUp') return '#7cf2c2';
    if (type === 'open') return 'rgba(226, 236, 255, 0.62)';
    return 'rgba(180, 196, 224, 0.42)';
}

function drawTwoHandOverlay(lmA, lmB, w, h) {
    const pA = lmA[Core.IDX.PALM];
    const pB = lmB[Core.IDX.PALM];
    const ax = pA.x * w;
    const ay = pA.y * h;
    const bx = pB.x * w;
    const by = pB.y * h;
    const mx = (ax + bx) * 0.5;
    const my = (ay + by) * 0.5;
    const distPx = Math.hypot(bx - ax, by - ay);
    const r = Core.clamp(distPx * 0.28, 12, 34);

    ctx.save();
    ctx.strokeStyle = 'rgba(124, 231, 255, 0.72)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(255, 210, 123, 0.68)';
    ctx.beginPath();
    ctx.arc(mx, my, r, 0, Math.PI * 2);
    ctx.stroke();

    // 绘制 8 个旋钮刻度短线，直观传达双手拨盘调速语义
    for (let k = 0; k < 8; k++) {
        const ang = (k * Math.PI) / 4;
        const c = Math.cos(ang);
        const s = Math.sin(ang);
        ctx.beginPath();
        ctx.moveTo(mx + c * (r - 3), my + s * (r - 3));
        ctx.lineTo(mx + c * (r + 2), my + s * (r + 2));
        ctx.stroke();
    }
    ctx.restore();
}

function drawLandmarks(rawHands) {
    if (!ctx || !canvas) return;
    syncCanvasSize();
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const hands = selectedView.hands && selectedView.hands.length ? selectedView.hands : rawHands;
    if (!hands || !hands.length) return;

    const st = window.gestureState;
    if (st.edge) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 184, 77, 0.92)';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.strokeRect(2, 2, w - 4, h - 4);
        ctx.restore();
    }

    if (st.hands === 2 && hands.length >= 2) {
        drawTwoHandOverlay(hands[0], hands[1], w, h);
    }

    const strokeColor = resolveSkeletonColor(st);
    const palmColor = st.edge ? '#ff9f43' : '#ffaa00';
    for (let hi = 0; hi < hands.length; hi++) {
        drawHand(hands[hi], w, h, strokeColor, palmColor);
    }
}

function drawHand(lm, w, h, strokeColor, palmColor) {
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i < Core.HAND_CONNECTIONS.length; i++) {
        const pair = Core.HAND_CONNECTIONS[i];
        const a = lm[pair[0]];
        const b = lm[pair[1]];
        ctx.moveTo(a.x * w, a.y * h);
        ctx.lineTo(b.x * w, b.y * h);
    }
    ctx.stroke();
    for (let i = 0; i < lm.length; i++) {
        const x = lm[i].x * w;
        const y = lm[i].y * h;
        const isPalm = i === Core.IDX.PALM;
        ctx.fillStyle = isPalm ? palmColor : strokeColor;
        ctx.beginPath();
        ctx.arc(x, y, isPalm ? 4.2 : 2.1, 0, Math.PI * 2);
        ctx.fill();
    }
}

function scheduleDetection() {
    if (!running || pausedForVisibility || !video) return;
    if (typeof video.requestVideoFrameCallback === 'function') {
        frameCallbackHandle = video.requestVideoFrameCallback((_now, metadata) => {
            frameCallbackHandle = null;
            if (!running || pausedForVisibility) return;
            const mediaTime = metadata && typeof metadata.mediaTime === 'number' ? metadata.mediaTime : -1;
            if (mediaTime < 0 || mediaTime !== lastVideoMediaTime) {
                lastVideoMediaTime = mediaTime;
                detectFrame();
            }
            scheduleDetection();
        });
    } else {
        animationFrameHandle = requestAnimationFrame(() => {
            animationFrameHandle = null;
            if (!running || pausedForVisibility) return;
            detectFrame();
            scheduleDetection();
        });
    }
}

// 自适应检测间隔：
// 1) 无手超过 2.5s 自动放宽至 140ms（~7 FPS 低功耗守候），检出手当帧立即切回满速；
// 2) 主场景渲染 FPS < 42 时联动放宽至 55ms，礼让共享移动 GPU；
// 3) 主线程回退模式下按推理耗时自适应调节。
let detectSampleCount = 0;
function adaptInterval(nowMs) {
    const activeTarget = renderFpsLow ? Math.max(intervalMs, LOW_FPS_INTERVAL_MS) : intervalMs;
    if (confirmedHands === 0 && idleSinceMs !== null && nowMs - idleSinceMs >= IDLE_THROTTLE_AFTER_MS) {
        effectiveInterval = Math.max(activeTarget, IDLE_INTERVAL_MS);
        return;
    }
    if (gestureWorker) {
        effectiveInterval = activeTarget;
        return;
    }
    if (effectiveInterval > 80) effectiveInterval = activeTarget;
    detectSampleCount++;
    if (detectSampleCount < 20) return;
    const detectMs = window.gestureState.detectMs;
    if (!detectMs) return;
    if (detectMs > 18) {
        effectiveInterval = Math.min(80, Math.max(activeTarget, effectiveInterval + 4));
    } else if (detectMs < 12 && effectiveInterval > activeTarget) {
        effectiveInterval = Math.max(activeTarget, effectiveInterval - 4);
    }
}

function handleDetectionOutput(landmarks, handedness, gestures, timestampMs, elapsedMs) {
    processResults(landmarks, handedness, timestampMs, elapsedMs, gestures);
    drawLandmarks(landmarks);
    consecutiveErrors = 0;
    adaptInterval(timestampMs);
}

function handleDetectionError() {
    consecutiveErrors++;
    if (consecutiveErrors > 30) setStatus('gesture.detectionFailing');
}

function detectFrame() {
    if (!running || pausedForVisibility || !video || video.readyState < 2) return;
    if (!gestureWorker && !gestureRecognizer) return;
    const now = performance.now();
    if (now - lastDetectAt < effectiveInterval) return;

    sampleLowLight(now);

    if (gestureWorker) {
        if (workerInFlight >= 1) return;
        const sessionId = enableRequestId;
        workerInFlight++;
        lastDetectAt = now;
        createImageBitmap(video)
            .then((bitmap) => {
                if (!running || pausedForVisibility || !gestureWorker || sessionId !== enableRequestId) {
                    if (typeof bitmap.close === 'function') bitmap.close();
                    workerInFlight = Math.max(0, workerInFlight - 1);
                    return;
                }
                gestureWorker.postMessage({ type: 'detect', sessionId, bitmap, timestampMs: now }, [bitmap]);
            })
            .catch(() => {
                workerInFlight = Math.max(0, workerInFlight - 1);
                if (sessionId === enableRequestId) handleDetectionError();
            });
        return;
    }

    lastDetectAt = now;
    const started = performance.now();
    try {
        const ts = Math.max(lastMainTimestamp + 1, Math.round(now));
        lastMainTimestamp = ts;
        const results = gestureRecognizer.recognizeForVideo(video, ts);
        handleDetectionOutput(
            results.landmarks || [],
            results.handedness || [],
            results.gestures || [],
            now,
            performance.now() - started
        );
    } catch (error) {
        handleDetectionError();
    }
}

// 官方手势识别（关键点 + 类别 + 分数）
let visionApiPromise = null;
function loadVisionApi() {
    if (!visionApiPromise) {
        visionApiPromise = import('./vendor/mediapipe/package/vision_bundle.mjs').catch((error) => {
            visionApiPromise = null;
            throw error;
        });
    }
    return visionApiPromise;
}

// 单缓冲预分配流式读取：省去 chunks[] 合并时的双倍内存峰值
async function fetchBufferWithProgress(url, expectedBytes, signal, onBytes) {
    const response = await fetch(url, signal ? { signal } : undefined);
    if (!response.ok) throw new Error(`HTTP ${response.status} loading ${url}`);
    if (!response.body || typeof response.body.getReader !== 'function') {
        const buf = new Uint8Array(await response.arrayBuffer());
        onBytes(buf.byteLength);
        return buf;
    }
    const headerLen = response.headers ? Number(response.headers.get('content-length')) : 0;
    const initialCap = Math.max(1024, expectedBytes || 0, Number.isFinite(headerLen) ? headerLen : 0);
    let buffer = new Uint8Array(initialCap);
    const reader = response.body.getReader();
    let received = 0;
    let lastReport = 0;
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.byteLength) {
            const needed = received + value.byteLength;
            if (needed > buffer.byteLength) {
                const grown = new Uint8Array(Math.max(needed, Math.ceil(buffer.byteLength * 1.25)));
                grown.set(buffer.subarray(0, received), 0);
                buffer = grown;
            }
            buffer.set(value, received);
            received = needed;
            const now = performance.now();
            if (now - lastReport >= 70) {
                lastReport = now;
                onBytes(Math.min(received, expectedBytes));
            }
        }
    }
    onBytes(expectedBytes);
    return received === buffer.byteLength ? buffer : buffer.subarray(0, received);
}

function abortPendingModelLoad() {
    if (pendingInitWorker) {
        try { pendingInitWorker.postMessage({ type: 'abort' }); } catch (e) { /* ignore */ }
        try { pendingInitWorker.terminate(); } catch (e) { /* ignore */ }
        pendingInitWorker = null;
    }
    if (mainLoadAbortController) {
        try { mainLoadAbortController.abort(); } catch (e) { /* ignore */ }
        mainLoadAbortController = null;
    }
    window.__ssgGestureDownloading = false;
    modelPromise = null;
    loadProgressPercent = null;
}

async function createGestureRecognizer(vision, GestureRecognizer, modelAssetBuffer) {
    const baseOpts = modelAssetBuffer ? { modelAssetBuffer } : { modelAssetPath: GESTURE_MODEL_URL };
    const options = (delegate) => ({
        baseOptions: { ...baseOpts, delegate },
        runningMode: 'VIDEO',
        numHands: 2,
        minHandDetectionConfidence: 0.55,
        minHandPresenceConfidence: 0.5,
        minTrackingConfidence: 0.38,
        cannedGesturesClassifierOptions: { scoreThreshold: 0.35 }
    });
    if (forceCpu) return GestureRecognizer.createFromOptions(vision, options('CPU'));
    try {
        return await GestureRecognizer.createFromOptions(vision, options('GPU'));
    } catch (gpuError) {
        console.warn('GestureRecognizer GPU 初始化失败，改用 CPU:', gpuError);
        return GestureRecognizer.createFromOptions(vision, options('CPU'));
    }
}

function reportModelProgress(percent) {
    const clamped = Math.max(0, Math.min(100, Math.round(percent)));
    if (loadProgressPercent === clamped) return;
    loadProgressPercent = clamped;
    if (enablePromise && !running) {
        setStatus('gesture.loadingModelProgress', { percent: clamped });
        dispatchGestureState('loading', { loading: true, progress: clamped });
    }
}

function initGestureWorker() {
    return new Promise((resolve, reject) => {
        let settled = false;
        let worker;
        try {
            worker = new Worker('./js/gesture-worker.js');
        } catch (err) {
            reject(err);
            return;
        }
        pendingInitWorker = worker;
        const finishError = (err) => {
            if (settled) return;
            settled = true;
            if (pendingInitWorker === worker) pendingInitWorker = null;
            try { worker.terminate(); } catch (e) { /* ignore */ }
            reject(err);
        };
        worker.onmessage = (event) => {
            const msg = event && event.data;
            if (!msg) return;
            if (msg.type === 'init-progress') {
                if (typeof msg.percent === 'number') reportModelProgress(msg.percent);
                return;
            }
            if (msg.type === 'init-ok') {
                if (settled) return;
                settled = true;
                if (pendingInitWorker === worker) pendingInitWorker = null;
                reportModelProgress(100);
                resolve(worker);
                return;
            }
            if (msg.type === 'init-error') {
                finishError(new Error(msg.message || 'Gesture worker init error'));
                return;
            }
            if (msg.type === 'detect-ok') {
                workerInFlight = Math.max(0, workerInFlight - 1);
                if (!running || pausedForVisibility || msg.sessionId !== enableRequestId) return;
                handleDetectionOutput(msg.landmarks, msg.handedness, msg.gestures, msg.timestampMs, msg.elapsedMs);
                return;
            }
            if (msg.type === 'detect-error') {
                workerInFlight = Math.max(0, workerInFlight - 1);
                if (!running || pausedForVisibility || msg.sessionId !== enableRequestId) return;
                handleDetectionError();
            }
        };
        worker.onerror = (err) => {
            workerInFlight = 0;
            if (!settled) {
                finishError(err || new Error('Gesture worker script error'));
            } else if (running && !pausedForVisibility) {
                handleDetectionError();
            }
        };
        worker.postMessage({ type: 'init', forceCpu });
    });
}

function loadModel() {
    if (gestureRecognizer || gestureWorker) return Promise.resolve();
    if (!modelPromise) {
        modelPromise = (async () => {
            window.__ssgGestureDownloading = true;
            try {
                reportModelProgress(1);
                if (allowWorker) {
                    try {
                        gestureWorker = await initGestureWorker();
                        window.gestureState.backend = 'worker';
                        window.gestureState.ready = true;
                        return;
                    } catch (workerError) {
                        if (!enablePromise) throw workerError;
                        console.warn('手势 Worker 初始化失败，自动回退主线程推理:', workerError);
                        gestureWorker = null;
                    }
                }
                const controller = typeof AbortController === 'function' ? new AbortController() : null;
                mainLoadAbortController = controller;
                const signal = controller ? controller.signal : undefined;
                let wasmLoaded = 0;
                let modelLoaded = 0;
                const updateMainProgress = () => {
                    const ratio = Math.min(1, (wasmLoaded + modelLoaded) / TOTAL_EXPECTED_BYTES);
                    reportModelProgress(Math.max(1, Math.min(98, Math.round(ratio * 98))));
                };
                let wasmBlobUrl = null;
                try {
                    let [visionApi, wasmBytes, modelBytes] = await Promise.all([
                        loadVisionApi(),
                        fetchBufferWithProgress(WASM_BINARY_URL, WASM_EXPECTED_BYTES, signal, (n) => {
                            wasmLoaded = n;
                            updateMainProgress();
                        }),
                        fetchBufferWithProgress(GESTURE_MODEL_URL, MODEL_EXPECTED_BYTES, signal, (n) => {
                            modelLoaded = n;
                            updateMainProgress();
                        }),
                    ]);
                    reportModelProgress(99);
                    wasmBlobUrl = URL.createObjectURL(new Blob([wasmBytes], { type: 'application/wasm' }));
                    wasmBytes = null;
                    const visionFileset = {
                        wasmLoaderPath: WASM_LOADER_URL || `${WASM_URL}/vision_wasm_internal.js`,
                        wasmBinaryPath: wasmBlobUrl,
                    };
                    gestureRecognizer = await createGestureRecognizer(visionFileset, visionApi.GestureRecognizer, modelBytes);
                    modelBytes = null;
                    reportModelProgress(100);
                    window.gestureState.backend = 'main';
                    window.gestureState.ready = true;
                } finally {
                    if (wasmBlobUrl) URL.revokeObjectURL(wasmBlobUrl);
                    if (mainLoadAbortController === controller) mainLoadAbortController = null;
                }
            } finally {
                window.__ssgGestureDownloading = false;
            }
        })().catch((error) => {
            modelPromise = null;
            throw error;
        });
    }
    return modelPromise;
}

async function getCameraStream() {
    const requested = {
        video: {
            facingMode: 'user',
            width: { ideal: resolution.width },
            height: { ideal: resolution.height },
            frameRate: { ideal: 30 }
        }
    };
    try {
        return await navigator.mediaDevices.getUserMedia(requested);
    } catch (error) {
        console.warn('摄像头理想约束不可用，退回默认约束:', error);
        return navigator.mediaDevices.getUserMedia({ video: true });
    }
}

async function enableGesture(reason = 'user') {
    ensureElements();
    clearWorkerIdleTimer();
    if (running) return true;
    if (enablePromise) return enablePromise;
    pausedForVisibility = false;
    releasedForVisibility = false;
    const requestId = ++enableRequestId;
    let currentPromise;
    currentPromise = (async () => {
        let stream = null;
        try {
            if (!navigator.mediaDevices?.getUserMedia) {
                throw new Error('Camera access is unavailable');
            }
            setStatus('gesture.requesting');
            dispatchGestureState('loading', { loading: true, progress: 0 });
            // 三路并发：在用户看摄像头权限弹窗的数秒内，后台 Worker 已同时并发拉取 WASM 与 .task 模型
            const modelTask = loadModel();
            modelTask.catch(() => {}); // 防止摄像头先拒绝时产生未捕获拒绝
            stream = await getCameraStream();
            if (requestId !== enableRequestId) {
                for (const track of stream.getTracks()) track.stop();
                abortPendingModelLoad();
                return false;
            }
            video.srcObject = stream;
            lastVideoMediaTime = -1;
            try {
                await video.play();
            } catch (playError) {
                console.warn('视频自动播放失败，请由用户操作触发播放:', playError);
            }
            syncCanvasSize();
            if (!gestureRecognizer && !gestureWorker) {
                if (typeof loadProgressPercent === 'number' && loadProgressPercent > 0) {
                    setStatus('gesture.loadingModelProgress', { percent: loadProgressPercent });
                } else {
                    setStatus('gesture.loadingModel');
                }
                dispatchGestureState('loading', {
                    loading: true,
                    streaming: true,
                    progress: loadProgressPercent,
                });
            }
            await modelTask;
            if (requestId !== enableRequestId) {
                for (const track of stream.getTracks()) track.stop();
                if (video?.srcObject === stream) video.srcObject = null;
                return false;
            }
            loadProgressPercent = null;
            workerInFlight = 0;
            effectiveInterval = renderFpsLow ? Math.max(intervalMs, LOW_FPS_INTERVAL_MS) : intervalMs;
            idleSinceMs = performance.now();
            running = true;
            window.gestureState.ready = true;
            setStatus('gesture.ready');
            scheduleDetection();
            dispatchGestureState(reason, { progress: null });
            return true;
        } catch (error) {
            abortPendingModelLoad();
            if (requestId !== enableRequestId) {
                if (stream?.getTracks) {
                    for (const track of stream.getTracks()) track.stop();
                }
                return false;
            }
            console.error('手势初始化失败:', error);
            stopCamera();
            setStatus(describeCameraError(error));
            resetDisabledState();
            dispatchGestureState('error');
            return false;
        } finally {
            if (enablePromise === currentPromise) enablePromise = null;
        }
    })();
    enablePromise = currentPromise;
    return currentPromise;
}

function disableGesture(reason = 'user') {
    ensureElements();
    ++enableRequestId;
    enablePromise = null;
    if (!gestureRecognizer && !gestureWorker) {
        abortPendingModelLoad();
    } else {
        loadProgressPercent = null;
    }
    running = false;
    pausedForVisibility = false;
    releasedForVisibility = false;
    if (visibilityTimer !== null) {
        clearTimeout(visibilityTimer);
        visibilityTimer = null;
    }
    cancelDetection();
    stopCamera();
    workerInFlight = 0;
    lastVideoMediaTime = -1;
    if (ctx && canvas) ctx.clearRect(0, 0, canvas.width, canvas.height);
    resetDisabledState();
    resetTracking();
    lastSampleAt = null;
    setStatus('gesture.off');
    scheduleIdleDispose(WORKER_IDLE_DISPOSE_MS);
    dispatchGestureState(reason);
}

// ========== 页面可见性：后台暂停检测，长时间后台释放摄像头与 Worker 显存（隐私/省电）==========
const VISIBILITY_RELEASE_MS = 60000;

function pauseForVisibility() {
    if (!running) return;
    ++enableRequestId; // 递增会话号，立即丢弃任何尚在 Worker 途中的旧帧防止切回跳变
    pausedForVisibility = true;
    workerInFlight = 0;
    cancelDetection();
    resetDisabledState();
    resetTracking();
    lastSampleAt = null;
    if (visibilityTimer === null) {
        visibilityTimer = setTimeout(function () {
            visibilityTimer = null;
            if (document.hidden && running) {
                releasedForVisibility = true;
                running = false;
                stopCamera();
                disposeGestureEngine();
                dispatchGestureState('visibility');
            }
        }, VISIBILITY_RELEASE_MS);
    }
}

function resumeFromVisibility() {
    if (visibilityTimer !== null) {
        clearTimeout(visibilityTimer);
        visibilityTimer = null;
    }
    if (releasedForVisibility) {
        releasedForVisibility = false;
        enableGesture('visibility');
        return;
    }
    if (!running || !pausedForVisibility) return;
    pausedForVisibility = false;
    idleSinceMs = performance.now();
    effectiveInterval = renderFpsLow ? Math.max(intervalMs, LOW_FPS_INTERVAL_MS) : intervalMs;
    setStatus('gesture.ready');
    scheduleDetection();
}

document.addEventListener('visibilitychange', function () {
    if (document.hidden) pauseForVisibility();
    else resumeFromVisibility();
});

// 主场景 WebGL 上下文丢失时立即销毁手势 Worker 释放额外 WebGL2 上下文配额
window.addEventListener('ssg-context-lost', function () {
    if (running) {
        disableGesture('context-lost');
    }
    disposeGestureEngine();
});

window.ssgGesture = {
    enable() {
        savePreference('on');
        return enableGesture('user');
    },
    disable(options) {
        if (!options || options.remember !== false) savePreference('off');
        disableGesture('user');
    },
    isEnabled() {
        return running;
    },
    isReady() {
        return Boolean(gestureRecognizer || gestureWorker);
    },
    setRenderFpsHint(fps) {
        const value = Number(fps);
        if (!Number.isFinite(value) || value <= 0) return;
        if (!renderFpsLow && value < 42) renderFpsLow = true;
        else if (renderFpsLow && value >= 48) renderFpsLow = false;
    }
};

function initGesture() {
    ensureElements();
    setStatus('gesture.loading');
    if (!enabledByUrl) {
        setStatus('gesture.disabled');
        dispatchGestureState('url');
        return;
    }
    const preference = storedPreference();
    if (preference === 'off') {
        setStatus('gesture.off');
        dispatchGestureState('init');
        return;
    }
    if (preference !== 'on' && !forceByUrl) {
        setStatus('gesture.tapToStart');
        dispatchGestureState('init');
        return;
    }
    dispatchGestureState('init');
    scheduleAutoEnable();
}

// 回访用户/显式 ?gesture=1：严格等待首屏场景贴图加载完成（ssg-load-done）后再启动，绝不抢占 3M 首屏带宽
function scheduleAutoEnable() {
    if (window.SSG && window.SSG.cruise && window.SSG.cruise.isEnabled && window.SSG.cruise.isEnabled()) return;
    if (window.__ssgSceneLoaded) {
        enableGesture('init');
        return;
    }
    let started = false;
    const start = () => {
        if (started) return;
        started = true;
        window.removeEventListener('ssg-load-done', start);
        if (window.SSG && window.SSG.cruise && window.SSG.cruise.isEnabled && window.SSG.cruise.isEnabled()) return;
        enableGesture('init');
    };
    window.addEventListener('ssg-load-done', start, { once: true });
}

initGesture();

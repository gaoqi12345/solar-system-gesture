// 手势识别模块：MediaPipe GestureRecognizer（关键点 + 官方手势类别/分数），手势状态由纯逻辑模块处理。
// MediaPipe 运行时（vision_bundle + wasm + 模型，约 17.6MB）仅在用户启用手势时动态加载。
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
const resolution = parseResolution(params.get('res') || '640x480');

const holdOverride = params.has('hold') ? nonNegativeNumber(params.get('hold'), 75) : null;
const holds = holdOverride === null
    ? {
        default: 75,
        fist: 75,
        open: 75,
        point: 75,
        two: 130,
        thumbsUp: 180,
        unknown: 55
    }
    : {
        default: holdOverride,
        fist: holdOverride,
        point: holdOverride,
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
    if (!match) return { width: 640, height: 480 };
    return { width: Math.max(1, Number(match[1])), height: Math.max(1, Number(match[2])) };
}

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
let workerBusy = false;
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
let effectiveInterval = intervalMs; // 自适应检测间隔（ms），运行时按推理耗时调整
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
let previousPalm = null;
let previousHands = 0;
let noHandSince = null;
const NO_HAND_GRACE_MS = 120; // 短暂丢手宽容窗口：过滤运动模糊单帧断连，撤手 120ms 干脆停下
const MICRO_DEADZONE = 0.0015; // 归一化微死区：彻底消除静止悬空时的呼吸微抖

const palmXFilter = new Core.OneEuroFilter({ freq: 28, minCutOff, beta });
const palmYFilter = new Core.OneEuroFilter({ freq: 28, minCutOff, beta });
const pinchFilter = new Core.OneEuroFilter({ freq: 28, minCutOff: 0.8, beta: 0.4 });
const curlTracker = new Core.CurlTracker();
const typeStabilizer = new Core.TypeStabilizer(holds);
const pairMatcher = new Core.PairMatcher();
const dialDetector = new Core.DialDetector();
const categoryGate = new Core.CategoryGate({
    enter: 0.5,
    exit: 0.35,
    unknownTolerance: 2,
    enterByType: { two: 0.62, thumbsUp: 0.62 }
});
const autoRangeX = new Core.AutoRange({ maxAmp: 1.6, minMove: 0.005 });
const autoRangeY = new Core.AutoRange({ maxAmp: 1.6, minMove: 0.005 });
let prevEdge = false;

function setStatus(key, vars) {
    lastStatusKey = key;
    lastStatusVars = vars || null;
    if (!statusEl) return;
    const text = window.SSG_I18N.t(key, vars);
    if (!debugMode && text === lastStatus) return;
    lastStatus = text;
    statusEl.textContent = text;
}

window.addEventListener('ssg-lang-state', function() {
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
    if (canvas && !canvas.width) canvas.width = 640;
    if (canvas && !canvas.height) canvas.height = 480;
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

function resetTracking() {
    palmXFilter.reset();
    palmYFilter.reset();
    pinchFilter.reset();
    curlTracker.reset();
    typeStabilizer.reset();
    pairMatcher.reset();
    dialDetector.reset();
    categoryGate.reset();
    autoRangeX.reset();
    autoRangeY.reset();
    prevEdge = false;
    previousPalm = null;
    previousHands = 0;
    noHandSince = null;
}

function handConfidence(handedness, index) {
    const categories = handedness?.[index] || [];
    const scores = categories.map((item) => Number(item.score)).filter(Number.isFinite);
    return scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : 0;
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
    if (type === 'two') return 'gesture.two';
    if (type === 'thumbsUp') return 'gesture.thumbsUp';
    return 'gesture.unknown';
}

function resetOutputForNoHand(st) {
    st.enabled = false;
    st.hands = 0;
    st.gestureType = 'unknown';
    st.isFist = false;
    st.palmX = 0;
    st.palmY = 0;
    st.pinchDistance = 0;
    st.edge = false;
    st.deltaX = 0;
    st.deltaY = 0;
    st.pinch = false;
    st.confidence = 0;
    st.modelCategory = null;
    st.palmFront = 1;
    st.autoRange = null;
    st.debug = debugMode ? { curls: [false, false, false, false], ratios: [0, 0, 0, 0], rawX: 0, rawY: 0 } : null;
    resetTracking();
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
    resetTracking();
    return { confirmed: confirmedHands, waiting: false };
}

function processResults(hands, handedness, nowMs, detectionElapsed, gestures) {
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

    if (!hands.length) {
        // 短暂丢手宽容：180ms 内冻结位移但保留滤波器与分类器状态，防止快移掉帧重头预热
        if (confirmedHands > 0) {
            if (noHandSince === null) noHandSince = nowMs;
            if (nowMs - noHandSince < NO_HAND_GRACE_MS) {
                st.deltaX = 0;
                st.deltaY = 0;
                return;
            }
        }
        updateHandCount(0);
        resetOutputForNoHand(st);
        return;
    }
    noHandSince = null;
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
    st.confidence = averageConfidence(handedness, hands.length);
    let rawX = 0;
    let rawY = 0;
    let rawPinchDistance = 0;
    let curls = [false, false, false, false];
    let ratios = [0, 0, 0, 0];
    let pair = null;
    if (count === 1) {
        const lm = hands[0];
        const palm = lm[Core.IDX.PALM];
        rawX = palm.x * 2 - 1;
        rawY = -(palm.y * 2 - 1);
        const curlResult = curlTracker.update(lm);
        curls = curlResult.curls;
        ratios = curlResult.ratios;
        const categories = Array.isArray(gestures) ? gestures[0] || [] : [];
        let best = null;
        for (const item of categories) {
            if (!best || (Number(item.score) || 0) > (Number(best.score) || 0)) best = item;
        }
        const category = best && best.categoryName ? best.categoryName : 'None';
        const score = best ? Number(best.score) || 0 : 0;
        // 官方模型优先 + 几何弯曲分类器混合兜底（仅当手部存在置信度 >= 0.75 时兜底连续操控手势）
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
    } else {
        pair = pairMatcher.match(hands, handedness);
        if (pair) {
            const leftPalm = hands[pair.left][Core.IDX.PALM];
            const rightPalm = hands[pair.right][Core.IDX.PALM];
            rawX = ((leftPalm.x + rightPalm.x) / 2) * 2 - 1;
            rawY = -(((leftPalm.y + rightPalm.y) / 2) * 2 - 1);
            const scale = (Core.handScale(hands[pair.left]) + Core.handScale(hands[pair.right])) / 2;
            rawPinchDistance = Core.dist3(leftPalm, rightPalm) / scale;
        }
        st.gestureType = 'unknown';
        st.isFist = false;
        st.pinch = false;
        st.modelCategory = null;
    }

    const filteredX = palmXFilter.filter(rawX, nowMs);
    const filteredY = palmYFilter.filter(rawY, nowMs);
    const filteredPinch = count === 2 ? pinchFilter.filter(rawPinchDistance, nowMs) : 0;
    // 活动范围自适应：仅在有效移动时更新样本窗口，避免静止停手后窗口坍缩把噪点放大
    const ampX = autoRangeX.update(filteredX);
    const ampY = autoRangeY.update(filteredY);
    let rawDeltaX = previousHands === count && previousPalm ? filteredX - previousPalm.x : 0;
    let rawDeltaY = previousHands === count && previousPalm ? filteredY - previousPalm.y : 0;
    if (Math.abs(rawDeltaX) < MICRO_DEADZONE) rawDeltaX = 0;
    if (Math.abs(rawDeltaY) < MICRO_DEADZONE) rawDeltaY = 0;
    st.palmX = filteredX;
    st.palmY = filteredY;
    st.pinchDistance = filteredPinch;
    st.isFist = st.gestureType === 'fist';
    st.edge = Math.abs(filteredX) > edgeThreshold || Math.abs(filteredY) > edgeThreshold;
    const facing = count === 1 ? Core.palmFacing(hands[0]) : 1;
    st.palmFront = Number(facing.toFixed(2));
    st.autoRange = { x: Number(ampX.toFixed(2)), y: Number(ampY.toFixed(2)) };
    const leaveEdge = prevEdge && !st.edge;
    prevEdge = st.edge;
    // 握拳抓转不挑掌心法线角度，仅在画幅最外缘死区与离边首帧冻结增量
    const rotationBlocked = st.edge || leaveEdge;
    st.deltaX = rotationBlocked ? 0 : Core.clamp(rawDeltaX * ampX, -0.2, 0.2);
    st.deltaY = rotationBlocked ? 0 : Core.clamp(rawDeltaY * ampY, -0.2, 0.2);
    previousPalm = { x: filteredX, y: filteredY };
    previousHands = count;
    if (count === 2 && pair) {
        const leftPalm = hands[pair.left][Core.IDX.PALM];
        const rightPalm = hands[pair.right][Core.IDX.PALM];
        // 使用屏幕空间角度：x 取负做镜像，角度增大即屏幕顺时针。
        const angle = Math.atan2(rightPalm.y - leftPalm.y, -(rightPalm.x - leftPalm.x));
        const dial = dialDetector.update(angle, nowMs);
        if (dial.step) {
            st.dial = (st.dial || 0) + 1;
            st.dialStep = dial.step;
        }
    }
    st.debug = debugMode
        ? { curls, ratios, rawX, rawY, category: st.modelCategory, front: st.palmFront, amp: st.autoRange }
        : null;
    if (debugMode) {
        setStatus(`${st.gestureType}|${count}|${st.confidence.toFixed(2)}|${st.detectFps.toFixed(1)}fps/${st.detectMs.toFixed(1)}ms/itv${effectiveInterval}ms|${st.backend}|${curls.map((v) => v ? '1' : '0').join('')}|${st.modelCategory}`);
    } else {
        setStatus(statusFor(st.gestureType, count));
    }
}

function syncCanvasSize() {
    if (!canvas || !video) return;
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (vw > 0 && vh > 0 && (canvas.width !== vw || canvas.height !== vh)) {
        canvas.width = vw;
        canvas.height = vh;
    }
}

function drawLandmarks(hands) {
    if (!ctx || !canvas) return;
    syncCanvasSize();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const lm of hands || []) drawHand(lm);
}

function drawHand(lm) {
    const w = canvas.width;
    const h = canvas.height;
    ctx.strokeStyle = '#00ff88';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const [a, b] of Core.HAND_CONNECTIONS) {
        ctx.moveTo(lm[a].x * w, lm[a].y * h);
        ctx.lineTo(lm[b].x * w, lm[b].y * h);
    }
    ctx.stroke();
    for (let i = 0; i < lm.length; i++) {
        const x = lm[i].x * w;
        const y = lm[i].y * h;
        ctx.fillStyle = i === Core.IDX.PALM ? '#ffaa00' : '#00ff88';
        ctx.beginPath();
        ctx.arc(x, y, i === Core.IDX.PALM ? 6 : 3, 0, Math.PI * 2);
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

// 自适应检测间隔：Worker 模式下由 workerBusy 背压自然满速运行（25~30 FPS），不再因推理 >12ms 误锁 10 FPS；
// 仅主线程回退模式下按耗时放宽间隔，保住 Three.js 渲染帧率。
let detectSampleCount = 0;
function adaptInterval() {
    if (gestureWorker) {
        effectiveInterval = intervalMs;
        return;
    }
    detectSampleCount++;
    if (detectSampleCount < 20) return; // 跳过模型预热期的耗时尖峰，避免无谓放宽
    const detectMs = window.gestureState.detectMs;
    if (!detectMs) return;
    if (detectMs > 18) {
        effectiveInterval = Math.min(80, effectiveInterval + 4);
    } else if (detectMs < 12 && effectiveInterval > intervalMs) {
        effectiveInterval = Math.max(intervalMs, effectiveInterval - 4);
    }
}

function handleDetectionOutput(landmarks, handedness, gestures, timestampMs, elapsedMs) {
    processResults(landmarks, handedness, timestampMs, elapsedMs, gestures);
    drawLandmarks(landmarks);
    consecutiveErrors = 0;
    adaptInterval();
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

    if (gestureWorker) {
        if (workerBusy) return;
        workerBusy = true;
        lastDetectAt = now;
        createImageBitmap(video)
            .then((bitmap) => {
                if (!running || pausedForVisibility || !gestureWorker) {
                    if (typeof bitmap.close === 'function') bitmap.close();
                    workerBusy = false;
                    return;
                }
                gestureWorker.postMessage({ type: 'detect', bitmap, timestampMs: now }, [bitmap]);
            })
            .catch(() => {
                workerBusy = false;
                handleDetectionError();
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

async function fetchBufferWithProgress(url, expectedBytes, signal, onBytes) {
    const response = await fetch(url, signal ? { signal } : undefined);
    if (!response.ok) throw new Error(`HTTP ${response.status} loading ${url}`);
    if (!response.body || typeof response.body.getReader !== 'function') {
        const buf = new Uint8Array(await response.arrayBuffer());
        onBytes(buf.byteLength);
        return buf;
    }
    const reader = response.body.getReader();
    const chunks = [];
    let received = 0;
    let lastReport = 0;
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.byteLength) {
            chunks.push(value);
            received += value.byteLength;
            const now = performance.now();
            if (now - lastReport >= 70) {
                lastReport = now;
                onBytes(Math.min(received, expectedBytes));
            }
        }
    }
    const merged = new Uint8Array(received);
    let offset = 0;
    for (let i = 0; i < chunks.length; i++) {
        merged.set(chunks[i], offset);
        offset += chunks[i].byteLength;
    }
    onBytes(expectedBytes);
    return merged;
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
        // 阈值放低到 0.35，由 CategoryGate 分级执行 0.50（连续）/ 0.62（离散）滞回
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
                workerBusy = false;
                if (!running || pausedForVisibility) return;
                handleDetectionOutput(msg.landmarks, msg.handedness, msg.gestures, msg.timestampMs, msg.elapsedMs);
                return;
            }
            if (msg.type === 'detect-error') {
                workerBusy = false;
                if (!running || pausedForVisibility) return;
                handleDetectionError();
            }
        };
        worker.onerror = (err) => {
            workerBusy = false;
            if (!settled) {
                finishError(err || new Error('Gesture worker script error'));
            } else {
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
                const [visionApi, wasmBytes, modelBytes] = await Promise.all([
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
                const visionFileset = {
                    wasmLoaderPath: WASM_LOADER_URL || `${WASM_URL}/vision_wasm_internal.js`,
                    wasmBinaryPath: wasmBlobUrl,
                };
                gestureRecognizer = await createGestureRecognizer(visionFileset, visionApi.GestureRecognizer, modelBytes);
                reportModelProgress(100);
                window.gestureState.backend = 'main';
                window.gestureState.ready = true;
            } finally {
                if (wasmBlobUrl) URL.revokeObjectURL(wasmBlobUrl);
                if (mainLoadAbortController === controller) mainLoadAbortController = null;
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
        // 设备不接受理想参数时退回浏览器默认摄像头约束。
        console.warn('摄像头理想约束不可用，退回默认约束:', error);
        return navigator.mediaDevices.getUserMedia({ video: true });
    }
}

async function enableGesture(reason = 'user') {
    ensureElements();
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
    workerBusy = false;
    lastVideoMediaTime = -1;
    if (ctx && canvas) ctx.clearRect(0, 0, canvas.width, canvas.height);
    resetDisabledState();
    resetTracking();
    lastSampleAt = null;
    setStatus('gesture.off');
    dispatchGestureState(reason);
}

// ========== 页面可见性：后台暂停检测，长时间后台释放摄像头（隐私/省电）==========
const VISIBILITY_RELEASE_MS = 60000;

function pauseForVisibility() {
    if (!running) return;
    pausedForVisibility = true;
    workerBusy = false;
    cancelDetection();
    // 清空手势状态，避免 main.js 用过期数据继续驱动相机
    resetDisabledState();
    resetTracking();
    lastSampleAt = null;
    if (visibilityTimer === null) {
        visibilityTimer = setTimeout(function() {
            visibilityTimer = null;
            if (document.hidden && running) {
                // 长时间后台：彻底释放摄像头轨道（熄灭指示灯），回到前台再自动恢复
                releasedForVisibility = true;
                running = false;
                stopCamera();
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
        // 自动恢复：不写 localStorage、不改变用户偏好
        enableGesture('visibility');
        return;
    }
    if (!running || !pausedForVisibility) return;
    pausedForVisibility = false;
    setStatus('gesture.ready');
    scheduleDetection();
}

document.addEventListener('visibilitychange', function() {
    if (document.hidden) pauseForVisibility();
    else resumeFromVisibility();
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
    // 首次访问不自动下载 17.6MB 模型、也不请求摄像头：由用户点击"启用手势"按需加载。
    // 已记住开启偏好的用户（或 ?gesture=1）保持自动启用。
    if (preference !== 'on' && !forceByUrl) {
        setStatus('gesture.tapToStart');
        dispatchGestureState('init');
        return;
    }
    dispatchGestureState('init');
    scheduleAutoEnable();
}

// 回访用户/显式 ?gesture=1：等首屏纹理加载完成再启动摄像头与模型，避免 17.6MB 抢首屏带宽。
// 兜底 6 秒：即使 load-done 未触发（纹理异常等）也按原逻辑启用。
function scheduleAutoEnable() {
    // 巡航模式优先：用户明确要求自动巡航时不要自动开启手势（点击手势按钮仍可切换）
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
        enableGesture('init');
    };
    window.addEventListener('ssg-load-done', start, { once: true });
    setTimeout(start, 6000);
}

initGesture();

// 移动端陀螺仪星空舷窗操控模块（DeviceOrientationEvent + 屏幕旋转角度补偿 + 1€ 低通防抖）
// 0 网络字节、0 GPU 推理占用，以相对增量 dTheta / dPhi 叠加相机球坐标，与单指拖拽校准/双指缩放无缝协同。
import { OneEuroFilter, clamp } from '../gesture-core.js';

var DEG_TO_RAD = Math.PI / 180;
var GYRO_GAIN = 0.85;
var GYRO_DEADZONE_RAD = 0.00035;
var MAX_STEP_RAD = 0.08;

var enabled = false;
var listening = false;
var prevYaw = null;
var prevPitch = null;
var rawAlphaPrev = null;
var unwrappedAlphaDeg = 0;
var accDTheta = 0;
var accDPhi = 0;
var outDelta = { dTheta: 0, dPhi: 0 };

var yawFilter = new OneEuroFilter({ freq: 60, minCutOff: 0.9, beta: 1.2 });
var pitchFilter = new OneEuroFilter({ freq: 60, minCutOff: 0.9, beta: 1.2 });

function dispatchGyroState(extra) {
    if (typeof window === 'undefined' || typeof CustomEvent !== 'function') return;
    var detail = { enabled: enabled };
    if (extra && extra.reason) detail.reason = extra.reason;
    window.dispatchEvent(new CustomEvent('ssg-gyro-state', { detail: detail }));
}

function isGyroSupported() {
    if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) return false;
    var devOri = window.DeviceOrientationEvent;
    if (devOri && typeof devOri.requestPermission === 'function') return true;
    var coarse = false;
    try {
        coarse = Boolean(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    } catch (e) {
        coarse = false;
    }
    var touch = Boolean((typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) || 'ontouchstart' in window);
    return coarse || touch;
}

function isGyroEnabled() {
    return enabled;
}

function getScreenOrientationAngle() {
    if (typeof window === 'undefined') return 0;
    var scr = window.screen;
    if (scr && scr.orientation && typeof scr.orientation.angle === 'number') {
        return scr.orientation.angle;
    }
    if (typeof window.orientation === 'number') {
        return window.orientation;
    }
    return 0;
}

function resetBaseline() {
    prevYaw = null;
    prevPitch = null;
    rawAlphaPrev = null;
    unwrappedAlphaDeg = 0;
    accDTheta = 0;
    accDPhi = 0;
    yawFilter.reset();
    pitchFilter.reset();
}

function onDeviceOrientation(event) {
    if (!enabled || !event) return;
    if (event.beta === null && event.gamma === null && event.alpha === null) return;

    var alpha = Number(event.alpha);
    var beta = Number(event.beta);
    var gamma = Number(event.gamma);
    if (!isFinite(beta) || !isFinite(gamma)) return;

    // 连续展开罗盘方位角 alpha（消除 0° ↔ 360° 跳变）
    if (isFinite(alpha)) {
        if (rawAlphaPrev === null) {
            rawAlphaPrev = alpha;
            unwrappedAlphaDeg = alpha;
        } else {
            var dAlpha = alpha - rawAlphaPrev;
            while (dAlpha > 180) dAlpha -= 360;
            while (dAlpha <= -180) dAlpha += 360;
            rawAlphaPrev = alpha;
            unwrappedAlphaDeg += dAlpha;
        }
    }

    // 屏幕横竖屏角度补偿：统一映射为屏幕垂直俯仰角 screenPitchDeg 与水平侧倾角 screenRollDeg
    var orient = ((getScreenOrientationAngle() % 360) + 360) % 360;
    var screenPitchDeg = beta;
    var screenRollDeg = gamma;
    if (orient === 90) {
        screenPitchDeg = gamma;
        screenRollDeg = -beta;
    } else if (orient === 270) {
        screenPitchDeg = -gamma;
        screenRollDeg = beta;
    } else if (orient === 180) {
        screenPitchDeg = -beta;
        screenRollDeg = -gamma;
    }

    var nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    var rawYawRad = (unwrappedAlphaDeg * 0.75 - screenRollDeg * 0.55) * DEG_TO_RAD;
    var rawPitchRad = screenPitchDeg * DEG_TO_RAD;

    var filteredYaw = yawFilter.filter(rawYawRad, nowMs);
    var filteredPitch = pitchFilter.filter(rawPitchRad, nowMs);

    if (prevYaw === null || prevPitch === null) {
        prevYaw = filteredYaw;
        prevPitch = filteredPitch;
        return;
    }

    var dyaw = clamp((filteredYaw - prevYaw) * GYRO_GAIN, -MAX_STEP_RAD, MAX_STEP_RAD);
    var dpitch = clamp((filteredPitch - prevPitch) * GYRO_GAIN, -MAX_STEP_RAD, MAX_STEP_RAD);
    prevYaw = filteredYaw;
    prevPitch = filteredPitch;

    if (Math.abs(dyaw) >= GYRO_DEADZONE_RAD) accDTheta -= dyaw;
    if (Math.abs(dpitch) >= GYRO_DEADZONE_RAD) accDPhi -= dpitch;
}

function attachListeners() {
    if (listening || typeof window === 'undefined') return;
    window.addEventListener('deviceorientation', onDeviceOrientation, true);
    listening = true;
}

function detachListeners() {
    if (!listening || typeof window === 'undefined') return;
    window.removeEventListener('deviceorientation', onDeviceOrientation, true);
    listening = false;
}

async function enableGyro() {
    if (enabled) return true;
    if (!isGyroSupported()) {
        dispatchGyroState({ reason: 'unsupported' });
        return false;
    }
    var devOri = window.DeviceOrientationEvent;
    if (devOri && typeof devOri.requestPermission === 'function') {
        try {
            var state = await devOri.requestPermission();
            if (state !== 'granted') {
                dispatchGyroState({ reason: 'denied' });
                return false;
            }
        } catch (err) {
            dispatchGyroState({ reason: 'error' });
            return false;
        }
    }
    resetBaseline();
    enabled = true;
    attachListeners();
    dispatchGyroState();
    return true;
}

function disableGyro() {
    if (!enabled && !listening) return false;
    enabled = false;
    detachListeners();
    resetBaseline();
    dispatchGyroState();
    return false;
}

function toggleGyro() {
    if (enabled) {
        disableGyro();
        return Promise.resolve(false);
    }
    return enableGyro();
}

function consumeGyroDelta() {
    outDelta.dTheta = enabled ? clamp(accDTheta, -0.16, 0.16) : 0;
    outDelta.dPhi = enabled ? clamp(accDPhi, -0.16, 0.16) : 0;
    accDTheta = 0;
    accDPhi = 0;
    return outDelta;
}

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', function () {
        if (enabled) resetBaseline();
    });
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('orientationchange', function () {
        if (enabled) resetBaseline();
    });
}

export { isGyroSupported, isGyroEnabled, enableGyro, disableGyro, toggleGyro, consumeGyroDelta };

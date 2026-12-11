import {state} from './state.js';
import {CONFIG, SUN_RADIUS, clampNum, SUN_DATA} from './data.js';
import {findNearestInFront, showNearestPlanetInfo, cyclePlanet, resetView, getFocusRadius, frameFocusForGesture, dispatchFocusState} from './focus.js';
import {showPlanetInfo, hidePlanetInfo} from './panels.js';
import {stepTimeSpeed} from './time.js';
import {adaptiveMoveSpeed} from '../gesture-core.js';
function applyGestureControl(gs) {
    if (gs.seq === state.gesture.lastSeq) return; // 同一检测样本不重复应用
    state.gesture.lastSeq = gs.seq;

    // 首次激活只对齐递增信号，避免启用手势时把历史事件重新触发
    if (!state.gesture.signalsInited) {
        state.gesture.lastSwipe = gs.swipe;
        state.gesture.lastDial = gs.dial;
        state.gesture.signalsInited = true;
        state.gesture.prevType = gs.gestureType;
        state.gesture.prevHands = gs.hands;
        state.gesture.prevPinch = gs.pinchDistance || 0;
        return;
    }

    var now = performance.now();
    if (
        gs.gestureType === 'thumbsUp' &&
        state.gesture.prevType !== 'thumbsUp' &&
        now - state.gesture.lastThumbsUp > 1500
    ) {
        resetView();
        state.gesture.targetLook.set(0, 0, 0);
        state.gesture.lastThumbsUp = now;
    }

    if (gs.swipe !== state.gesture.lastSwipe) {
        if (cyclePlanet(gs.swipeDir === 'left' ? 1 : -1)) {
            frameFocusForGesture(state.focusRef);
        }
        state.gesture.lastSwipe = gs.swipe;
    }
    if (gs.dial !== state.gesture.lastDial) {
        stepTimeSpeed(gs.dialStep);
        state.gesture.lastDial = gs.dial;
    }

    if (
        gs.gestureType === 'pinch' &&
        state.gesture.prevType !== 'pinch' &&
        performance.now() - state.gesture.lastPinchSelect > 800
    ) {
        var pinchHit = findNearestInFront();
        if (pinchHit && pinchHit.item) {
            state.focusRef = pinchHit.item;
            frameFocusForGesture(state.focusRef);
            showPlanetInfo(pinchHit.item.data);
            dispatchFocusState(pinchHit.item.data.name);
        } else if (pinchHit && pinchHit.sun) {
            state.focusRef = {sun: true};
            frameFocusForGesture(state.focusRef);
            showPlanetInfo(SUN_DATA);
            dispatchFocusState('Sun');
        } else {
            state.focusRef = null;
            state.focusTarget = null;
            hidePlanetInfo();
            dispatchFocusState(null);
        }
        state.gesture.lastPinchSelect = performance.now();
    }

    // 手数变化：重置缩放基准，避免第二只手进入瞬间 ratio 爆炸
    if (gs.hands !== state.gesture.prevHands) {
        state.gesture.prevHands = gs.hands;
        state.gesture.prevPinch = 0;
    }

    // 样本间隔（秒），clamp 防异常值
    var sampleDt = Math.min(0.2, Math.max(0.01, (gs.dtMs || 33) / 1000));

    // 按住时长：持续前进/后退最多再加速 2 倍（换手势/松手即清零）
    var moving = gs.hands === 1 && (gs.gestureType === 'point' || gs.gestureType === 'fist');
    state.gesture.moveHold = moving ? Math.min(2, (state.gesture.moveHold || 0) + sampleDt) : 0;

    function clearFocusLock() {
        if (state.focusRef) {
            state.focusRef = null;
            state.focusTarget = null;
            dispatchFocusState(null);
        } else {
            state.focusTarget = null;
        }
    }

    if (gs.hands === 1) {
        if (gs.gestureType === 'point') {
            // 竖食指 → 前进（主动移动相机时解除聚焦跟随）
            clearFocusLock();
            moveForward(sampleDt);
        } else if (gs.gestureType === 'fist') {
            // 握拳 → 后退
            clearFocusLock();
            moveBackward(sampleDt);
        } else if (gs.gestureType === 'open') {
            // 张开 → 旋转（增量由 gesture.js 计算，边缘死区时忽略）
            if (!gs.edge && (gs.deltaX !== 0 || gs.deltaY !== 0)) {
                clearFocusLock();
                rotateCamera(gs.deltaX, gs.deltaY);
            }
        } else if (gs.gestureType === 'two') {
            // V 手势 → 显示相机前方最近行星信息（无相机动作，避免冲突）
            showNearestPlanetInfo(performance.now());
        }
        // pinch / unknown → 无操作，避免误触
    }
    // 双手 → 缩放（掌心间距比值，逐样本限幅防跳变）
    else if (gs.hands === 2) {
        if (state.gesture.prevPinch > 0.05 && gs.pinchDistance > 0.05) {
            var ratio = clampNum(gs.pinchDistance / state.gesture.prevPinch, CONFIG.zoomRatioMin, CONFIG.zoomRatioMax);
            if (ratio !== 1) {
                clearFocusLock();
                zoomCamera(ratio);
            }
        }
        state.gesture.prevPinch = gs.pinchDistance;
    }
    state.gesture.prevType = gs.gestureType;
}

// 旋转：绕 state.gesture.targetLook 球坐标旋转（写入目标位置，由 animate lerp 平滑）
function rotateCamera(dx, dy) {
    if (!isFinite(dx) || !isFinite(dy)) return;
    // 限幅：追踪跳变（换手/恢复）时防止一次性转过量
    dx = clampNum(dx, -0.08, 0.08);
    dy = clampNum(dy, -0.08, 0.08);
    var target = state.gesture.targetLook;
    var offset = state.tmp.offset.copy(state.gesture.targetPos).sub(target);
    var radius = offset.length();
    if (radius < 0.01) return;

    var theta = Math.atan2(offset.x, offset.z);
    var phi = Math.acos(Math.max(-1, Math.min(1, offset.y / radius)));

    theta -= dx * CONFIG.rotSens; // 水平灵敏度（?sens= 可调）
    phi -= dy * CONFIG.rotSens; // 垂直灵敏度
    phi = Math.max(0.01, Math.min(Math.PI - 0.01, phi));

    offset.x = radius * Math.sin(phi) * Math.sin(theta);
    offset.y = radius * Math.cos(phi);
    offset.z = radius * Math.sin(phi) * Math.cos(theta);

    state.gesture.targetPos.copy(target).add(offset);
}

// 前进/后退：沿视线方向移动（target 同步移动，写入目标位置）
// 速度按"到注视点距离"自适应（30~90 单位/秒），持续按住最多再 ×2
function moveStep(direction, dt) {
    var distance = state.camera.position.distanceTo(state.controls.target);
    var speed = adaptiveMoveSpeed(distance, state.gesture.moveHold || 0, CONFIG.moveSpeed / 45);
    state.camera.getWorldDirection(state.tmp.moveDir);
    state.tmp.moveDir.multiplyScalar(direction * speed * dt);
    state.gesture.targetPos.add(state.tmp.moveDir);
    state.gesture.targetLook.add(state.tmp.moveDir);
}

function moveForward(dt) {
    moveStep(1, dt);
}

// 后退：沿视线反方向移动
function moveBackward(dt) {
    moveStep(-1, dt);
}

// 缩放：改变相机到 target 的距离（写入目标位置，带天体表面防穿模保护）
function zoomCamera(ratio) {
    if (!isFinite(ratio) || ratio <= 0) return;
    var target = state.gesture.targetLook;
    var offset = state.tmp.offset.copy(state.gesture.targetPos).sub(target);
    var minRadius = state.focusRef
        ? Math.max(0.5, getFocusRadius(state.focusRef) * 1.35)
        : target.lengthSq() < 100
          ? SUN_RADIUS * 1.25
          : 6;
    var newRadius = offset.length() / ratio;
    newRadius = Math.max(minRadius, Math.min(1500, newRadius));
    offset.normalize().multiplyScalar(newRadius);
    state.gesture.targetPos.copy(target).add(offset);
}
function gestureReset() {
    state.gesture.lastSeq = -1;
    state.gesture.prevHands = 0;
    state.gesture.prevPinch = 0;
    state.gesture.prevType = 'unknown';
    state.gesture.signalsInited = false;
    state.gesture.camInited = false;
    state.gesture.moveHold = 0;
}
export {applyGestureControl, gestureReset};

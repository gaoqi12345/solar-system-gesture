import {state} from './state.js';
import {CONFIG, SUN_RADIUS, clampNum} from './data.js';
import {
    cyclePlanet,
    resetView,
    getFocusRadius,
    findNearestInFront,
    getFocusedName,
    clearFocusSelection,
} from './focus.js';
import {planetDisplayName} from './labels.js';
import {stepTimeSpeed} from './time.js';
import {playChime} from './audio.js';
import {adaptiveMoveSpeed, computeOrbitStep} from '../gesture-core.js';

var ZOOM_RATIO_DEADZONE = 0.018;

function emitGestureToast(detail) {
    if (typeof window === 'undefined' || typeof CustomEvent !== 'function') return;
    window.dispatchEvent(new CustomEvent('ssg-toast', {detail: detail}));
}

function formatToastSpeed(speed) {
    var rounded =
        Math.abs(speed - Math.round(speed)) < 0.001 ? String(Math.round(speed)) : String(Number(speed.toFixed(2)));
    return rounded + '×';
}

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

    // 👍 竖拇指 → 重置视角回到太阳并恢复标准全景视距
    if (
        gs.gestureType === 'thumbsUp' &&
        state.gesture.prevType !== 'thumbsUp' &&
        now - state.gesture.lastThumbsUp > 1200
    ) {
        resetView();
        state.gesture.lastThumbsUp = now;
        state.gesture.discreteTransitionAt = now;
        playChime('reset');
        var resetLabel =
            window.SSG_I18N && typeof window.SSG_I18N.t === 'function' ? window.SSG_I18N.t('hud.reset') : '重置视图';
        emitGestureToast({message: '👍 ' + resetLabel, durationMs: 900});
    }

    // ✌️ 比 V → 按左右倾角/挥手方向双向切换并聚焦行星（自动取景 + 显示信息面板）
    if (
        gs.gestureType === 'two' &&
        state.gesture.prevType !== 'two' &&
        now - state.gesture.lastVictoryCycle > 900
    ) {
        var stepDir = gs.twoStepDir === -1 ? -1 : 1;
        if (cyclePlanet(stepDir)) {
            state.gesture.discreteTransitionAt = now;
            playChime('planet');
            var focused = getFocusedName();
            if (focused) {
                emitGestureToast({
                    key: 'misc.focusedAnnounce',
                    vars: {name: planetDisplayName(focused)},
                    durationMs: 950,
                });
            }
        }
        state.gesture.lastVictoryCycle = now;
    }

    // 🖐️🖐️ 双手旋转手对 → 调整时间倍速（含倒放档与 20×/60× 高速档）
    if (gs.dial !== state.gesture.lastDial) {
        var prevSpeed = state.time.speed;
        stepTimeSpeed(gs.dialStep);
        state.gesture.lastDial = gs.dial;
        if (state.time.speed !== prevSpeed) {
            playChime('speed');
            emitGestureToast({
                key: 'misc.speedToast',
                vars: {speed: formatToastSpeed(state.time.speed)},
                durationMs: 900,
            });
        }
    }

    // 手数变化：重置缩放基准，避免第二只手进入瞬间 ratio 爆炸
    if (gs.hands !== state.gesture.prevHands) {
        state.gesture.prevHands = gs.hands;
        state.gesture.prevPinch = 0;
    }

    var sampleDt = Math.min(0.2, Math.max(0.01, (gs.dtMs || 33) / 1000));

    // ☝️ 前进 / 🤟 后退持续按住时长：最多再加速 2 倍（短时丢手 retainSession 内温和衰减而不瞬时腰斩）
    var movingForward = gs.hands === 1 && gs.gestureType === 'point';
    var movingBackward = gs.hands === 1 && gs.gestureType === 'retreat';
    if (movingForward || movingBackward) {
        if (movingBackward && state.gesture.prevType !== 'retreat') {
            playChime('retreat');
        }
        state.gesture.moveHold = Math.min(2, (state.gesture.moveHold || 0) + sampleDt);
    } else {
        state.gesture.moveHold = Math.max(0, (state.gesture.moveHold || 0) - sampleDt * 2.5);
    }

    if (gs.hands === 1) {
        if (gs.gestureType === 'fist') {
            // ✊ 握拳拖拽 → 抓住宇宙旋转（聚焦态下保留 focusRef 绕焦环视，不再一转就丢星；地表视角下微调仰望方位）
            // 注意：gesture.js 已在产出的 gs.deltaX / gs.deltaY 中乘过各向同性 AutoRange 与 pointerBallistics，此处不重复乘
            if (state.gesture.prevType === 'fist' && !gs.edge && (gs.deltaX !== 0 || gs.deltaY !== 0)) {
                if (state.surfaceView && state.surfaceView.enabled) {
                    var inv = CONFIG.invertRot ? -1 : 1;
                    state.surfaceView.lon -= inv * gs.deltaX * 1.8;
                    state.surfaceView.lat = clampNum(state.surfaceView.lat + inv * gs.deltaY * 1.2, -1.25, 1.25);
                } else {
                    rotateCamera(gs.deltaX, gs.deltaY);
                }
            }
        } else if (movingForward) {
            // ☝️ 竖食指 → 脱离轨道锁定沿视线前进（带前方天体软防撞减速与近场注视点吸附）
            clearFocusSelection(true);
            moveAlongView(sampleDt, 1);
        } else if (movingBackward) {
            // 🤟 单手后退 → 脱离轨道锁定沿视线平滑拉远
            clearFocusSelection(true);
            moveAlongView(sampleDt, -1);
        }
    }
    // 🖐️🖐️ 双手 → 缩放（带 1.8% 死区防旋钮调速串扰；保留 focusRef 并激活 1.35R 天体表面防穿模）
    else if (gs.hands === 2) {
        if (state.gesture.prevPinch > 0.05 && gs.pinchDistance > 0.05) {
            var rawRatio = gs.pinchDistance / state.gesture.prevPinch;
            if (Math.abs(rawRatio - 1) >= ZOOM_RATIO_DEADZONE) {
                var ratio = clampNum(rawRatio, CONFIG.zoomRatioMin, CONFIG.zoomRatioMax);
                zoomCamera(ratio);
            }
        }
        state.gesture.prevPinch = gs.pinchDistance;
    }
    state.gesture.prevType = gs.gestureType;
}

// 旋转：绕 state.gesture.targetLook 球坐标旋转（写入目标位置，由 animate 指数平滑）
// 默认对齐 OrbitControls 抓球拖拽方向（向右拉 theta 减小、向上拉 phi 增大）；?invert=1 还原旧版摇杆方向
function rotateCamera(dx, dy) {
    var target = state.gesture.targetLook;
    var offset = state.tmp.offset.copy(state.gesture.targetPos).sub(target);
    var next = computeOrbitStep(offset, dx, dy, {
        rotSens: CONFIG.rotSens,
        invert: Boolean(CONFIG.invertRot),
    });
    if (!next) return;
    offset.x = next.x;
    offset.y = next.y;
    offset.z = next.z;
    state.gesture.targetPos.copy(target).add(offset);
}

// 沿视线前进（dir = +1）或后退（dir = -1）：
// 实时计算太阳与前方最近天体的表面净距 clearance，正向推进靠近天体时平滑减速至 4 并在 <=0 时阻断穿模；
// 进入天体 8R 观察圈时平滑将 targetLook 吸附向该天体中心，避免把旋转圆心推入深空导致后续抓转甩飞。
function moveAlongView(dt, dir) {
    var sunEffR = SUN_RADIUS * (state.sunVisualScale || 1);
    var sunClearance = state.gesture.targetPos.length() - sunEffR * 1.28;
    var nearest = findNearestInFront();
    var bodyClearance = Infinity;
    if (nearest) {
        bodyClearance = nearest.dist - nearest.radius * 1.38;
    }

    var clearance = dir > 0 ? Math.min(bodyClearance, sunClearance < bodyClearance && nearest && nearest.sun ? sunClearance : bodyClearance) : undefined;
    if (dir > 0) {
        // 若正朝向太阳推进，也合并太阳表面防撞净距
        state.camera.getWorldDirection(state.tmp.moveDir);
        var toOriginDot = -state.gesture.targetPos.dot(state.tmp.moveDir);
        if (toOriginDot > 0) {
            clearance = Math.min(clearance, sunClearance);
        }
    }

    var refDist = nearest ? nearest.dist : state.camera.position.distanceTo(state.controls.target);
    var speed = adaptiveMoveSpeed(refDist, state.gesture.moveHold || 0, CONFIG.moveSpeed / 45, clearance);
    if (speed <= 0) return;

    state.camera.getWorldDirection(state.tmp.moveDir);
    var stepLen = speed * dt;
    if (dir > 0 && typeof clearance === 'number' && isFinite(clearance)) {
        stepLen = Math.min(stepLen, Math.max(0, clearance));
    }
    state.tmp.moveDir.multiplyScalar(stepLen * dir);
    state.gesture.targetPos.add(state.tmp.moveDir);

    // 近天体观察圈吸附注视点，避免把 targetLook 推到天体背后百余单位的虚空
    if (dir > 0 && nearest && !nearest.sun && nearest.item && nearest.item.planet && nearest.dist < nearest.radius * 8) {
        var bodyCenter = nearest.item.planet.getWorldPosition(state.tmp.focusLive);
        state.gesture.targetLook.lerp(bodyCenter, clampNum(dt * 4.5, 0, 0.45));
    } else {
        state.gesture.targetLook.add(state.tmp.moveDir);
    }
}

// 缩放：改变相机到 target 的距离（聚焦态保留 focusRef 并同步 state.focusDistance，自由态校验最近行星与太阳半径防穿模）
function zoomCamera(ratio) {
    if (!isFinite(ratio) || ratio <= 0) return;
    var target = state.gesture.targetLook;
    var offset = state.tmp.offset.copy(state.gesture.targetPos).sub(target);
    var curLen = offset.length();
    if (curLen < 0.001) return;

    var sunEffR = SUN_RADIUS * (state.sunVisualScale || 1);
    var minRadius;
    if (state.focusRef) {
        minRadius = Math.max(0.4, getFocusRadius(state.focusRef) * 1.35);
    } else if (target.lengthSq() < sunEffR * sunEffR * 2.5) {
        minRadius = sunEffR * 1.25;
    } else {
        var nearest = findNearestInFront();
        minRadius = nearest ? Math.max(4, nearest.radius * 1.35) : 6;
    }

    var maxRadius = state.scale && state.scale.mode === 'real' ? 3600 : 1800;
    var newRadius = clampNum(curLen / ratio, minRadius, maxRadius);
    if (state.focusRef) {
        state.focusDistance = newRadius;
    }
    offset.multiplyScalar(newRadius / curLen);
    state.gesture.targetPos.copy(target).add(offset);
}

function gestureReset() {
    state.gesture.lastSeq = -1;
    state.gesture.prevHands = 0;
    state.gesture.prevPinch = 0;
    state.gesture.prevType = 'unknown';
    state.gesture.signalsInited = false;
    state.gesture.camInited = false;
    if (!(window.gestureState && window.gestureState.retainSession)) {
        state.gesture.moveHold = 0;
    }
}

export {applyGestureControl, gestureReset, rotateCamera};

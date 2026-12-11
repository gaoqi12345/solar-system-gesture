import * as THREE from 'three';
import {state} from './state.js';
import {PLANETS, SUN_DATA, SUN_RADIUS, clampNum} from './data.js';
import {dampFactor} from './utils.js';
import {showPlanetInfo, showMoonInfo, hidePlanetInfo} from './panels.js';
import {toggleControlMode} from './input.js';
var planetInfoEl = document.getElementById('planet-info');
var planetInfoCloseEl = document.getElementById('planet-info-close');
var _gestureDirVec = new THREE.Vector3(); // 相机朝向（复用，避免每帧 GC）
var _gestureToVec = new THREE.Vector3(); // 相机→行星向量
var _gestureNdcVec = new THREE.Vector3(); // 行星世界坐标 / NDC 投影
var gestureInfoLastUpdate = 0;
var cachedPickables = null;
var pointerDownPos = null;
var CLICK_DRAG_THRESHOLD_SQ = 25; // 5px：拖拽旋转释放时不误触发 click 聚焦
// ========== 自动巡航 ==========
var CRUISE_TARGETS = ['Sun', 'Mercury', 'Venus', 'Earth', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune'];
var CRUISE_INTERVAL_SECONDS = 10;
var CRUISE_ROTATE_SPEED = 0.45;
// 取相机前方（且在画面内）距离最近的一颗行星或太阳
function findNearestInFront() {
    // 节流：0.4s 内不重复刷新，防止面板内容闪烁
    state.camera.getWorldDirection(_gestureDirVec);
    var best = null;
    var bestDist = Infinity;
    for (var i = 0; i < state.planets.length; i++) {
        var item = state.planets[i];
        item.planet.getWorldPosition(_gestureNdcVec);
        // 前方判定：相机→行星 与 相机朝向 点积 > 0（排除身后行星）
        _gestureToVec.copy(_gestureNdcVec).sub(state.camera.position);
        if (_gestureDirVec.dot(_gestureToVec) <= 0) continue;
        // 画面内判定：投影到 NDC，落在 [-1,1]×[-1,1] 且 z<1
        _gestureNdcVec.project(state.camera);
        if (
            _gestureNdcVec.z > 1 ||
            _gestureNdcVec.x < -1 ||
            _gestureNdcVec.x > 1 ||
            _gestureNdcVec.y < -1 ||
            _gestureNdcVec.y > 1
        )
            continue;
        var d = _gestureToVec.lengthSq();
        if (d < bestDist) {
            bestDist = d;
            best = {item: item};
        }
    }
    // 太阳也参与"前方最近目标"（朝太阳比 V 手势时可见其简介）
    if (state.sun) {
        state.sun.getWorldPosition(_gestureNdcVec);
        _gestureToVec.copy(_gestureNdcVec).sub(state.camera.position);
        if (_gestureDirVec.dot(_gestureToVec) > 0) {
            _gestureNdcVec.project(state.camera);
            if (
                _gestureNdcVec.z <= 1 &&
                _gestureNdcVec.x >= -1 &&
                _gestureNdcVec.x <= 1 &&
                _gestureNdcVec.y >= -1 &&
                _gestureNdcVec.y <= 1
            ) {
                var ds = _gestureToVec.lengthSq();
                if (ds < bestDist) {
                    bestDist = ds;
                    best = {sun: true};
                }
            }
        }
    }
    return best;
}

function showNearestPlanetInfo(now) {
    if (!planetInfoEl) return;
    if (now - gestureInfoLastUpdate < 400) return;
    gestureInfoLastUpdate = now;
    var hit = findNearestInFront();
    if (hit) showPlanetInfo(hit.sun ? SUN_DATA : hit.item.data);
    else hidePlanetInfo();
}

function dispatchFocusState(name) {
    window.dispatchEvent(new CustomEvent('ssg-focus-state', {detail: {name: name || null}}));
}

// 关闭信息面板：同时解除聚焦跟随（保留当前机位，用户可自由环视）
function dismissFocusAndInfo() {
    hidePlanetInfo();
    state.focusRef = null;
    state.focusTarget = null;
    dispatchFocusState(null);
}

if (planetInfoCloseEl) {
    planetInfoCloseEl.addEventListener('click', dismissFocusAndInfo);
}

function getPickableMeshes() {
    if (cachedPickables) return cachedPickables;
    var list = state.planets.map(function (item) {
        return item.planet;
    });
    state.planets.forEach(function (item) {
        item.moons.forEach(function (moon) {
            list.push(moon.mesh);
        });
    });
    if (state.sun) list.push(state.sun); // 太阳也可点击查看简介
    if (list.length > 0) cachedPickables = list;
    return list;
}

// ========== 点击聚焦行星 ==========
function onPointerDownCanvas(e) {
    pointerDownPos = {x: e.clientX, y: e.clientY};
}

function onClickCanvas(e) {
    if (pointerDownPos) {
        var dx = e.clientX - pointerDownPos.x;
        var dy = e.clientY - pointerDownPos.y;
        pointerDownPos = null;
        if (dx * dx + dy * dy > CLICK_DRAG_THRESHOLD_SQ) return;
    }
    stopCruise();
    if (state.controlMode !== 'orbit') return;
    // 手势接管相机时忽略点击聚焦，避免两套相机逻辑互相拉扯
    if (window.gestureState && window.gestureState.enabled) return;

    state.mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
    state.mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;

    state.raycaster.setFromCamera(state.mouse, state.camera);

    var planetMeshes = getPickableMeshes();
    var intersects = state.raycaster.intersectObjects(planetMeshes);

    if (intersects.length > 0) {
        var hit = intersects[0].object;
        state.focusTarget = hit.getWorldPosition(new THREE.Vector3());
        // 卫星优先判断：卫星与母星都在拾取列表中（标记 moon:true 以便比例档切换时动态重算世界尺寸）
        if (hit.userData && hit.userData.moon) {
            state.focusRef = {
                moon: true,
                planet: hit,
                displaySize: hit.getWorldScale(state.tmp.moonScale).x,
            };
            showMoonInfo(hit.userData.moon);
            dispatchFocusState(hit.userData.moon.parent || null);
            return;
        }
        // 太阳：直接显示简介
        if (hit === state.sun) {
            state.focusRef = {sun: true};
            showPlanetInfo(SUN_DATA);
            dispatchFocusState('Sun');
            return;
        }
        // 找到对应行星数据并显示信息面板
        for (var i = 0; i < state.planets.length; i++) {
            if (state.planets[i].planet === hit) {
                state.focusRef = state.planets[i];
                showPlanetInfo(state.planets[i].data);
                dispatchFocusState(state.planets[i].data.name);
                break;
            }
        }
    } else {
        hidePlanetInfo();
        state.focusRef = null;
        state.focusTarget = null;
        dispatchFocusState(null);
    }
}

// ========== 双击回到太阳 ==========
function onDblClickCanvas(e) {
    resetView();
}

function resetView() {
    stopCruise();
    if (state.controlMode === 'fly') toggleControlMode();
    state.focusRef = null;
    state.focusTarget = new THREE.Vector3(0, 0, 0);
    hidePlanetInfo();
    dispatchFocusState(null);
}

// ========== 自动巡航 / 电影模式 ==========
// 每 10 秒按太阳→水星→…→海王星顺序取景，同时让 OrbitControls 缓慢环绕。
function setCruise(enabled) {
    var next = !!enabled;
    if (state.cruise.enabled === next) return state.cruise.enabled;
    state.cruise.enabled = next;
    state.cruise.elapsed = 0;
    state.cruise.index = -1;
    if (state.controls) {
        state.controls.autoRotate = next;
        state.controls.autoRotateSpeed = CRUISE_ROTATE_SPEED;
    }
    if (next) {
        // 巡航与手势相机会互相抢控制权：无声关闭手势（不写入用户偏好）
        try {
            if (window.ssgGesture && typeof window.ssgGesture.isEnabled === 'function' && window.ssgGesture.isEnabled()) {
                window.ssgGesture.disable({remember: false});
            }
        } catch (error) { /* 手势模块未就绪 */ }
        cruiseAdvance();
    }
    window.dispatchEvent(new CustomEvent('ssg-cruise-state', {detail: {enabled: next}}));
    return next;
}

function cruiseAdvance() {
    state.cruise.index = (state.cruise.index + 1) % CRUISE_TARGETS.length;
    focusByName(CRUISE_TARGETS[state.cruise.index]);
}

function updateCruise(delta) {
    if (!state.cruise.enabled) return;
    state.cruise.elapsed += delta;
    if (state.cruise.elapsed < CRUISE_INTERVAL_SECONDS) return;
    state.cruise.elapsed = 0;
    cruiseAdvance();
}

function toggleCruise() {
    return setCruise(!state.cruise.enabled);
}

function stopCruise() {
    if (state.cruise.enabled) setCruise(false);
}

function isCruising() {
    return state.cruise.enabled;
}

// 手势启用时自动退出巡航，避免两套相机控制互相拉扯
window.addEventListener('ssg-gesture-state', function (event) {
    if (event && event.detail && event.detail.enabled) stopCruise();
});

function focusByName(name) {
    if (name === 'Sun') {
        if (state.controlMode === 'fly') toggleControlMode();
        state.focusRef = {sun: true};
        state.focusTarget = new THREE.Vector3(0, 0, 0);
        if (window.gestureState && window.gestureState.ready && window.gestureState.enabled) {
            frameFocusForGesture(state.focusRef);
        }
        showPlanetInfo(SUN_DATA);
        dispatchFocusState('Sun');
        return true;
    }
    for (var i = 0; i < state.planets.length; i++) {
        if (state.planets[i].data.name === name) {
            if (state.controlMode === 'fly') toggleControlMode();
            state.focusRef = state.planets[i];
            state.focusTarget = state.planets[i].planet.getWorldPosition(new THREE.Vector3());
            if (window.gestureState && window.gestureState.ready && window.gestureState.enabled) {
                frameFocusForGesture(state.focusRef);
            }
            showPlanetInfo(state.planets[i].data);
            dispatchFocusState(name);
            return true;
        }
    }
    return false;
}

// 按轨道顺序切换聚焦目标（+1 下一个，-1 上一个）；从太阳或未聚焦开始则从第一个行星起
function cyclePlanet(direction) {
    stopCruise();
    if (state.planets.length === 0) return false;
    var currentIndex = -1;
    for (var i = 0; i < state.planets.length; i++) {
        if (state.focusRef === state.planets[i]) {
            currentIndex = i;
            break;
        }
    }
    var targetIndex;
    if (currentIndex < 0) {
        targetIndex = 0;
    } else {
        var step = direction > 0 ? 1 : -1;
        targetIndex = (currentIndex + step + state.planets.length) % state.planets.length;
    }
    return focusByName(state.planets[targetIndex].data.name);
}
// 动态读取当前聚焦天体半径（卫星随母星比例档缩放实时读取世界缩放，避免切换比例后视距停在旧值）
function getFocusRadius(ref) {
    if (!ref) return 10;
    if (ref.sun) return SUN_RADIUS;
    if (ref.moon && ref.planet) {
        var liveScale = ref.planet.getWorldScale(state.tmp.moonScale).x;
        ref.displaySize = liveScale;
        return liveScale;
    }
    return ref.displaySize || (ref.data && ref.data.size) || 10;
}

// 手势模式下同步取景目标：让捏合/滑动切星在手未放下时立即平滑飞向目标
function frameFocusForGesture(ref) {
    if (!ref) return;
    var liveFocus = ref.sun
        ? state.tmp.focusLive.set(0, 0, 0)
        : ref.planet.getWorldPosition(state.tmp.focusLive);
    var focusRadius = getFocusRadius(ref);
    state.gesture.targetLook.copy(liveFocus);
    var offset = state.tmp.focusOffset.copy(state.gesture.targetPos).sub(liveFocus);
    var len = offset.length();
    if (len < 0.001) {
        offset.set(0, 0.35, 1).normalize();
    } else {
        offset.multiplyScalar(1 / len);
    }
    state.gesture.targetPos.copy(liveFocus).addScaledVector(offset, focusRadius * 5);
}

function updateMinControlDistance(focusRadius) {
    if (!state.controls) return;
    if (focusRadius > 0) {
        state.controls.minDistance = Math.max(0.5, focusRadius * 1.35);
    } else {
        // 未聚焦但注视点靠近太阳中心时，防止滚轮穿入太阳球体内部
        state.controls.minDistance = state.controls.target.lengthSq() < 100 ? SUN_RADIUS * 1.25 : 6;
    }
}

function updateFocus(delta) {
    if (state.controlMode !== 'orbit') {
        state.focusRefPrev = null;
        state.focusPrevValid = false;
        if (state.focusRing) state.focusRing.visible = false;
        return;
    }
    if (window.gestureState && window.gestureState.ready && window.gestureState.enabled) {
        // 手势聚焦期间：保持高亮环对齐目标，并让手势相机目标同步跟随公转位移
        if (state.focusRef) {
            var gFocus = state.focusRef.sun
                ? state.tmp.focusLive.set(0, 0, 0)
                : state.focusRef.planet.getWorldPosition(state.tmp.focusLive);
            if (state.focusRef !== state.focusRefPrev) {
                state.focusRefPrev = state.focusRef;
                state.focusPrevValid = false;
            }
            if (state.focusPrevValid) {
                state.tmp.focusMove.copy(gFocus).sub(state.tmp.focusPrevLive);
                state.gesture.targetPos.add(state.tmp.focusMove);
                state.gesture.targetLook.add(state.tmp.focusMove);
                state.camera.position.add(state.tmp.focusMove);
                state.controls.target.add(state.tmp.focusMove);
            }
            state.tmp.focusPrevLive.copy(gFocus);
            state.focusPrevValid = true;
            var gRadius = getFocusRadius(state.focusRef);
            updateMinControlDistance(gRadius);
            if (state.focusRing) {
                state.focusRing.visible = true;
                state.focusRing.position.copy(gFocus);
                state.focusRing.quaternion.copy(state.camera.quaternion);
                state.focusRing.scale.setScalar(gRadius);
                state.focusRing.material.opacity = state.reducedMotion
                    ? 0.42
                    : 0.34 + 0.18 * Math.sin(performance.now() * 0.004);
            }
        } else {
            state.focusRefPrev = null;
            state.focusPrevValid = false;
            updateMinControlDistance(0);
            if (state.focusRing) state.focusRing.visible = false;
        }
        return;
    }
    if (state.focusRef) {
        var liveFocus = state.focusRef.sun
            ? state.tmp.focusLive.set(0, 0, 0)
            : state.focusRef.planet.getWorldPosition(state.tmp.focusLive);
        if (state.focusRef !== state.focusRefPrev) {
            state.focusRefPrev = state.focusRef;
            state.focusPrevValid = false;
        }
        if (state.focusPrevValid) {
            state.tmp.focusMove.copy(liveFocus).sub(state.tmp.focusPrevLive);
            state.camera.position.add(state.tmp.focusMove);
            state.controls.target.add(state.tmp.focusMove);
        }
        state.tmp.focusPrevLive.copy(liveFocus);
        state.focusPrevValid = true;
        state.controls.target.lerp(liveFocus, state.reducedMotion ? 1 : dampFactor(20, delta));
        if (!state.focusTarget) state.focusTarget = new THREE.Vector3();
        state.focusTarget.copy(liveFocus);
        var focusRadius = getFocusRadius(state.focusRef);
        updateMinControlDistance(focusRadius);
        if (state.focusRing) {
            state.focusRing.visible = true;
            state.focusRing.position.copy(liveFocus);
            state.focusRing.quaternion.copy(state.camera.quaternion);
            state.focusRing.scale.setScalar(focusRadius);
            state.focusRing.material.opacity = state.reducedMotion
                ? 0.42
                : 0.34 + 0.18 * Math.sin(performance.now() * 0.004);
        }
        var focusLen = state.tmp.focusOffset.copy(state.camera.position).sub(liveFocus).length();
        if (focusLen > 0.001) {
            var desiredLen = focusRadius * 5;
            var newLen = focusLen + (desiredLen - focusLen) * (state.reducedMotion ? 1 : dampFactor(6, delta));
            state.camera.position.copy(liveFocus).add(state.tmp.focusOffset.multiplyScalar(newLen / focusLen));
        }
    } else {
        state.focusRefPrev = null;
        state.focusPrevValid = false;
        updateMinControlDistance(0);
        if (state.focusRing) state.focusRing.visible = false;
        if (state.focusTarget)
            state.controls.target.lerp(state.focusTarget, state.reducedMotion ? 1 : dampFactor(6, delta));
    }
}
function registerPointerHandlers(dom) {
    dom.addEventListener('pointerdown', onPointerDownCanvas);
    dom.addEventListener('click', onClickCanvas);
    dom.addEventListener('dblclick', onDblClickCanvas);
}
function getFocusedName() {
    if (!state.focusRef) return null;
    if (state.focusRef.sun) return 'Sun';
    if (state.focusRef.moon && state.focusRef.planet && state.focusRef.planet.userData && state.focusRef.planet.userData.moon) {
        return state.focusRef.planet.userData.moon.parent || null;
    }
    if (state.focusRef.data && state.focusRef.data.name) return state.focusRef.data.name;
    return null;
}

export {
    findNearestInFront,
    showNearestPlanetInfo,
    onClickCanvas,
    onDblClickCanvas,
    resetView,
    focusByName,
    getFocusedName,
    cyclePlanet,
    getFocusRadius,
    frameFocusForGesture,
    updateFocus,
    registerPointerHandlers,
    setCruise,
    toggleCruise,
    stopCruise,
    isCruising,
    dispatchFocusState,
    updateCruise,
};

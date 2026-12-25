import * as THREE from 'three';
import {state} from './state.js';
import {SUN_DATA, SUN_RADIUS, clampNum} from './data.js';
import {dampFactor} from './utils.js';
import {showPlanetInfo, showMoonInfo, hidePlanetInfo} from './panels.js';
import {computeFocusRingScale} from './focus-ring.js';
import {stopTour, isCompareMode, setCompareMode} from './tours.js';

var planetInfoEl = document.getElementById('planet-info');
var planetInfoCloseEl = document.getElementById('planet-info-close');
var _gestureDirVec = new THREE.Vector3();
var _gestureToVec = new THREE.Vector3();
var _gestureNdcVec = new THREE.Vector3();
var _pickScreenVec = new THREE.Vector3();
var _worldUp = new THREE.Vector3(0, 1, 0);
var _surfaceQuatTmp = new THREE.Quaternion();
var gestureInfoLastUpdate = 0;
var pointerDownPos = null;
var lastTouchTapAt = 0;
var lastTouchTapX = 0;
var lastTouchTapY = 0;
var CLICK_DRAG_THRESHOLD_SQ = 36; // 6px：拖拽旋转释放时不误触发 click 聚焦

// ========== 自动巡航 ==========
var CRUISE_TARGETS = ['Sun', 'Mercury', 'Venus', 'Earth', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto'];
var CRUISE_INTERVAL_SECONDS = 10;
var CRUISE_ROTATE_SPEED = 0.45;

// 判断手势当前是否处于实际施力或离散取景过渡态（张掌 open 悬停时允许鼠标点选/滚轮协同）
function isGestureDrivingCamera() {
    var gs = typeof window !== 'undefined' ? window.gestureState : null;
    if (!gs || !gs.ready || !gs.enabled) return false;
    if (gs.hands === 2) return true;
    if (gs.hands === 1) {
        var t = gs.gestureType;
        if (t === 'fist' || t === 'point' || t === 'retreat') return true;
    }
    var now = typeof performance !== 'undefined' ? performance.now() : 0;
    if (state.gesture && now - (state.gesture.discreteTransitionAt || 0) < 900) return true;
    return false;
}

function getEffectiveSunRadius() {
    return SUN_RADIUS * (state.sunVisualScale || 1);
}

// 取相机前方（且在画面内）距离最近的一颗天体（含八大行星、冥王星/哈雷彗星与太阳）
function findNearestInFront() {
    if (!state.camera) return null;
    state.camera.getWorldDirection(_gestureDirVec);
    var best = null;
    var bestDist = Infinity;

    function checkBodyList(arr) {
        if (!Array.isArray(arr)) return;
        for (var i = 0; i < arr.length; i++) {
            var item = arr[i];
            if (!item || !item.planet) continue;
            item.planet.getWorldPosition(_gestureNdcVec);
            _gestureToVec.copy(_gestureNdcVec).sub(state.camera.position);
            if (_gestureDirVec.dot(_gestureToVec) <= 0) continue;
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
                best = {item: item, dist: Math.sqrt(d), radius: item.displaySize || (item.data && item.data.size) || 10};
            }
        }
    }

    checkBodyList(state.planets);
    checkBodyList(state.extraBodies);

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
                    best = {sun: true, dist: Math.sqrt(ds), radius: getEffectiveSunRadius()};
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

function dispatchSurfaceState() {
    window.dispatchEvent(
        new CustomEvent('ssg-surface-state', {
            detail: {enabled: Boolean(state.surfaceView && state.surfaceView.enabled)},
        }),
    );
}

// ========== 第一人称「🔭 地表仰望 / 伴飞」视角 ==========
function setSurfaceView(enabled) {
    var want = Boolean(enabled);
    if (want && (!state.focusRef || state.focusRef.sun)) {
        state.surfaceView.enabled = false;
        dispatchSurfaceState();
        return false;
    }
    if (state.surfaceView.enabled === want) return want;
    state.surfaceView.enabled = want;
    if (want) {
        stopCruise();
        stopTour();
        if (isCompareMode()) setCompareMode(false);
        state.surfaceView.lat = 0.26;
        state.surfaceView.lon = 0.35;
    } else if (state.camera) {
        state.camera.up.set(0, 1, 0);
        if (state.focusRef) {
            state.focusDistance = getFocusRadius(state.focusRef) * 5;
            if (window.gestureState && window.gestureState.ready && window.gestureState.enabled) {
                frameFocusForGesture(state.focusRef);
            }
        }
    }
    dispatchSurfaceState();
    return state.surfaceView.enabled;
}

function toggleSurfaceView() {
    return setSurfaceView(!state.surfaceView.enabled);
}

function isSurfaceView() {
    return Boolean(state.surfaceView && state.surfaceView.enabled);
}

function clearFocusSelection(keepInfoPanel) {
    var hadFocus = Boolean(state.focusRef);
    if (state.surfaceView && state.surfaceView.enabled) {
        state.surfaceView.enabled = false;
        if (state.camera) state.camera.up.set(0, 1, 0);
        dispatchSurfaceState();
    }
    state.focusRef = null;
    state.focusTarget = null;
    state.focusDistance = null;
    state.focusScaleRadiusPrev = 0;
    if (!keepInfoPanel) hidePlanetInfo();
    if (hadFocus) dispatchFocusState(null);
}

// 关闭信息面板：同时解除聚焦跟随（保留当前机位，用户可自由环视）
function dismissFocusAndInfo() {
    clearFocusSelection(false);
}

if (planetInfoCloseEl) {
    planetInfoCloseEl.addEventListener('click', dismissFocusAndInfo);
}

function getPickableMeshes() {
    var list = [];
    for (var i = 0; i < state.planets.length; i++) {
        var item = state.planets[i];
        if (item.planet) list.push(item.planet);
        if (item.label && item.label.visible) list.push(item.label);
        for (var m = 0; m < item.moons.length; m++) {
            if (item.moons[m].mesh) list.push(item.moons[m].mesh);
        }
    }
    if (Array.isArray(state.extraBodies)) {
        for (var e = 0; e < state.extraBodies.length; e++) {
            var extra = state.extraBodies[e];
            if (extra.planet) list.push(extra.planet);
            if (extra.label && extra.label.visible) list.push(extra.label);
        }
    }
    if (state.sun) list.push(state.sun);
    return list;
}

// 屏幕空间磁性容差辅助拾取（Screen-Space Hit-Slop）：解决触屏与真实比例下微小行星/卫星点不中的痛点
function findScreenSpaceFallbackHit(clientX, clientY, maxRadiusPx) {
    if (!state.camera) return null;
    var w = window.innerWidth || 1;
    var h = window.innerHeight || 1;
    var bestObj = null;
    var bestDistSq = maxRadiusPx * maxRadiusPx;

    function testObj(obj) {
        if (!obj || !obj.visible) return;
        obj.getWorldPosition(_pickScreenVec);
        _pickScreenVec.project(state.camera);
        if (_pickScreenVec.z < -1 || _pickScreenVec.z > 1) return;
        var sx = (_pickScreenVec.x * 0.5 + 0.5) * w;
        var sy = (-_pickScreenVec.y * 0.5 + 0.5) * h;
        var dx = clientX - sx;
        var dy = clientY - sy;
        var dSq = dx * dx + dy * dy;
        if (dSq <= bestDistSq) {
            bestDistSq = dSq;
            bestObj = obj;
        }
    }

    // 优先测卫星（目标最小）、再测扩展天体、八大行星与太阳
    for (var i = 0; i < state.planets.length; i++) {
        var p = state.planets[i];
        for (var m = 0; m < p.moons.length; m++) testObj(p.moons[m].mesh);
    }
    if (Array.isArray(state.extraBodies)) {
        for (var e = 0; e < state.extraBodies.length; e++) testObj(state.extraBodies[e].planet);
    }
    for (var j = 0; j < state.planets.length; j++) {
        testObj(state.planets[j].planet);
    }
    if (state.sun) testObj(state.sun);
    return bestObj;
}

function applyPickedObject(hit) {
    if (!hit) return false;

    // 1) 点击了 3D 标签 Sprite
    if (hit.userData && hit.userData.isLabel) {
        var labelBodyName = hit.userData.bodyName || (hit.userData.bodyItem && hit.userData.bodyItem.data && hit.userData.bodyItem.data.name);
        if (labelBodyName) return focusByName(labelBodyName);
    }

    // 2) 点击了卫星
    if (hit.userData && hit.userData.moon) {
        return focusByName(hit.userData.moon.nameEN);
    }

    // 3) 点击了太阳
    if (hit === state.sun) {
        return focusByName('Sun');
    }

    // 4) 点击了八大行星或冥王星/哈雷彗星
    for (var i = 0; i < state.planets.length; i++) {
        if (state.planets[i].planet === hit) {
            return focusByName(state.planets[i].data.name);
        }
    }
    if (Array.isArray(state.extraBodies)) {
        for (var e = 0; e < state.extraBodies.length; e++) {
            if (state.extraBodies[e].planet === hit) {
                return focusByName(state.extraBodies[e].data.name);
            }
        }
    }
    return false;
}

// ========== 点击 / 触屏聚焦与双击复位 ==========
function onPointerDownCanvas(e) {
    pointerDownPos = {x: e.clientX, y: e.clientY};
    state.isRightPanDragging = Boolean(e.button === 2 || ((e.ctrlKey || e.metaKey || e.shiftKey) && e.button === 0));
}

function onPointerUpCanvas(e) {
    state.isRightPanDragging = false;
    if (!e || e.pointerType !== 'touch') return;
    if (pointerDownPos) {
        var moveDx = e.clientX - pointerDownPos.x;
        var moveDy = e.clientY - pointerDownPos.y;
        if (moveDx * moveDx + moveDy * moveDy > 144) return;
    }
    var now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    var dt = now - lastTouchTapAt;
    var tapDx = e.clientX - lastTouchTapX;
    var tapDy = e.clientY - lastTouchTapY;
    if (dt > 40 && dt < 300 && tapDx * tapDx + tapDy * tapDy < 576) {
        lastTouchTapAt = 0;
        resetView();
        return;
    }
    lastTouchTapAt = now;
    lastTouchTapX = e.clientX;
    lastTouchTapY = e.clientY;
}

function onClickCanvas(e) {
    if (pointerDownPos) {
        var dx = e.clientX - pointerDownPos.x;
        var dy = e.clientY - pointerDownPos.y;
        pointerDownPos = null;
        if (dx * dx + dy * dy > CLICK_DRAG_THRESHOLD_SQ) return;
    }
    stopCruise();
    stopTour();
    if (state.controlMode !== 'orbit') return;
    // 仅在手势正处于实际施力接管态时忽略画布点击；单手张掌悬停允许鼠标点选协同
    if (isGestureDrivingCamera()) return;

    state.mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
    state.mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;
    state.raycaster.setFromCamera(state.mouse, state.camera);

    var pickables = getPickableMeshes();
    var intersects = state.raycaster.intersectObjects(pickables, false);
    var hitObj = null;

    if (intersects.length > 0) {
        // 若同时穿过标签与卫星/行星，优先精确卫星网格
        for (var k = 0; k < intersects.length; k++) {
            if (intersects[k].object && intersects[k].object.userData && intersects[k].object.userData.moon) {
                hitObj = intersects[k].object;
                break;
            }
        }
        if (!hitObj) hitObj = intersects[0].object;
    }

    var isCoarse = false;
    try {
        isCoarse = Boolean(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    } catch (err) {
        isCoarse = false;
    }

    if (!hitObj) {
        hitObj = findScreenSpaceFallbackHit(e.clientX, e.clientY, isCoarse ? 24 : 10);
    }

    if (hitObj && applyPickedObject(hitObj)) {
        if (state.gesture && window.gestureState && window.gestureState.enabled) {
            frameFocusForGesture(state.focusRef);
        }
        return;
    }

    // 仅当点击位置离所有天体均超过 32px 安全空白半径时才解绑当前聚焦，防止触屏点偏误关卡片
    var nearAny = findScreenSpaceFallbackHit(e.clientX, e.clientY, 32);
    if (!nearAny) {
        clearFocusSelection(false);
    }
}

// ========== 双击回到太阳并恢复标准全景机位 ==========
function onDblClickCanvas() {
    resetView();
}

function resetView() {
    stopCruise();
    stopTour();
    if (isCompareMode()) setCompareMode(false);
    if (state.controlMode === 'fly' && window.SSG && window.SSG.camera && typeof window.SSG.camera.exitFlyMode === 'function') {
        window.SSG.camera.exitFlyMode();
    }
    clearFocusSelection(false);

    var targetOrigin = new THREE.Vector3(0, 0, 0);
    state.focusTarget = targetOrigin;
    if (state.camera) state.camera.up.set(0, 1, 0);

    // 同步恢复全景标准观察距离（示意档 ~187，拓宽后真实档 ~420），避免困在太阳内部或海王星深空
    if (state.camera && state.controls) {
        var idealDist = state.scale && state.scale.mode === 'real' ? 420 : 187;
        var dir = state.tmp.focusOffset.copy(state.camera.position).sub(state.controls.target);
        var curLen = dir.length();
        if (curLen < getEffectiveSunRadius() * 1.35 || !isFinite(curLen) || curLen < 1) {
            dir.set(100, 50, 150).normalize();
        } else {
            dir.multiplyScalar(1 / curLen);
            // 若极角过于贴近水平或极点，温和拉回经典俯瞰仰角
            if (Math.abs(dir.y) < 0.12) {
                dir.y = 0.27;
                dir.normalize();
            }
        }
        var desiredPos = state.tmp.focusLive.copy(dir).multiplyScalar(idealDist);
        state.camera.position.copy(desiredPos);
        state.controls.target.set(0, 0, 0);
        state.controls.update();

        state.gesture.targetLook.set(0, 0, 0);
        state.gesture.targetPos.copy(desiredPos);
        state.gesture.camInited = true;
    }
}

// ========== 自动巡航 / 电影模式 ==========
function setCruise(enabled) {
    var next = !!enabled;
    if (state.cruise.enabled === next) return state.cruise.enabled;
    if (next) {
        stopTour();
        if (isCompareMode()) setCompareMode(false);
    }
    state.cruise.enabled = next;
    state.cruise.elapsed = 0;
    state.cruise.index = -1;
    if (state.controls) {
        state.controls.autoRotate = next && !state.reducedMotion;
        state.controls.autoRotateSpeed = CRUISE_ROTATE_SPEED;
    }
    if (next) {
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

window.addEventListener('ssg-gesture-state', function (event) {
    if (event && event.detail && event.detail.enabled) {
        stopCruise();
        stopTour();
    }
});

function prepareForFocusSwitch(nextRef) {
    stopTour();
    if (isCompareMode()) setCompareMode(false);
    if (state.controlMode === 'fly' && window.SSG && window.SSG.camera && typeof window.SSG.camera.exitFlyMode === 'function') {
        window.SSG.camera.exitFlyMode();
    }
    if (state.surfaceView && state.surfaceView.enabled && state.focusRef !== nextRef) {
        state.surfaceView.enabled = false;
        if (state.camera) state.camera.up.set(0, 1, 0);
        dispatchSurfaceState();
    }
}

// 按名称不区分大小写聚焦：支持 Sun、八大行星、冥王星 Pluto、哈雷彗星 Halley 及全部 9 颗演示卫星
function focusByName(name) {
    if (!name || typeof name !== 'string') return false;
    var query = name.trim().toLowerCase();
    if (!query) return false;

    if (query === 'sun') {
        var sunRef = {sun: true};
        prepareForFocusSwitch(sunRef);
        state.focusRef = sunRef;
        state.focusTarget = new THREE.Vector3(0, 0, 0);
        state.focusScaleRadiusPrev = getFocusRadius(sunRef);
        state.focusDistance = state.focusScaleRadiusPrev * 5;
        if (window.gestureState && window.gestureState.ready && window.gestureState.enabled) {
            frameFocusForGesture(state.focusRef);
        }
        showPlanetInfo(SUN_DATA);
        dispatchFocusState('Sun');
        return true;
    }

    var bodyPools = [state.planets, state.extraBodies];
    for (var p = 0; p < bodyPools.length; p++) {
        var pool = bodyPools[p];
        if (!Array.isArray(pool)) continue;
        for (var i = 0; i < pool.length; i++) {
            var item = pool[i];
            if (item && item.data && item.data.name.toLowerCase() === query) {
                prepareForFocusSwitch(item);
                state.focusRef = item;
                state.focusTarget = item.planet.getWorldPosition(new THREE.Vector3());
                state.focusScaleRadiusPrev = getFocusRadius(item);
                state.focusDistance = state.focusScaleRadiusPrev * 5;
                if (window.gestureState && window.gestureState.ready && window.gestureState.enabled) {
                    frameFocusForGesture(state.focusRef);
                }
                showPlanetInfo(item.data);
                dispatchFocusState(item.data.name);
                return true;
            }
        }
    }

    // 匹配 9 颗演示卫星（支持英文名如 Europa / Titan 或中文名如 木卫二 / 月球）
    for (var pi = 0; pi < state.planets.length; pi++) {
        var moons = state.planets[pi].moons || [];
        for (var mi = 0; mi < moons.length; mi++) {
            var mesh = moons[mi].mesh;
            var meta = mesh && mesh.userData && mesh.userData.moon;
            if (!meta) continue;
            if (
                (meta.nameEN && meta.nameEN.toLowerCase() === query) ||
                (meta.name && meta.name.toLowerCase() === query)
            ) {
                var moonScale = mesh.getWorldScale(state.tmp.moonScale).x;
                var moonRef = {
                    moon: true,
                    planet: mesh,
                    moonMeta: meta,
                    parentItem: state.planets[pi],
                    displaySize: moonScale,
                };
                prepareForFocusSwitch(moonRef);
                state.focusRef = moonRef;
                state.focusTarget = mesh.getWorldPosition(new THREE.Vector3());
                state.focusScaleRadiusPrev = getFocusRadius(moonRef);
                state.focusDistance = Math.max(1.8, state.focusScaleRadiusPrev * 5.5);
                if (window.gestureState && window.gestureState.ready && window.gestureState.enabled) {
                    frameFocusForGesture(state.focusRef);
                }
                showMoonInfo(meta);
                dispatchFocusState(meta.nameEN);
                return true;
            }
        }
    }
    return false;
}

// 按轨道顺序双向切换聚焦目标（+1 下一个，-1 上一个；含八大行星与冥王星/哈雷彗星；从卫星切星时按母星索引平稳步进）
function cyclePlanet(direction) {
    stopCruise();
    stopTour();
    var sequence = [];
    for (var i = 0; i < state.planets.length; i++) sequence.push(state.planets[i]);
    if (Array.isArray(state.extraBodies)) {
        for (var e = 0; e < state.extraBodies.length; e++) sequence.push(state.extraBodies[e]);
    }
    if (sequence.length === 0) return false;

    var step = direction < 0 ? -1 : 1;
    var currentIndex = -1;
    if (state.focusRef) {
        if (state.focusRef.moon) {
            var parentName =
                (state.focusRef.moonMeta && state.focusRef.moonMeta.parent) ||
                (state.focusRef.planet &&
                    state.focusRef.planet.userData &&
                    state.focusRef.planet.userData.moon &&
                    state.focusRef.planet.userData.moon.parent);
            for (var k = 0; k < sequence.length; k++) {
                if (sequence[k].data && sequence[k].data.name === parentName) {
                    currentIndex = k;
                    break;
                }
            }
        } else {
            for (var m = 0; m < sequence.length; m++) {
                if (state.focusRef === sequence[m]) {
                    currentIndex = m;
                    break;
                }
            }
        }
    }

    var targetIndex;
    if (currentIndex < 0) {
        targetIndex = step > 0 ? 0 : sequence.length - 1;
    } else {
        targetIndex = (currentIndex + step + sequence.length) % sequence.length;
    }
    return focusByName(sequence[targetIndex].data.name);
}

// 动态读取当前聚焦天体世界半径
function getFocusRadius(ref) {
    if (!ref) return 10;
    if (ref.sun) return getEffectiveSunRadius();
    if (ref.moon && ref.planet) {
        var liveScale = ref.planet.getWorldScale(state.tmp.moonScale).x;
        ref.displaySize = liveScale;
        return liveScale;
    }
    return ref.displaySize || (ref.data && ref.data.size) || 10;
}

function getLiveFocusPosition(ref, out) {
    if (!ref || ref.sun) return out.set(0, 0, 0);
    return ref.planet.getWorldPosition(out);
}

// 手势模式下同步取景目标：让切星在手未放下时立即平滑飞向目标
function frameFocusForGesture(ref) {
    if (!ref) return;
    var liveFocus = getLiveFocusPosition(ref, state.tmp.focusLive);
    var focusRadius = getFocusRadius(ref);
    var desiredDist =
        typeof state.focusDistance === 'number' && isFinite(state.focusDistance) && state.focusDistance > 0
            ? state.focusDistance
            : focusRadius * 5;
    state.focusDistance = desiredDist;
    state.focusScaleRadiusPrev = focusRadius;
    state.gesture.targetLook.copy(liveFocus);
    var offset = state.tmp.focusOffset.copy(state.gesture.targetPos).sub(liveFocus);
    var len = offset.length();
    if (len < 0.001) {
        offset.set(0, 0.35, 1).normalize();
    } else {
        offset.multiplyScalar(1 / len);
    }
    state.gesture.targetPos.copy(liveFocus).addScaledVector(offset, desiredDist);
}

function updateMinControlDistance(focusRadius) {
    if (!state.controls) return;
    if (focusRadius > 0) {
        state.controls.minDistance = Math.max(0.25, focusRadius * 1.35);
    } else {
        var sunR = getEffectiveSunRadius();
        state.controls.minDistance = state.controls.target.lengthSq() < sunR * sunR * 2.5 ? sunR * 1.25 : 4;
    }
}

function renderFocusRingAt(liveFocus, focusRadius) {
    if (!state.focusRing || !state.camera) return;
    if (state.surfaceView && state.surfaceView.enabled) {
        state.focusRing.visible = false;
        return;
    }
    var camDist = state.camera.position.distanceTo(liveFocus);
    var ringScale = computeFocusRingScale(state.focusRef, focusRadius, camDist);
    state.focusRing.visible = true;
    state.focusRing.position.copy(liveFocus);
    state.focusRing.quaternion.copy(state.camera.quaternion);
    state.focusRing.scale.setScalar(ringScale);
    state.focusRing.material.opacity = state.reducedMotion
        ? 0.42
        : 0.34 + 0.18 * Math.sin(performance.now() * 0.004);
}

function updateSurfaceViewCamera(liveFocus, focusRadius, delta) {
    if (!state.camera || !state.controls || !state.focusRef || !state.focusRef.planet) return;
    var mesh = state.focusRef.planet;
    var lat = clampNum(state.surfaceView.lat, -1.25, 1.25);
    var lon = state.surfaceView.lon;
    var cosLat = Math.cos(lat);
    var localNormal = state.tmp.surfaceNormal.set(
        cosLat * Math.cos(lon),
        Math.sin(lat),
        cosLat * Math.sin(lon),
    );
    // 跟随天体自转与轴倾角的局部法线转到世界空间
    localNormal.applyQuaternion(mesh.getWorldQuaternion(_surfaceQuatTmp)).normalize();

    var altitudeR = Math.max(0.15, focusRadius * 1.18);
    var desiredCam = state.tmp.focusOffset.copy(liveFocus).addScaledVector(localNormal, altitudeR);

    // 视线朝地平线切线方向仰望：卫星优先仰望母星，行星仰望太阳与光环
    var skyRefPos = state.tmp.surfaceLook.set(0, 0, 0);
    if (state.focusRef.moon && state.focusRef.parentItem && state.focusRef.parentItem.planet) {
        state.focusRef.parentItem.planet.getWorldPosition(skyRefPos);
    }
    var toSky = state.tmp.surfaceTangent.copy(skyRefPos).sub(desiredCam);
    var radialProj = toSky.dot(localNormal);
    // 投影到切平面并稍微抬高 18° 仰角，使地平线弧面、星环与远方太阳/母星同时入画
    toSky.addScaledVector(localNormal, -radialProj);
    if (toSky.lengthSq() < 1e-5) {
        toSky.crossVectors(_worldUp, localNormal);
    }
    toSky.normalize().addScaledVector(localNormal, 0.34).normalize();

    var lookTarget = state.tmp.surfaceLook.copy(desiredCam).addScaledVector(toSky, Math.max(10, focusRadius * 6));
    var f = state.reducedMotion ? 1 : dampFactor(10, delta);
    state.camera.position.lerp(desiredCam, f);
    state.camera.up.lerp(localNormal, f).normalize();
    state.controls.target.lerp(lookTarget, f);
    state.camera.lookAt(state.controls.target);

    state.gesture.targetPos.copy(state.camera.position);
    state.gesture.targetLook.copy(state.controls.target);
    if (state.focusRing) state.focusRing.visible = false;
}

function updateFocus(delta) {
    if (state.controlMode !== 'orbit' || state.compareActive) {
        state.focusRefPrev = null;
        state.focusPrevValid = false;
        if (state.focusRing) state.focusRing.visible = false;
        return;
    }

    if (state.focusRef && state.surfaceView && state.surfaceView.enabled && !state.focusRef.sun) {
        var sFocus = getLiveFocusPosition(state.focusRef, state.tmp.focusLive);
        var sRadius = getFocusRadius(state.focusRef);
        updateSurfaceViewCamera(sFocus, sRadius, delta);
        return;
    }

    var gestureActive = isGestureDrivingCamera();

    if (state.focusRef) {
        var liveFocus = getLiveFocusPosition(state.focusRef, state.tmp.focusLive);
        var focusRadius = getFocusRadius(state.focusRef);

        if (state.focusRef !== state.focusRefPrev) {
            state.focusRefPrev = state.focusRef;
            state.focusPrevValid = false;
            state.focusScaleRadiusPrev = focusRadius;
        }

        // 1) 公转位移刚性跟随：无论鼠标或手势正在绕星旋转还是缩放，聚焦天体始终稳居视野中心不跑丢
        if (state.focusPrevValid) {
            state.tmp.focusMove.copy(liveFocus).sub(state.tmp.focusPrevLive);
            state.camera.position.add(state.tmp.focusMove);
            state.controls.target.add(state.tmp.focusMove);
            state.gesture.targetPos.add(state.tmp.focusMove);
            state.gesture.targetLook.add(state.tmp.focusMove);
        }
        state.tmp.focusPrevLive.copy(liveFocus);
        state.focusPrevValid = true;

        // 2) 比例切换（示意 <-> 真实）期间按新旧天体半径比同步缩放观察距离，彻底防止真实档木星膨胀吞没相机
        if (state.focusScaleRadiusPrev > 0 && Math.abs(focusRadius - state.focusScaleRadiusPrev) > 1e-4) {
            var rRatio = focusRadius / state.focusScaleRadiusPrev;
            state.focusScaleRadiusPrev = focusRadius;
            if (typeof state.focusDistance === 'number' && isFinite(state.focusDistance)) {
                state.focusDistance = Math.max(focusRadius * 1.35, state.focusDistance * rRatio);
            }
            if (gestureActive) {
                state.tmp.focusOffset.copy(state.gesture.targetPos).sub(state.gesture.targetLook).multiplyScalar(rRatio);
                state.gesture.targetPos.copy(state.gesture.targetLook).add(state.tmp.focusOffset);
            }
        }

        updateMinControlDistance(focusRadius);
        renderFocusRingAt(liveFocus, focusRadius);

        if (gestureActive) {
            return;
        }

        state.controls.target.lerp(liveFocus, state.reducedMotion ? 1 : dampFactor(20, delta));
        if (!state.focusTarget) state.focusTarget = new THREE.Vector3();
        state.focusTarget.copy(liveFocus);

        var focusLen = state.tmp.focusOffset.copy(state.camera.position).sub(liveFocus).length();
        if (focusLen > 0.001) {
            var minD = Math.max(0.35, focusRadius * 1.35);
            var maxD = Math.max(900, focusRadius * 45);
            var desiredLen =
                typeof state.focusDistance === 'number' && isFinite(state.focusDistance) && state.focusDistance > 0
                    ? clampNum(state.focusDistance, minD, maxD)
                    : focusRadius * 5;
            state.focusDistance = desiredLen;
            var newLen = focusLen + (desiredLen - focusLen) * (state.reducedMotion ? 1 : dampFactor(6, delta));
            state.camera.position.copy(liveFocus).add(state.tmp.focusOffset.multiplyScalar(newLen / focusLen));
        }
    } else {
        state.focusRefPrev = null;
        state.focusPrevValid = false;
        state.focusScaleRadiusPrev = 0;
        updateMinControlDistance(0);
        if (state.focusRing) state.focusRing.visible = false;
        if (!gestureActive && state.focusTarget) {
            state.controls.target.lerp(state.focusTarget, state.reducedMotion ? 1 : dampFactor(6, delta));
            if (state.controls.target.distanceToSquared(state.focusTarget) < 0.01) {
                state.controls.target.copy(state.focusTarget);
                state.focusTarget = null;
            }
        }
    }
}

function registerPointerHandlers(dom) {
    dom.addEventListener('pointerdown', onPointerDownCanvas);
    dom.addEventListener('pointerup', onPointerUpCanvas);
    dom.addEventListener('click', onClickCanvas);
    dom.addEventListener('dblclick', onDblClickCanvas);
}

// 精确返回当前聚焦天体英文标识（卫星返回精确卫星英文名如 Europa / Titan，供深链分享与 UI 同步）
function getFocusedName() {
    if (!state.focusRef) return null;
    if (state.focusRef.sun) return 'Sun';
    if (state.focusRef.moon) {
        if (state.focusRef.moonMeta && state.focusRef.moonMeta.nameEN) return state.focusRef.moonMeta.nameEN;
        var meta =
            state.focusRef.planet && state.focusRef.planet.userData && state.focusRef.planet.userData.moon;
        return (meta && meta.nameEN) || (meta && meta.parent) || null;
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
    setSurfaceView,
    toggleSurfaceView,
    isSurfaceView,
    clearFocusSelection,
    isGestureDrivingCamera,
    dispatchFocusState,
    updateCruise,
};

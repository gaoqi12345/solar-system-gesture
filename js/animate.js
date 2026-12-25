import * as THREE from 'three';
import {state} from './state.js';
import {SUN_RADIUS, clampNum} from './data.js';
import {computeSunOcclusion, dampFactor} from './utils.js';
import {simDelta, dispatchTimeState, updateScaleMix} from './time.js';
import {
    updateFocus,
    updateCruise,
    isGestureDrivingCamera,
    clearFocusSelection,
    getFocusRadius,
} from './focus.js';
import {updateLabelsLayout} from './labels.js';
import {updateTour, updateCompareMode} from './tours.js';
import {updateCosmicAudio} from './audio.js';
import {isGyroEnabled, consumeGyroDelta} from './gyro-control.js';
import {applyGestureControl, gestureReset} from './gesture-control.js';
import {computeOrbitStep} from '../gesture-core.js';

// ========== 动画主循环（零热路径临时数组/对象分配 + 上下文丢失保护 + 双 GPU 帧率联动）==========
var prevTime = performance.now();
var animFrameId = null;
var animStarted = false;
var fpsFrameCount = 0;
var fpsTimer = 0;
var fpsEl = document.getElementById('fps');

var SUN_GLOW_BASE_OPACITIES = [0.55, 0.35, 0.2];
var GHOST_OFFSETS = [0.6, 0.4, 0.25];
var _planetWorldPositions = [];
var _sunWorldPos = new THREE.Vector3();

function getCachedPlanetWorldPos(index, planetMesh) {
    var slot = _planetWorldPositions[index];
    if (!slot) {
        slot = new THREE.Vector3();
        _planetWorldPositions[index] = slot;
    }
    return planetMesh.getWorldPosition(slot);
}

function scheduleNextFrame() {
    if (animFrameId !== null || state.contextLost || (typeof document !== 'undefined' && document.hidden)) return;
    animFrameId = requestAnimationFrame(renderFrame);
}

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', function () {
        if (document.hidden) {
            if (animFrameId !== null) {
                cancelAnimationFrame(animFrameId);
                animFrameId = null;
            }
        } else if (animStarted && !state.contextLost) {
            prevTime = performance.now();
            fpsFrameCount = 0;
            fpsTimer = 0;
            scheduleNextFrame();
        }
    });
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('ssg-context-lost', function () {
        if (animFrameId !== null) {
            cancelAnimationFrame(animFrameId);
            animFrameId = null;
        }
    });
    window.addEventListener('ssg-context-restored', function () {
        if (animStarted && !state.contextLost && !(typeof document !== 'undefined' && document.hidden)) {
            prevTime = performance.now();
            fpsFrameCount = 0;
            fpsTimer = 0;
            scheduleNextFrame();
        }
    });
}

function startAnimation() {
    if (animStarted) return;
    animStarted = true;
    prevTime = performance.now();
    state.quality.warmupUntil = prevTime + 2000;
    scheduleNextFrame();
}

function applyGyroToCamera() {
    if (!isGyroEnabled() || !state.camera || !state.controls) return;
    var delta = consumeGyroDelta();
    if (delta.dTheta === 0 && delta.dPhi === 0) return;

    if (state.surfaceView && state.surfaceView.enabled) {
        state.surfaceView.lon += delta.dTheta;
        state.surfaceView.lat = clampNum(state.surfaceView.lat - delta.dPhi, -1.25, 1.25);
        return;
    }

    var offset = state.tmp.offset.copy(state.camera.position).sub(state.controls.target);
    var next = computeOrbitStep(offset, -delta.dTheta, delta.dPhi, {rotSens: 1, invert: false});
    if (!next) return;
    state.camera.position.set(
        state.controls.target.x + next.x,
        state.controls.target.y + next.y,
        state.controls.target.z + next.z,
    );
}

function reanchorGestureTargetFromView() {
    var toTarget = state.tmp.offset.copy(state.controls.target).sub(state.camera.position);
    var prevDist = toTarget.length();
    state.camera.getWorldDirection(state.tmp.moveDir);
    // 若来自 fly 模式或旧 controls.target 已经偏离当前视线正前方，按视线平滑重锚注视点防止 180° 甩头
    var aligned = prevDist > 1 && toTarget.dot(state.tmp.moveDir) / prevDist > 0.85;
    if (!aligned || state.controlMode === 'fly') {
        var anchorDist = clampNum(isFinite(prevDist) && prevDist > 10 ? prevDist : 140, 30, 420);
        state.controls.target.copy(state.camera.position).addScaledVector(state.tmp.moveDir, anchorDist);
    }
    state.gesture.targetPos.copy(state.camera.position);
    state.gesture.targetLook.copy(state.controls.target);
    state.gesture.camInited = true;
}

function renderFrame() {
    animFrameId = null;
    if (state.contextLost) return;
    scheduleNextFrame();

    var now = performance.now();
    var rawDelta = Math.max(0, (now - prevTime) / 1000);
    var delta = Math.min(rawDelta, 0.1);
    prevTime = now;

    var stepSim = simDelta(delta);
    state.time.clockMs += stepSim * 1000;
    if (!state.time.paused && now - state.time.dispatchAt >= 500) {
        dispatchTimeState(now);
    }

    // FPS 统计、手势推理双 GPU 联动降频与双向滞回画质自适应（带 2s 启动/恢复豁免与 15s >=58 FPS 回升）
    fpsFrameCount++;
    fpsTimer += Math.min(rawDelta, 2.0);
    if (fpsTimer >= 0.5) {
        var fps = Math.round(fpsFrameCount / fpsTimer);
        if (fpsEl) fpsEl.textContent = 'FPS: ' + fps;
        if (window.ssgGesture && typeof window.ssgGesture.setRenderFpsHint === 'function') {
            window.ssgGesture.setRenderFpsHint(fps);
        }
        if (!state.quality.disabled && now >= (state.quality.warmupUntil || 0)) {
            if (fps < 40) {
                state.quality.lowStreak++;
                state.quality.highStreak = 0;
            } else if (fps >= 58) {
                state.quality.lowStreak = 0;
                state.quality.highStreak = (state.quality.highStreak || 0) + 1;
            } else {
                state.quality.lowStreak = 0;
                state.quality.highStreak = 0;
            }

            if (state.quality.lowStreak >= 6 && state.quality.idx < state.quality.levels.length - 1) {
                state.quality.idx++;
                state.renderer.setPixelRatio(state.quality.levels[state.quality.idx]);
                state.quality.lowStreak = 0;
                state.quality.highStreak = 0;
                window.dispatchEvent(
                    new CustomEvent('ssg-quality-state', {
                        detail: {pixelRatio: state.quality.levels[state.quality.idx], level: state.quality.idx},
                    }),
                );
            } else if (state.quality.highStreak >= 30 && state.quality.idx > 0) {
                state.quality.idx--;
                state.renderer.setPixelRatio(state.quality.levels[state.quality.idx]);
                state.quality.highStreak = 0;
                state.quality.lowStreak = 0;
                window.dispatchEvent(
                    new CustomEvent('ssg-quality-state', {
                        detail: {pixelRatio: state.quality.levels[state.quality.idx], level: state.quality.idx},
                    }),
                );
            }
        }
        fpsFrameCount = 0;
        fpsTimer = 0;
    }

    var sunEffRadius = SUN_RADIUS * (state.sunVisualScale || 1);

    // 太阳自转与进入内部时的日晕淡出
    if (state.sun) {
        state.sun.rotation.y += 0.03 * stepSim;
        state.sun.getWorldPosition(_sunWorldPos);
        var camSunDist = state.camera.position.distanceTo(_sunWorldPos);
        var glowFade = camSunDist < sunEffRadius ? Math.max(0, camSunDist / sunEffRadius) : 1.0;

        for (var gi0 = 0; gi0 < state.sunGlows.length; gi0++) {
            var glow = state.sunGlows[gi0];
            var baseOp = SUN_GLOW_BASE_OPACITIES[gi0] || 0.25;
            if (glow && glow.material && glow.material.uniforms && glow.material.uniforms.baseOpacity) {
                glow.material.uniforms.baseOpacity.value = baseOp * glowFade;
            }
        }
    }

    // 主行星公转、自转、云层与卫星运动（比大小陈列模式下冻结轨道推进）
    if (!state.compareActive) {
        for (var pi0 = 0; pi0 < state.planets.length; pi0++) {
            var item = state.planets[pi0];
            item.pivot.rotation.y += item.orbitRadPerSec * stepSim;
            item.planet.rotation.y += item.spinPerSec * stepSim;
            if (item.clouds) {
                item.clouds.rotation.y += item.cloudPerSec * stepSim;
            }
            for (var mi = 0; mi < item.moons.length; mi++) {
                var moon = item.moons[mi];
                moon.pivot.rotation.y += ((Math.PI * 2) / moon.periodSec) * stepSim;
            }
        }
    } else {
        for (var ci = 0; ci < state.planets.length; ci++) {
            var cItem = state.planets[ci];
            cItem.planet.rotation.y += cItem.spinPerSec * delta * 0.5;
            if (cItem.clouds) cItem.clouds.rotation.y += cItem.cloudPerSec * delta * 0.5;
        }
    }

    // 轨道流动粒子角度推进（reducedMotion 或比大小陈列时自动隐去流动亮点）
    if (state.orbitDotsMesh) {
        var showDots = !state.reducedMotion && !state.compareActive;
        state.orbitDotsMesh.visible = showDots;
        if (showDots && stepSim !== 0) {
            for (var oi = 0; oi < state.orbitDots.length; oi++) {
                state.orbitDots[oi].angle += state.orbitDots[oi].speed * stepSim;
            }
        }
    }

    // 比例过渡、惯性极轴保持、三维椭圆轨道位置、LOD 与冥王星/哈雷双彗尾更新
    updateScaleMix(delta);

    // 缓存每帧一次的行星世界坐标，同步土星/天王星环本影中心
    for (var pi1 = 0; pi1 < state.planets.length; pi1++) {
        var pObj = state.planets[pi1];
        var wPos = getCachedPlanetWorldPos(pi1, pObj.planet);
        if (pObj.ringMaterial && pObj.ringMaterial.uniforms) {
            pObj.ringMaterial.uniforms.uRingCenter.value.copy(wPos);
            if (pObj.ringMaterial.uniforms.uPlanetRadius) {
                pObj.ringMaterial.uniforms.uPlanetRadius.value = pObj.displaySize;
            }
        }
    }

    // 小行星带双层差速公转
    if (state.asteroidBelt && !state.compareActive) {
        for (var bi = 0; bi < state.asteroidBelt.length; bi++) {
            state.asteroidBelt[bi].mesh.rotation.y += state.asteroidBelt[bi].radPerSec * stepSim;
        }
    }

    // 远景星空微弱独立漂移
    if (state.starField && !state.time.paused && !state.reducedMotion) {
        state.starField.rotation.y += 0.0003 * delta;
    }

    var gs = window.gestureState;
    var gestureHasHand = Boolean(gs && gs.ready && gs.enabled);
    if (gestureHasHand) {
        if (!state.gesture.camInited) {
            reanchorGestureTargetFromView();
        }
        applyGestureControl(gs);
    }

    var gestureDriving = isGestureDrivingCamera();

    updateFocus(delta);
    updateCruise(delta);
    updateTour(delta);
    updateCompareMode(delta);

    if (state.controls && state.cruise.enabled) {
        state.controls.autoRotate = !state.reducedMotion;
    }

    if (gestureDriving) {
        if (state.controls.enabled) state.controls.enabled = false;
        if (state.flyControls && state.flyControls.enabled) state.flyControls.enabled = false;
        if (!state.gesture.camInited) {
            reanchorGestureTargetFromView();
        }
        if (!(state.surfaceView && state.surfaceView.enabled)) {
            var gLerp = state.reducedMotion ? 1 : dampFactor(12, delta);
            state.camera.position.lerp(state.gesture.targetPos, gLerp);
            state.controls.target.lerp(state.gesture.targetLook, gLerp);
            state.camera.lookAt(state.controls.target);
        }
        state.gesture.wasActive = true;
    } else {
        if (state.gesture.wasActive && !gestureHasHand) {
            gestureReset();
            state.gesture.wasActive = false;
        }

        if (state.controlMode === 'orbit') {
            if (!state.controls.enabled) state.controls.enabled = true;
            applyGyroToCamera();

            var prevDist = state.camera.position.distanceTo(state.controls.target);
            state.tmp.prevControlsTarget.copy(state.controls.target);

            if (!(state.surfaceView && state.surfaceView.enabled)) {
                state.controls.update();
            }

            // 聚焦态下检测用户操作意图：滚轮/双指缩放动态更新 focusDistance，仅在显著右键/双指平移时解绑 focusRef
            if (state.focusRef && !(state.surfaceView && state.surfaceView.enabled)) {
                var targetShift = state.controls.target.distanceTo(state.tmp.prevControlsTarget);
                var focusR = getFocusRadius(state.focusRef);
                if (
                    (state.isRightPanDragging && targetShift > 0.05) ||
                    targetShift > Math.max(2.5, focusR * 0.45)
                ) {
                    clearFocusSelection(true);
                } else {
                    var afterDist = state.camera.position.distanceTo(state.controls.target);
                    if (Math.abs(afterDist - prevDist) > 0.015) {
                        state.focusDistance = clampNum(
                            afterDist,
                            Math.max(0.35, focusR * 1.35),
                            Math.max(900, focusR * 45),
                        );
                    }
                }
            }

            // 张掌 open 悬停协同：实时将鼠标/滚轮后的最新相机位姿同步给手势目标，下次合拳 0 跳变
            if (gestureHasHand) {
                state.gesture.targetPos.copy(state.camera.position);
                state.gesture.targetLook.copy(state.controls.target);
                state.gesture.camInited = true;
            }
        } else if (state.flyControls) {
            if (!state.flyControls.enabled) state.flyControls.enabled = true;
            state.flyControls.update(delta);
        }
    }

    // 相机最终定姿后对齐星空包围球中心并更新 3D 标签防重叠布局
    if (state.starField) {
        state.starField.position.copy(state.camera.position);
    }
    updateLabelsLayout(null, state.camera, state.focusRef);

    // 程序化宇宙声景调制
    updateCosmicAudio({
        sunDist: state.camera.position.distanceTo(_sunWorldPos),
        moveHold: state.gesture.moveHold || 0,
        speed: state.time.speed,
        paused: state.time.paused,
    });

    // 镜头光晕与行星/月球日食遮挡消隐（reducedMotion 开启时隐藏横穿屏幕的幽灵光斑）
    if (state.lensFlareSprites.length > 0 && state.sun) {
        var sunNdc = state.tmp.sunNdc.copy(_sunWorldPos).project(state.camera);
        var inFront = sunNdc.z < 1 && sunNdc.z > -1;
        var edge = Math.max(Math.abs(sunNdc.x), Math.abs(sunNdc.y));
        var edgeFade = inFront ? clampNum((1.05 - edge) / 0.3, 0, 1) : 0;
        if (edgeFade > 0.001 && !state.compareActive) {
            var camPos = state.camera.position;
            var eclipseVis = 1;
            for (var pi2 = 0; pi2 < state.planets.length; pi2++) {
                var pItem = state.planets[pi2];
                var pPos = _planetWorldPositions[pi2];
                if (!pPos) continue;
                var vis = computeSunOcclusion(
                    camPos.x,
                    camPos.y,
                    camPos.z,
                    sunEffRadius,
                    pPos.x,
                    pPos.y,
                    pPos.z,
                    pItem.displaySize || 10,
                );
                if (vis < eclipseVis) eclipseVis = vis;
                if (eclipseVis <= 0.001) break;
            }
            edgeFade *= eclipseVis;
        }
        for (var fi = 0; fi < state.flareSprites.length; fi++) {
            var fs = state.flareSprites[fi];
            if (state.reducedMotion && state.lensFlareSprites.indexOf(fs.sprite) >= 0) {
                fs.sprite.material.opacity = 0;
            } else {
                fs.sprite.material.opacity = fs.baseOpacity * edgeFade;
            }
        }

        var ghostLerp = dampFactor(8, delta);
        for (var gi = 0; gi < state.lensFlareSprites.length; gi++) {
            if (inFront && !state.reducedMotion && !state.compareActive) {
                var targetX = -sunNdc.x * GHOST_OFFSETS[gi];
                var targetY = -sunNdc.y * GHOST_OFFSETS[gi];
                if (state.ghostPrevNdc[gi].x > 100) {
                    state.ghostPrevNdc[gi].set(targetX, targetY);
                }
                var smoothX = state.ghostPrevNdc[gi].x + (targetX - state.ghostPrevNdc[gi].x) * ghostLerp;
                var smoothY = state.ghostPrevNdc[gi].y + (targetY - state.ghostPrevNdc[gi].y) * ghostLerp;
                state.ghostPrevNdc[gi].set(smoothX, smoothY);
                state.tmp.ghostPos.set(smoothX, smoothY, sunNdc.z).unproject(state.camera);
                state.lensFlareSprites[gi].position.copy(state.tmp.ghostPos);
                state.lensFlareSprites[gi].visible = edgeFade > 0.01;
            } else {
                state.lensFlareSprites[gi].visible = false;
                state.ghostPrevNdc[gi].set(999, 999);
            }
        }
    }

    state.renderer.render(state.scene, state.camera);

    // 截图请求：在 render 之后同一帧读取画布；上下文丢失期间安全返回 null
    if (state.capture) {
        var captureRequest = state.capture;
        state.capture = null;
        if (state.contextLost || !state.renderer) {
            captureRequest.resolve(null);
            return;
        }
        var canvas = state.renderer.domElement;
        if (canvas && typeof canvas.toBlob === 'function') {
            canvas.toBlob(function (blob) {
                captureRequest.resolve(blob);
            }, 'image/png');
        } else {
            captureRequest.resolve(null);
        }
    }
}

export {startAnimation};

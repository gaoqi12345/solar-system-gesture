import {state} from './state.js';
import {SUN_RADIUS, clampNum} from './data.js';
import {computeSunOcclusion, dampFactor} from './utils.js';
import {simDelta, dispatchTimeState, updateScaleMix} from './time.js';
import {updateFocus, updateCruise} from './focus.js';
import {applyGestureControl, gestureReset} from './gesture-control.js';
import {hidePlanetInfo} from './panels.js';
var gestureInfoShown = false;
// ========== 动画循环 ==========
var prevTime = performance.now();
var animFrameId = null;
var animStarted = false;
// FPS 统计（使用未截断的真实帧间隔，确保 <10 FPS 时也能准确统计并触发降分辨率）
var fpsFrameCount = 0;
var fpsTimer = 0;
var fpsEl = document.getElementById('fps');

function scheduleNextFrame() {
    if (animFrameId !== null || (typeof document !== 'undefined' && document.hidden)) return;
    animFrameId = requestAnimationFrame(renderFrame);
}

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', function () {
        if (document.hidden) {
            if (animFrameId !== null) {
                cancelAnimationFrame(animFrameId);
                animFrameId = null;
            }
        } else if (animStarted) {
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
    scheduleNextFrame();
}

function renderFrame() {
    animFrameId = null;
    scheduleNextFrame();

    var now = performance.now();
    var rawDelta = Math.max(0, (now - prevTime) / 1000);
    var delta = Math.min(rawDelta, 0.1); // 限制仿真 delta 防止 tab 切换后跳变
    prevTime = now;
    state.time.clockMs += simDelta(delta) * 1000;
    if (!state.time.paused && now - state.time.dispatchAt >= 500) {
        dispatchTimeState(now);
    }

    // 行星比例平滑过渡（太阳及其光晕完全不参与）
    updateScaleMix(delta);

    // FPS 统计（每 0.5 秒更新一次显示，基于真实帧耗时）
    fpsFrameCount++;
    fpsTimer += Math.min(rawDelta, 2.0);
    if (fpsTimer >= 0.5) {
        var fps = Math.round(fpsFrameCount / fpsTimer);
        if (fpsEl) fpsEl.textContent = 'FPS: ' + fps;
        // 自适应画质只降不升；?noadapt=1 关闭，避免低帧率设备持续抖动
        if (!state.quality.disabled) {
            if (fps < 40) state.quality.lowStreak++;
            else state.quality.lowStreak = 0;
            if (state.quality.lowStreak >= 6 && state.quality.idx < state.quality.levels.length - 1) {
                state.quality.idx++;
                state.renderer.setPixelRatio(state.quality.levels[state.quality.idx]);
                state.quality.lowStreak = 0;
                console.info('自适应画质: pixelRatio -> ' + state.quality.levels[state.quality.idx]);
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

    // 太阳自转和光晕脉动
    if (state.sun) {
        // 0.0005/帧 @60fps → 0.03/秒（与帧率无关）
        state.sun.rotation.y += 0.03 * simDelta(delta);

        // 相机进入太阳内部时淡出日晕（避免遮挡视线）
        var camDist = state.camera.position.length();
        var glowFade = camDist < SUN_RADIUS ? camDist / SUN_RADIUS : 1.0;
        glowFade = Math.max(glowFade, 0.0);

        state.sunGlows.forEach(function (glow, idx) {
            // 恒定亮度（去掉脉动，避免闪烁刺眼）
            var base = [0.55, 0.35, 0.2][idx];
            glow.material.uniforms.baseOpacity.value = base * glowFade;
        });
    }

    // 行星运动（速率已按 60fps 标定为"每秒"，乘 delta 后与帧率无关）
    state.planets.forEach(function (item) {
        // 公转
        item.pivot.rotation.y += item.orbitRadPerSec * simDelta(delta);

        // 自转
        item.planet.rotation.y += item.spinPerSec * simDelta(delta);

        // 云层独立旋转
        if (item.clouds) {
            item.clouds.rotation.y += item.cloudPerSec * simDelta(delta);
        }

        // 卫星公转（使用模拟时间，负周期表示逆行）
        item.moons.forEach(function (moon) {
            moon.pivot.rotation.y += ((Math.PI * 2) / moon.periodSec) * simDelta(delta);
        });

        // 土星环光照：更新环中心（世界坐标）与当前行星半径 uniform，片元着色器实时投射土星 3D 本影
        if (item.ringMaterial) {
            item.ringMaterial.uniforms.uRingCenter.value.copy(item.planet.getWorldPosition(state.tmp.ringCenter));
            if (item.ringMaterial.uniforms.uPlanetRadius) {
                item.ringMaterial.uniforms.uPlanetRadius.value = item.displaySize;
            }
        }

        // 标签保持恒定屏幕尺寸，并在近距离/远距离淡出，减少视线干扰
        var labelWorld = item.label.getWorldPosition(state.tmp.labelWorld);
        var labelDistance = state.camera.position.distanceTo(labelWorld);
        var labelSize = clampNum(labelDistance * 0.06, 3.5, 34);
        item.label.scale.set(labelSize, labelSize * 0.25, 1);
        var labelAlpha = clampNum((labelDistance - 25) / 20, 0, 1) * clampNum((1200 - labelDistance) / 400, 0, 1);
        item.label.material.opacity = labelAlpha;
        item.label.visible = labelAlpha > 0.02;
    });

    // 小行星带双层差速公转（仅旋转两个 InstancedMesh 容器，0 逐实例 CPU 开销）
    if (state.asteroidBelt) {
        var beltSim = simDelta(delta);
        for (var bi = 0; bi < state.asteroidBelt.length; bi++) {
            state.asteroidBelt[bi].mesh.rotation.y += state.asteroidBelt[bi].radPerSec * beltSim;
        }
    }
    // 远景星空保持独立微弱漂移，不随时间倍速或倒放飞转
    if (state.starField && !state.time.paused && !state.reducedMotion) {
        state.starField.rotation.y += 0.0003 * delta;
    }

    // 轨道流动粒子（InstancedMesh 批量更新）
    if (state.orbitDots.length > 0) {
        var stepSim = simDelta(delta);
        for (var oi = 0; oi < state.orbitDots.length; oi++) {
            var od = state.orbitDots[oi];
            od.angle += od.speed * stepSim;
            var ox = Math.cos(od.angle) * od.distance;
            var oz = Math.sin(od.angle) * od.distance;
            if (state.orbitDotsMesh) {
                state.tmp.dotMatrix.makeTranslation(ox, 0, oz);
                state.orbitDotsMesh.setMatrixAt(oi, state.tmp.dotMatrix);
            } else if (od.mesh) {
                od.mesh.position.set(ox, 0, oz);
            }
        }
        if (state.orbitDotsMesh && stepSim !== 0) {
            state.orbitDotsMesh.instanceMatrix.needsUpdate = true;
        }
    }

    // 手势状态（提前获取：聚焦平滑与控制器更新都要用）
    var gs = window.gestureState;
    var useGesture = !!(gs && gs.ready && gs.enabled);

    updateFocus(delta);
    updateCruise(delta);

    if (useGesture) {
        if (state.controls.enabled) state.controls.enabled = false;
        // 首次激活：初始化目标位置（避免从远处跳过来）
        if (!state.gesture.camInited) {
            state.gesture.targetPos.copy(state.camera.position);
            state.gesture.targetLook.copy(state.controls.target);
            state.gesture.camInited = true;
        }
        applyGestureControl(gs);
        // 无手时让手势目标跟随相机/注视点，避免在聚焦取景（updateFocus 改变机位）时把手势快照当成目标拉回去
        if (gs.hands === 0) {
            state.gesture.targetPos.copy(state.camera.position);
            state.gesture.targetLook.copy(state.controls.target);
        }
        // V 手势激活期间显示最近行星信息；切换手势立即隐藏
        if (gs.gestureType === 'two') {
            gestureInfoShown = true;
        } else if (gestureInfoShown) {
            gestureInfoShown = false;
            hidePlanetInfo();
        }
        // 帧率无关指数平滑（60fps 下约 0.125，高刷屏保持同等跟手度）
        var gLerp = state.reducedMotion ? 1 : dampFactor(8, delta);
        state.camera.position.lerp(state.gesture.targetPos, gLerp);
        state.controls.target.lerp(state.gesture.targetLook, gLerp);
        state.camera.lookAt(state.controls.target);
        state.gesture.wasActive = true;
    } else {
        // 手势刚离开时重置基准状态，避免下次激活跳变
        if (state.gesture.wasActive) gestureReset();
        state.gesture.wasActive = false;
        // 松手立即隐藏 V 手势信息面板
        if (gestureInfoShown) {
            gestureInfoShown = false;
            hidePlanetInfo();
        }

        if (!state.controls.enabled && state.controlMode === 'orbit') state.controls.enabled = true;
        if (state.controlMode === 'orbit') {
            state.controls.update();
        } else {
            state.flyControls.update(delta);
        }
    }

    // 更新镜头光晕幽灵光斑（屏幕空间：太阳投影的反向延长线上，lerp 平滑；含行星日食遮挡消隐）
    if (state.lensFlareSprites.length > 0 && state.sun) {
        var sunNdc = state.tmp.sunNdc.copy(state.sun.position).project(state.camera);
        var inFront = sunNdc.z < 1 && sunNdc.z > -1;
        var edge = Math.max(Math.abs(sunNdc.x), Math.abs(sunNdc.y));
        var edgeFade = inFront ? clampNum((1.05 - edge) / 0.3, 0, 1) : 0;
        if (edgeFade > 0.001) {
            var camPos = state.camera.position;
            var eclipseVis = 1;
            for (var pi = 0; pi < state.planets.length; pi++) {
                var pItem = state.planets[pi];
                var pPos = pItem.planet.getWorldPosition(state.tmp.ringCenter);
                var vis = computeSunOcclusion(
                    camPos.x,
                    camPos.y,
                    camPos.z,
                    SUN_RADIUS,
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
            state.flareSprites[fi].sprite.material.opacity = state.flareSprites[fi].baseOpacity * edgeFade;
        }
        var ghostOffsets = [0.6, 0.4, 0.25];
        // 帧率无关指数平滑（60fps 下约 0.125，高刷屏保持同等跟手度）
        var ghostLerp = dampFactor(8, delta);
        for (var gi = 0; gi < state.lensFlareSprites.length; gi++) {
            if (inFront) {
                var targetX = -sunNdc.x * ghostOffsets[gi];
                var targetY = -sunNdc.y * ghostOffsets[gi];
                // 首帧（初始值999）直接跳到目标，不插值
                if (state.ghostPrevNdc[gi].x > 100) {
                    state.ghostPrevNdc[gi].set(targetX, targetY);
                }
                // NDC 空间 lerp（屏幕空间平滑）
                var smoothX = state.ghostPrevNdc[gi].x + (targetX - state.ghostPrevNdc[gi].x) * ghostLerp;
                var smoothY = state.ghostPrevNdc[gi].y + (targetY - state.ghostPrevNdc[gi].y) * ghostLerp;
                state.ghostPrevNdc[gi].set(smoothX, smoothY);
                state.tmp.ghostPos.set(smoothX, smoothY, sunNdc.z).unproject(state.camera);
                state.lensFlareSprites[gi].position.copy(state.tmp.ghostPos);
                state.lensFlareSprites[gi].visible = inFront && edgeFade > 0.01;
            } else {
                state.lensFlareSprites[gi].visible = false;
                state.ghostPrevNdc[gi].set(999, 999); // 离开视野时重置，下次进入不插值
            }
        }
    }

    state.renderer.render(state.scene, state.camera);

    // 截图请求：在 render 之后的同一帧读取画布，preserveDrawingBuffer=false 也能拿到内容
    if (state.capture) {
        var captureRequest = state.capture;
        state.capture = null;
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

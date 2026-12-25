import {state} from './state.js';
import {SIM_SECONDS_PER_YEAR, clampNum} from './data.js';
import {getMoonOrbitRadius, nextSpeedPreset, simClockToDays, dampFactor} from './utils.js';
import {updateAsteroidBeltScale} from './asteroids.js';
import {setSunVisualScale} from './sun.js';
import {getAllHeliocentricStates, getOrbitalElements} from './ephemeris.js';
import {
    REAL_SUN_SCALE,
    computeRealDistance,
    updateExtraBodies,
    updatePlanetLOD,
    syncInertialFrame,
} from './planets.js';
import {updateOrbitsGeometry, sampleBodyPosition3D} from './orbits.js';

var BASE_CALENDAR_UTC_MS = Date.UTC(2026, 0, 1);
var MS_PER_YEAR = 365.25 * 86400000;
var _lastSyncedClockMs = null;
var _frameHooks = [];
var _orbitSampleTmp = {x: 0, y: 0, z: 0, rHoriz: 0};

function registerFrameHook(fn) {
    if (typeof fn === 'function' && _frameHooks.indexOf(fn) < 0) {
        _frameHooks.push(fn);
    }
}

function simDelta(delta) {
    return state.time.paused ? 0 : delta * state.time.speed;
}

function getSimDays() {
    return simClockToDays(state.time.clockMs, SIM_SECONDS_PER_YEAR);
}

// 维护并同步真实历元时间戳 state.time.epochMs（默认 Date.now()，随模拟时钟精确演进）
function syncEpochFromClock() {
    if (!state.time) return Date.now();
    if (typeof state.time.epochMs !== 'number' || !isFinite(state.time.epochMs)) {
        state.time.epochMs = Date.now();
        _lastSyncedClockMs = state.time.clockMs;
        return state.time.epochMs;
    }
    if (_lastSyncedClockMs === null) {
        _lastSyncedClockMs = state.time.clockMs;
        return state.time.epochMs;
    }
    var deltaClockMs = state.time.clockMs - _lastSyncedClockMs;
    if (deltaClockMs !== 0) {
        state.time.epochMs += (deltaClockMs / 1000 / SIM_SECONDS_PER_YEAR) * MS_PER_YEAR;
        _lastSyncedClockMs = state.time.clockMs;
    }
    return state.time.epochMs;
}

function getSimEpochMs() {
    return syncEpochFromClock();
}

function dispatchTimeState(now) {
    var epochMs = getSimEpochMs();
    window.dispatchEvent(
        new CustomEvent('ssg-time-state', {
            detail: {
                paused: state.time.paused,
                speed: state.time.speed,
                simDays: getSimDays(),
                epochMs: epochMs,
            },
        }),
    );
    state.time.dispatchAt = typeof now === 'number' ? now : performance.now();
}

// 跳转到任意真实历史/未来 UTC 毫秒历元（如今天、生日、1977 旅行者2号启航、行星连珠），即时重算全部天体三维方位
function setSimEpochMs(utcMs) {
    var ms = Number(utcMs);
    if (!isFinite(ms)) return getSimEpochMs();
    state.time.epochMs = ms;
    state.time.clockMs = ((ms - BASE_CALENDAR_UTC_MS) / MS_PER_YEAR) * SIM_SECONDS_PER_YEAR * 1000;
    _lastSyncedClockMs = state.time.clockMs;

    var states = getAllHeliocentricStates(ms);
    var mix = state.scale ? state.scale.mix : 0;

    for (var i = 0; i < state.planets.length; i++) {
        var item = state.planets[i];
        var ep = states[item.data.name];
        if (ep) {
            item.pivot.rotation.y = ep.lonRad;
            sampleBodyPosition3D(item.index, ep.lonRad, mix, _orbitSampleTmp);
            if (item.inertialGroup) {
                item.inertialGroup.position.set(_orbitSampleTmp.rHoriz, _orbitSampleTmp.y, 0);
                syncInertialFrame(item);
            } else if (item.tiltGroup) {
                item.tiltGroup.position.set(_orbitSampleTmp.rHoriz, _orbitSampleTmp.y, 0);
            }
        }
        var phaseDays = (ms - 946728000000) / 86400000;
        for (var m = 0; m < item.moons.length; m++) {
            var moon = item.moons[m];
            var pDays = moon.periodDays || 10;
            var ang = ((phaseDays / pDays) * Math.PI * 2 + m * 1.71) % (Math.PI * 2);
            moon.pivot.rotation.y = ang < 0 ? ang + Math.PI * 2 : ang;
        }
    }

    if (Array.isArray(state.extraBodies)) {
        for (var e = 0; e < state.extraBodies.length; e++) {
            var extra = state.extraBodies[e];
            var el = getOrbitalElements(extra.data.name, ms);
            if (el) {
                extra.elements = el;
                extra.meanAnomaly = el.meanAnomalyRad;
                extra._syncedEpochMs = ms;
            }
        }
        updateExtraBodies(0, ms, mix);
    }

    dispatchTimeState();
    return ms;
}

// 时间倍速按预置档位步进（包含倒放档与 20x/60x 高速档）
function stepTimeSpeed(direction) {
    var next = nextSpeedPreset(state.time.speed, direction);
    if (next === null) return;
    setSpeed(next);
}

function dispatchScaleState() {
    window.dispatchEvent(
        new CustomEvent('ssg-scale-state', {
            detail: {mode: state.scale.mode},
        }),
    );
}

function setScaleMode(mode) {
    if (mode !== 'stylized' && mode !== 'real') return;
    var prevMode = state.scale.mode;
    state.scale.mode = mode;
    try {
        localStorage.setItem('ssg-scale', mode);
    } catch (e) {
        /* 忽略存储异常 */
    }
    if (prevMode !== mode) {
        adjustCameraForScale(mode);
    }
    dispatchScaleState();
}

// 档位切换时按"最外主行星轨道"比例同步相机距离与控制器远界，确保完整取景且不穿出远裁剪面
function adjustCameraForScale(mode) {
    if (!state.camera || !state.controls || state.planets.length === 0) return;
    state.controls.maxDistance = mode === 'real' ? 3600 : 1800;
    if (state.camera.far < 8000) {
        state.camera.far = 8000;
        state.camera.updateProjectionMatrix();
    }
    if (state.focusRef) return;
    var outerStylized = 0;
    var outerReal = 0;
    state.planets.forEach(function (item) {
        if (item.stylizedDistance > outerStylized) outerStylized = item.stylizedDistance;
        if (item.realDistance > outerReal) outerReal = item.realDistance;
    });
    if (outerStylized <= 0 || outerReal <= 0) return;
    var ratio = mode === 'real' ? outerReal / outerStylized : outerStylized / outerReal;
    state.camera.position.sub(state.controls.target).multiplyScalar(ratio).add(state.controls.target);
    if (state.gesture.wasActive) {
        state.gesture.targetPos.sub(state.gesture.targetLook).multiplyScalar(ratio).add(state.gesture.targetLook);
    }
}

// 同步小行星带在拓宽后的 Real 比例下的径向尺度，确保始终精确落于火星(1.52 AU)与木星(5.20 AU)之间
function alignAsteroidBeltRadialScale(mix) {
    if (!state.asteroidBelt) return;
    var beltAuMid = 2.7;
    var oldStylizedMid = 182.75;
    var oldRealMid = 70 * Math.sqrt(beltAuMid);
    var targetRealMid = computeRealDistance(beltAuMid);
    var currentInstMid = oldStylizedMid + (oldRealMid - oldStylizedMid) * mix;
    var desiredMid = oldStylizedMid + (targetRealMid - oldStylizedMid) * mix;
    var xzRatio = currentInstMid > 1e-3 ? desiredMid / currentInstMid : 1;
    for (var l = 0; l < state.asteroidBelt.length; l++) {
        var beltMesh = state.asteroidBelt[l].mesh;
        if (beltMesh) {
            beltMesh.scale.set(xzRatio, 1 + 0.5 * mix, xzRatio);
        }
    }
}

// 每帧驱动比例平滑过渡、惯性轴倾角保持、三维椭圆轨道位置、星空无限视距居中与扩展天体更新
function updateScaleMix(delta) {
    var dt = Number(delta) || 0;
    var epochMs = syncEpochFromClock();

    // 远景星空始终居中于相机位置，彻底消除拉远/自由飞行穿出星空包围球及恒星近景假视差
    if (state.starField && state.camera) {
        state.starField.position.copy(state.camera.position);
    }

    if (state.compareActive) {
        for (var ch = 0; ch < _frameHooks.length; ch++) {
            _frameHooks[ch](dt);
        }
        return;
    }

    var target = state.scale.mode === 'real' ? 1 : 0;
    if (state.scale.mix !== target) {
        state.scale.mix += (target - state.scale.mix) * (state.reducedMotion ? 1 : dampFactor(3.5, dt));
        if (Math.abs(state.scale.mix - target) < 0.0001) state.scale.mix = target;
    }

    var mix = state.scale.mix;
    var mixChanged = mix !== state.scale.applied;

    if (mixChanged) {
        if (typeof setSunVisualScale === 'function') {
            setSunVisualScale(1 + (REAL_SUN_SCALE - 1) * mix);
        }
        updateOrbitsGeometry(mix);
        updateAsteroidBeltScale(mix);
        alignAsteroidBeltRadialScale(mix);
    }

    var camPos = state.camera ? state.camera.position : null;

    for (var i = 0; i < state.planets.length; i++) {
        var item = state.planets[i];
        // 每帧强制同步惯性定向逆旋转 + 椭圆三维焦点偏移/倾角位置，唤醒真实四季晨昏线与光环本影演化
        syncInertialFrame(item);
        sampleBodyPosition3D(item.index, item.pivot.rotation.y, mix, _orbitSampleTmp);

        if (item.inertialGroup) {
            item.inertialGroup.position.set(_orbitSampleTmp.rHoriz, _orbitSampleTmp.y, 0);
        } else if (item.tiltGroup) {
            item.tiltGroup.position.set(_orbitSampleTmp.rHoriz, _orbitSampleTmp.y, 0);
        }

        if (camPos && item.planet) {
            var worldPos = item.planet.getWorldPosition(state.tmp.labelWorld);
            var camDist = camPos.distanceTo(worldPos);
            updatePlanetLOD(item, camDist, state.focusRef === item);
        }

        if (mixChanged) {
            var size = item.stylizedSize + (item.realSize - item.stylizedSize) * mix;
            item.displaySize = size;
            if (typeof item.stylizedOrbitRadPerSec === 'number' && typeof item.realOrbitRadPerSec === 'number') {
                item.orbitRadPerSec =
                    item.stylizedOrbitRadPerSec + (item.realOrbitRadPerSec - item.stylizedOrbitRadPerSec) * mix;
            }
            if (item.ringMaterial && item.ringMaterial.uniforms && item.ringMaterial.uniforms.uPlanetRadius) {
                item.ringMaterial.uniforms.uPlanetRadius.value = size;
            }
            item.planet.scale.setScalar(size);
            if (item.clouds) {
                item.clouds.scale.setScalar(size);
            }
            if (item.atmosphere) {
                item.atmosphere.scale.setScalar(size);
            }

            // Real 档启用希尔球 35% 邻轨间距上限约束卫星世界轨道半径，彻底根除跨轨碰撞
            var stylizedMaxMoonW = size * 4.6;
            var realMaxMoonW = item.realMaxMoonWorldRadius || stylizedMaxMoonW;
            var maxMoonWorldR = stylizedMaxMoonW + (realMaxMoonW - stylizedMaxMoonW) * mix;

            for (var mIdx = 0; mIdx < item.moons.length; mIdx++) {
                var moon = item.moons[mIdx];
                var orbitRadius = getMoonOrbitRadius(size, item.moons.length, mIdx, maxMoonWorldR);
                moon.orbitRadius = orbitRadius;
                moon.mesh.position.x = orbitRadius;
                moon.orbitLine.scale.setScalar(orbitRadius);
            }
            if (item.moonSystem) {
                item.moonSystem.scale.setScalar(size);
            }
            if (item.label) {
                item.label.position.set(0, size + 3, 0);
            }
        }
    }

    // 流动轨道光点同步沿着三维倾角椭圆轨迹运行
    if (state.orbitDots.length > 0 && state.orbitDotsMesh && (mixChanged || (!state.time.paused && dt > 0))) {
        for (var oi = 0; oi < state.orbitDots.length; oi++) {
            var dotInfo = state.orbitDots[oi];
            sampleBodyPosition3D(oi, dotInfo.angle, mix, _orbitSampleTmp);
            dotInfo.distance = _orbitSampleTmp.rHoriz;
            state.tmp.dotMatrix.makeTranslation(_orbitSampleTmp.x, _orbitSampleTmp.y, _orbitSampleTmp.z);
            state.orbitDotsMesh.setMatrixAt(oi, state.tmp.dotMatrix);
        }
        state.orbitDotsMesh.instanceMatrix.needsUpdate = true;
    }

    updateExtraBodies(simDelta(dt), epochMs, mix);

    if (mixChanged) {
        state.scale.applied = mix;
    }

    for (var h = 0; h < _frameHooks.length; h++) {
        _frameHooks[h](dt);
    }
}

function setSpeed(mult) {
    var value = Number(mult);
    if (!isFinite(value)) value = 1;
    var mag = clampNum(Math.abs(value), 0.05, 60);
    state.time.speed = value < 0 ? -mag : mag;
    dispatchTimeState();
}

var setTimeSpeed = setSpeed;

function togglePause() {
    state.time.paused = !state.time.paused;
    dispatchTimeState();
    return state.time.paused;
}

function setPaused(v) {
    state.time.paused = !!v;
    dispatchTimeState();
}

function toggleReverse() {
    state.time.speed = -state.time.speed;
    dispatchTimeState();
    return state.time.speed;
}

export {
    dispatchTimeState,
    getSimDays,
    getSimEpochMs,
    setSimEpochMs,
    setSpeed,
    setTimeSpeed,
    togglePause,
    setPaused,
    toggleReverse,
    stepTimeSpeed,
    dispatchScaleState,
    setScaleMode,
    adjustCameraForScale,
    updateScaleMix,
    simDelta,
    registerFrameHook,
};

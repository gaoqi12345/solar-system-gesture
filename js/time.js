import {state} from './state.js';
import {PLANETS, SIM_SECONDS_PER_YEAR, clampNum} from './data.js';
import {getMoonOrbitRadius, nextSpeedPreset, simClockToDays, dampFactor} from './utils.js';
import {updateAsteroidBeltScale} from './asteroids.js';
function simDelta(delta) {
    return state.time.paused ? 0 : delta * state.time.speed;
}

function getSimDays() {
    return simClockToDays(state.time.clockMs, SIM_SECONDS_PER_YEAR);
}

function dispatchTimeState(now) {
    window.dispatchEvent(
        new CustomEvent('ssg-time-state', {
            detail: {
                paused: state.time.paused,
                speed: state.time.speed,
                simDays: getSimDays(),
            },
        }),
    );
    state.time.dispatchAt = typeof now === 'number' ? now : performance.now();
}

// 时间倍速按预置档位步进（包含倒放档）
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
    state.scale.mode = mode;
    try {
        localStorage.setItem('ssg-scale', mode);
    } catch (e) {
        /* 忽略存储异常 */
    }
    adjustCameraForScale(mode);
    dispatchScaleState();
}

// 档位切换时按"最外轨道"比例同步相机距离，保持大致相同的取景范围
// （示意档 320 → 真实档约 384，比例 1.2；手势模式下同步调整手势目标位置）
function adjustCameraForScale(mode) {
    if (!state.camera || !state.controls || state.planets.length === 0) return;
    // 聚焦特定天体时由 updateFocus 按新半径自动平滑调整视距，避免全景缩放与之反向拉扯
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

// 应用行星、轨道的平滑比例过渡；到达目标后不再逐帧写入
function updateScaleMix(delta) {
    var target = state.scale.mode === 'real' ? 1 : 0;
    if (state.scale.mix !== target) {
        state.scale.mix += (target - state.scale.mix) * (state.reducedMotion ? 1 : dampFactor(3.5, delta));
        if (Math.abs(state.scale.mix - target) < 0.0001) state.scale.mix = target;
    }
    if (state.scale.mix === state.scale.applied) return;

    state.planets.forEach(function (item) {
        var size = item.stylizedSize + (item.realSize - item.stylizedSize) * state.scale.mix;
        var dist = item.stylizedDistance + (item.realDistance - item.stylizedDistance) * state.scale.mix;
        item.displaySize = size;
        if (typeof item.stylizedOrbitRadPerSec === 'number' && typeof item.realOrbitRadPerSec === 'number') {
            item.orbitRadPerSec =
                item.stylizedOrbitRadPerSec +
                (item.realOrbitRadPerSec - item.stylizedOrbitRadPerSec) * state.scale.mix;
        }
        if (item.ringMaterial && item.ringMaterial.uniforms && item.ringMaterial.uniforms.uPlanetRadius) {
            item.ringMaterial.uniforms.uPlanetRadius.value = size;
        }
        if (item.tiltGroup) {
            item.tiltGroup.position.x = dist;
        } else {
            item.planet.position.x = dist;
        }
        item.planet.scale.setScalar(size);
        if (item.clouds) {
            item.clouds.scale.setScalar(size);
            if (!item.tiltGroup) item.clouds.position.x = dist;
        }
        if (item.atmosphere) {
            item.atmosphere.scale.setScalar(size);
            if (!item.tiltGroup) item.atmosphere.position.x = dist;
        }
        // 轨道半径需随母星显示尺寸重算；ratio、周期和颜色保持不变
        item.moons.forEach(function (moon, moonIndex) {
            var orbitRadius = getMoonOrbitRadius(size, item.moons.length, moonIndex);
            moon.orbitRadius = orbitRadius;
            moon.mesh.position.x = orbitRadius;
            moon.orbitLine.scale.setScalar(orbitRadius);
        });
        if (item.moonSystem) {
            item.moonSystem.position.x = dist;
            item.moonSystem.scale.setScalar(size);
        }
        item.label.position.set(dist, size + 3, 0);

        var orbit = state.orbitRefs[item.index];
        if (orbit) {
            if (orbit.base) {
                orbit.base.scale.setScalar(dist / PLANETS[item.index].distance);
            }
            orbit.line.scale.setScalar(dist);
            var dotInfo = state.orbitDots[item.index];
            if (dotInfo) {
                dotInfo.distance = dist;
                var dx = Math.cos(dotInfo.angle) * dist;
                var dz = Math.sin(dotInfo.angle) * dist;
                if (state.orbitDotsMesh) {
                    state.tmp.dotMatrix.makeTranslation(dx, 0, dz);
                    state.orbitDotsMesh.setMatrixAt(item.index, state.tmp.dotMatrix);
                } else if (dotInfo.mesh) {
                    dotInfo.mesh.position.set(dx, 0, dz);
                }
            }
        }
    });
    if (state.orbitDotsMesh) {
        state.orbitDotsMesh.instanceMatrix.needsUpdate = true;
    }
    updateAsteroidBeltScale(state.scale.mix);
    state.scale.applied = state.scale.mix;
}
function setSpeed(mult) {
    var value = Number(mult);
    if (!isFinite(value)) value = 1;
    var mag = clampNum(Math.abs(value), 0.05, 20);
    state.time.speed = value < 0 ? -mag : mag;
    dispatchTimeState();
}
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
    setSpeed,
    togglePause,
    setPaused,
    toggleReverse,
    stepTimeSpeed,
    dispatchScaleState,
    setScaleMode,
    adjustCameraForScale,
    updateScaleMix,
    simDelta,
};

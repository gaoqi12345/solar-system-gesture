import {state} from './state.js';
import {PLANETS, TIME_SCALE, SIM_SECONDS_PER_YEAR, clampNum} from './data.js';
function getMoonOrbitRadius(size, count, index) {
    var lo = 2.0;
    var hi = Math.max(lo * 2.0, Math.min(4.6, 50 / size));
    var t = count === 1 ? 0.65 : index / (count - 1);
    return lo * Math.pow(hi / lo, t);
}
function simDelta(delta) {
    return state.time.paused ? 0 : delta * state.time.speed;
}

function getSimDays() {
    return (state.time.clockMs / 1000 / SIM_SECONDS_PER_YEAR) * 365.25;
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
    if (direction === 0) return;
    var presets = [-5, -2, -1, -0.25, 0.25, 0.5, 1, 2, 5];
    var apiState = window.SSG.time.getState();
    var current = apiState.speed;
    var nearestIndex = 0;
    var bestDiff = Infinity;
    for (var i = 0; i < presets.length; i++) {
        var diff = Math.abs(presets[i] - current);
        if (diff < bestDiff) {
            bestDiff = diff;
            nearestIndex = i;
        }
    }
    var nextIndex = direction > 0 ? nearestIndex + 1 : nearestIndex - 1;
    if (nextIndex < 0 || nextIndex >= presets.length) return;
    window.SSG.time.setSpeed(presets[nextIndex]);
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
        state.scale.mix += (target - state.scale.mix) * Math.min(1, 3 * delta);
        if (Math.abs(state.scale.mix - target) < 0.0001) state.scale.mix = target;
    }
    if (state.scale.mix === state.scale.applied) return;

    state.planets.forEach(function (item) {
        var size = item.stylizedSize + (item.realSize - item.stylizedSize) * state.scale.mix;
        var dist = item.stylizedDistance + (item.realDistance - item.stylizedDistance) * state.scale.mix;
        item.displaySize = size;
        item.planet.scale.setScalar(size);
        item.planet.position.x = dist;
        if (item.clouds) {
            item.clouds.scale.setScalar(size);
            item.clouds.position.x = dist;
        }
        if (item.atmosphere) {
            item.atmosphere.scale.setScalar(size);
            item.atmosphere.position.x = dist;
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
            var orbitScale = dist / PLANETS[item.index].distance;
            orbit.base.scale.setScalar(orbitScale);
            orbit.line.scale.setScalar(orbitScale);
            var dotInfo = state.orbitDots[item.index];
            if (dotInfo) {
                dotInfo.distance = dist;
                dotInfo.mesh.position.set(Math.cos(dotInfo.angle) * dist, 0, Math.sin(dotInfo.angle) * dist);
            }
        }
    });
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

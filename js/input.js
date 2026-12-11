import {state} from './state.js';
import {clampNum} from './data.js';
import {showContextMessage, hideContextMessage} from './assets.js';
import {resetView, cyclePlanet, toggleCruise, stopCruise} from './focus.js';
import {stepTimeSpeed} from './time.js';
// ========== 窗口大小调整 ==========
function onWindowResize() {
    state.camera.aspect = window.innerWidth / window.innerHeight;
    state.camera.updateProjectionMatrix();
    state.renderer.setSize(window.innerWidth, window.innerHeight);
}

// ========== 键盘事件（F 切换飞行模式）==========
function onKeyDown(e) {
    var tagName = e.target && e.target.tagName;
    if (tagName === 'INPUT' || tagName === 'BUTTON' || tagName === 'SELECT' || tagName === 'TEXTAREA') return;
    if (e.key === ' ' || e.key === 'Space') {
        e.preventDefault();
        window.SSG.time.togglePause();
    } else if (e.key === '[' || e.key === ']') {
        e.preventDefault();
        stepTimeSpeed(e.key === '[' ? -1 : 1);
    } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        window.SSG.camera.resetView();
    } else if (e.key === 'g' || e.key === 'G') {
        e.preventDefault();
        if (window.SSG.gesture.isEnabled()) window.SSG.gesture.disable();
        else window.SSG.gesture.enable();
    } else if (e.key === 'x' || e.key === 'X') {
        e.preventDefault();
        window.SSG.time.toggleReverse();
    } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        toggleControlMode();
    } else if (e.key === 'Escape') {
        e.preventDefault();
        resetView();
    } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && state.controlMode === 'orbit') {
        e.preventDefault();
        cyclePlanet(e.key === 'ArrowRight' ? 1 : -1);
    } else if (e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        toggleCruise();
    }
}

function resetFlyControlsState(fly) {
    if (!fly) return;
    fly.status = 0;
    if (fly.moveState) {
        for (var key in fly.moveState) {
            if (Object.prototype.hasOwnProperty.call(fly.moveState, key)) {
                fly.moveState[key] = 0;
            }
        }
    }
    if (typeof fly.updateMovementVector === 'function') fly.updateMovementVector();
    if (typeof fly.updateRotationVector === 'function') fly.updateRotationVector();
}

// ========== 切换控制模式 ==========
function toggleControlMode() {
    if (state.controlMode === 'orbit') {
        stopCruise();
        state.controlMode = 'fly';
        state.controls.enabled = false;
        resetFlyControlsState(state.flyControls);
        if (state.flyControls) state.flyControls.enabled = true;
        state.focusTarget = null;
        state.focusRef = null;
        if (state.focusRing) state.focusRing.visible = false;
    } else {
        state.controlMode = 'orbit';
        if (state.flyControls) {
            state.flyControls.enabled = false;
            resetFlyControlsState(state.flyControls);
        }
        var prevDist = state.camera.position.distanceTo(state.controls.target);
        var targetDist = clampNum(isFinite(prevDist) && prevDist > 10 ? prevDist : 120, 30, 600);
        state.camera.getWorldDirection(state.tmp.moveDir);
        state.controls.target.copy(state.camera.position).addScaledVector(state.tmp.moveDir, targetDist);
        state.camera.up.set(0, 1, 0);
        state.controls.enabled = true;
        state.controls.update();
    }
}
function registerKeyboard() {
    window.addEventListener('keydown', onKeyDown);
}
function registerResize() {
    window.addEventListener('resize', onWindowResize);
}
function registerContextLoss(renderer) {
    renderer.domElement.addEventListener('webglcontextlost', function (e) {
        e.preventDefault();
        var message =
            window.SSG_I18N && typeof window.SSG_I18N.t === 'function'
                ? window.SSG_I18N.t('error.contextLost')
                : '图形上下文丢失，正在恢复…';
        showContextMessage(message);
    });
    renderer.domElement.addEventListener('webglcontextrestored', function () {
        hideContextMessage();
        console.info('WebGL 上下文已恢复');
    });
}
export {registerKeyboard, registerResize, registerContextLoss, toggleControlMode};

import {state} from './state.js';
import {showContextMessage, hideContextMessage} from './assets.js';
import {resetView, cyclePlanet, toggleCruise} from './focus.js';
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
        var presets = [0.25, 0.5, 1, 2, 5];
        var idx = 0;
        var bestDiff = Infinity;
        for (var pi = 0; pi < presets.length; pi++) {
            var diff = Math.abs(presets[pi] - state.time.speed);
            if (diff < bestDiff) {
                bestDiff = diff;
                idx = pi;
            }
        }
        if (e.key === '[') idx = Math.max(0, idx - 1);
        else idx = Math.min(presets.length - 1, idx + 1);
        window.SSG.time.setSpeed(presets[idx]);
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
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        cyclePlanet(e.key === 'ArrowRight' ? 1 : -1);
    } else if (e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        toggleCruise();
    }
}

// ========== 切换控制模式 ==========
function toggleControlMode() {
    if (state.controlMode === 'orbit') {
        state.controlMode = 'fly';
        state.controls.enabled = false;
        state.focusTarget = null;
        state.focusRef = null;
    } else {
        state.controlMode = 'orbit';
        state.controls.enabled = true;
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

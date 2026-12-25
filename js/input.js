import {state} from './state.js';
import {clampNum} from './data.js';
import {showContextMessage, hideContextMessage} from './assets.js';
import {resetView, cyclePlanet, toggleCruise, stopCruise, clearFocusSelection} from './focus.js';
import {stepTimeSpeed} from './time.js';
import {stopTour, isCompareMode, setCompareMode} from './tours.js';

var contextLostTimer = null;

// ========== 窗口大小调整 ==========
function onWindowResize() {
    if (!state.camera || !state.renderer) return;
    state.camera.aspect = window.innerWidth / window.innerHeight;
    state.camera.updateProjectionMatrix();
    state.renderer.setSize(window.innerWidth, window.innerHeight);
}

function dispatchFlyState() {
    window.dispatchEvent(
        new CustomEvent('ssg-fly-state', {
            detail: {active: state.controlMode === 'fly', enabled: state.controlMode === 'fly', mode: state.controlMode},
        }),
    );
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
    } else if ((e.key === 'r' || e.key === 'R') && state.controlMode !== 'fly') {
        // fly 模式下保留 KeyR 给 FlyControls 向上爬升，避免按键撞车被踢出飞行模式
        e.preventDefault();
        window.SSG.camera.resetView();
    } else if (e.key === 'g' || e.key === 'G') {
        e.preventDefault();
        if (window.SSG && window.SSG.gesture) {
            if (window.SSG.gesture.isEnabled()) window.SSG.gesture.disable();
            else window.SSG.gesture.enable();
        }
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

function exitFlyMode() {
    if (state.controlMode !== 'fly') return false;
    toggleControlMode();
    return true;
}

// ========== 切换控制模式（orbit <-> fly）==========
function toggleControlMode() {
    if (state.controlMode === 'orbit') {
        stopCruise();
        stopTour();
        if (isCompareMode()) setCompareMode(false);
        clearFocusSelection(false);
        state.controlMode = 'fly';
        if (state.controls) state.controls.enabled = false;
        resetFlyControlsState(state.flyControls);
        if (state.flyControls) state.flyControls.enabled = true;
        if (state.focusRing) state.focusRing.visible = false;
        dispatchFlyState();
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

        state.gesture.targetPos.copy(state.camera.position);
        state.gesture.targetLook.copy(state.controls.target);
        dispatchFlyState();
    }
}

function registerKeyboard() {
    window.addEventListener('keydown', onKeyDown);
    // 防止 FlyControls 在画布外或按钮上释放鼠标时丢失 pointerup 导致视角永久失控旋转
    window.addEventListener('pointerup', function () {
        if (state.controlMode === 'fly' && state.flyControls && state.flyControls.status > 0) {
            state.flyControls.status = 0;
            if (state.flyControls.moveState) {
                state.flyControls.moveState.yawLeft = 0;
                state.flyControls.moveState.pitchDown = 0;
            }
            if (typeof state.flyControls.updateRotationVector === 'function') {
                state.flyControls.updateRotationVector();
            }
        }
    });
    window.addEventListener('blur', function () {
        if (state.flyControls) resetFlyControlsState(state.flyControls);
    });
}

function registerResize() {
    window.addEventListener('resize', onWindowResize);
}

function registerContextLoss(renderer) {
    renderer.domElement.addEventListener('webglcontextlost', function (e) {
        e.preventDefault();
        state.contextLost = true;
        // 拒绝任何挂起中的截图请求，防止产出全黑废图
        if (state.capture && typeof state.capture.resolve === 'function') {
            var pending = state.capture;
            state.capture = null;
            pending.resolve(null);
        }
        window.dispatchEvent(new CustomEvent('ssg-context-lost'));
        var message =
            window.SSG_I18N && typeof window.SSG_I18N.t === 'function'
                ? window.SSG_I18N.t('error.contextLost')
                : '图形上下文丢失，正在恢复…';
        showContextMessage(message);

        if (contextLostTimer !== null) clearTimeout(contextLostTimer);
        contextLostTimer = setTimeout(function () {
            contextLostTimer = null;
            if (!state.contextLost) return;
            var isEn =
                window.SSG_I18N && typeof window.SSG_I18N.getLang === 'function' && window.SSG_I18N.getLang() === 'en';
            showContextMessage(
                message + (isEn ? ' Click anywhere to reload.' : ' 点击页面任意位置立即重新加载。'),
            );
            var reloadOnce = function () {
                window.removeEventListener('click', reloadOnce);
                window.location.reload();
            };
            window.addEventListener('click', reloadOnce, {once: true});
        }, 6000);
    });

    renderer.domElement.addEventListener('webglcontextrestored', function () {
        if (contextLostTimer !== null) {
            clearTimeout(contextLostTimer);
            contextLostTimer = null;
        }
        state.contextLost = false;
        state.contextRestoredAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
        state.quality.warmupUntil = state.contextRestoredAt + 2000;
        state.quality.lowStreak = 0;
        hideContextMessage();
        window.dispatchEvent(new CustomEvent('ssg-context-restored'));
        console.info('WebGL 上下文已恢复');
    });
}

export {registerKeyboard, registerResize, registerContextLoss, toggleControlMode, exitFlyMode};

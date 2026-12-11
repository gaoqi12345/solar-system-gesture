import {state} from './state.js';
import {setSpeed, togglePause, setPaused, toggleReverse, getSimDays, setScaleMode} from './time.js';
import {focusByName, getFocusedName, resetView, setCruise, toggleCruise, stopCruise, isCruising} from './focus.js';
import {TEXTURE_TIER} from './assets.js';
import {buildShareQuery} from './utils.js';

function getShareUrl() {
    var base = window.location.origin + window.location.pathname;
    var lang = window.SSG_I18N && typeof window.SSG_I18N.getLang === 'function' ? window.SSG_I18N.getLang() : null;
    var query = buildShareQuery({
        focus: getFocusedName(),
        cruise: isCruising(),
        scale: state.scale.mode,
        paused: state.time.paused,
        speed: state.time.speed,
        lang: lang === 'en' ? 'en' : null,
    });
    return query ? base + '?' + query : base;
}

// 截图：请求在下一帧 render 后读取画布（见 animate.js）
function captureFrame() {
    if (!state.renderer) return Promise.resolve(null);
    return new Promise(function (resolve) {
        state.capture = {resolve: resolve};
    });
}

function toggleFullscreen() {
    if (!document.fullscreenEnabled) return Promise.resolve(false);
    if (document.fullscreenElement) {
        return document.exitFullscreen().then(function () { return false; }).catch(function () { return false; });
    }
    return document.documentElement.requestFullscreen().then(function () { return true; }).catch(function () { return false; });
}
function installApi() {
    window.SSG = {
        time: {
            togglePause: togglePause,
            setPaused: setPaused,
            setSpeed: setSpeed,
            toggleReverse: toggleReverse,
            getState: function () {
                return {paused: state.time.paused, speed: state.time.speed, simDays: getSimDays()};
            },
        },
        camera: {focusByName: focusByName, getFocusedName: getFocusedName, resetView: resetView},
        cruise: {enable: function () { return setCruise(true); }, disable: stopCruise, toggle: toggleCruise, isEnabled: isCruising},
        capture: captureFrame,
        getShareUrl: getShareUrl,
        fullscreen: {
            isSupported: function () { return !!document.fullscreenEnabled; },
            isActive: function () { return !!document.fullscreenElement; },
            toggle: toggleFullscreen,
        },
        texture: {tier: TEXTURE_TIER},
        gesture: {
            enable: function () {
                if (window.ssgGesture && typeof window.ssgGesture.enable === 'function')
                    return Promise.resolve(window.ssgGesture.enable()).then(function (result) {
                        return result !== false;
                    });
                return Promise.resolve(false);
            },
            disable: function () {
                if (window.ssgGesture && typeof window.ssgGesture.disable === 'function') window.ssgGesture.disable();
            },
            isEnabled: function () {
                var gesture = window.ssgGesture;
                if (!gesture) return false;
                if (typeof gesture.isEnabled === 'function') return !!gesture.isEnabled();
                return !!(window.gestureState && window.gestureState.enabled);
            },
        },
        scale: {
            setMode: setScaleMode,
            getMode: function () {
                return state.scale.mode;
            },
            toggle: function () {
                setScaleMode(state.scale.mode === 'real' ? 'stylized' : 'real');
                return state.scale.mode;
            },
        },
    };
}
export {installApi};

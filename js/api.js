import {state} from './state.js';
import {setSpeed, togglePause, setPaused, toggleReverse, getSimDays, setScaleMode} from './time.js';
import {focusByName, resetView} from './focus.js';
import {TEXTURE_TIER} from './assets.js';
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
        camera: {focusByName: focusByName, resetView: resetView},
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

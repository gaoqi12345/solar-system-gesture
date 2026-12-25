import {state} from './state.js';
import {CONFIG} from './data.js';
import {
    setSpeed,
    togglePause,
    setPaused,
    toggleReverse,
    getSimDays,
    getSimEpochMs,
    setSimEpochMs,
    setScaleMode,
} from './time.js';
import {
    focusByName,
    getFocusedName,
    cyclePlanet,
    resetView,
    setCruise,
    toggleCruise,
    stopCruise,
    isCruising,
    setSurfaceView,
    toggleSurfaceView,
    isSurfaceView,
} from './focus.js';
import {exitFlyMode, toggleControlMode} from './input.js';
import {
    TOURS,
    startTour,
    stopTour,
    getActiveTour,
    setCompareMode,
    toggleCompareMode,
    isCompareMode,
} from './tours.js';
import {isAudioEnabled, setAudioEnabled, toggleAudio, playChime} from './audio.js';
import {isGyroSupported, isGyroEnabled, enableGyro, disableGyro, toggleGyro} from './gyro-control.js';
import {TEXTURE_TIER} from './assets.js';
import {buildShareQuery} from './utils.js';

var gestureModulePromise = null;

function ensureGestureModuleLoaded() {
    if (typeof window !== 'undefined' && window.ssgGesture) {
        return Promise.resolve(window.ssgGesture);
    }
    if (!gestureModulePromise) {
        gestureModulePromise = import('../gesture.js')
            .then(function () {
                return (typeof window !== 'undefined' && window.ssgGesture) || null;
            })
            .catch(function (err) {
                gestureModulePromise = null;
                throw err;
            });
    }
    return gestureModulePromise;
}

function getShareUrl() {
    var base = window.location.origin + window.location.pathname;
    var lang = window.SSG_I18N && typeof window.SSG_I18N.getLang === 'function' ? window.SSG_I18N.getLang() : 'zh';
    var activeTour = getActiveTour();
    var focusedName = getFocusedName();
    var cruising = isCruising();

    var ofs = null;
    var cam = null;
    if (!activeTour && !cruising && state.camera && state.controls) {
        var cp = state.camera.position;
        var ct = state.controls.target;
        if (focusedName && state.focusRef) {
            var anchor = state.focusRef.sun
                ? state.tmp.focusLive.set(0, 0, 0)
                : state.focusRef.planet
                  ? state.focusRef.planet.getWorldPosition(state.tmp.focusLive)
                  : ct;
            ofs = [cp.x - anchor.x, cp.y - anchor.y, cp.z - anchor.z];
        } else {
            cam = [cp.x, cp.y, cp.z, ct.x, ct.y, ct.z];
        }
    }

    var query = buildShareQuery({
        tour: activeTour ? activeTour.id : null,
        cruise: cruising,
        focus: focusedName,
        scale: state.scale.mode,
        paused: state.time.paused,
        speed: state.time.speed,
        epochMs: getSimEpochMs(),
        ofs: ofs,
        cam: cam,
        lang: lang,
    });
    return query ? base + '?' + query : base;
}

// 截图：请求在下一帧 render 后读取画布（上下文丢失时立即返回 null）
function captureFrame() {
    if (!state.renderer || state.contextLost) return Promise.resolve(null);
    return new Promise(function (resolve) {
        state.capture = {resolve: resolve};
    });
}

function toggleFullscreen() {
    if (!document.fullscreenEnabled) return Promise.resolve(false);
    if (document.fullscreenElement) {
        return document
            .exitFullscreen()
            .then(function () {
                return false;
            })
            .catch(function () {
                return false;
            });
    }
    return document.documentElement
        .requestFullscreen()
        .then(function () {
            return true;
        })
        .catch(function () {
            return false;
        });
}

function installApi() {
    window.SSG = {
        time: {
            togglePause: togglePause,
            setPaused: setPaused,
            setSpeed: setSpeed,
            toggleReverse: toggleReverse,
            getEpochMs: getSimEpochMs,
            setEpochMs: setSimEpochMs,
            setSimEpochMs: setSimEpochMs,
            getState: function () {
                return {
                    paused: state.time.paused,
                    speed: state.time.speed,
                    simDays: getSimDays(),
                    epochMs: getSimEpochMs(),
                };
            },
        },
        camera: {
            focusByName: focusByName,
            getFocusedName: getFocusedName,
            cyclePlanet: cyclePlanet,
            resetView: resetView,
            isSurfaceView: isSurfaceView,
            setSurfaceView: setSurfaceView,
            toggleSurfaceView: toggleSurfaceView,
            exitFlyMode: exitFlyMode,
            toggleFlyMode: toggleControlMode,
        },
        cruise: {
            enable: function () {
                return setCruise(true);
            },
            disable: stopCruise,
            toggle: toggleCruise,
            isEnabled: isCruising,
        },
        tours: {
            list: TOURS,
            start: startTour,
            startTour: startTour,
            stop: stopTour,
            stopTour: stopTour,
            getActive: getActiveTour,
            isActive: function () {
                return Boolean(getActiveTour());
            },
            toggleCompareMode: toggleCompareMode,
        },
        compare: {
            enable: function () {
                return setCompareMode(true);
            },
            disable: function () {
                return setCompareMode(false);
            },
            toggle: toggleCompareMode,
            isEnabled: isCompareMode,
        },
        audio: {
            enable: function () {
                return setAudioEnabled(true);
            },
            disable: function () {
                return setAudioEnabled(false);
            },
            toggle: toggleAudio,
            isEnabled: isAudioEnabled,
            playChime: playChime,
        },
        gyro: {
            isSupported: isGyroSupported,
            isEnabled: isGyroEnabled,
            enable: function () {
                if (!isGyroEnabled()) {
                    stopCruise();
                    stopTour();
                    if (window.ssgGesture && typeof window.ssgGesture.isEnabled === 'function' && window.ssgGesture.isEnabled()) {
                        window.ssgGesture.disable({remember: false});
                    }
                }
                return enableGyro();
            },
            disable: disableGyro,
            toggle: function () {
                if (isGyroEnabled()) {
                    disableGyro();
                    return Promise.resolve(false);
                }
                stopCruise();
                stopTour();
                if (window.ssgGesture && typeof window.ssgGesture.isEnabled === 'function' && window.ssgGesture.isEnabled()) {
                    window.ssgGesture.disable({remember: false});
                }
                return toggleGyro();
            },
        },
        capture: captureFrame,
        getShareUrl: getShareUrl,
        fullscreen: {
            isSupported: function () {
                return !!document.fullscreenEnabled;
            },
            isActive: function () {
                return !!document.fullscreenElement;
            },
            toggle: toggleFullscreen,
        },
        texture: {tier: TEXTURE_TIER},
        gesture: {
            enable: function () {
                if (isGyroEnabled()) disableGyro();
                return ensureGestureModuleLoaded()
                    .then(function (gesture) {
                        if (gesture && typeof gesture.enable === 'function') {
                            return Promise.resolve(gesture.enable()).then(function (result) {
                                return result !== false;
                            });
                        }
                        return false;
                    })
                    .catch(function () {
                        return false;
                    });
            },
            disable: function () {
                if (window.ssgGesture && typeof window.ssgGesture.disable === 'function') {
                    window.ssgGesture.disable();
                }
            },
            isEnabled: function () {
                var gesture = window.ssgGesture;
                if (!gesture) return false;
                if (typeof gesture.isEnabled === 'function') return !!gesture.isEnabled();
                return !!(window.gestureState && window.gestureState.enabled);
            },
            isInverted: function () {
                return Boolean(CONFIG.invertRot);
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

export {installApi, ensureGestureModuleLoaded, getShareUrl};

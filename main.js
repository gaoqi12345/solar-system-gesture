// three.js 0.165（ESM）+ 控制插件；window.THREE 供调试与工具脚本使用
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {FlyControls} from 'three/addons/controls/FlyControls.js';
window.THREE = THREE;
import {state} from './js/state.js';
import {CONFIG} from './js/data.js';
import {createSun, createLensFlare} from './js/sun.js';
import {createPlanets, createExtraBodies} from './js/planets.js';
import {createOrbits} from './js/orbits.js';
import {createAsteroidBelt} from './js/asteroids.js';
import {createStarField} from './js/stars.js';
import {createFocusRing} from './js/focus-ring.js';
import {addLights} from './js/lights.js';
import {registerKeyboard, registerResize, registerContextLoss} from './js/input.js';
import {registerPointerHandlers, stopCruise, clearFocusSelection} from './js/focus.js';
import {
    dispatchTimeState,
    dispatchScaleState,
    updateScaleMix,
    adjustCameraForScale,
    setSimEpochMs,
} from './js/time.js';
import {stopTour} from './js/tours.js';
import {
    showContextMessage,
    scheduleLoadingFallback,
    startProgressiveTextures,
    TEXTURE_TIER,
} from './js/assets.js';
import {startAnimation} from './js/animate.js';
import {installApi, ensureGestureModuleLoaded} from './js/api.js';

function t(key, vars) {
    return window.SSG_I18N && typeof window.SSG_I18N.t === 'function' ? window.SSG_I18N.t(key, vars) : key;
}

function showFatal(message) {
    showContextMessage(message);
}

// three.js r165 只支持 WebGL 2；提前探测，给出中英双语友好提示而不是抛异常
function supportsWebGL2() {
    try {
        var canvas = document.createElement('canvas');
        var context = canvas.getContext('webgl2');
        if (!context) return false;
        var lose = context.getExtension('WEBGL_lose_context');
        if (lose) lose.loseContext();
        return true;
    } catch (error) {
        return false;
    }
}

function parseNumberTuple(raw, expectedLen) {
    if (!raw || typeof raw !== 'string') return null;
    var parts = raw.split(',');
    if (parts.length !== expectedLen) return null;
    var nums = [];
    for (var i = 0; i < expectedLen; i++) {
        var n = parseFloat(parts[i]);
        if (!isFinite(n)) return null;
        nums.push(n);
    }
    return nums;
}

// 恢复完整可分享深链状态（历元时间 t / 比例档 scale / 倍速 speed_x / 暂停 paused / 导览 tour / 巡航 cruise / 天体或卫星聚焦 focus + 局部偏移 ofs / 自由机位 cam）
function applyUrlState() {
    var params = new URLSearchParams(window.location.search);

    var epochSecRaw = params.get('t');
    if (epochSecRaw !== null) {
        var epochSec = parseFloat(epochSecRaw);
        if (isFinite(epochSec)) {
            setSimEpochMs(epochSec * 1000);
        }
    }

    var speedRaw = params.get('speed_x');
    if (speedRaw !== null && window.SSG && window.SSG.time) {
        var sp = parseFloat(speedRaw);
        if (isFinite(sp) && sp !== 0) window.SSG.time.setSpeed(sp);
    }

    if (params.get('paused') === '1') {
        window.SSG.time.setPaused(true);
    }

    var tourId = params.get('tour');
    if (tourId && window.SSG && window.SSG.tours && window.SSG.tours.start(tourId)) {
        return;
    }

    if (params.get('cruise') === '1') {
        window.SSG.cruise.enable();
        return;
    }

    var focus = params.get('focus');
    if (focus && window.SSG && window.SSG.camera) {
        if (window.SSG.camera.focusByName(focus)) {
            var ofsTuple = parseNumberTuple(params.get('ofs'), 3);
            if (ofsTuple && state.focusRef && state.camera && state.controls) {
                var anchor = state.focusRef.sun
                    ? state.tmp.focusLive.set(0, 0, 0)
                    : state.focusRef.planet.getWorldPosition(state.tmp.focusLive);
                state.camera.position.set(
                    anchor.x + ofsTuple[0],
                    anchor.y + ofsTuple[1],
                    anchor.z + ofsTuple[2],
                );
                state.controls.target.copy(anchor);
                state.focusDistance = Math.hypot(ofsTuple[0], ofsTuple[1], ofsTuple[2]);
                state.controls.update();
                state.gesture.targetPos.copy(state.camera.position);
                state.gesture.targetLook.copy(state.controls.target);
            }
            return;
        }
    }

    var camTuple = parseNumberTuple(params.get('cam'), 6);
    if (camTuple && state.camera && state.controls) {
        state.camera.position.set(camTuple[0], camTuple[1], camTuple[2]);
        state.controls.target.set(camTuple[3], camTuple[4], camTuple[5]);
        state.controls.update();
        state.gesture.targetPos.copy(state.camera.position);
        state.gesture.targetLook.copy(state.controls.target);
    }
}

// 首屏按需懒加载 gesture.js：仅在回访已记住开启偏好或 URL 显式请求自动开启时，等首屏 512 贴图加载完成后再动态拉取
function scheduleLazyGestureAutoImport() {
    var params = new URLSearchParams(window.location.search);
    if (params.get('nogesture') === '1') return;
    if (params.get('cruise') === '1' || params.get('tour')) return;

    var prefOn = false;
    try {
        prefOn =
            localStorage.getItem('ssg-gesture') === 'on' ||
            localStorage.getItem('ssg-gesture-enabled') === '1';
    } catch (e) {
        prefOn = false;
    }
    var forcedByUrl = params.get('gesture') === '1' || params.get('autostart') === '1';
    if (!prefOn && !forcedByUrl) return;

    var loadWhenReady = function () {
        if (window.SSG && window.SSG.cruise && window.SSG.cruise.isEnabled()) return;
        if (window.SSG && window.SSG.tours && window.SSG.tours.isActive()) return;
        ensureGestureModuleLoaded().catch(function () { /* ignore */ });
    };

    if (window.__ssgSceneLoaded) {
        loadWhenReady();
    } else {
        window.addEventListener('ssg-load-done', loadWhenReady, {once: true});
    }
}

function init() {
    try {
        if (!supportsWebGL2()) {
            showFatal(t('error.webgl'));
            return;
        }
        state.scene = new THREE.Scene();
        state.scene.background = new THREE.Color(0x000005);
        state.camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 6000);
        state.camera.position.set(100, 50, 150);

        // 移动高分屏（512 贴图档且 DPR >= 2）关闭昂贵的硬件 MSAA，释放移动 GPU 填充率预算
        var useAntialias = !(TEXTURE_TIER === '512' && (window.devicePixelRatio || 1) >= 2);
        state.renderer = new THREE.WebGLRenderer({antialias: useAntialias});
        state.renderer.setSize(window.innerWidth, window.innerHeight);
        state.renderer.setPixelRatio(state.quality.levels[0]);
        if ('outputColorSpace' in state.renderer) state.renderer.outputColorSpace = THREE.SRGBColorSpace;
        registerContextLoss(state.renderer);
        document.getElementById('container').appendChild(state.renderer.domElement);

        state.controls = new OrbitControls(state.camera, state.renderer.domElement);
        state.controls.enableDamping = true;
        state.controls.dampingFactor = 0.05;
        state.controls.minDistance = 4;
        state.controls.maxDistance = 1800;
        state.controls.update();

        state.flyControls = new FlyControls(state.camera, state.renderer.domElement);
        state.flyControls.movementSpeed = 45;
        state.flyControls.rollSpeed = 0.2;
        state.flyControls.dragToLook = true;
        state.flyControls.autoForward = false;
        state.flyControls.enabled = false;

        state.raycaster = new THREE.Raycaster();
        state.mouse = new THREE.Vector2();
        registerKeyboard();
        registerPointerHandlers(state.renderer.domElement);

        addLights();
        createSun();
        createLensFlare();
        createPlanets();
        createExtraBodies();
        createOrbits();
        createStarField();
        createAsteroidBelt();
        createFocusRing();
        registerResize();

        state.controls.addEventListener('start', function () {
            stopCruise();
            stopTour();
            // 仅在显式右键/修饰键 PAN 平移时立即解除天体锁定；左键旋转与滚轮缩放均保留公转跟随
            if (state.isRightPanDragging && state.focusRef) {
                clearFocusSelection(true);
            }
        });

        scheduleLoadingFallback(10000);
        if (state.scale.mode === 'real') {
            updateScaleMix(0);
            adjustCameraForScale('real');
        }

        installApi();
        startProgressiveTextures(state.planets.concat(state.extraBodies));
        applyUrlState();
        scheduleLazyGestureAutoImport();
        dispatchTimeState();
        dispatchScaleState();
        startAnimation();

        if (new URLSearchParams(window.location.search).get('debug') === '1') {
            window.__ssgDebug = {
                planets: state.planets,
                extraBodies: state.extraBodies,
                camera: state.camera,
                renderer: state.renderer,
                scene: state.scene,
                controls: state.controls,
                sun: state.sun,
                config: CONFIG,
                flareGhosts: state.lensFlareSprites,
                flareSprites: state.flareSprites,
            };
        }
        console.log('太阳系初始化完成');
    } catch (error) {
        console.error('初始化错误:', error);
        showFatal(t('error.init', {message: error.message}));
    }
}

init();

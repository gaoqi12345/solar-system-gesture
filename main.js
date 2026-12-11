// three.js 0.165（ESM）+ 控制插件；window.THREE 供调试与工具脚本使用
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {FlyControls} from 'three/addons/controls/FlyControls.js';
window.THREE = THREE;
import {state} from './js/state.js';
import {CONFIG} from './js/data.js';
import {createSun, createLensFlare} from './js/sun.js';
import {createPlanets} from './js/planets.js';
import {createOrbits} from './js/orbits.js';
import {createAsteroidBelt} from './js/asteroids.js';
import {createStarField} from './js/stars.js';
import {createFocusRing} from './js/focus-ring.js';
import {addLights} from './js/lights.js';
import {registerKeyboard, registerResize, registerContextLoss} from './js/input.js';
import {registerPointerHandlers, dispatchFocusState} from './js/focus.js';
import {dispatchTimeState, dispatchScaleState, updateScaleMix, adjustCameraForScale} from './js/time.js';
import {showContextMessage, scheduleLoadingFallback} from './js/assets.js';
import {startAnimation} from './js/animate.js';
import {installApi} from './js/api.js';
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
// ?focus=Earth&paused=1&speed=2：可分享的初始视角
function applyUrlState() {
    var params = new URLSearchParams(window.location.search);
    var focus = params.get('focus');
    if (focus && window.SSG && window.SSG.camera) {
        var name = focus.charAt(0).toUpperCase() + focus.slice(1).toLowerCase();
        window.SSG.camera.focusByName(name);
    }
    var speedRaw = params.get('speed_x');
    if (speedRaw !== null && window.SSG && window.SSG.time) {
        var sp = parseFloat(speedRaw);
        if (isFinite(sp) && sp !== 0) window.SSG.time.setSpeed(sp);
    }
    if (params.get('paused') === '1') window.SSG.time.setPaused(true);
    if (params.get('cruise') === '1') window.SSG.cruise.enable();
}
function init() {
    try {
        if (!supportsWebGL2()) {
            showFatal(t('error.webgl'));
            return;
        }
        state.scene = new THREE.Scene();
        state.scene.background = new THREE.Color(0x000005);
        state.camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 3000);
        state.camera.position.set(100, 50, 150);
        state.renderer = new THREE.WebGLRenderer({antialias: true});
        state.renderer.setSize(window.innerWidth, window.innerHeight);
        state.renderer.setPixelRatio(state.quality.levels[0]);
        if ('outputColorSpace' in state.renderer) state.renderer.outputColorSpace = THREE.SRGBColorSpace;
        registerContextLoss(state.renderer);
        document.getElementById('container').appendChild(state.renderer.domElement);
        state.controls = new OrbitControls(state.camera, state.renderer.domElement);
        state.controls.enableDamping = true;
        state.controls.dampingFactor = 0.05;
        state.controls.minDistance = 6;
        state.controls.maxDistance = 1500;
        state.controls.update();
        state.flyControls = new FlyControls(state.camera, state.renderer.domElement);
        state.flyControls.movementSpeed = 40;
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
        createOrbits();
        createStarField();
        createAsteroidBelt();
        createFocusRing();
        registerResize();
        state.controls.addEventListener('start', function () {
            var hadFocus = Boolean(state.focusRef);
            state.focusRef = null;
            state.focusTarget = null;
            if (hadFocus) dispatchFocusState(null);
        });
        scheduleLoadingFallback(10000);
        // 初始为真实比例时，首帧前即对齐行星尺寸、轨道与相机取景距离
        if (state.scale.mode === 'real') {
            updateScaleMix(0);
            adjustCameraForScale('real');
        }
        installApi();
        applyUrlState();
        dispatchTimeState();
        dispatchScaleState();
        startAnimation();
        if (new URLSearchParams(window.location.search).get('debug') === '1')
            window.__ssgDebug = {
                planets: state.planets,
                camera: state.camera,
                renderer: state.renderer,
                scene: state.scene,
                controls: state.controls,
                sun: state.sun,
                config: CONFIG,
                flareGhosts: state.lensFlareSprites,
                flareSprites: state.flareSprites,
            };
        console.log('太阳系初始化完成');
    } catch (error) {
        console.error('初始化错误:', error);
        showFatal(t('error.init', {message: error.message}));
    }
}
init();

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
import {createStarField} from './js/stars.js';
import {createFocusRing} from './js/focus-ring.js';
import {addLights} from './js/lights.js';
import {registerKeyboard, registerResize, registerContextLoss} from './js/input.js';
import {registerPointerHandlers} from './js/focus.js';
import {dispatchTimeState, dispatchScaleState} from './js/time.js';
import {startAnimation} from './js/animate.js';
import {installApi} from './js/api.js';
function init() {
    try {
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
        state.controls.minDistance = 0;
        state.controls.maxDistance = 1500;
        state.controls.update();
        state.flyControls = new FlyControls(state.camera, state.renderer.domElement);
        state.flyControls.movementSpeed = 40;
        state.flyControls.rollSpeed = 0.2;
        state.flyControls.dragToLook = true;
        state.flyControls.autoForward = false;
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
        createFocusRing();
        registerResize();
        state.controls.addEventListener('start', function () {
            state.focusRef = null;
            state.focusTarget = null;
        });
        setTimeout(function () {
            var loading = document.getElementById('loading');
            if (loading) loading.style.display = 'none';
        }, 10000);
        installApi();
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
        var loading = document.getElementById('loading');
        if (loading) loading.textContent = '加载失败: ' + error.message;
    }
}
init();

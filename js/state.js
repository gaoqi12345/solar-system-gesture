import * as THREE from 'three';
import {getInitialScaleMode} from './data.js';
import {buildQualityLevels} from './utils.js';

var reducedMotion = false;
var reducedMotionMql = null;
try {
    reducedMotionMql = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    reducedMotion = Boolean(reducedMotionMql && reducedMotionMql.matches);
} catch (e) {}

var initialScaleMode = getInitialScaleMode();
var initialScaleMix = initialScaleMode === 'real' ? 1 : 0;

const state = {
    scene: null,
    camera: null,
    renderer: null,
    controls: null,
    flyControls: null,
    sun: null,
    sunVisualScale: 1,
    starField: null,
    focusRing: null,
    planets: [],
    extraBodies: [],
    asteroidBelt: null,
    orbitDots: [],
    orbitDotsMesh: null,
    orbitsLineSegments: null,
    extraOrbitLines: [],
    orbitRefs: [],
    sunGlows: [],
    lensFlareSprites: [],
    flareSprites: [],
    ghostPrevNdc: [],
    raycaster: null,
    mouse: null,
    controlMode: 'orbit',
    compareActive: false,
    contextLost: false,
    contextRestoredAt: 0,
    focusRef: null,
    focusTarget: null,
    focusDistance: null,
    focusScaleRadiusPrev: 0,
    focusRefPrev: null,
    focusPrevValid: false,
    isRightPanDragging: false,
    surfaceView: {
        enabled: false,
        lat: 0.28,
        lon: 0.35,
    },
    gesture: {
        lastSeq: -1,
        prevHands: 0,
        prevPinch: 0,
        prevType: 'unknown',
        moveHold: 0,
        lastPinchSelect: 0,
        lastVictoryCycle: 0,
        lastThumbsUp: 0,
        lastSwipe: 0,
        lastDial: 0,
        discreteTransitionAt: 0,
        signalsInited: false,
        wasActive: false,
        camInited: false,
        targetPos: new THREE.Vector3(),
        targetLook: new THREE.Vector3(),
    },
    time: {paused: false, speed: 1, clockMs: 0, epochMs: Date.now(), dispatchAt: 0},
    scale: {mode: initialScaleMode, mix: initialScaleMix, applied: initialScaleMix === 0 ? 0 : -1},
    cruise: {enabled: false, elapsed: 0, index: -1},
    capture: null,
    quality: {
        levels: buildQualityLevels(window.devicePixelRatio || 1),
        idx: 0,
        lowStreak: 0,
        highStreak: 0,
        warmupUntil: 0,
        disabled: new URLSearchParams(window.location.search).get('noadapt') === '1',
    },
    infoState: null,
    reducedMotion: reducedMotion,
    tmp: {
        sunNdc: new THREE.Vector3(),
        ghostPos: new THREE.Vector3(),
        labelWorld: new THREE.Vector3(),
        ringCenter: new THREE.Vector3(),
        moveDir: new THREE.Vector3(),
        offset: new THREE.Vector3(),
        focusLive: new THREE.Vector3(),
        focusOffset: new THREE.Vector3(),
        focusPrevLive: new THREE.Vector3(),
        focusMove: new THREE.Vector3(),
        moonScale: new THREE.Vector3(),
        prevControlsTarget: new THREE.Vector3(),
        surfaceNormal: new THREE.Vector3(),
        surfaceLook: new THREE.Vector3(),
        surfaceTangent: new THREE.Vector3(),
        dotMatrix: new THREE.Matrix4(),
    },
};

if (reducedMotionMql) {
    var onReducedMotionChange = function (event) {
        state.reducedMotion = Boolean(event && event.matches);
        if (state.controls && state.cruise && state.cruise.enabled) {
            state.controls.autoRotate = !state.reducedMotion;
        }
    };
    if (typeof reducedMotionMql.addEventListener === 'function') {
        reducedMotionMql.addEventListener('change', onReducedMotionChange);
    } else if (typeof reducedMotionMql.addListener === 'function') {
        reducedMotionMql.addListener(onReducedMotionChange);
    }
}

export {state, getInitialScaleMode};

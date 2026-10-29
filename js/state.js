import * as THREE from 'three';
function getInitialScaleMode() {
    var urlMode = new URLSearchParams(window.location.search).get('scale');
    if (urlMode === 'real' || urlMode === 'stylized') {
        try {
            localStorage.setItem('ssg-scale', urlMode);
        } catch (e) {}
        return urlMode;
    }
    try {
        if (localStorage.getItem('ssg-scale') === 'real') return 'real';
    } catch (e) {}
    return 'stylized';
}
var reducedMotion = false;
try {
    reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
} catch (e) {}
const state = {
    scene: null,
    camera: null,
    renderer: null,
    controls: null,
    flyControls: null,
    sun: null,
    starField: null,
    focusRing: null,
    planets: [],
    orbitDots: [],
    orbitRefs: [],
    sunGlows: [],
    lensFlareSprites: [],
    flareSprites: [],
    ghostPrevNdc: [],
    raycaster: null,
    mouse: null,
    controlMode: 'orbit',
    focusRef: null,
    focusTarget: null,
    focusRefPrev: null,
    focusPrevValid: false,
    gesture: {
        lastSeq: -1,
        prevHands: 0,
        prevPinch: 0,
        prevType: 'unknown',
        moveHold: 0,
        lastPinchSelect: 0,
        lastThumbsUp: 0,
        lastSwipe: 0,
        lastDial: 0,
        signalsInited: false,
        wasActive: false,
        camInited: false,
        targetPos: new THREE.Vector3(),
        targetLook: new THREE.Vector3(),
    },
    time: {paused: false, speed: 1, clockMs: 0, dispatchAt: 0},
    scale: {mode: getInitialScaleMode(), mix: 0, applied: 0},
    quality: {
        levels: [Math.min(window.devicePixelRatio || 1, 2), 1.5, 1],
        idx: 0,
        lowStreak: 0,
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
    },
};
export { state, getInitialScaleMode };

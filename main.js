// three.js 0.165（ESM）+ 控制插件；window.THREE 供调试与工具脚本使用
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { FlyControls } from 'three/addons/controls/FlyControls.js';
window.THREE = THREE;

// ========== 纹理资源（本地路径）==========
const TEXTURES = {
    sun: 'textures/2k_sun.jpg',
    mercury: 'textures/2k_mercury.jpg',
    venus: 'textures/2k_venus_surface.jpg',
    earth: 'textures/2k_earth_daymap.jpg',
    earthClouds: 'textures/2k_earth_clouds.jpg',
    earthNight: 'textures/2k_earth_nightmap.jpg',
    mars: 'textures/2k_mars.jpg',
    jupiter: 'textures/2k_jupiter.jpg',
    saturn: 'textures/2k_saturn.jpg',
    uranus: 'textures/2k_uranus.jpg',
    neptune: 'textures/2k_neptune.jpg'
};

// ========== 行星数据 ==========
const PLANETS = [
    { 
        name: 'Mercury', 
        texture: TEXTURES.mercury,
        size: 10, 
        distance: 60, 
        period: 1.2, 
        tilt: 0.03,
        rotationSpeed: 0.002
    },
    { 
        name: 'Venus', 
        texture: TEXTURES.venus,
        atmosphereColor: 0xffcc66,
        size: 10, 
        distance: 95, 
        period: 3.0, 
        tilt: 2.64,
        rotationSpeed: -0.0008
    },
    { 
        name: 'Earth', 
        texture: TEXTURES.earth,
        clouds: TEXTURES.earthClouds,
        atmosphereColor: 0x4488ff,
        size: 10, 
        distance: 130, 
        period: 5.0, 
        tilt: 0.41,
        rotationSpeed: 0.006
    },
    { 
        name: 'Mars', 
        texture: TEXTURES.mars,
        size: 10, 
        distance: 165, 
        period: 9.0, 
        tilt: 0.44,
        rotationSpeed: 0.006
    },
    { 
        name: 'Jupiter', 
        texture: TEXTURES.jupiter,
        size: 10, 
        distance: 200, 
        period: 11.86, 
        tilt: 0.05,
        rotationSpeed: 0.012
    },
    { 
        name: 'Saturn', 
        texture: TEXTURES.saturn,
        ring: true, // 土星环（顶点色绘制，不使用贴图）
        size: 10, 
        distance: 240, 
        period: 29.46, 
        tilt: 0.47,
        rotationSpeed: 0.01
    },
    { 
        name: 'Uranus', 
        texture: TEXTURES.uranus,
        size: 10, 
        distance: 280, 
        period: 84.01, 
        tilt: 1.71,
        rotationSpeed: 0.008
    },
    { 
        name: 'Neptune', 
        texture: TEXTURES.neptune,
        size: 10, 
        distance: 320, 
        period: 164.8, 
        tilt: 0.49,
        rotationSpeed: 0.007
    }
];

// 演示卫星数据（按轨道由内到外排列；显示值在创建场景时由真实数据换算）
const DEMO_MOONS = [
    { parent: 'Earth', name: 'Moon', nameCN: '月球', radiusKm: 1737.4, periodDays: 27.32, color: 0xb8b8b8 },
    { parent: 'Mars', name: 'Phobos', nameCN: '火卫一', radiusKm: 11.3, periodDays: 0.319, color: 0x6f6a63 },
    { parent: 'Mars', name: 'Deimos', nameCN: '火卫二', radiusKm: 6.2, periodDays: 1.263, color: 0x7a746c },
    { parent: 'Jupiter', name: 'Io', nameCN: '木卫一', radiusKm: 1821.6, periodDays: 1.769, color: 0xd8c06a },
    { parent: 'Jupiter', name: 'Europa', nameCN: '木卫二', radiusKm: 1560.8, periodDays: 3.551, color: 0xd9d4c8 },
    { parent: 'Jupiter', name: 'Ganymede', nameCN: '木卫三', radiusKm: 2634.1, periodDays: 7.155, color: 0xa89c8c },
    { parent: 'Jupiter', name: 'Callisto', nameCN: '木卫四', radiusKm: 2410.3, periodDays: 16.689, color: 0x6d6259 },
    { parent: 'Saturn', name: 'Titan', nameCN: '土卫六', radiusKm: 2574.7, periodDays: 15.945, color: 0xc98a3a },
    { parent: 'Neptune', name: 'Triton', nameCN: '海卫一', radiusKm: 1353.4, periodDays: -5.877, color: 0xc9b8b0 }
];
var DEMO_MOON_NAMES = DEMO_MOONS.reduce(function(result, moon) {
    if (!result[moon.parent]) result[moon.parent] = [];
    result[moon.parent].push(moon.nameCN);
    return result;
}, {});

// ========== 全局变量 ==========
let scene, camera, renderer, controls;
let sun, planets = [], starField;
var orbitRefs = []; // 按 PLANETS 下标保存轨道引用，便于比例档位切换
var scaleMix = 0; // 0=示意，1=真实
var scaleMode = 'stylized'; // 目标档位：'stylized' | 'real'
var scaleMixApplied = 0;

// 无障碍：系统开启「减少动态效果」时，相机过渡改为瞬时、关闭装饰性脉动
var reducedMotion = false;
try {
    reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
} catch (e) { /* 忽略不支持的环境 */ }

// 比例档位初始值：URL 优先，其次读取本地记忆
function getInitialScaleMode() {
    var urlMode = new URLSearchParams(window.location.search).get('scale');
    if (urlMode === 'real' || urlMode === 'stylized') {
        try { localStorage.setItem('ssg-scale', urlMode); } catch (e) { /* 忽略存储异常 */ }
        return urlMode;
    }
    try {
        var savedMode = localStorage.getItem('ssg-scale');
        if (savedMode === 'real') return 'real';
    } catch (e) { /* 忽略存储异常 */ }
    return 'stylized';
}
scaleMode = getInitialScaleMode();
var focusRing = null; // 当前聚焦目标的高亮环
// 自适应画质只降不升；可通过 ?noadapt=1 关闭
var QUALITY_LEVELS = [Math.min(window.devicePixelRatio || 1, 2), 1.5, 1];
var qualityIdx = 0;
var lowFpsStreak = 0;
var adaptDisabled = new URLSearchParams(window.location.search).get('noadapt') === '1';
var loadManager = new THREE.LoadingManager();
loadManager.onProgress = function(url, loaded, total) {
    window.dispatchEvent(new CustomEvent('ssg-load-progress', {
        detail: { loaded: loaded, total: total }
    }));
};
loadManager.onLoad = function() {
    var loading = document.getElementById('loading');
    if (loading) loading.style.display = 'none';
    window.dispatchEvent(new CustomEvent('ssg-load-done', { detail: {} }));
};
const textureLoader = new THREE.TextureLoader(loadManager);

function showContextMessage(text) {
    var loading = document.getElementById('loading');
    if (!loading) return;
    loading.style.display = 'block';
    loading.textContent = text;
}

function hideContextMessage() {
    var loading = document.getElementById('loading');
    if (!loading) return;
    loading.style.display = 'none';
}

// 自由飞行控制
let flyControls = null;
let controlMode = 'orbit'; // 'orbit' | 'fly'
let raycaster, mouse;
let focusTarget = null; // 平滑聚焦目标
var focusRef = null; // 当前持续跟随的目标（行星条目或太阳）
let sunGlows = []; // 太阳三层日晕引用
let lensFlareSprites = []; // 太阳镜头光晕的幽灵光斑（屏幕空间，animate 更新）
var flareSprites = []; // 太阳镜头光晕的统一 Sprite 引用（用于边缘淡出）
let ghostPrevNdc = []; // 幽灵光斑上一帧 NDC 位置（用于 lerp 平滑）
let orbitDots = []; // 轨道流动粒子（美化用，animate 更新位置）
const SUN_RADIUS = 20; // 太阳本体半径（与 createSun 一致）

// 手势控制状态
let gestureWasActive = false; // 上一帧手势是否激活（用于离开时重置）
let gestureTargetPos = new THREE.Vector3(); // 手势目标相机位置（lerp 平滑）
let gestureTargetLook = new THREE.Vector3(); // 手势目标看向点（lerp 平滑）
let gestureCamInited = false; // 首次使用手势时初始化目标
let gestureLastSeq = -1;      // 已消费的手势样本序号（同一检测样本不重复应用）
let gesturePrevHands = 0;     // 上一样本手数（变化时重置缩放基准，防跳变）
let gesturePrevPinch = 0;     // 上一样本掌心间距（双手缩放基准）
var gesturePrevType = 'unknown';
var gestureLastPinchSelect = 0;
var gestureLastThumbsUp = 0;
var gestureLastSwipe = 0;
var gestureLastDial = 0;
var gestureSignalsInited = false;

var timeState = { paused: false, speed: 1 };
var simClockMs = 0;
var SIM_SECONDS_PER_YEAR = 1000;
var timeStateDispatchAt = 0;
function simDelta(delta) {
    return timeState.paused ? 0 : delta * timeState.speed;
}

function getSimDays() {
    return simClockMs / 1000 / SIM_SECONDS_PER_YEAR * 365.25;
}

function dispatchTimeState(now) {
    window.dispatchEvent(new CustomEvent('ssg-time-state', {
        detail: {
            paused: timeState.paused,
            speed: timeState.speed,
            simDays: getSimDays()
        }
    }));
    timeStateDispatchAt = typeof now === 'number' ? now : performance.now();
}

// ========== 运行参数（URL 可覆盖，便于调参：?sens=3.5&speed=45）==========
function numParam(name, def) {
    var raw = new URLSearchParams(window.location.search).get(name);
    var n = raw === null ? NaN : parseFloat(raw);
    return isNaN(n) ? def : n;
}
function clampNum(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
}
var CONFIG = {
    rotSens: numParam('sens', 3.5),     // 手掌旋转灵敏度
    moveSpeed: numParam('speed', 45),   // 前进/后退速度（单位/秒）
    zoomRatioMin: 0.92,                 // 每个检测样本的缩放比下限（防跳变）
    zoomRatioMax: 1.08                  // 每个检测样本的缩放比上限
};

// 复用的临时对象（避免每帧分配触发 GC）
var _sunNdcVec = new THREE.Vector3();
var _ghostPosVec = new THREE.Vector3();
var _labelWorldVec = new THREE.Vector3();
var _ringCenterTmp = new THREE.Vector3();
var _moveDirVec = new THREE.Vector3();
var _offsetVec = new THREE.Vector3();
var _focusLiveVec = new THREE.Vector3();
var _focusOffsetVec = new THREE.Vector3();
var _focusPrevLiveVec = new THREE.Vector3();
var _focusMoveVec = new THREE.Vector3();
var _moonWorldScaleTmp = new THREE.Vector3();
var focusRefPrev = null;   // 上一次跟随的目标引用（切换时重置同步平移基准）
var focusPrevValid = false; // 是否已有上一帧的目标世界坐标

// ========== 纹理加载辅助函数 ==========
function loadTexture(path) {
    return new Promise(function(resolve) {
        if (!path) { resolve(null); return; }
        textureLoader.load(path, function(texture) {
            // 兼容旧版 Three.js（vendor 版为 r139 之前，走 encoding 分支）
            if (texture.colorSpace !== undefined) {
                texture.colorSpace = THREE.SRGBColorSpace;
            } else if (texture.encoding !== undefined) {
                texture.encoding = THREE.sRGBEncoding;
            }
            // 斜视角下更清晰（渲染器就绪后取最大各向异性）
            if (renderer && renderer.capabilities) {
                texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
            }
            resolve(texture);
        }, undefined, function() { resolve(null); });
    });
}

// ========== 初始化 ==========
function init() {
    try {
        // 场景
        scene = new THREE.Scene();
        scene.background = new THREE.Color(0x000005); // 更深的黑色背景

        // 相机
        camera = new THREE.PerspectiveCamera(
            50,
            window.innerWidth / window.innerHeight,
            0.1,
            3000
        );
        camera.position.set(100, 50, 150);

        // 渲染器
        renderer = new THREE.WebGLRenderer({ antialias: true });
        renderer.setSize(window.innerWidth, window.innerHeight);
        renderer.setPixelRatio(QUALITY_LEVELS[0]);
        // r152+ 颜色管理：输出 sRGB（默认值，显式声明便于排查）
        if ('outputColorSpace' in renderer) renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.domElement.addEventListener('webglcontextlost', function(e) {
            e.preventDefault();  // 允许浏览器恢复上下文
            showContextMessage('图形上下文丢失，正在恢复…（长时间无响应请刷新页面）');
        });
        renderer.domElement.addEventListener('webglcontextrestored', function() {
            hideContextMessage();
            console.info('WebGL 上下文已恢复');
        });
        document.getElementById('container').appendChild(renderer.domElement);

        // 控制器
        controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.dampingFactor = 0.05;
        controls.minDistance = 0;   // 允许穿过太阳
        controls.maxDistance = 1500;
        controls.update();

        // 自由飞行控制器
        flyControls = new FlyControls(camera, renderer.domElement);
        flyControls.movementSpeed = 40;   // 每秒移动距离（适配太阳系尺度）
        flyControls.rollSpeed = 0.2;
        flyControls.dragToLook = true;    // 按住鼠标拖拽才旋转视角
        flyControls.autoForward = false;

        // 射线检测（点击聚焦行星）
        raycaster = new THREE.Raycaster();
        mouse = new THREE.Vector2();

        // 事件监听
        window.addEventListener('keydown', onKeyDown);
        renderer.domElement.addEventListener('click', onClickCanvas);
        renderer.domElement.addEventListener('dblclick', onDblClickCanvas);

        // 添加灯光
        addLights();

        // 创建太阳（简单版本，先确保能显示）
        createSun();

        // 创建太阳镜头光晕
        createLensFlare();

        // 创建行星
        createPlanets();

        // 创建轨道线
        createOrbits();

        // 创建星空
        createStarField();

        // 创建聚焦目标高亮环
        createFocusRing();

        // 事件监听
        window.addEventListener('resize', onWindowResize);
        controls.addEventListener('start', function() {
            focusRef = null;
            focusTarget = null;
        });
        setTimeout(function() {
            var loading = document.getElementById('loading');
            if (loading) loading.style.display = 'none';
        }, 10000);
        dispatchTimeState();
        // 初始化完成后通知 UI 当前目标档位
        dispatchScaleState();

        // 开始动画
        animate();

        // 调参/调试钩子：?debug=1 时暴露场景对象，便于在控制台观察行星角度、相机与参数状态
        if (new URLSearchParams(window.location.search).get('debug') === '1') {
            window.__ssgDebug = {
                planets: planets, camera: camera, renderer: renderer,
                scene: scene, controls: controls, sun: sun, config: CONFIG,
                flareGhosts: lensFlareSprites, flareSprites: flareSprites
            };
        }

        console.log('太阳系初始化完成');
    } catch (error) {
        console.error('初始化错误:', error);
        var loading = document.getElementById('loading');
        if (loading) loading.textContent = '加载失败: ' + error.message;
    }
}

// ========== 噪声函数（用于火焰效果）==========
var noiseGLSL = `
    // Simplex 3D Noise
    vec4 permute(vec4 x){return mod(((x*34.0)+1.0)*x, 289.0);}
    vec4 taylorInvSqrt(vec4 r){return 1.79284291400159 - 0.85373472095314 * r;}
    
    float snoise(vec3 v){ 
        const vec2 C = vec2(1.0/6.0, 1.0/3.0);
        const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
        vec3 i  = floor(v + dot(v, C.yyy));
        vec3 x0 = v - i + dot(i, C.xxx);
        vec3 g = step(x0.yzx, x0.xyz);
        vec3 l = 1.0 - g;
        vec3 i1 = min(g.xyz, l.zxy);
        vec3 i2 = max(g.xyz, l.zxy);
        vec3 x1 = x0 - i1 + C.xxx;
        vec3 x2 = x0 - i2 + C.yyy;
        vec3 x3 = x0 - D.yyy;
        i = mod(i, 289.0);
        vec4 p = permute(permute(permute(
            i.z + vec4(0.0, i1.z, i2.z, 1.0))
            + i.y + vec4(0.0, i1.y, i2.y, 1.0))
            + i.x + vec4(0.0, i1.x, i2.x, 1.0));
        float n_ = 1.0/7.0;
        vec3 ns = n_ * D.wyz - D.xzx;
        vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
        vec4 x_ = floor(j * ns.z);
        vec4 y_ = floor(j - 7.0 * x_);
        vec4 x = x_ * ns.x + ns.yyyy;
        vec4 y = y_ * ns.x + ns.yyyy;
        vec4 h = 1.0 - abs(x) - abs(y);
        vec4 b0 = vec4(x.xy, y.xy);
        vec4 b1 = vec4(x.zw, y.zw);
        vec4 s0 = floor(b0)*2.0 + 1.0;
        vec4 s1 = floor(b1)*2.0 + 1.0;
        vec4 sh = -step(h, vec4(0.0));
        vec4 a0 = b0.xzyw + s0.xzyw*sh.xxyy;
        vec4 a1 = b1.xzyw + s1.xzyw*sh.zzww;
        vec3 p0 = vec3(a0.xy,h.x);
        vec3 p1 = vec3(a0.zw,h.y);
        vec3 p2 = vec3(a1.xy,h.z);
        vec3 p3 = vec3(a1.zw,h.w);
        vec4 norm = taylorInvSqrt(vec4(dot(p0,p0), dot(p1,p1), dot(p2,p2), dot(p3,p3)));
        p0 *= norm.x;
        p1 *= norm.y;
        p2 *= norm.z;
        p3 *= norm.w;
        vec4 m = max(0.6 - vec4(dot(x0,x0), dot(x1,x1), dot(x2,x2), dot(x3,x3)), 0.0);
        m = m * m;
        return 42.0 * dot(m*m, vec4(dot(p0,x0), dot(p1,x1), dot(p2,x2), dot(p3,x3)));
    }
`;

// ========== 日晕渐变着色器（中心亮 → 边缘淡） ==========
var glowVertexShader = `
    varying vec3 vNormal;
    varying vec3 vViewDir;
    void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vNormal = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
    }
`;

var glowFragmentShader = `
    uniform vec3 glowColor;
    uniform float baseOpacity;
    varying vec3 vNormal;
    varying vec3 vViewDir;
    void main() {
        // facing：正对相机（球心方向）≈1，边缘 ≈0
        float facing = abs(dot(normalize(vViewDir), normalize(vNormal)));
        // 中心亮、周边渐变淡化（指数越大衰减越快）
        float alpha = baseOpacity * pow(facing, 1.3);
        // 中心偏亮白，边缘偏本色
        vec3 col = mix(glowColor, glowColor * 1.4 + vec3(0.25), pow(facing, 0.5));
        gl_FragColor = vec4(col, alpha);
    }
`;

function createGlowMaterial(color, baseOpacity) {
    return new THREE.ShaderMaterial({
        uniforms: {
            glowColor: { value: new THREE.Color(color) },
            baseOpacity: { value: baseOpacity }
        },
        vertexShader: glowVertexShader,
        fragmentShader: glowFragmentShader,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.BackSide
    });
}

// ========== 创建太阳 ==========
function createSun() {
    var geometry = new THREE.SphereGeometry(20, 128, 128);
    
    // 太阳 - 使用真实纹理
    var sunMaterial = new THREE.MeshBasicMaterial({
        color: 0xffdd44
    });
    
    sun = new THREE.Mesh(geometry, sunMaterial);
    scene.add(sun);
    
    // 加载太阳真实纹理
    loadTexture(TEXTURES.sun).then(function(texture) {
        if (!texture) return;
        sun.material.map = texture;
        sun.material.needsUpdate = true;
    });

    // 内层日晕（渐变：中心亮、边缘淡）
    var innerGlowGeometry = new THREE.SphereGeometry(22, 32, 32);
    var innerGlowMaterial = createGlowMaterial(0xffcc55, 0.6);
    var innerGlow = new THREE.Mesh(innerGlowGeometry, innerGlowMaterial);
    innerGlow.name = 'sunInnerGlow';
    scene.add(innerGlow);
    sunGlows.push(innerGlow);

    // 外层日晕（渐变：中心亮、边缘淡）
    var outerGlowGeometry = new THREE.SphereGeometry(26, 32, 32);
    var outerGlowMaterial = createGlowMaterial(0xff8833, 0.4);
    var outerGlow = new THREE.Mesh(outerGlowGeometry, outerGlowMaterial);
    outerGlow.name = 'sunOuterGlow';
    scene.add(outerGlow);
    sunGlows.push(outerGlow);
    
    // 最外层光晕（渐变：中心亮、边缘淡）
    var farGlowGeometry = new THREE.SphereGeometry(32, 32, 32);
    var farGlowMaterial = createGlowMaterial(0xff6622, 0.25);
    var farGlow = new THREE.Mesh(farGlowGeometry, farGlowMaterial);
    farGlow.name = 'sunFarGlow';
    scene.add(farGlow);
    sunGlows.push(farGlow);
}

// ========== 太阳镜头光晕（Lens Flare） ==========
function createLensFlare() {
    // 生成径向渐变纹理
    function makeGlowTexture(size, stops) {
        var c = document.createElement('canvas');
        c.width = size;
        c.height = size;
        var ctx = c.getContext('2d');
        var g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
        for (var i = 0; i < stops.length; i++) {
            g.addColorStop(stops[i][0], stops[i][1]);
        }
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, size, size);
        return new THREE.CanvasTexture(c);
    }

    // 主光晕（太阳中心大渐变，随太阳移动）
    var mainGlow = new THREE.Sprite(new THREE.SpriteMaterial({
        map: makeGlowTexture(256, [
            [0, 'rgba(255,250,230,1)'],
            [0.15, 'rgba(255,230,170,0.7)'],
            [0.4, 'rgba(255,180,90,0.3)'],
            [1, 'rgba(255,120,40,0)']
        ]),
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false
    }));
    mainGlow.scale.set(90, 90, 1);
    scene.add(mainGlow);
    flareSprites.push({ sprite: mainGlow, baseOpacity: 1 });

    // 十字光芒（4 条细长光带，绕视线轴旋转 45° 分布）
    for (var i = 0; i < 4; i++) {
        var ray = new THREE.Sprite(new THREE.SpriteMaterial({
            map: makeGlowTexture(256, [
                [0, 'rgba(255,255,255,0.9)'],
                [0.1, 'rgba(255,240,200,0.5)'],
                [0.4, 'rgba(255,200,120,0.1)'],
                [1, 'rgba(255,180,100,0)']
            ]),
            transparent: true,
            opacity: 0.35,
            blending: THREE.AdditiveBlending,
            depthWrite: false
        }));
        ray.scale.set(50, 220, 1);
        // 注意：Sprite 的对象旋转会被渲染器忽略，旋转必须设在材质上
        ray.material.rotation = i * Math.PI / 4;
        scene.add(ray);
        flareSprites.push({ sprite: ray, baseOpacity: 0.35 });
    }

    // 幽灵光斑（ghost flares，屏幕空间：位于屏幕中心到太阳连线的反向延长线）
    // animate 中根据太阳屏幕投影位置更新
    var ghostColors = ['rgba(255,140,60,', 'rgba(120,200,255,', 'rgba(255,220,120,'];
    var ghostSizes = [18, 10, 7];
    for (var i = 0; i < 3; i++) {
        var ghost = new THREE.Sprite(new THREE.SpriteMaterial({
            map: makeGlowTexture(128, [
                [0, ghostColors[i] + '0.6)'],
                [1, ghostColors[i] + '0)']
            ]),
            transparent: true,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            depthTest: false
        }));
        ghost.scale.set(ghostSizes[i], ghostSizes[i], 1);
        ghost.visible = false;
        scene.add(ghost);
        lensFlareSprites.push(ghost);
        flareSprites.push({ sprite: ghost, baseOpacity: 1 });
        ghostPrevNdc.push(new THREE.Vector2(999, 999)); // 初始值远离屏幕中心，首帧不插值
    }
}

// ========== 土星环材质 ==========
// 环亮度 = 0.4 + 0.6 * max(0, dot(环径向方向, 环中心→太阳方向))，与原 CPU 逐顶点计算一致，
// 改为顶点着色器计算：CPU 每帧只需更新 uRingCenter 一个 uniform，避免重写全部顶点色并上传
function createRingMaterial() {
    return new THREE.ShaderMaterial({
        uniforms: {
            uRingCenter: { value: new THREE.Vector3() }
        },
        vertexShader: `
            attribute vec3 ringColor;
            uniform vec3 uRingCenter;
            varying vec3 vColor;
            varying float vBrightness;
            void main() {
                vColor = ringColor;
                vec4 worldPos = modelMatrix * vec4(position, 1.0);
                vec2 dir = worldPos.xz - uRingCenter.xz;
                vec2 lightDir = -uRingCenter.xz;
                float lenD = length(dir);
                float lenL = length(lightDir);
                float dotv = 0.0;
                if (lenD > 0.001 && lenL > 0.001) {
                    dotv = dot(dir / lenD, lightDir / lenL);
                }
                vBrightness = 0.4 + 0.6 * max(0.0, dotv);
                gl_Position = projectionMatrix * viewMatrix * worldPos;
            }
        `,
        fragmentShader: `
            varying vec3 vColor;
            varying float vBrightness;
            void main() {
                gl_FragColor = vec4(vColor * vBrightness, 0.85);
            }
        `,
        side: THREE.DoubleSide,
        transparent: true
    });
}

// ========== 创建行星 ==========
// 按当前母星显示半径计算卫星轨道半径（单位：母星半径）
function getMoonOrbitRadius(size, count, index) {
    // 轨道带：2.0 ~ clamp(50/size, 4.0, 4.6) 个母星半径。
    // 内边界 2.0 保证卫星与行星表面有明确净空；上边界至少 4.0，避免大行星下卫星挤成一团；
    // 因此「50 单位本地气泡」只在 size ≤ 约 11 时生效，真实档木星（size≈27）卫星实际可达约 109 单位。
    var lo = 2.0;
    var hi = Math.max(lo * 2.0, Math.min(4.6, 50 / size));
    var t = count === 1 ? 0.65 : index / (count - 1);
    return lo * Math.pow(hi / lo, t);
}

// 创建卫星系统：容器与行星同级，避免卫星跟随行星自转
function createMoonSystem(data, geometry) {
    var moonData = DEMO_MOONS.filter(function(moon) { return moon.parent === data.name; });
    var moonSystem = new THREE.Object3D();
    moonSystem.position.x = data.distance;
    moonSystem.scale.setScalar(data.size);
    var moons = [];
    if (moonData.length === 0) return { system: null, moons: moons };

    var parentReal = PLANET_REAL_DATA[data.name];
    var parentRadiusKm = parentReal ? parentReal.radiusKm : 6371;
    var previousPeriodSec = 0;

    moonData.forEach(function(moon, index) {
        var ratio = clampNum(0.42 * Math.pow(moon.radiusKm / parentRadiusKm, 0.35), 0.10, 0.30);
        var orbitRadius = getMoonOrbitRadius(data.size, moonData.length, index);
        var periodSec = Math.max(6, Math.abs(moon.periodDays) / 365.25 * 1000);
        if (periodSec <= previousPeriodSec) periodSec = previousPeriodSec * 1.15;
        periodSec = Math.min(90, periodSec);
        previousPeriodSec = periodSec;
        if (moon.periodDays < 0) periodSec = -periodSec;

        // 卫星轨道线使用单位圆，再由轨道半径缩放；moonSystem 再按母星尺寸缩放
        var points = [];
        for (var i = 0; i <= 64; i++) {
            var angle = (i / 64) * Math.PI * 2;
            points.push(new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle)));
        }
        var orbitLine = new THREE.Line(
            new THREE.BufferGeometry().setFromPoints(points),
            new THREE.LineBasicMaterial({ color: 0x8899bb, transparent: true, opacity: 0.18 })
        );
        orbitLine.scale.setScalar(orbitRadius);
        moonSystem.add(orbitLine);

        var moonPivot = new THREE.Object3D();
        moonPivot.rotation.y = Math.random() * Math.PI * 2;
        var moonMesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({
            color: moon.color,
            roughness: 0.9,
            metalness: 0.02
        }));
        moonMesh.scale.setScalar(ratio);
        moonMesh.position.x = orbitRadius;
        moonMesh.userData.moon = {
            name: moon.nameCN,
            nameEN: moon.name,
            parent: data.name,
            radiusKm: moon.radiusKm,
            periodDays: moon.periodDays
        };
        moonPivot.add(moonMesh);
        moonSystem.add(moonPivot);
        moons.push({
            name: moon.nameCN,
            pivot: moonPivot,
            mesh: moonMesh,
            orbitLine: orbitLine,
            orbitRadius: orbitRadius,
            periodSec: periodSec,
            ratio: ratio,
            color: moon.color
        });
    });
    return { system: moonSystem, moons: moons };
}

function createPlanets() {
    var geometry = new THREE.SphereGeometry(1, 32, 32);
    var moonGeometry = new THREE.SphereGeometry(1, 16, 16);

    PLANETS.forEach(function(data) {
        // 轨道容器（随机起始角，避免八颗行星初始排成一条线）
        var pivot = new THREE.Object3D();
        pivot.rotation.y = Math.random() * Math.PI * 2;
        scene.add(pivot);

        // 行星材质 - 按类型差异化
        // 气态巨行星（木星/土星/天王星/海王星）：表面光滑、有光泽
        // 岩石行星（水星/金星/地球/火星）：表面粗糙
        var isGasGiant = (data.name === 'Jupiter' || data.name === 'Saturn' ||
                          data.name === 'Uranus' || data.name === 'Neptune');
        var material = new THREE.MeshStandardMaterial({
            roughness: isGasGiant ? 0.6 : 0.9,
            metalness: isGasGiant ? 0.2 : 0.05
        });

        // 创建行星
        var planet = new THREE.Mesh(geometry, material);
        planet.scale.setScalar(data.size);
        planet.position.x = data.distance;
        planet.rotation.z = data.tilt;
        pivot.add(planet);

        // 加载纹理
        if (data.texture) {
            loadTexture(data.texture).then(function(texture) {
                if (!texture) return;
                planet.material.map = texture;
                planet.material.needsUpdate = true;
            });
        }

        // 地球夜晚灯光（emissiveMap 显示城市灯光，夜晚面自发光）
        if (data.name === 'Earth' && TEXTURES.earthNight) {
            loadTexture(TEXTURES.earthNight).then(function(texture) {
                if (!texture) return;
                material.emissiveMap = texture;
                material.emissive = new THREE.Color(0xffcc66); // 暖色城市灯光
                material.emissiveIntensity = 0.9;
                material.needsUpdate = true;
            });
        }

        // 云层（地球）
        var cloudsMesh = null;
        if (data.clouds) {
            var cloudsGeometry = new THREE.SphereGeometry(1.02, 32, 32);
            var cloudsMaterial = new THREE.MeshBasicMaterial({
                transparent: true,
                opacity: 0.3,
                side: THREE.DoubleSide
            });
            cloudsMesh = new THREE.Mesh(cloudsGeometry, cloudsMaterial);
            cloudsMesh.scale.setScalar(data.size);
            cloudsMesh.position.x = data.distance;
            cloudsMesh.rotation.z = data.tilt;
            pivot.add(cloudsMesh);

            loadTexture(data.clouds).then(function(texture) {
                if (!texture) return;
                cloudsMesh.material.map = texture;
                cloudsMesh.material.needsUpdate = true;
            });
        }

        // 大气层（地球、金星）- Fresnel 边缘发光着色器
        var atmosphereMesh = null;
        if (data.atmosphereColor) {
            var atmosphereGeometry = new THREE.SphereGeometry(1.08, 48, 48);
            var atmosphereMaterial = new THREE.ShaderMaterial({
                uniforms: {
                    atmColor: { value: new THREE.Color(data.atmosphereColor) },
                    intensity: { value: 3.0 }
                },
                vertexShader: `
                    varying vec3 vNormal;
                    varying vec3 vViewDir;
                    void main() {
                        vec4 worldPos = modelMatrix * vec4(position, 1.0);
                        vNormal = normalize(mat3(modelMatrix) * normal);
                        vViewDir = normalize(cameraPosition - worldPos.xyz);
                        gl_Position = projectionMatrix * viewMatrix * worldPos;
                    }
                `,
                fragmentShader: `
                    uniform vec3 atmColor;
                    uniform float intensity;
                    varying vec3 vNormal;
                    varying vec3 vViewDir;
                    void main() {
                        float fresnel = pow(1.0 - abs(dot(vViewDir, vNormal)), intensity);
                        gl_FragColor = vec4(atmColor, fresnel);
                    }
                `,
                transparent: true,
                side: THREE.FrontSide,
                blending: THREE.AdditiveBlending,
                depthWrite: false
            });
            atmosphereMesh = new THREE.Mesh(atmosphereGeometry, atmosphereMaterial);
            atmosphereMesh.scale.setScalar(data.size);
            atmosphereMesh.position.x = data.distance;
            atmosphereMesh.rotation.z = data.tilt;
            pivot.add(atmosphereMesh);
        }

        // 土星环（内外两圈 + 卡西尼缝，顶点色 + 着色器光照）
        var ringMaterial = null;
        if (data.ring) {
            function createRing(innerR, outerR, colorInner, colorMid, colorOuter) {
                var geo = new THREE.RingGeometry(innerR, outerR, 128);
                var pos = geo.attributes.position;
                var colors = new Float32Array(pos.count * 3);
                var span = outerR - innerR;
                for (var i = 0; i < pos.count; i++) {
                    var px = pos.getX(i), pz = pos.getZ(i);
                    var d = Math.sqrt(px * px + pz * pz);
                    var t = (d - innerR) / span; // 0=内侧 1=外侧
                    var c;
                    if (t < 0.5) {
                        var f = t / 0.5;
                        c = new THREE.Color().lerpColors(colorInner, colorMid, f);
                    } else {
                        var f = (t - 0.5) / 0.5;
                        c = new THREE.Color().lerpColors(colorMid, colorOuter, f);
                    }
                    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
                }
                geo.setAttribute('ringColor', new THREE.BufferAttribute(colors, 3));
                return geo;
            }
            ringMaterial = createRingMaterial();
            // 内环
            var innerGeo = createRing(1.02, 1.22,
                new THREE.Color(0x664430), new THREE.Color(0xddbb77), new THREE.Color(0x886644));
            var innerRing = new THREE.Mesh(innerGeo, ringMaterial);
            innerRing.rotation.x = Math.PI / 2;
            planet.add(innerRing);
            // 外环
            var outerGeo = createRing(1.28, 1.50,
                new THREE.Color(0x775533), new THREE.Color(0xccaa66), new THREE.Color(0x554430));
            var outerRing = new THREE.Mesh(outerGeo, ringMaterial);
            outerRing.rotation.x = Math.PI / 2;
            planet.add(outerRing);
        }

        // 名称标签（行星上方，跟随轨道移动，始终面向相机）
        var label = createLabel(data.name);
        label.position.set(data.distance, data.size + 3, 0);
        pivot.add(label);

        var moonInfo = createMoonSystem(data, moonGeometry);
        if (moonInfo.system) pivot.add(moonInfo.system);

        planets.push({
            index: planets.length,
            pivot: pivot,
            planet: planet,
            clouds: cloudsMesh,
            atmosphere: atmosphereMesh,
            ringMaterial: ringMaterial,
            ringInner: innerRing || null,
            ringOuter: outerRing || null,
            label: label,
            moonSystem: moonInfo.system,
            moons: moonInfo.moons,
            data: data,
            stylizedSize: data.size,
            displaySize: data.size, // 当前显示半径（比例档过渡时更新；不再改写 PLANETS 数据）
            stylizedDistance: data.distance,
            // 真实档参数只计算一次，避免动画帧中重复 Math.pow
            realSize: (function() {
                var real = PLANET_REAL_DATA[data.name];
                return real ? clampNum(10 * Math.pow(real.radiusKm / 6371, 0.42), 4, 70) : data.size;
            })(),
            realDistance: (function() {
                var real = PLANET_REAL_DATA[data.name];
                return real ? 70 * Math.pow(real.distAU, 0.5) : data.distance;
            })(),
            // 每秒速率（按 60fps 标定，animate 中乘 delta 使用，保证与帧率无关）
            orbitRadPerSec: (2 * Math.PI) / (data.period * TIME_SCALE) * 60,
            spinPerSec: data.rotationSpeed * 60,
            cloudPerSec: data.rotationSpeed * 1.1 * 60
        });
    });
}

// ========== 行星名称标签 ==========
// 中文名映射
const PLANET_NAMES_CN = {
    Sun: '太阳', Mercury: '水星', Venus: '金星', Earth: '地球', Mars: '火星',
    Jupiter: '木星', Saturn: '土星', Uranus: '天王星', Neptune: '海王星'
};

// 创建名称标签（Sprite + CanvasTexture，始终面向相机）
function planetDisplayName(name) {
    return window.SSG_I18N.getLang() === 'zh' ? (PLANET_NAMES_CN[name] || name) : name;
}

function drawLabelText(canvas, text) {
    var ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // 文字阴影 + 白色文字
    ctx.font = 'bold 40px "Microsoft YaHei", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.9)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetX = 2;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(text, 128, 32);
}

function createLabel(name) {
    var displayName = planetDisplayName(name);
    var canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    drawLabelText(canvas, displayName);

    var texture = new THREE.CanvasTexture(canvas);
    texture.needsUpdate = true;

    var material = new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        depthTest: false // 标签始终可见（穿透显示，便于识别）
    });

    var sprite = new THREE.Sprite(material);
    sprite.scale.set(18, 4.5, 1);
    sprite.userData.canvas = canvas;
    sprite.userData.text = displayName;
    return sprite;
}

function refreshPlanetLabels() {
    planets.forEach(function(item) {
        var label = item.label;
        if (!label || !label.userData || !label.userData.canvas) return;
        var displayName = planetDisplayName(item.data.name);
        drawLabelText(label.userData.canvas, displayName);
        label.material.map.needsUpdate = true;
        label.userData.text = displayName;
    });
}

// ========== 创建轨道线 ==========
function createOrbits() {
    PLANETS.forEach(function(data, planetIndex) {
        var points = [];
        var segments = 128;

        for (var i = 0; i <= segments; i++) {
            var angle = (i / segments) * Math.PI * 2;
            points.push(new THREE.Vector3(
                Math.cos(angle) * data.distance,
                0,
                Math.sin(angle) * data.distance
            ));
        }

        var geometry = new THREE.BufferGeometry().setFromPoints(points);

        // 底层：柔和暗光（模拟发光外扩）
        var orbitBase = new THREE.Line(geometry, new THREE.LineBasicMaterial({
            color: 0x223355,
            transparent: true,
            opacity: 0.15
        }));
        scene.add(orbitBase);

        // 上层：清晰亮线
        var orbitLine = new THREE.Line(geometry, new THREE.LineBasicMaterial({
            color: 0x6688cc,
            transparent: true,
            opacity: 0.45
        }));
        scene.add(orbitLine);

        orbitRefs[planetIndex] = {
            base: orbitBase,
            line: orbitLine,
            dot: null
        };

        // 流动亮点（小发光粒子沿轨道匀速移动）
        var dotGeo = new THREE.SphereGeometry(0.35, 8, 8);
        var dotMat = new THREE.MeshBasicMaterial({
            color: 0xffcc66,
            transparent: true,
            opacity: 0.9
        });
        var dot = new THREE.Mesh(dotGeo, dotMat);
        var dotAngle = Math.random() * Math.PI * 2;
        dot.position.set(
            Math.cos(dotAngle) * data.distance,
            0,
            Math.sin(dotAngle) * data.distance
        );
        scene.add(dot);

        orbitRefs[planetIndex].dot = dot;

        orbitDots[planetIndex] = {
            mesh: dot,
            distance: data.distance,
            angle: dotAngle,
            speed: 0.08 + Math.random() * 0.06 // 每行星不同速度
        };
    });
}

// ========== 创建星空 ==========
function createStarField() {
    var starsGeometry = new THREE.BufferGeometry();
    var starCount = 15000;
    var positions = new Float32Array(starCount * 3);

    for (var i = 0; i < starCount; i++) {
        var i3 = i * 3;
        var radius = 600 + Math.random() * 800;
        var theta = Math.random() * Math.PI * 2;
        var phi = Math.acos(2 * Math.random() - 1);

        positions[i3] = radius * Math.sin(phi) * Math.cos(theta);
        positions[i3 + 1] = radius * Math.sin(phi) * Math.sin(theta);
        positions[i3 + 2] = radius * Math.cos(phi);
    }

    starsGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    var starsMaterial = new THREE.PointsMaterial({
        color: 0xffffff,
        size: 0.5,
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
        sizeAttenuation: true
    });

    starField = new THREE.Points(starsGeometry, starsMaterial);
    scene.add(starField);
}

// ========== 创建聚焦目标高亮环 ==========
function createFocusRing() {
    var geometry = new THREE.RingGeometry(1.14, 1.21, 64);
    var material = new THREE.MeshBasicMaterial({
        color: 0x66ccff,
        transparent: true,
        opacity: 0.4,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending
    });
    focusRing = new THREE.Mesh(geometry, material);
    focusRing.visible = false;
    scene.add(focusRing);
}

// ========== 添加灯光 ==========
function addLights() {
    // 太阳点光源 - 更强的光
    // r155+ 采用物理光照（decay 默认 2），场景尺度大，这里显式 decay:0 保持恒定照明
    var pointLight = new THREE.PointLight(0xffffff, 3.0, 2000, 0);
    pointLight.position.set(0, 0, 0);
    scene.add(pointLight);

    // 暖色调补光
    var warmLight = new THREE.PointLight(0xffaa44, 1.0, 1000, 0);
    warmLight.position.set(0, 0, 0);
    scene.add(warmLight);

    // 微弱环境光
    var ambientLight = new THREE.AmbientLight(0x333344, 0.4);
    scene.add(ambientLight);
}

// ========== 窗口大小调整 ==========
function onWindowResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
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
            var diff = Math.abs(presets[pi] - timeState.speed);
            if (diff < bestDiff) { bestDiff = diff; idx = pi; }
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
    }
}

// ========== 切换控制模式 ==========
function toggleControlMode() {
    if (controlMode === 'orbit') {
        controlMode = 'fly';
        controls.enabled = false;
        focusTarget = null;
        focusRef = null;
    } else {
        controlMode = 'orbit';
        controls.enabled = true;
    }
}

// ========== 行星信息面板 ==========
var planetInfoEl = document.getElementById('planet-info');
var planetInfoNameEl = document.getElementById('planet-info-name');
// 行星真实天文数据（AU / 地球年 / km）
var PLANET_REAL_DATA = {
    Mercury: { distAU: 0.387, periodY: 0.241, radiusKm: 2440,   massKg: '3.30×10²³',  moons: 0, type: '岩石行星' },
    Venus:   { distAU: 0.723, periodY: 0.615, radiusKm: 6052,   massKg: '4.87×10²⁴',  moons: 0, type: '岩石行星' },
    Earth:   { distAU: 1.000, periodY: 1.000, radiusKm: 6371,   massKg: '5.97×10²⁴',  moons: 1, type: '岩石行星' },
    Mars:    { distAU: 1.524, periodY: 1.881, radiusKm: 3390,   massKg: '6.42×10²³',  moons: 2, type: '岩石行星' },
    Jupiter: { distAU: 5.203, periodY: 11.86, radiusKm: 69911,  massKg: '1.90×10²⁷',  moons: 95, type: '气态巨行星' },
    Saturn:  { distAU: 9.537, periodY: 29.46, radiusKm: 58232,  massKg: '5.68×10²⁶',  moons: 146, type: '气态巨行星' },
    Uranus:  { distAU: 19.19, periodY: 84.01, radiusKm: 25362,  massKg: '8.68×10²⁵',  moons: 28, type: '冰巨行星' },
    Neptune: { distAU: 30.07, periodY: 164.8, radiusKm: 24622,  massKg: '1.02×10²⁶',  moons: 16, type: '冰巨行星' }
};

function dispatchScaleState() {
    window.dispatchEvent(new CustomEvent('ssg-scale-state', {
        detail: { mode: scaleMode }
    }));
}

function setScaleMode(mode) {
    if (mode !== 'stylized' && mode !== 'real') return;
    scaleMode = mode;
    try { localStorage.setItem('ssg-scale', mode); } catch (e) { /* 忽略存储异常 */ }
    adjustCameraForScale(mode);
    dispatchScaleState();
}

// 档位切换时按"最外轨道"比例同步相机距离，保持大致相同的取景范围
// （示意档 320 → 真实档约 384，比例 1.2；手势模式下同步调整手势目标位置）
function adjustCameraForScale(mode) {
    if (!camera || !controls || planets.length === 0) return;
    var outerStylized = 0;
    var outerReal = 0;
    planets.forEach(function(item) {
        if (item.stylizedDistance > outerStylized) outerStylized = item.stylizedDistance;
        if (item.realDistance > outerReal) outerReal = item.realDistance;
    });
    if (outerStylized <= 0 || outerReal <= 0) return;
    var ratio = mode === 'real' ? outerReal / outerStylized : outerStylized / outerReal;
    camera.position.sub(controls.target).multiplyScalar(ratio).add(controls.target);
    if (gestureWasActive) {
        gestureTargetPos.sub(gestureTargetLook).multiplyScalar(ratio).add(gestureTargetLook);
    }
}

// 应用行星、轨道的平滑比例过渡；到达目标后不再逐帧写入
function updateScaleMix(delta) {
    var target = scaleMode === 'real' ? 1 : 0;
    if (scaleMix !== target) {
        scaleMix += (target - scaleMix) * Math.min(1, 3 * delta);
        if (Math.abs(scaleMix - target) < 0.0001) scaleMix = target;
    }
    if (scaleMix === scaleMixApplied) return;

    planets.forEach(function(item) {
        var size = item.stylizedSize + (item.realSize - item.stylizedSize) * scaleMix;
        var dist = item.stylizedDistance + (item.realDistance - item.stylizedDistance) * scaleMix;
        item.displaySize = size;
        item.planet.scale.setScalar(size);
        item.planet.position.x = dist;
        if (item.clouds) {
            item.clouds.scale.setScalar(size);
            item.clouds.position.x = dist;
        }
        if (item.atmosphere) {
            item.atmosphere.scale.setScalar(size);
            item.atmosphere.position.x = dist;
        }
        // 轨道半径需随母星显示尺寸重算；ratio、周期和颜色保持不变
        item.moons.forEach(function(moon, moonIndex) {
            var orbitRadius = getMoonOrbitRadius(size, item.moons.length, moonIndex);
            moon.orbitRadius = orbitRadius;
            moon.mesh.position.x = orbitRadius;
            moon.orbitLine.scale.setScalar(orbitRadius);
        });
        if (item.moonSystem) {
            item.moonSystem.position.x = dist;
            item.moonSystem.scale.setScalar(size);
        }
        item.label.position.set(dist, size + 3, 0);

        var orbit = orbitRefs[item.index];
        if (orbit) {
            var orbitScale = dist / PLANETS[item.index].distance;
            orbit.base.scale.setScalar(orbitScale);
            orbit.line.scale.setScalar(orbitScale);
            var dotInfo = orbitDots[item.index];
            if (dotInfo) {
                dotInfo.distance = dist;
                dotInfo.mesh.position.set(Math.cos(dotInfo.angle) * dist, 0, Math.sin(dotInfo.angle) * dist);
            }
        }
    });
    scaleMixApplied = scaleMix;
}

// 太阳数据（简介 + 关键参数）
var SUN_DATA = {
    name: 'Sun',
    type: '恒星（黄矮星 / G 型主序星）',
    radiusKm: 696340,
    massKg: '1.989×10³⁰',
    surfaceTempC: '约 5500',
    ageY: '约 46 亿年',
    intro: '太阳是太阳系的中心天体，质量占太阳系总质量的 99.86%，' +
           '核心进行着氢聚变反应，不断向外辐射光和热，是地球生命赖以生存的能量来源。'
};

// 体积相当于多少个地球（按体积比 (半径/地球半径)³，地球半径 6371 km）
function formatEarthTimes(radiusKm) {
    var vol = Math.pow(radiusKm / 6371, 3);
    if (vol >= 100) return Math.round(vol).toLocaleString();
    if (vol >= 1) return vol.toFixed(1);
    return vol.toFixed(2);
}

var planetInfoDetailsEl = document.getElementById('planet-info-details');
var planetInfoCloseEl = document.getElementById('planet-info-close');
var infoState = null;

function t(key, vars) {
    return window.SSG_I18N.t(key, vars);
}

function renderSunInfo() {
    var diameter = (SUN_DATA.radiusKm * 2).toLocaleString();
    planetInfoDetailsEl.innerHTML =
        t('sun.intro') + '<br><br>' +
        t('info.type') + ': ' + t('sun.type') + '<br>' +
        t('sun.diameter') + ': ' + t('sun.diameterValue', { n: diameter }) + '<br>' +
        t('sun.mass') + ': ' + SUN_DATA.massKg + ' ' + t('unit.kg') + '<br>' +
        t('sun.temp') + ': ' + t('sun.tempValue') + '<br>' +
        t('sun.age') + ': ' + t('sun.ageValue') + '<br>' +
        t('sun.compare', { n: Math.round(SUN_DATA.radiusKm * 2 / 12742) });
}

function showPlanetInfo(data) {
    infoState = data.name === 'Sun' ? { kind: 'sun' } : { kind: 'planet', data: data };
    if (!planetInfoEl) return;
    planetInfoNameEl.textContent = planetDisplayName(data.name);
    if (data.name === 'Sun') {
        renderSunInfo();
    } else {
        var info = PLANET_REAL_DATA[data.name];
        if (info) {
            var typeKey = data.name === 'Jupiter' || data.name === 'Saturn'
                ? 'type.gas'
                : (data.name === 'Uranus' || data.name === 'Neptune' ? 'type.ice' : 'type.rocky');
            var periodText = info.periodY < 1
                ? Math.round(info.periodY * 365.25) + ' ' + t('unit.days')
                : info.periodY + ' ' + t('unit.years');
            var demoMoons = DEMO_MOONS.filter(function(moon) { return moon.parent === data.name; });
            var demoMoonText = demoMoons.map(function(moon) {
                return window.SSG_I18N.getLang() === 'zh' ? moon.nameCN : moon.name;
            }).join(window.SSG_I18N.getLang() === 'zh' ? '、' : ', ');
            var demoMoonNote = window.SSG_I18N.getLang() === 'zh'
                ? '（' + t('info.exaggerated') + '）'
                : ' (' + t('info.exaggerated') + ')';
            planetInfoDetailsEl.innerHTML =
                t('info.type') + ': ' + t(typeKey) + '<br>' +
                t('info.distance') + ': ' + info.distAU + ' AU（' + (info.distAU * 149597870.7).toFixed(0).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + ' ' + t('unit.km') + '）<br>' +
                t('info.period') + ': ' + periodText + '<br>' +
                t('info.radius') + ': ' + info.radiusKm.toLocaleString() + ' ' + t('unit.km') + '<br>' +
                t('info.mass') + ': ' + info.massKg + ' ' + t('unit.kg') + '<br>' +
                t('info.moons') + ': ' + info.moons + '<br>' +
                (demoMoons.length ? t('info.demoMoons') + ': ' + demoMoonText + demoMoonNote + '<br>' : '') +
                t('info.sizeEarths', { n: formatEarthTimes(info.radiusKm) });
        } else {
            planetInfoDetailsEl.innerHTML =
                t('info.distance') + ': ' + data.distance + ' ' + t('unit.km') + '<br>' +
                t('info.period') + ': ' + data.period + ' ' + t('unit.years') + '<br>' +
                t('info.radius') + ': ' + data.size + ' ' + t('unit.km');
        }
    }
    planetInfoEl.style.display = 'block';
}

function showMoonInfo(moonMeta) {
    infoState = { kind: 'moon', meta: moonMeta };
    if (!planetInfoEl) return;
    var lang = window.SSG_I18N.getLang();
    planetInfoNameEl.textContent = lang === 'zh' ? moonMeta.name : moonMeta.nameEN;
    var parentName = planetDisplayName(moonMeta.parent);
    var periodText = moonMeta.periodDays < 2
        ? (moonMeta.periodDays * 24).toFixed(1) + ' ' + t('unit.hours')
        : moonMeta.periodDays + ' ' + t('unit.days');
    planetInfoDetailsEl.innerHTML =
        t('info.moonOf', { parent: parentName }) + '<br>' +
        t('info.radius') + ': ' + moonMeta.radiusKm.toLocaleString(lang === 'zh' ? 'zh-CN' : 'en-US') + ' ' + t('unit.km') + '<br>' +
        t('info.period') + ': ' + periodText + '<br>' +
        t('info.note') + ': ' + t('info.exaggerated');
    planetInfoEl.style.display = 'block';
}

function hidePlanetInfo() {
    infoState = null;
    if (planetInfoEl) planetInfoEl.style.display = 'none';
}

window.addEventListener('ssg-lang-state', function() {
    refreshPlanetLabels();
    if (!infoState || !planetInfoEl || planetInfoEl.style.display === 'none') return;
    if (infoState.kind === 'sun') showPlanetInfo(SUN_DATA);
    else if (infoState.kind === 'planet') showPlanetInfo(infoState.data);
    else if (infoState.kind === 'moon') showMoonInfo(infoState.meta);
});

// ========== V 手势：显示相机前方最近行星信息 ==========
var gestureInfoShown = false; // 面板是否由 V 手势显示（松手/切换手势时立即隐藏）
var _gestureDirVec = new THREE.Vector3(); // 相机朝向（复用，避免每帧 GC）
var _gestureToVec = new THREE.Vector3(); // 相机→行星向量
var _gestureNdcVec = new THREE.Vector3(); // 行星世界坐标 / NDC 投影
var gestureInfoLastUpdate = 0;
// 取相机前方（且在画面内）距离最近的一颗行星或太阳
function findNearestInFront() {
    // 节流：0.4s 内不重复刷新，防止面板内容闪烁
    camera.getWorldDirection(_gestureDirVec);
    var best = null;
    var bestDist = Infinity;
    for (var i = 0; i < planets.length; i++) {
        var item = planets[i];
        item.planet.getWorldPosition(_gestureNdcVec);
        // 前方判定：相机→行星 与 相机朝向 点积 > 0（排除身后行星）
        _gestureToVec.copy(_gestureNdcVec).sub(camera.position);
        if (_gestureDirVec.dot(_gestureToVec) <= 0) continue;
        // 画面内判定：投影到 NDC，落在 [-1,1]×[-1,1] 且 z<1
        _gestureNdcVec.project(camera);
        if (_gestureNdcVec.z > 1 || _gestureNdcVec.x < -1 || _gestureNdcVec.x > 1 || _gestureNdcVec.y < -1 || _gestureNdcVec.y > 1) continue;
        var d = _gestureToVec.lengthSq();
        if (d < bestDist) {
            bestDist = d;
            best = { item: item };
        }
    }
    // 太阳也参与"前方最近目标"（朝太阳比 V 手势时可见其简介）
    if (sun) {
        sun.getWorldPosition(_gestureNdcVec);
        _gestureToVec.copy(_gestureNdcVec).sub(camera.position);
        if (_gestureDirVec.dot(_gestureToVec) > 0) {
            _gestureNdcVec.project(camera);
            if (_gestureNdcVec.z <= 1 && _gestureNdcVec.x >= -1 && _gestureNdcVec.x <= 1 && _gestureNdcVec.y >= -1 && _gestureNdcVec.y <= 1) {
                var ds = _gestureToVec.lengthSq();
                if (ds < bestDist) {
                    bestDist = ds;
                    best = { sun: true };
                }
            }
        }
    }
    return best;
}

function showNearestPlanetInfo(now) {
    if (!planetInfoEl) return;
    if (now - gestureInfoLastUpdate < 400) return;
    gestureInfoLastUpdate = now;
    var hit = findNearestInFront();
    if (hit) showPlanetInfo(hit.sun ? SUN_DATA : hit.item.data);
    else hidePlanetInfo();
}

if (planetInfoCloseEl) {
    planetInfoCloseEl.addEventListener('click', hidePlanetInfo);
}

// ========== 点击聚焦行星 ==========
function onClickCanvas(e) {
    if (controlMode !== 'orbit') return;
    // 手势接管相机时忽略点击聚焦，避免两套相机逻辑互相拉扯
    if (window.gestureState && window.gestureState.enabled) return;

    mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
    mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;

    raycaster.setFromCamera(mouse, camera);

    var planetMeshes = planets.map(function(item) { return item.planet; });
    planets.forEach(function(item) {
        item.moons.forEach(function(moon) { planetMeshes.push(moon.mesh); });
    });
    if (sun) planetMeshes.push(sun); // 太阳也可点击查看简介
    var intersects = raycaster.intersectObjects(planetMeshes);

    if (intersects.length > 0) {
        var hit = intersects[0].object;
        focusTarget = hit.getWorldPosition(new THREE.Vector3());
        // 卫星优先判断：卫星与母星都在拾取列表中
        if (hit.userData && hit.userData.moon) {
            focusRef = {
                planet: hit,
                displaySize: hit.getWorldScale(_moonWorldScaleTmp).x
            };
            showMoonInfo(hit.userData.moon);
            return;
        }
        // 太阳：直接显示简介
        if (hit === sun) {
            focusRef = { sun: true };
            showPlanetInfo(SUN_DATA);
            return;
        }
        // 找到对应行星数据并显示信息面板
        for (var i = 0; i < planets.length; i++) {
            if (planets[i].planet === hit) {
                focusRef = planets[i];
                showPlanetInfo(planets[i].data);
                break;
            }
        }
    } else {
        hidePlanetInfo();
        focusRef = null;
        focusTarget = null;
    }
}

// ========== 双击回到太阳 ==========
function onDblClickCanvas(e) {
    resetView();
}

function resetView() {
    if (controlMode === 'fly') toggleControlMode();
    focusRef = null;
    focusTarget = new THREE.Vector3(0, 0, 0);
    hidePlanetInfo();
}

function focusByName(name) {
    if (name === 'Sun') {
        if (controlMode === 'fly') toggleControlMode();
        focusRef = { sun: true };
        focusTarget = new THREE.Vector3(0, 0, 0);
        showPlanetInfo(SUN_DATA);
        return true;
    }
    for (var i = 0; i < planets.length; i++) {
        if (planets[i].data.name === name) {
            if (controlMode === 'fly') toggleControlMode();
            focusRef = planets[i];
            focusTarget = planets[i].planet.getWorldPosition(new THREE.Vector3());
            showPlanetInfo(planets[i].data);
            return true;
        }
    }
    return false;
}

// 按轨道顺序切换聚焦目标（+1 下一个，-1 上一个）；从太阳或未聚焦开始则从第一个行星起
function cyclePlanet(direction) {
    if (planets.length === 0) return false;
    var currentIndex = -1;
    for (var i = 0; i < planets.length; i++) {
        if (focusRef === planets[i]) {
            currentIndex = i;
            break;
        }
    }
    var targetIndex;
    if (currentIndex < 0) {
        targetIndex = 0;
    } else {
        var step = direction > 0 ? 1 : -1;
        targetIndex = (currentIndex + step + planets.length) % planets.length;
    }
    return focusByName(planets[targetIndex].data.name);
}

// 时间倍速按预置档位步进（包含倒放档）
function stepTimeSpeed(direction) {
    if (direction === 0) return;
    var presets = [-5, -2, -1, -0.25, 0.25, 0.5, 1, 2, 5];
    var state = window.SSG.time.getState();
    var current = state.speed;
    var nearestIndex = 0;
    var bestDiff = Infinity;
    for (var i = 0; i < presets.length; i++) {
        var diff = Math.abs(presets[i] - current);
        if (diff < bestDiff) {
            bestDiff = diff;
            nearestIndex = i;
        }
    }
    var nextIndex = direction > 0 ? nearestIndex + 1 : nearestIndex - 1;
    if (nextIndex < 0 || nextIndex >= presets.length) return;
    window.SSG.time.setSpeed(presets[nextIndex]);
}

// ========== 动画循环 ==========
var TIME_SCALE = 200;
var prevTime = performance.now();
// FPS 统计
var fpsFrameCount = 0;
var fpsTimer = 0;
var fpsEl = document.getElementById('fps');

function animate() {
    requestAnimationFrame(animate);

    var now = performance.now();
    var delta = Math.min((now - prevTime) / 1000, 0.1); // 限制 delta 防止 tab 切换后跳变
    prevTime = now;
    var time = now * 0.001;
    simClockMs += simDelta(delta) * 1000;
    if (!timeState.paused && now - timeStateDispatchAt >= 500) {
        dispatchTimeState(now);
    }

    // 行星比例平滑过渡（太阳及其光晕完全不参与）
    updateScaleMix(delta);

    // FPS 统计（每 0.5 秒更新一次显示）
    fpsFrameCount++;
    fpsTimer += delta;
    if (fpsTimer >= 0.5) {
        var fps = Math.round(fpsFrameCount / fpsTimer);
        if (fpsEl) fpsEl.textContent = 'FPS: ' + fps;
        // 自适应画质只降不升；?noadapt=1 关闭，避免低帧率设备持续抖动
        if (!adaptDisabled) {
            if (fps < 40) lowFpsStreak++;
            else lowFpsStreak = 0;
            if (lowFpsStreak >= 6 && qualityIdx < 2) {
                qualityIdx++;
                renderer.setPixelRatio(QUALITY_LEVELS[qualityIdx]);
                lowFpsStreak = 0;
                console.info('自适应画质: pixelRatio -> ' + QUALITY_LEVELS[qualityIdx]);
                window.dispatchEvent(new CustomEvent('ssg-quality-state', {
                    detail: { pixelRatio: QUALITY_LEVELS[qualityIdx], level: qualityIdx }
                }));
            }
        }
        fpsFrameCount = 0;
        fpsTimer = 0;
    }

    // 太阳自转和光晕脉动
    if (sun) {
        // 0.0005/帧 @60fps → 0.03/秒（与帧率无关）
        sun.rotation.y += 0.03 * simDelta(delta);
        
        // 相机进入太阳内部时淡出日晕（避免遮挡视线）
        var camDist = camera.position.length();
        var glowFade = camDist < SUN_RADIUS ? camDist / SUN_RADIUS : 1.0;
        glowFade = Math.max(glowFade, 0.0);

        sunGlows.forEach(function(glow, idx) {
            // 恒定亮度（去掉脉动，避免闪烁刺眼）
            var base = [0.55, 0.35, 0.2][idx];
            glow.material.uniforms.baseOpacity.value = base * glowFade;
        });
    }

    // 行星运动（速率已按 60fps 标定为"每秒"，乘 delta 后与帧率无关）
    planets.forEach(function(item) {
        // 公转
        item.pivot.rotation.y += item.orbitRadPerSec * simDelta(delta);

        // 自转
        item.planet.rotation.y += item.spinPerSec * simDelta(delta);

        // 云层独立旋转
        if (item.clouds) {
            item.clouds.rotation.y += item.cloudPerSec * simDelta(delta);
        }

        // 卫星公转（使用模拟时间，负周期表示逆行）
        item.moons.forEach(function(moon) {
            moon.pivot.rotation.y += (Math.PI * 2 / moon.periodSec) * simDelta(delta);
        });

        // 土星环光照：只更新环中心（世界坐标）uniform，亮度在顶点着色器计算
        if (item.ringMaterial) {
            item.ringMaterial.uniforms.uRingCenter.value.copy(item.planet.getWorldPosition(_ringCenterTmp));
        }

        // 标签保持恒定屏幕尺寸，并在近距离/远距离淡出，减少视线干扰
        var labelWorld = item.label.getWorldPosition(_labelWorldVec);
        var labelDistance = camera.position.distanceTo(labelWorld);
        var labelSize = clampNum(labelDistance * 0.06, 3.5, 34);
        item.label.scale.set(labelSize, labelSize * 0.25, 1);
        var labelAlpha = clampNum((labelDistance - 25) / 20, 0, 1) *
            clampNum((1200 - labelDistance) / 400, 0, 1);
        item.label.material.opacity = labelAlpha;
        item.label.visible = labelAlpha > 0.02;
    });

    // 星空缓慢旋转（0.00005/帧 @60fps）
    if (starField) {
        starField.rotation.y += 0.003 * simDelta(delta);
    }

    // 轨道流动粒子
    orbitDots.forEach(function(od) {
        od.angle += od.speed * simDelta(delta);
        od.mesh.position.set(
            Math.cos(od.angle) * od.distance,
            0,
            Math.sin(od.angle) * od.distance
        );
    });

    // 手势状态（提前获取：聚焦平滑与控制器更新都要用）
    var gs = window.gestureState;
    var useGesture = !!(gs && gs.ready && gs.enabled);

    // 聚焦目标平滑过渡（浏览模式；手势接管时暂停，避免两套相机目标互相拉扯）
    if (controlMode === 'orbit' && !useGesture) {
        if (focusRef) {
            var liveFocus = focusRef.sun ? _focusLiveVec.set(0, 0, 0) : focusRef.planet.getWorldPosition(_focusLiveVec);
            if (focusRef !== focusRefPrev) {
                focusRefPrev = focusRef;
                focusPrevValid = false;
            }
            // 先把相机与目标随行星同步平移：行星公转很快，若只做径向修正，
            // "沿视线方向"的位移会把距离稳态值抬高（d* = 期望距离 + c/f），无法收敛到目标距离
            if (focusPrevValid) {
                _focusMoveVec.copy(liveFocus).sub(_focusPrevLiveVec);
                camera.position.add(_focusMoveVec);
                controls.target.add(_focusMoveVec);
            }
            _focusPrevLiveVec.copy(liveFocus);
            focusPrevValid = true;

            controls.target.lerp(liveFocus, reducedMotion ? 1 : Math.min(1, 20 * delta));
            if (!focusTarget) focusTarget = new THREE.Vector3();
            focusTarget.copy(liveFocus);

            var focusRadius = focusRef.sun ? SUN_RADIUS : (focusRef.displaySize || focusRef.data.size);
            if (focusRing) {
                focusRing.visible = true;
                focusRing.position.copy(liveFocus);
                focusRing.quaternion.copy(camera.quaternion);
                focusRing.scale.setScalar(focusRadius);
                focusRing.material.opacity = reducedMotion ? 0.42 : 0.34 + 0.18 * Math.sin(performance.now() * 0.004);
            }
            var focusLen = _focusOffsetVec.copy(camera.position).sub(liveFocus).length();
            if (focusLen > 0.001) {
                var desiredLen = focusRadius * 5;
                var newLen = focusLen + (desiredLen - focusLen) * (reducedMotion ? 1 : Math.min(1, 6 * delta));
                camera.position.copy(liveFocus).add(_focusOffsetVec.multiplyScalar(newLen / focusLen));
            }
        } else {
            focusRefPrev = null;
            focusPrevValid = false;
            if (focusRing) focusRing.visible = false;
            if (focusTarget) {
                controls.target.lerp(focusTarget, reducedMotion ? 1 : Math.min(1, 6 * delta));
            }
        }
    }

    if (useGesture) {
        if (controls.enabled) controls.enabled = false;
        // 首次激活：初始化目标位置（避免从远处跳过来）
        if (!gestureCamInited) {
            gestureTargetPos.copy(camera.position);
            gestureTargetLook.copy(controls.target);
            gestureCamInited = true;
        }
        applyGestureControl(gs);
        // V 手势激活期间显示最近行星信息；切换手势立即隐藏
        if (gs.gestureType === 'two') {
            gestureInfoShown = true;
        } else if (gestureInfoShown) {
            gestureInfoShown = false;
            hidePlanetInfo();
        }
        // lerp 平滑（模仿 OrbitControls 阻尼感）
        var gLerp = Math.min(1, 8 * delta); // ~0.13 at 60fps
        camera.position.lerp(gestureTargetPos, gLerp);
        controls.target.lerp(gestureTargetLook, gLerp);
        camera.lookAt(controls.target);
        gestureWasActive = true;
    } else {
        // 手势刚离开时重置基准状态，避免下次激活跳变
        if (gestureWasActive) {
            gestureLastSeq = -1;
            gesturePrevHands = 0;
            gesturePrevPinch = 0;
            gesturePrevType = 'unknown';
            gestureSignalsInited = false;
            gestureCamInited = false; // 下次激活重新初始化
        }
        gestureWasActive = false;
        // 松手立即隐藏 V 手势信息面板
        if (gestureInfoShown) {
            gestureInfoShown = false;
            hidePlanetInfo();
        }

        if (!controls.enabled && controlMode === 'orbit') controls.enabled = true;
        if (controlMode === 'orbit') {
            controls.update();
        } else {
            flyControls.update(delta);
        }
    }

    // 更新镜头光晕幽灵光斑（屏幕空间：太阳投影的反向延长线上，lerp 平滑）
    if (lensFlareSprites.length > 0 && sun) {
        var sunNdc = _sunNdcVec.copy(sun.position).project(camera);
        var inFront = sunNdc.z < 1 && sunNdc.z > -1;
        var edge = Math.max(Math.abs(sunNdc.x), Math.abs(sunNdc.y));
        var edgeFade = inFront ? clampNum((1.05 - edge) / 0.3, 0, 1) : 0;
        for (var fi = 0; fi < flareSprites.length; fi++) {
            flareSprites[fi].sprite.material.opacity = flareSprites[fi].baseOpacity * edgeFade;
        }
        var ghostOffsets = [0.6, 0.4, 0.25];
        var ghostLerp = 0.12; // 平滑系数（越小越丝滑，越大越跟手）
        for (var gi = 0; gi < lensFlareSprites.length; gi++) {
            if (inFront) {
                var targetX = -sunNdc.x * ghostOffsets[gi];
                var targetY = -sunNdc.y * ghostOffsets[gi];
                // 首帧（初始值999）直接跳到目标，不插值
                if (ghostPrevNdc[gi].x > 100) {
                    ghostPrevNdc[gi].set(targetX, targetY);
                }
                // NDC 空间 lerp（屏幕空间平滑）
                var smoothX = ghostPrevNdc[gi].x + (targetX - ghostPrevNdc[gi].x) * ghostLerp;
                var smoothY = ghostPrevNdc[gi].y + (targetY - ghostPrevNdc[gi].y) * ghostLerp;
                ghostPrevNdc[gi].set(smoothX, smoothY);
                _ghostPosVec.set(smoothX, smoothY, sunNdc.z).unproject(camera);
                lensFlareSprites[gi].position.copy(_ghostPosVec);
                lensFlareSprites[gi].visible = inFront && edgeFade > 0.01;
            } else {
                lensFlareSprites[gi].visible = false;
                ghostPrevNdc[gi].set(999, 999); // 离开视野时重置，下次进入不插值
            }
        }
    }

    renderer.render(scene, camera);
}

// ========== 手势控制 ==========
// 单手竖食指 → 前进；单手握拳 → 后退；单手张开 → 旋转视角；V → 信息；双手 → 缩放
// 每个检测样本只消费一次（gs.seq 判定），移动量按样本间隔 gs.dtMs 计算，
// 保证缩放/位移与渲染帧率、检测帧率都无关
function applyGestureControl(gs) {
    if (gs.seq === gestureLastSeq) return; // 同一检测样本不重复应用
    gestureLastSeq = gs.seq;

    // 首次激活只对齐递增信号，避免启用手势时把历史事件重新触发
    if (!gestureSignalsInited) {
        gestureLastSwipe = gs.swipe;
        gestureLastDial = gs.dial;
        gestureSignalsInited = true;
        gesturePrevType = gs.gestureType;
        gesturePrevHands = gs.hands;
        gesturePrevPinch = gs.pinchDistance || 0;
        return;
    }

    var now = performance.now();
    if (gs.gestureType === 'thumbsUp' && gesturePrevType !== 'thumbsUp' &&
        now - gestureLastThumbsUp > 1500) {
        resetView();
        gestureLastThumbsUp = now;
    }

    if (gs.swipe !== gestureLastSwipe) {
        cyclePlanet(gs.swipeDir === 'left' ? 1 : -1);
        gestureLastSwipe = gs.swipe;
    }
    if (gs.dial !== gestureLastDial) {
        stepTimeSpeed(gs.dialStep);
        gestureLastDial = gs.dial;
    }

    if (gs.gestureType === 'pinch' && gesturePrevType !== 'pinch' &&
        performance.now() - gestureLastPinchSelect > 800) {
        var pinchHit = findNearestInFront();
        if (pinchHit && pinchHit.item) {
            focusRef = pinchHit.item;
            showPlanetInfo(pinchHit.item.data);
        } else if (pinchHit && pinchHit.sun) {
            focusRef = { sun: true };
            showPlanetInfo(SUN_DATA);
        } else {
            hidePlanetInfo();
        }
        gestureLastPinchSelect = performance.now();
    }

    // 手数变化：重置缩放基准，避免第二只手进入瞬间 ratio 爆炸
    if (gs.hands !== gesturePrevHands) {
        gesturePrevHands = gs.hands;
        gesturePrevPinch = 0;
    }

    // 样本间隔（秒），clamp 防异常值
    var sampleDt = Math.min(0.2, Math.max(0.01, (gs.dtMs || 33) / 1000));

    if (gs.hands === 1) {
        if (gs.gestureType === 'point') {
            // 竖食指 → 前进
            moveForward(sampleDt);
        } else if (gs.gestureType === 'fist') {
            // 握拳 → 后退
            moveBackward(sampleDt);
        } else if (gs.gestureType === 'open') {
            // 张开 → 旋转（增量由 gesture.js 计算，边缘死区时忽略）
            if (!gs.edge) {
                rotateCamera(gs.deltaX, gs.deltaY);
            }
        } else if (gs.gestureType === 'two') {
            // V 手势 → 显示相机前方最近行星信息（无相机动作，避免冲突）
            showNearestPlanetInfo(performance.now());
        }
        // pinch / unknown → 无操作，避免误触
    }
    // 双手 → 缩放（掌心间距比值，逐样本限幅防跳变）
    else if (gs.hands === 2) {
        if (gesturePrevPinch > 0.05 && gs.pinchDistance > 0.05) {
            var ratio = clampNum(gs.pinchDistance / gesturePrevPinch, CONFIG.zoomRatioMin, CONFIG.zoomRatioMax);
            if (ratio !== 1) zoomCamera(ratio);
        }
        gesturePrevPinch = gs.pinchDistance;
    }
    gesturePrevType = gs.gestureType;
}

// 旋转：绕 gestureTargetLook 球坐标旋转（写入目标位置，由 animate lerp 平滑）
function rotateCamera(dx, dy) {
    if (!isFinite(dx) || !isFinite(dy)) return;
    // 限幅：追踪跳变（换手/恢复）时防止一次性转过量
    dx = clampNum(dx, -0.08, 0.08);
    dy = clampNum(dy, -0.08, 0.08);
    var target = gestureTargetLook;
    var offset = _offsetVec.copy(gestureTargetPos).sub(target);
    var radius = offset.length();
    if (radius < 0.01) return;

    var theta = Math.atan2(offset.x, offset.z);
    var phi = Math.acos(Math.max(-1, Math.min(1, offset.y / radius)));

    theta -= dx * CONFIG.rotSens; // 水平灵敏度（?sens= 可调）
    phi -= dy * CONFIG.rotSens;   // 垂直灵敏度
    phi = Math.max(0.01, Math.min(Math.PI - 0.01, phi));

    offset.x = radius * Math.sin(phi) * Math.sin(theta);
    offset.y = radius * Math.cos(phi);
    offset.z = radius * Math.sin(phi) * Math.cos(theta);

    gestureTargetPos.copy(target).add(offset);
}

// 前进：沿视线方向移动（target 同步前进，写入目标位置）
// dt：样本间隔（秒），速度按"单位/秒"计算，与帧率无关
function moveForward(dt) {
    camera.getWorldDirection(_moveDirVec);
    _moveDirVec.multiplyScalar(CONFIG.moveSpeed * dt);
    gestureTargetPos.add(_moveDirVec);
    gestureTargetLook.add(_moveDirVec);
}

// 后退：沿视线反方向移动（target 同步后退，写入目标位置）
function moveBackward(dt) {
    camera.getWorldDirection(_moveDirVec);
    _moveDirVec.multiplyScalar(-CONFIG.moveSpeed * dt);
    gestureTargetPos.add(_moveDirVec);
    gestureTargetLook.add(_moveDirVec);
}

// 缩放：改变相机到 target 的距离（写入目标位置）
function zoomCamera(ratio) {
    if (!isFinite(ratio) || ratio <= 0) return;
    var target = gestureTargetLook;
    var offset = _offsetVec.copy(gestureTargetPos).sub(target);
    var newRadius = offset.length() / ratio;
    newRadius = Math.max(1, Math.min(1500, newRadius));
    offset.normalize().multiplyScalar(newRadius);
    gestureTargetPos.copy(target).add(offset);
}

// ========== 对外 API ==========
window.SSG = {
    time: {
        togglePause: function() {
            timeState.paused = !timeState.paused;
            dispatchTimeState();
            return timeState.paused;
        },
        setPaused: function(v) {
            timeState.paused = !!v;
            dispatchTimeState();
        },
        setSpeed: function(mult) {
            var value = Number(mult);
            if (!isFinite(value)) value = 1;
            var mag = clampNum(Math.abs(value), 0.05, 20);
            timeState.speed = value < 0 ? -mag : mag;
            dispatchTimeState();
        },
        toggleReverse: function() {
            timeState.speed = -timeState.speed;
            dispatchTimeState();
            return timeState.speed;
        },
        getState: function() {
            return {
                paused: timeState.paused,
                speed: timeState.speed,
                simDays: getSimDays()
            };
        }
    },
    camera: {
        focusByName: focusByName,
        resetView: resetView
    },
    gesture: {
        enable: function() {
            if (window.ssgGesture && typeof window.ssgGesture.enable === 'function') {
                return Promise.resolve(window.ssgGesture.enable()).then(function(result) {
                    return result !== false;
                });
            }
            return Promise.resolve(false);
        },
        disable: function() {
            if (window.ssgGesture && typeof window.ssgGesture.disable === 'function') {
                window.ssgGesture.disable();
            }
        },
        isEnabled: function() {
            var gesture = window.ssgGesture;
            if (!gesture) return false;
            if (typeof gesture.isEnabled === 'function') return !!gesture.isEnabled();
            return !!(window.gestureState && window.gestureState.enabled);
        }
    },
    scale: {
        setMode: setScaleMode,
        getMode: function() {
            return scaleMode;
        },
        toggle: function() {
            setScaleMode(scaleMode === 'real' ? 'stylized' : 'real');
            return scaleMode;
        }
    }
};

// ========== 启动 ==========
init();

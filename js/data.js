import {clampNum} from './utils.js';
import {parseInvertParam} from '../gesture-core.js';

function getSearchString() {
    return typeof window !== 'undefined' && window.location && window.location.search ? window.location.search : '';
}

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
    neptune: 'textures/2k_neptune.jpg',
};

// ========== 八大行星数据（视觉参数 + 真实天文数据，单源）==========
// real: AU / 地球年 / km；rotationHours 负值代表逆向自转；gravity 单位 m/s²
const PLANETS = [
    {
        name: 'Mercury',
        texture: TEXTURES.mercury,
        baseColor: 0x9c958d,
        size: 10,
        distance: 60,
        period: 1.2,
        tilt: 0.0006, // 0.034° 真实极微倾角（弧度）
        rotationSpeed: 0.002,
        real: {
            distAU: 0.387,
            periodY: 0.241,
            radiusKm: 2440,
            massKg: '3.30×10²³',
            moons: 0,
            typeKey: 'type.rocky',
            rotationHours: 1407.6,
            resonance: '3:2',
            tiltDeg: 0.03,
            gravity: 3.7,
            e: 0.2056,
            incDeg: 7.0,
            lonPeriDeg: 77.46,
            lonNodeDeg: 48.33,
        },
    },
    {
        name: 'Venus',
        texture: TEXTURES.venus,
        baseColor: 0xd9b37c,
        atmosphereColor: 0xffcc66,
        size: 10,
        distance: 95,
        period: 3.0,
        tilt: 0.046, // 2.64°（180° - 177.36° 弧度，配负自转角速度精确呈现逆向自转）
        rotationSpeed: -0.0008,
        real: {
            distAU: 0.723,
            periodY: 0.615,
            radiusKm: 6052,
            massKg: '4.87×10²⁴',
            moons: 0,
            typeKey: 'type.rocky',
            rotationHours: -5832.5,
            tiltDeg: 177.36,
            gravity: 8.87,
            e: 0.0068,
            incDeg: 3.39,
            lonPeriDeg: 131.6,
            lonNodeDeg: 76.68,
        },
    },
    {
        name: 'Earth',
        texture: TEXTURES.earth,
        baseColor: 0x3b6ea5,
        clouds: TEXTURES.earthClouds,
        atmosphereColor: 0x4488ff,
        size: 10,
        distance: 130,
        period: 5.0,
        tilt: 0.41, // 23.44° 黄赤交角
        rotationSpeed: 0.006,
        real: {
            distAU: 1.0,
            periodY: 1.0,
            radiusKm: 6371,
            massKg: '5.97×10²⁴',
            moons: 1,
            typeKey: 'type.rocky',
            rotationHours: 23.93,
            tiltDeg: 23.44,
            gravity: 9.81,
            e: 0.0167,
            incDeg: 0.0,
            lonPeriDeg: 102.94,
            lonNodeDeg: 0.0,
        },
    },
    {
        name: 'Mars',
        texture: TEXTURES.mars,
        baseColor: 0xc46845,
        size: 10,
        distance: 165,
        period: 9.0,
        tilt: 0.44,
        rotationSpeed: 0.006,
        real: {
            distAU: 1.524,
            periodY: 1.881,
            radiusKm: 3390,
            massKg: '6.42×10²³',
            moons: 2,
            typeKey: 'type.rocky',
            rotationHours: 24.62,
            tiltDeg: 25.19,
            gravity: 3.72,
            e: 0.0934,
            incDeg: 1.85,
            lonPeriDeg: 336.06,
            lonNodeDeg: 49.56,
        },
    },
    {
        name: 'Jupiter',
        texture: TEXTURES.jupiter,
        baseColor: 0xc9a37a,
        size: 10,
        distance: 200,
        period: 11.86,
        tilt: 0.05,
        rotationSpeed: 0.012,
        real: {
            distAU: 5.203,
            periodY: 11.86,
            radiusKm: 69911,
            massKg: '1.90×10²⁷',
            moons: 95,
            typeKey: 'type.gas',
            rotationHours: 9.93,
            tiltDeg: 3.13,
            gravity: 24.79,
            e: 0.0484,
            incDeg: 1.3,
            lonPeriDeg: 14.73,
            lonNodeDeg: 100.47,
        },
    },
    {
        name: 'Saturn',
        texture: TEXTURES.saturn,
        baseColor: 0xdcc28e,
        ring: true, // 土星宽环（合并单几何体 + 3D 球体本影着色器）
        size: 10,
        distance: 240,
        period: 29.46,
        tilt: 0.47,
        rotationSpeed: 0.01,
        real: {
            distAU: 9.537,
            periodY: 29.46,
            radiusKm: 58232,
            massKg: '5.68×10²⁶',
            moons: 146,
            typeKey: 'type.gas',
            rotationHours: 10.7,
            tiltDeg: 26.73,
            gravity: 10.44,
            e: 0.0539,
            incDeg: 2.49,
            lonPeriDeg: 92.6,
            lonNodeDeg: 113.66,
        },
    },
    {
        name: 'Uranus',
        texture: TEXTURES.uranus,
        baseColor: 0x8ccad8,
        ring: 'uranus', // 天王星细暗环（随 98° 轴倾角近乎垂直分布）
        size: 10,
        distance: 280,
        period: 84.01,
        tilt: 1.71,
        rotationSpeed: 0.008,
        real: {
            distAU: 19.19,
            periodY: 84.01,
            radiusKm: 25362,
            massKg: '8.68×10²⁵',
            moons: 28,
            typeKey: 'type.ice',
            rotationHours: -17.24,
            tiltDeg: 97.77,
            gravity: 8.69,
            e: 0.0473,
            incDeg: 0.77,
            lonPeriDeg: 170.95,
            lonNodeDeg: 74.02,
        },
    },
    {
        name: 'Neptune',
        texture: TEXTURES.neptune,
        baseColor: 0x456bd1,
        size: 10,
        distance: 320,
        period: 164.8,
        tilt: 0.49,
        rotationSpeed: 0.007,
        real: {
            distAU: 30.07,
            periodY: 164.8,
            radiusKm: 24622,
            massKg: '1.02×10²⁶',
            moons: 16,
            typeKey: 'type.ice',
            rotationHours: 16.11,
            tiltDeg: 28.32,
            gravity: 11.15,
            e: 0.0086,
            incDeg: 1.77,
            lonPeriDeg: 44.96,
            lonNodeDeg: 131.78,
        },
    },
];

// ========== 特殊高偏心/高倾角天体扩展（冥王星 + 哈雷彗星，不占用 PLANETS 八大行星索引）==========
const EXTRA_BODIES = [
    {
        name: 'Pluto',
        nameCN: '冥王星',
        descCN: '柯伊伯带代表性矮行星，轨道偏心率 0.25、黄道倾角 17.1°，近日点会穿入海王星轨道内侧，但因三维倾角与 3:2 轨道共振永不相撞。',
        descEN: 'Signature Kuiper belt dwarf planet on an eccentric (e=0.25), 17.1° inclined orbit that crosses inside Neptune at perihelion without ever colliding.',
        baseColor: 0xcbb69d,
        size: 4.8,
        distance: 362,
        period: 247.94,
        orbitSpeed: (2 * Math.PI) / (16.5 * 60),
        tilt: 2.14,
        rotationSpeed: -0.0025,
        isComet: false,
        real: {
            distAU: 39.48,
            periodY: 247.94,
            radiusKm: 1188.3,
            massKg: '1.30×10²²',
            moons: 5,
            typeKey: 'type.dwarf',
            rotationHours: -153.29,
            tiltDeg: 122.53,
            gravity: 0.62,
            e: 0.2488,
            incDeg: 17.14,
            lonPeriDeg: 224.07,
            lonNodeDeg: 110.3,
        },
    },
    {
        name: 'Halley',
        nameCN: '哈雷彗星',
        descCN: '最著名的短周期逆行彗星（周期 75.3 年，倾角 162.3°，偏心率 0.967），冲向近日点（0.59 AU）时受太阳风与辐射压吹拂绽放蓝色离子尾与弯曲尘埃尾。',
        descEN: 'Iconic retrograde periodic comet (75.3-year period, 162.3° inclination, e=0.967) sprouting a solar-wind blue ion tail and curved dust tail near its 0.59 AU perihelion.',
        baseColor: 0xd8eef8,
        size: 2.6,
        distance: 215,
        period: 75.32,
        orbitSpeed: -(2 * Math.PI) / (9.2 * 60),
        tilt: 0.35,
        rotationSpeed: 0.009,
        isComet: true,
        real: {
            distAU: 17.834,
            periodY: 75.32,
            radiusKm: 5.5,
            massKg: '2.20×10¹⁴',
            moons: 0,
            typeKey: 'type.comet',
            rotationHours: 52.8,
            tiltDeg: 162.3,
            gravity: 0.002,
            e: 0.967,
            incDeg: 162.3,
            lonPeriDeg: 169.75,
            lonNodeDeg: 58.42,
        },
    },
];

// 演示卫星数据（按轨道由内到外排列；显示值在创建场景时由真实数据换算）
const DEMO_MOONS = [
    {parent: 'Earth', name: 'Moon', nameCN: '月球', radiusKm: 1737.4, periodDays: 27.32, gravity: 1.62, color: 0xb8b8b8},
    {parent: 'Mars', name: 'Phobos', nameCN: '火卫一', radiusKm: 11.3, periodDays: 0.319, gravity: 0.0057, color: 0x6f6a63},
    {parent: 'Mars', name: 'Deimos', nameCN: '火卫二', radiusKm: 6.2, periodDays: 1.263, gravity: 0.003, color: 0x7a746c},
    {parent: 'Jupiter', name: 'Io', nameCN: '木卫一', radiusKm: 1821.6, periodDays: 1.769, gravity: 1.8, color: 0xd8c06a},
    {parent: 'Jupiter', name: 'Europa', nameCN: '木卫二', radiusKm: 1560.8, periodDays: 3.551, gravity: 1.31, color: 0xd9d4c8},
    {parent: 'Jupiter', name: 'Ganymede', nameCN: '木卫三', radiusKm: 2634.1, periodDays: 7.155, gravity: 1.43, color: 0xa89c8c},
    {parent: 'Jupiter', name: 'Callisto', nameCN: '木卫四', radiusKm: 2410.3, periodDays: 16.689, gravity: 1.24, color: 0x6d6259},
    {parent: 'Saturn', name: 'Titan', nameCN: '土卫六', radiusKm: 2574.7, periodDays: 15.945, gravity: 1.35, color: 0xc98a3a},
    {parent: 'Neptune', name: 'Triton', nameCN: '海卫一', radiusKm: 1353.4, periodDays: -5.877, gravity: 0.78, color: 0xc9b8b0},
];

// 中文名映射
const PLANET_NAMES_CN = {
    Sun: '太阳',
    Mercury: '水星',
    Venus: '金星',
    Earth: '地球',
    Mars: '火星',
    Jupiter: '木星',
    Saturn: '土星',
    Uranus: '天王星',
    Neptune: '海王星',
    Pluto: '冥王星',
    Halley: '哈雷彗星',
};

// 太阳数据（文案均由 i18n.js 提供，此处仅保留数值单源）
var SUN_DATA = {
    name: 'Sun',
    radiusKm: 696340,
    massKg: '1.989×10³⁰',
    gravity: 274.0,
    real: {
        radiusKm: 696340,
        massKg: '1.989×10³⁰',
        gravity: 274.0,
        rotationHours: 609.12,
        tiltDeg: 7.25,
    },
};

function numParam(name, def) {
    var raw = new URLSearchParams(getSearchString()).get(name);
    var n = raw === null ? NaN : parseFloat(raw);
    return isNaN(n) ? def : n;
}

// ========== 可复现随机（?seed=123）==========
// 用于行星/卫星/轨道粒子/星空的确定性回归测试；不传 seed 时行星改用 J2000 真实星历初始方位
var RANDOM_SEED = (function () {
    var raw = new URLSearchParams(getSearchString()).get('seed');
    if (raw === null) return null;
    var n = Number(raw);
    return Number.isFinite(n) ? n >>> 0 : null;
})();

function createRandom(seed) {
    if (seed === null) return Math.random;
    var state = seed || 1;
    return function () {
        // mulberry32
        state = (state + 0x6d2b79f5) >>> 0;
        var t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

var random = createRandom(RANDOM_SEED);

var CONFIG = {
    rotSens: numParam('sens', 3.8), // 握拳拖拽旋转灵敏度（配合归一化 beta=2.0 标定）
    invertRot: parseInvertParam(getSearchString()), // ?invert=1|true 还原旧版摇杆方向（默认对齐鼠标抓球拖拽）
    moveSpeed: numParam('speed', 45), // 前进速度（单位/秒）
    zoomRatioMin: 0.84, // 每个检测样本的缩放比下限（防跳变同时保持跟手）
    zoomRatioMax: 1.18, // 每个检测样本的缩放比上限
};

// URL ?scale= 仅决定当次打开会话的初始比例，不写入 localStorage 污染接收者默认偏好
function getInitialScaleMode() {
    var urlMode = new URLSearchParams(getSearchString()).get('scale');
    if (urlMode === 'real' || urlMode === 'stylized') {
        return urlMode;
    }
    try {
        var savedMode = typeof localStorage !== 'undefined' ? localStorage.getItem('ssg-scale') : null;
        if (savedMode === 'real') return 'real';
    } catch (e) {
        /* 忽略存储异常 */
    }
    return 'stylized';
}

const SUN_RADIUS = 20;
const TIME_SCALE = 200;
const SIM_SECONDS_PER_YEAR = 60;

export {
    TEXTURES,
    PLANETS,
    EXTRA_BODIES,
    DEMO_MOONS,
    PLANET_NAMES_CN,
    SUN_DATA,
    CONFIG,
    numParam,
    clampNum,
    random,
    RANDOM_SEED,
    getInitialScaleMode,
    SUN_RADIUS,
    TIME_SCALE,
    SIM_SECONDS_PER_YEAR,
};

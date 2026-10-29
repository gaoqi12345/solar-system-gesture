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
// ========== 行星数据 ==========
const PLANETS = [
    {
        name: 'Mercury',
        texture: TEXTURES.mercury,
        size: 10,
        distance: 60,
        period: 1.2,
        tilt: 0.03,
        rotationSpeed: 0.002,
    },
    {
        name: 'Venus',
        texture: TEXTURES.venus,
        atmosphereColor: 0xffcc66,
        size: 10,
        distance: 95,
        period: 3.0,
        tilt: 2.64,
        rotationSpeed: -0.0008,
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
        rotationSpeed: 0.006,
    },
    {
        name: 'Mars',
        texture: TEXTURES.mars,
        size: 10,
        distance: 165,
        period: 9.0,
        tilt: 0.44,
        rotationSpeed: 0.006,
    },
    {
        name: 'Jupiter',
        texture: TEXTURES.jupiter,
        size: 10,
        distance: 200,
        period: 11.86,
        tilt: 0.05,
        rotationSpeed: 0.012,
    },
    {
        name: 'Saturn',
        texture: TEXTURES.saturn,
        ring: true, // 土星环（顶点色绘制，不使用贴图）
        size: 10,
        distance: 240,
        period: 29.46,
        tilt: 0.47,
        rotationSpeed: 0.01,
    },
    {
        name: 'Uranus',
        texture: TEXTURES.uranus,
        size: 10,
        distance: 280,
        period: 84.01,
        tilt: 1.71,
        rotationSpeed: 0.008,
    },
    {
        name: 'Neptune',
        texture: TEXTURES.neptune,
        size: 10,
        distance: 320,
        period: 164.8,
        tilt: 0.49,
        rotationSpeed: 0.007,
    },
];

// 演示卫星数据（按轨道由内到外排列；显示值在创建场景时由真实数据换算）
const DEMO_MOONS = [
    {parent: 'Earth', name: 'Moon', nameCN: '月球', radiusKm: 1737.4, periodDays: 27.32, color: 0xb8b8b8},
    {parent: 'Mars', name: 'Phobos', nameCN: '火卫一', radiusKm: 11.3, periodDays: 0.319, color: 0x6f6a63},
    {parent: 'Mars', name: 'Deimos', nameCN: '火卫二', radiusKm: 6.2, periodDays: 1.263, color: 0x7a746c},
    {parent: 'Jupiter', name: 'Io', nameCN: '木卫一', radiusKm: 1821.6, periodDays: 1.769, color: 0xd8c06a},
    {parent: 'Jupiter', name: 'Europa', nameCN: '木卫二', radiusKm: 1560.8, periodDays: 3.551, color: 0xd9d4c8},
    {parent: 'Jupiter', name: 'Ganymede', nameCN: '木卫三', radiusKm: 2634.1, periodDays: 7.155, color: 0xa89c8c},
    {parent: 'Jupiter', name: 'Callisto', nameCN: '木卫四', radiusKm: 2410.3, periodDays: 16.689, color: 0x6d6259},
    {parent: 'Saturn', name: 'Titan', nameCN: '土卫六', radiusKm: 2574.7, periodDays: 15.945, color: 0xc98a3a},
    {parent: 'Neptune', name: 'Triton', nameCN: '海卫一', radiusKm: 1353.4, periodDays: -5.877, color: 0xc9b8b0},
];
var DEMO_MOON_NAMES = DEMO_MOONS.reduce(function (result, moon) {
    if (!result[moon.parent]) result[moon.parent] = [];
    result[moon.parent].push(moon.nameCN);
    return result;
}, {});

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
};
// 行星真实天文数据（AU / 地球年 / km）
var PLANET_REAL_DATA = {
    Mercury: {distAU: 0.387, periodY: 0.241, radiusKm: 2440, massKg: '3.30×10²³', moons: 0, type: '岩石行星'},
    Venus: {distAU: 0.723, periodY: 0.615, radiusKm: 6052, massKg: '4.87×10²⁴', moons: 0, type: '岩石行星'},
    Earth: {distAU: 1.0, periodY: 1.0, radiusKm: 6371, massKg: '5.97×10²⁴', moons: 1, type: '岩石行星'},
    Mars: {distAU: 1.524, periodY: 1.881, radiusKm: 3390, massKg: '6.42×10²³', moons: 2, type: '岩石行星'},
    Jupiter: {distAU: 5.203, periodY: 11.86, radiusKm: 69911, massKg: '1.90×10²⁷', moons: 95, type: '气态巨行星'},
    Saturn: {distAU: 9.537, periodY: 29.46, radiusKm: 58232, massKg: '5.68×10²⁶', moons: 146, type: '气态巨行星'},
    Uranus: {distAU: 19.19, periodY: 84.01, radiusKm: 25362, massKg: '8.68×10²⁵', moons: 28, type: '冰巨行星'},
    Neptune: {distAU: 30.07, periodY: 164.8, radiusKm: 24622, massKg: '1.02×10²⁶', moons: 16, type: '冰巨行星'},
};
// 太阳数据（简介 + 关键参数）
var SUN_DATA = {
    name: 'Sun',
    type: '恒星（黄矮星 / G 型主序星）',
    radiusKm: 696340,
    massKg: '1.989×10³⁰',
    surfaceTempC: '约 5500',
    ageY: '约 46 亿年',
    intro:
        '太阳是太阳系的中心天体，质量占太阳系总质量的 99.86%，' +
        '核心进行着氢聚变反应，不断向外辐射光和热，是地球生命赖以生存的能量来源。',
};
const PLANET_TYPE_KEYS = {
    Mercury: 'type.rocky',
    Venus: 'type.rocky',
    Earth: 'type.rocky',
    Mars: 'type.rocky',
    Jupiter: 'type.gas',
    Saturn: 'type.gas',
    Uranus: 'type.ice',
    Neptune: 'type.ice',
};
function numParam(name, def) {
    var raw = new URLSearchParams(window.location.search).get(name);
    var n = raw === null ? NaN : parseFloat(raw);
    return isNaN(n) ? def : n;
}
function clampNum(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
}
// ========== 可复现随机（?seed=123）==========
// 用于行星/卫星/轨道粒子/星空的初始分布；不传 seed 时退回 Math.random（每次刷新不同）
var RANDOM_SEED = (function () {
    var raw = new URLSearchParams(window.location.search).get('seed');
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
    rotSens: numParam('sens', 3.5), // 手掌旋转灵敏度
    moveSpeed: numParam('speed', 45), // 前进/后退速度（单位/秒）
    zoomRatioMin: 0.92, // 每个检测样本的缩放比下限（防跳变）
    zoomRatioMax: 1.08, // 每个检测样本的缩放比上限
};
function getInitialScaleMode() {
    var urlMode = new URLSearchParams(window.location.search).get('scale');
    if (urlMode === 'real' || urlMode === 'stylized') {
        try {
            localStorage.setItem('ssg-scale', urlMode);
        } catch (e) {
            /* 忽略存储异常 */
        }
        return urlMode;
    }
    try {
        var savedMode = localStorage.getItem('ssg-scale');
        if (savedMode === 'real') return 'real';
    } catch (e) {
        /* 忽略存储异常 */
    }
    return 'stylized';
}
const SUN_RADIUS = 20;
const TIME_SCALE = 200;
const SIM_SECONDS_PER_YEAR = 1000;
export {
    TEXTURES,
    PLANETS,
    DEMO_MOONS,
    DEMO_MOON_NAMES,
    PLANET_NAMES_CN,
    PLANET_REAL_DATA,
    SUN_DATA,
    PLANET_TYPE_KEYS,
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

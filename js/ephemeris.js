// 零依赖简化开普勒星历解算器（NASA JPL J2000.0 轨道六根数 + 1P/Halley 1986 近日点历元）
// 坐标系约定：Three.js 世界空间中 +Y 为北黄极（垂直黄道面向上），XZ 为黄道水平面，
// 春分点方向为 +X，公转正向（自北黄极俯视逆时针）对应 +X -> -Z，与 pivot.rotation.y 正向严格一致。

const J2000_MS = 946728000000; // Date.UTC(2000, 0, 1, 12, 0, 0) === JD 2451545.0
const MS_PER_DAY = 86400000;
const DAYS_PER_CENTURY = 36525;
const DEG2RAD = Math.PI / 180;
const TWO_PI = Math.PI * 2;

// NASA JPL Standish (1992) J2000.0 简化轨道根数 [J2000 值, 每儒略世纪变化率]
// a: 半长轴 (AU), e: 偏心率, I: 黄道倾角 (deg), L: 平黄经 (deg),
// lonPeri: 近日点黄经 ϖ (deg), lonNode: 升交点黄经 Ω (deg)
const J2000_ELEMENTS = {
    Mercury: {
        a: [0.38709927, 0.00000037],
        e: [0.20563593, 0.00001906],
        I: [7.00497902, -0.00594749],
        L: [252.2503235, 149472.67411175],
        lonPeri: [77.45779628, 0.16047689],
        lonNode: [48.33076593, -0.12534081],
    },
    Venus: {
        a: [0.72333566, 0.0000039],
        e: [0.00677672, -0.00004107],
        I: [3.39467605, -0.0007889],
        L: [181.9790995, 58517.81538729],
        lonPeri: [131.60246718, 0.00268329],
        lonNode: [76.67984255, -0.27769418],
    },
    Earth: {
        a: [1.00000261, 0.00000562],
        e: [0.01671123, -0.00004392],
        I: [-0.00001531, -0.01294668],
        L: [100.46457166, 35999.37244981],
        lonPeri: [102.93768193, 0.32327364],
        lonNode: [0.0, 0.0],
    },
    Mars: {
        a: [1.52371034, 0.00001847],
        e: [0.0933941, 0.00007882],
        I: [1.84969142, -0.00813131],
        L: [-4.55343205, 19140.30268499],
        lonPeri: [-23.94362959, 0.44441088],
        lonNode: [49.55953891, -0.29257343],
    },
    Jupiter: {
        a: [5.202887, -0.00011607],
        e: [0.04838624, -0.00013253],
        I: [1.30439695, -0.00183714],
        L: [34.39644051, 3034.74612775],
        lonPeri: [14.72847983, 0.21252668],
        lonNode: [100.47390909, 0.20469106],
    },
    Saturn: {
        a: [9.53667594, -0.0012506],
        e: [0.05386179, -0.00050991],
        I: [2.48599187, 0.00193609],
        L: [49.95424423, 1222.49362201],
        lonPeri: [92.59887831, -0.41897216],
        lonNode: [113.66242448, -0.28867794],
    },
    Uranus: {
        a: [19.18916464, -0.00196176],
        e: [0.04725744, -0.00004397],
        I: [0.77263783, -0.00242939],
        L: [313.23810451, 428.48202785],
        lonPeri: [170.9542763, 0.40805281],
        lonNode: [74.01692503, 0.04240589],
    },
    Neptune: {
        a: [30.06992276, 0.00026291],
        e: [0.00859048, 0.00005105],
        I: [1.77004347, 0.00035372],
        L: [-55.12002969, 218.45945325],
        lonPeri: [44.96476227, -0.32241464],
        lonNode: [131.78422574, -0.00508664],
    },
    Pluto: {
        a: [39.48211675, -0.00031596],
        e: [0.2488273, 0.0000517],
        I: [17.14001206, 0.00004818],
        L: [238.92903833, 145.20780515],
        lonPeri: [224.06891629, -0.04062942],
        lonNode: [110.30393684, -0.01183482],
    },
};

// 1P/Halley 哈雷彗星（1986 近日点历元 JD 2446467.4，周期 75.32 儒略年，e=0.967, i=162.3° 逆行）
const HALLEY_PERI_JD = 2446467.4;
const HALLEY_PERI_MS = J2000_MS + (HALLEY_PERI_JD - 2451545.0) * MS_PER_DAY;
const HALLEY_PERIOD_Y = 75.32;
const HALLEY_A_AU = Math.pow(HALLEY_PERIOD_Y, 2 / 3); // ≈ 17.834 AU（近日点 q ≈ 0.5885 AU）
const HALLEY_E = 0.967;
const HALLEY_INC_DEG = 162.3;
const HALLEY_NODE_DEG = 58.42;
const HALLEY_ARG_PERI_DEG = 111.33;

const ALL_BODY_NAMES = [
    'Mercury',
    'Venus',
    'Earth',
    'Mars',
    'Jupiter',
    'Saturn',
    'Uranus',
    'Neptune',
    'Pluto',
    'Halley',
];

function wrapPi(rad) {
    var r = ((rad + Math.PI) % TWO_PI + TWO_PI) % TWO_PI - Math.PI;
    return r;
}

function wrapTwoPi(rad) {
    return ((rad % TWO_PI) + TWO_PI) % TWO_PI;
}

// 求解开普勒方程 M = E - e * sin(E)，采用区间保底的牛顿-二分混合迭代，对 e=0.967+ 高偏心率无条件收敛
function solveKepler(meanAnomalyRad, eccentricity) {
    var e = Math.max(0, Math.min(0.999999, Number(eccentricity) || 0));
    var M = wrapPi(Number(meanAnomalyRad) || 0);
    if (e === 0 || Math.abs(M) < 1e-14) return M;

    var lo = M >= 0 ? M : -Math.PI;
    var hi = M >= 0 ? Math.PI : M;
    var E = e > 0.8 ? (M >= 0 ? Math.PI * 0.78 : -Math.PI * 0.78) : M + e * Math.sin(M);
    if (E <= lo || E >= hi) E = 0.5 * (lo + hi);

    for (var iter = 0; iter < 24; iter++) {
        var f = E - e * Math.sin(E) - M;
        if (Math.abs(f) < 1e-12) break;
        if (f < 0) lo = E;
        else hi = E;
        var fp = 1 - e * Math.cos(E);
        var next = fp > 1e-8 ? E - f / fp : 0.5 * (lo + hi);
        if (next <= lo || next >= hi) {
            next = 0.5 * (lo + hi);
        }
        if (Math.abs(next - E) < 1e-13) {
            E = next;
            break;
        }
        E = next;
    }
    return E;
}

// 读取指定天体在给定 UTC 毫秒时间戳下的轨道几何根数（弧度制）
function getOrbitalElements(name, utcMs) {
    var ms = isFinite(Number(utcMs)) ? Number(utcMs) : J2000_MS;
    if (name === 'Halley') {
        var periodMs = HALLEY_PERIOD_Y * 365.25 * MS_PER_DAY;
        var Mh = wrapPi(((ms - HALLEY_PERI_MS) / periodMs) * TWO_PI);
        return {
            a: HALLEY_A_AU,
            e: HALLEY_E,
            incRad: HALLEY_INC_DEG * DEG2RAD,
            nodeRad: HALLEY_NODE_DEG * DEG2RAD,
            argPeriRad: HALLEY_ARG_PERI_DEG * DEG2RAD,
            meanAnomalyRad: Mh,
        };
    }

    var raw = J2000_ELEMENTS[name];
    if (!raw) return null;
    // 限制世纪外推跨度以防远古/远未来长期摄动项发散，平黄经 L 保持精确线性累加
    var T = (ms - J2000_MS) / (DAYS_PER_CENTURY * MS_PER_DAY);
    var Tc = Math.max(-30, Math.min(30, T));

    var a = Math.max(0.05, raw.a[0] + raw.a[1] * Tc);
    var e = Math.max(0, Math.min(0.99, raw.e[0] + raw.e[1] * Tc));
    var incDeg = raw.I[0] + raw.I[1] * Tc;
    var Ldeg = raw.L[0] + raw.L[1] * T;
    var lonPeriDeg = raw.lonPeri[0] + raw.lonPeri[1] * Tc;
    var lonNodeDeg = raw.lonNode[0] + raw.lonNode[1] * Tc;

    var argPeriDeg = lonPeriDeg - lonNodeDeg;
    var meanAnomalyDeg = Ldeg - lonPeriDeg;

    return {
        a: a,
        e: e,
        incRad: incDeg * DEG2RAD,
        nodeRad: lonNodeDeg * DEG2RAD,
        argPeriRad: argPeriDeg * DEG2RAD,
        meanAnomalyRad: wrapPi(meanAnomalyDeg * DEG2RAD),
    };
}

// 由轨道根数与偏近点角 E 计算日心三维坐标（返回 AU 单位，yAU 垂直黄道面，xAU/zAU 为水平面）
function orbitPointFromEccentricAnomaly(el, E) {
    var a = el.a;
    var e = el.e;
    var cosE = Math.cos(E);
    var sinE = Math.sin(E);
    var xOrb = a * (cosE - e);
    var yOrb = a * Math.sqrt(Math.max(0, 1 - e * e)) * sinE;

    var cosW = Math.cos(el.argPeriRad);
    var sinW = Math.sin(el.argPeriRad);
    var cosN = Math.cos(el.nodeRad);
    var sinN = Math.sin(el.nodeRad);
    var cosI = Math.cos(el.incRad);
    var sinI = Math.sin(el.incRad);

    var xEcl = xOrb * (cosW * cosN - sinW * sinN * cosI) - yOrb * (sinW * cosN + cosW * sinN * cosI);
    var yEcl = xOrb * (cosW * sinN + sinW * cosN * cosI) + yOrb * (cosW * cosN * cosI - sinW * sinN);
    var zEcl = xOrb * (sinW * sinI) + yOrb * (cosW * sinI);

    // 映射至 Three.js 右手系：+X = 春分点 (xEcl)，+Y = 北黄极 (zEcl)，-Z = 黄经 90° (yEcl)
    var xAU = xEcl;
    var yAU = zEcl;
    var zAU = -yEcl;
    var rAU = Math.sqrt(xAU * xAU + yAU * yAU + zAU * zAU);
    var lonRad = wrapTwoPi(Math.atan2(yEcl, xEcl));

    return {
        lonRad: lonRad,
        rAU: rAU,
        xAU: xAU,
        yAU: yAU,
        zAU: zAU,
    };
}

function getHeliocentricState(name, utcMs) {
    var el = getOrbitalElements(name, utcMs);
    if (!el) return null;
    var E = solveKepler(el.meanAnomalyRad, el.e);
    var pt = orbitPointFromEccentricAnomaly(el, E);
    var trueAnomaly = 2 * Math.atan2(Math.sqrt(1 + el.e) * Math.sin(E * 0.5), Math.sqrt(1 - el.e) * Math.cos(E * 0.5));
    return {
        lonRad: pt.lonRad,
        rAU: pt.rAU,
        xAU: pt.xAU,
        yAU: pt.yAU,
        zAU: pt.zAU,
        trueAnomaly: wrapTwoPi(trueAnomaly),
        meanAnomaly: el.meanAnomalyRad,
        aAU: el.a,
        e: el.e,
    };
}

function getAllHeliocentricStates(utcMs) {
    var ms = isFinite(Number(utcMs)) ? Number(utcMs) : Date.now();
    var out = {};
    for (var i = 0; i < ALL_BODY_NAMES.length; i++) {
        var name = ALL_BODY_NAMES[i];
        out[name] = getHeliocentricState(name, ms);
    }
    return out;
}

export {
    J2000_MS,
    DEG2RAD,
    solveKepler,
    getOrbitalElements,
    orbitPointFromEccentricAnomaly,
    getHeliocentricState,
    getAllHeliocentricStates,
};

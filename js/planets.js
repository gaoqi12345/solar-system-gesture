import * as THREE from 'three';
import {state} from './state.js';
import {TEXTURES, PLANETS, EXTRA_BODIES, DEMO_MOONS, SIM_SECONDS_PER_YEAR, clampNum, random, RANDOM_SEED} from './data.js';
import {getMoonOrbitRadius} from './utils.js';
import {loadTexture} from './assets.js';
import {createLabel} from './labels.js';
import {
    getAllHeliocentricStates,
    getOrbitalElements,
    solveKepler,
    orbitPointFromEccentricAnomaly,
} from './ephemeris.js';

// Real 比例下太阳视觉放大倍率（20 * 2.4 = 48 > 木星 27.35，消除木星/土星大于太阳的尺寸倒挂）
const REAL_SUN_SCALE = 2.4;

// 共享单位球几何体视距 LOD（O(1) 引用切换，零运行时几何分配）
const GEO_LOW = new THREE.SphereGeometry(1, 16, 16);
const GEO_MID = new THREE.SphereGeometry(1, 32, 32);
const GEO_HIGH = new THREE.SphereGeometry(1, 64, 48);

var _tmpUp = new THREE.Vector3(0, 1, 0);
var _tmpAntiSun = new THREE.Vector3();
var _tmpVelDir = new THREE.Vector3();
var _tmpLagX = new THREE.Vector3();
var _tmpBiZ = new THREE.Vector3();
var _tmpBasisMat = new THREE.Matrix4();

// Real 档单调幂律距离映射：保证太阳(48)、八大行星、光环与希尔球卫星全部零碰撞，且保留冥王星近日点穿入海王星内侧的真实几何
function computeRealDistance(distAU) {
    return 215 * Math.pow(Math.max(0.05, Number(distAU) || 0.05), 0.53);
}

// 冥王星与哈雷彗星在示意档 (mix=0) 下的径向映射（保持其标志性椭圆与倾角在默认视图即清晰可辨）
function computeStylizedMinorRadius(name, rAU) {
    var r = Math.max(0.05, Number(rAU) || 0.05);
    if (name === 'Halley') {
        // 近日点 0.59 AU -> ~87（水星 60 与金星 95 之间），远日点 35.1 AU -> ~331（海王星 320 外侧）
        return 22 + 80 * Math.pow(r, 0.38);
    }
    // 冥王星：近日点 29.66 AU -> ~317.7（略穿入海王星 320 内侧），远日点 49.3 AU -> ~414
    return 320 * Math.pow(r / 30.07, 0.52);
}

function resolveInitialEpochMs() {
    if (state.time && typeof state.time.epochMs === 'number' && isFinite(state.time.epochMs)) {
        return state.time.epochMs;
    }
    var search = typeof window !== 'undefined' && window.location && window.location.search ? window.location.search : '';
    var rawT = new URLSearchParams(search).get('t');
    if (rawT !== null && rawT !== '') {
        var sec = Number(rawT);
        if (isFinite(sec)) return sec * 1000;
    }
    return Date.now();
}

// ========== 行星环材质（土星宽环 / 天王星垂直细暗环共用） ==========
// 逐片元计算行星 3D 球体在环面上的圆柱本影与半影过渡（配合 inertialGroup 随公转呈现真实四季环影与二分点消隐）
function createRingMaterial(initialRadius, baseOpacity) {
    return new THREE.ShaderMaterial({
        uniforms: {
            uRingCenter: {value: new THREE.Vector3()},
            uPlanetRadius: {value: initialRadius || 10},
            uOpacity: {value: typeof baseOpacity === 'number' ? baseOpacity : 0.86},
        },
        vertexShader: `
            attribute vec3 ringColor;
            varying vec3 vColor;
            varying vec3 vWorldPos;
            void main() {
                vColor = ringColor;
                vec4 worldPos = modelMatrix * vec4(position, 1.0);
                vWorldPos = worldPos.xyz;
                gl_Position = projectionMatrix * viewMatrix * worldPos;
            }
        `,
        fragmentShader: `
            uniform vec3 uRingCenter;
            uniform float uPlanetRadius;
            uniform float uOpacity;
            varying vec3 vColor;
            varying vec3 vWorldPos;
            void main() {
                float centerDist = length(uRingCenter);
                vec3 sunToCenter = centerDist > 0.001 ? uRingCenter / centerDist : vec3(1.0, 0.0, 0.0);
                vec3 rel = vWorldPos - uRingCenter;
                float along = dot(rel, sunToCenter);
                float shadow = 1.0;
                if (along > 0.0) {
                    float perp = length(rel - sunToCenter * along);
                    shadow = mix(0.16, 1.0, smoothstep(uPlanetRadius * 0.93, uPlanetRadius * 1.05, perp));
                }
                float phase = 0.9 + 0.1 * clamp(-along / max(uPlanetRadius * 1.5, 0.001), -1.0, 1.0);
                gl_FragColor = vec4(vColor * phase * shadow, uOpacity);
            }
        `,
        side: THREE.DoubleSide,
        transparent: true,
        depthWrite: false,
    });
}

// 合并同父节点的多个 RingGeometry 为单 BufferGeometry（4 -> 2 Draw Call）
function buildMergedRingGeometry(bands) {
    var tmpColor = new THREE.Color();
    var geos = [];
    var totalVerts = 0;
    for (var b = 0; b < bands.length; b++) {
        var band = bands[b];
        var geo = new THREE.RingGeometry(band.innerR, band.outerR, 128);
        var pos = geo.attributes.position;
        var colors = new Float32Array(pos.count * 3);
        var span = band.outerR - band.innerR;
        for (var i = 0; i < pos.count; i++) {
            var px = pos.getX(i);
            var py = pos.getY(i);
            var d = Math.sqrt(px * px + py * py);
            var t = clampNum((d - band.innerR) / span, 0, 1);
            if (t < 0.5) {
                tmpColor.lerpColors(band.colorInner, band.colorMid, t / 0.5);
            } else {
                tmpColor.lerpColors(band.colorMid, band.colorOuter, (t - 0.5) / 0.5);
            }
            colors[i * 3] = tmpColor.r;
            colors[i * 3 + 1] = tmpColor.g;
            colors[i * 3 + 2] = tmpColor.b;
        }
        geo.setAttribute('ringColor', new THREE.BufferAttribute(colors, 3));
        geos.push(geo);
        totalVerts += pos.count;
    }

    var mergedPos = new Float32Array(totalVerts * 3);
    var mergedNorm = new Float32Array(totalVerts * 3);
    var mergedUv = new Float32Array(totalVerts * 2);
    var mergedCol = new Float32Array(totalVerts * 3);
    var mergedIndices = [];
    var vertOffset = 0;

    for (var g = 0; g < geos.length; g++) {
        var part = geos[g];
        var count = part.attributes.position.count;
        mergedPos.set(part.attributes.position.array, vertOffset * 3);
        mergedNorm.set(part.attributes.normal.array, vertOffset * 3);
        mergedUv.set(part.attributes.uv.array, vertOffset * 2);
        mergedCol.set(part.attributes.ringColor.array, vertOffset * 3);
        if (part.index) {
            var idxArr = part.index.array;
            for (var k = 0; k < idxArr.length; k++) {
                mergedIndices.push(idxArr[k] + vertOffset);
            }
        }
        vertOffset += count;
        part.dispose();
    }

    var merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(mergedPos, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(mergedNorm, 3));
    merged.setAttribute('uv', new THREE.BufferAttribute(mergedUv, 2));
    merged.setAttribute('ringColor', new THREE.BufferAttribute(mergedCol, 3));
    merged.setIndex(mergedIndices);
    return merged;
}

// ========== 零流量程序化卫星地貌纹理（Moon / Io / Europa / Titan） ==========
var _cachedMoonTextures = {};

function makeSeededPrng(seed) {
    var s = seed >>> 0 || 1;
    return function () {
        s = (s + 0x6d2b79f5) >>> 0;
        var t = s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function getProceduralMoonTextures(moonName) {
    if (_cachedMoonTextures[moonName]) return _cachedMoonTextures[moonName];
    if (typeof document === 'undefined') return null;

    if (moonName === 'Moon') {
        var w = 512;
        var h = 256;
        var colorCanvas = document.createElement('canvas');
        colorCanvas.width = w;
        colorCanvas.height = h;
        var cCtx = colorCanvas.getContext('2d');

        var bumpCanvas = document.createElement('canvas');
        bumpCanvas.width = w;
        bumpCanvas.height = h;
        var bCtx = bumpCanvas.getContext('2d');
        if (!cCtx || !bCtx) return null;

        var nextRand = makeSeededPrng(0x4d4f4f4e);
        cCtx.fillStyle = '#b9b6ae';
        cCtx.fillRect(0, 0, w, h);
        bCtx.fillStyle = '#808080';
        bCtx.fillRect(0, 0, w, h);

        for (var m = 0; m < 14; m++) {
            var mx = nextRand() * w;
            var my = h * (0.22 + nextRand() * 0.56);
            var mr = 22 + nextRand() * 52;
            var mg = cCtx.createRadialGradient(mx, my, mr * 0.1, mx, my, mr);
            mg.addColorStop(0, 'rgba(96, 98, 104, 0.46)');
            mg.addColorStop(0.6, 'rgba(108, 110, 114, 0.24)');
            mg.addColorStop(1, 'rgba(185, 182, 174, 0)');
            cCtx.fillStyle = mg;
            cCtx.beginPath();
            cCtx.arc(mx, my, mr, 0, Math.PI * 2);
            cCtx.fill();
        }

        for (var k = 0; k < 150; k++) {
            var cx = nextRand() * w;
            var cy = h * (0.08 + nextRand() * 0.84);
            var latSin = Math.max(0.32, Math.sin((cy / h) * Math.PI));
            var cr = 2.2 + Math.pow(nextRand(), 2.4) * 18;
            var rx = cr / latSin;

            cCtx.save();
            cCtx.translate(cx, cy);
            cCtx.scale(rx / cr, 1);
            var cg = cCtx.createRadialGradient(0, 0, cr * 0.2, 0, 0, cr * 1.25);
            cg.addColorStop(0, 'rgba(130, 128, 124, 0.35)');
            cg.addColorStop(0.76, 'rgba(145, 143, 138, 0.25)');
            cg.addColorStop(0.92, 'rgba(232, 230, 224, 0.48)');
            cg.addColorStop(1, 'rgba(185, 182, 174, 0)');
            cCtx.fillStyle = cg;
            cCtx.beginPath();
            cCtx.arc(0, 0, cr * 1.25, 0, Math.PI * 2);
            cCtx.fill();
            cCtx.restore();

            bCtx.save();
            bCtx.translate(cx, cy);
            bCtx.scale(rx / cr, 1);
            var bg = bCtx.createRadialGradient(0, 0, cr * 0.15, 0, 0, cr * 1.15);
            bg.addColorStop(0, 'rgba(42, 42, 42, 0.65)');
            bg.addColorStop(0.75, 'rgba(70, 70, 70, 0.45)');
            bg.addColorStop(0.93, 'rgba(235, 235, 235, 0.7)');
            bg.addColorStop(1, 'rgba(128, 128, 128, 0)');
            bCtx.fillStyle = bg;
            bCtx.beginPath();
            bCtx.arc(0, 0, cr * 1.15, 0, Math.PI * 2);
            bCtx.fill();
            bCtx.restore();
        }

        var map = new THREE.CanvasTexture(colorCanvas);
        if (map.colorSpace !== undefined) map.colorSpace = THREE.SRGBColorSpace;
        map.wrapS = THREE.RepeatWrapping;
        var bumpMap = new THREE.CanvasTexture(bumpCanvas);
        bumpMap.wrapS = THREE.RepeatWrapping;
        _cachedMoonTextures.Moon = {map: map, bumpMap: bumpMap, bumpScale: 0.045};
        return _cachedMoonTextures.Moon;
    }

    if (moonName === 'Io') {
        // 木卫一：硫磺火山平原 + 橘红喷发晕环与暗色破火山口
        var iw = 256;
        var ih = 128;
        var ic = document.createElement('canvas');
        ic.width = iw;
        ic.height = ih;
        var ictx = ic.getContext('2d');
        if (!ictx) return null;
        var irand = makeSeededPrng(0x494f564f);
        var baseGrad = ictx.createLinearGradient(0, 0, 0, ih);
        baseGrad.addColorStop(0, '#b58d3d');
        baseGrad.addColorStop(0.25, '#e2ca63');
        baseGrad.addColorStop(0.5, '#ebd878');
        baseGrad.addColorStop(0.75, '#ddb855');
        baseGrad.addColorStop(1, '#a97f38');
        ictx.fillStyle = baseGrad;
        ictx.fillRect(0, 0, iw, ih);

        for (var p = 0; p < 28; p++) {
            var px = irand() * iw;
            var py = ih * (0.14 + irand() * 0.72);
            var pr = 8 + irand() * 22;
            var pg = ictx.createRadialGradient(px, py, pr * 0.08, px, py, pr);
            var warm = irand() > 0.45;
            pg.addColorStop(0, warm ? 'rgba(188, 68, 28, 0.72)' : 'rgba(248, 244, 195, 0.65)');
            pg.addColorStop(0.45, warm ? 'rgba(226, 134, 42, 0.42)' : 'rgba(218, 195, 82, 0.35)');
            pg.addColorStop(1, 'rgba(226, 202, 99, 0)');
            ictx.fillStyle = pg;
            ictx.beginPath();
            ictx.arc(px, py, pr, 0, Math.PI * 2);
            ictx.fill();
        }
        for (var v = 0; v < 18; v++) {
            var vx = irand() * iw;
            var vy = ih * (0.16 + irand() * 0.68);
            var vr = 1.6 + irand() * 2.8;
            ictx.fillStyle = 'rgba(48, 30, 18, 0.78)';
            ictx.beginPath();
            ictx.arc(vx, vy, vr, 0, Math.PI * 2);
            ictx.fill();
        }
        var imap = new THREE.CanvasTexture(ic);
        if (imap.colorSpace !== undefined) imap.colorSpace = THREE.SRGBColorSpace;
        imap.wrapS = THREE.RepeatWrapping;
        _cachedMoonTextures.Io = {map: imap, bumpMap: null, bumpScale: 0};
        return _cachedMoonTextures.Io;
    }

    if (moonName === 'Europa') {
        // 木卫二：高反照率冰壳 + 纵横交错的红褐色冰原张裂纹 (Lineae)
        var ew = 256;
        var eh = 128;
        var ec = document.createElement('canvas');
        ec.width = ew;
        ec.height = eh;
        var ectx = ec.getContext('2d');
        if (!ectx) return null;
        var erand = makeSeededPrng(0x4555524f);
        var eGrad = ectx.createLinearGradient(0, 0, 0, eh);
        eGrad.addColorStop(0, '#cfc8bc');
        eGrad.addColorStop(0.5, '#eae4d8');
        eGrad.addColorStop(1, '#cbc3b6');
        ectx.fillStyle = eGrad;
        ectx.fillRect(0, 0, ew, eh);

        for (var patch = 0; patch < 12; patch++) {
            var ex = erand() * ew;
            var ey = eh * (0.2 + erand() * 0.6);
            var er = 14 + erand() * 28;
            var eg = ectx.createRadialGradient(ex, ey, 1, ex, ey, er);
            eg.addColorStop(0, 'rgba(182, 152, 122, 0.32)');
            eg.addColorStop(1, 'rgba(234, 228, 216, 0)');
            ectx.fillStyle = eg;
            ectx.beginPath();
            ectx.arc(ex, ey, er, 0, Math.PI * 2);
            ectx.fill();
        }
        for (var ln = 0; ln < 34; ln++) {
            ectx.strokeStyle = ln % 3 === 0 ? 'rgba(148, 96, 68, 0.52)' : 'rgba(175, 132, 102, 0.36)';
            ectx.lineWidth = 0.7 + erand() * 1.1;
            ectx.beginPath();
            var x0 = erand() * ew;
            var y0 = eh * (0.1 + erand() * 0.8);
            ectx.moveTo(x0, y0);
            ectx.bezierCurveTo(
                x0 + (erand() - 0.5) * 110,
                y0 + (erand() - 0.5) * 55,
                x0 + (erand() - 0.5) * 140,
                y0 + (erand() - 0.5) * 65,
                x0 + (erand() - 0.5) * 180,
                clampNum(y0 + (erand() - 0.5) * 70, 6, eh - 6),
            );
            ectx.stroke();
        }
        var emap = new THREE.CanvasTexture(ec);
        if (emap.colorSpace !== undefined) emap.colorSpace = THREE.SRGBColorSpace;
        emap.wrapS = THREE.RepeatWrapping;
        _cachedMoonTextures.Europa = {map: emap, bumpMap: null, bumpScale: 0};
        return _cachedMoonTextures.Europa;
    }

    if (moonName === 'Titan') {
        // 土卫六：浓厚橙褐色氮甲烷霾层条带与暗色烃湖斑块
        var tw = 256;
        var th = 128;
        var tc = document.createElement('canvas');
        tc.width = tw;
        tc.height = th;
        var tctx = tc.getContext('2d');
        if (!tctx) return null;
        var trand = makeSeededPrng(0x5449544e);
        var tGrad = tctx.createLinearGradient(0, 0, 0, th);
        tGrad.addColorStop(0, '#9e6426');
        tGrad.addColorStop(0.28, '#c78336');
        tGrad.addColorStop(0.5, '#de9c48');
        tGrad.addColorStop(0.76, '#c98538');
        tGrad.addColorStop(1, '#a86d2c');
        tctx.fillStyle = tGrad;
        tctx.fillRect(0, 0, tw, th);

        for (var d = 0; d < 10; d++) {
            var dx = trand() * tw;
            var dy = th * (0.35 + trand() * 0.3);
            var dr = 16 + trand() * 26;
            var dg = tctx.createRadialGradient(dx, dy, 2, dx, dy, dr);
            dg.addColorStop(0, 'rgba(112, 68, 26, 0.28)');
            dg.addColorStop(1, 'rgba(200, 133, 56, 0)');
            tctx.fillStyle = dg;
            tctx.beginPath();
            tctx.arc(dx, dy, dr, 0, Math.PI * 2);
            tctx.fill();
        }
        var tmap = new THREE.CanvasTexture(tc);
        if (tmap.colorSpace !== undefined) tmap.colorSpace = THREE.SRGBColorSpace;
        tmap.wrapS = THREE.RepeatWrapping;
        _cachedMoonTextures.Titan = {map: tmap, bumpMap: null, bumpScale: 0, atmosphereColor: 0xf0a84e};
        return _cachedMoonTextures.Titan;
    }

    return null;
}

// 轻量 Fresnel 大气壳材质（行星与土卫六共用）
function createFresnelAtmosphereMesh(hexColor, radiusScale, intensity) {
    var atmosphereGeometry = new THREE.SphereGeometry(radiusScale || 1.08, 24, 24);
    var atmosphereMaterial = new THREE.ShaderMaterial({
        uniforms: {
            atmColor: {value: new THREE.Color(hexColor)},
            intensity: {value: typeof intensity === 'number' ? intensity : 3.0},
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
        depthWrite: false,
    });
    return new THREE.Mesh(atmosphereGeometry, atmosphereMaterial);
}

// 地球夜晚城市灯光晨昏线遮罩：仅在背阳面点亮 emissiveMap，向阳面白天自动熄灭
function applyEarthNightMask(material) {
    material.onBeforeCompile = function (shader) {
        shader.vertexShader = shader.vertexShader
            .replace(
                '#include <common>',
                '#include <common>\nvarying vec3 vSsgWorldPos;\nvarying vec3 vSsgWorldNormal;',
            )
            .replace(
                '#include <project_vertex>',
                '#include <project_vertex>\nvSsgWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvSsgWorldNormal = normalize(mat3(modelMatrix) * objectNormal);',
            );
        shader.fragmentShader = shader.fragmentShader
            .replace(
                '#include <common>',
                '#include <common>\nvarying vec3 vSsgWorldPos;\nvarying vec3 vSsgWorldNormal;',
            )
            .replace(
                '#include <emissivemap_fragment>',
                '#include <emissivemap_fragment>\nvec3 ssgSunDir = normalize(-vSsgWorldPos);\nfloat ssgNightMask = smoothstep(-0.12, 0.22, -dot(normalize(vSsgWorldNormal), ssgSunDir));\ntotalEmissiveRadiance *= ssgNightMask;',
            );
    };
    material.customProgramCacheKey = function () {
        return 'earth-night-mask-v1';
    };
}

// 创建卫星系统：挂载于 inertialGroup 下，既不随行星自转飞旋，又保持卫星轨道倾角在惯性空间恒定
function createMoonSystem(data, geometry, orbitGeometry, orbitMaterial, epochMs) {
    var moonData = DEMO_MOONS.filter(function (moon) {
        return moon.parent === data.name;
    });
    var moonSystem = new THREE.Object3D();
    moonSystem.position.set(0, 0, 0);
    moonSystem.rotation.z = data.tilt || 0;
    moonSystem.scale.setScalar(data.size);
    var moons = [];
    if (moonData.length === 0) return {system: null, moons: moons};

    var parentReal = data.real;
    var parentRadiusKm = parentReal ? parentReal.radiusKm : 6371;
    var previousPeriodSec = 0;

    moonData.forEach(function (moon, index) {
        var ratio = clampNum(0.42 * Math.pow(moon.radiusKm / parentRadiusKm, 0.35), 0.1, 0.3);
        var orbitRadius = getMoonOrbitRadius(data.size, moonData.length, index);
        // 下调最小周期阈值至 3.5s，使木卫一(4.84s)/木卫二(9.72s)/木卫三(19.59s)严格保留 1:2:4 拉普拉斯共振
        var periodSec = Math.max(3.5, (Math.abs(moon.periodDays) / 365.25) * 1000);
        if (periodSec <= previousPeriodSec) periodSec = previousPeriodSec * 1.15;
        periodSec = Math.min(90, periodSec);
        previousPeriodSec = periodSec;
        if (moon.periodDays < 0) periodSec = -periodSec;

        var orbitLine = new THREE.Line(orbitGeometry, orbitMaterial);
        orbitLine.scale.setScalar(orbitRadius);
        moonSystem.add(orbitLine);

        var moonPivot = new THREE.Object3D();
        if (RANDOM_SEED !== null) {
            moonPivot.rotation.y = random() * Math.PI * 2;
        } else {
            var phaseDays = (epochMs - 946728000000) / 86400000;
            var rawAngle = ((phaseDays / moon.periodDays) * Math.PI * 2 + index * 1.71) % (Math.PI * 2);
            moonPivot.rotation.y = rawAngle < 0 ? rawAngle + Math.PI * 2 : rawAngle;
        }

        var moonTex = getProceduralMoonTextures(moon.name);
        var moonMatOptions = {
            color: moonTex ? 0xffffff : moon.color,
            roughness: moon.name === 'Europa' ? 0.58 : 0.9,
            metalness: 0.02,
        };
        if (moonTex && moonTex.map) {
            moonMatOptions.map = moonTex.map;
        }
        if (moonTex && moonTex.bumpMap) {
            moonMatOptions.bumpMap = moonTex.bumpMap;
            moonMatOptions.bumpScale = moonTex.bumpScale || 0.045;
        }
        var moonMesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial(moonMatOptions));
        moonMesh.scale.setScalar(ratio);
        moonMesh.position.x = orbitRadius;
        moonMesh.userData.moon = {
            name: moon.nameCN,
            nameEN: moon.name,
            parent: data.name,
            radiusKm: moon.radiusKm,
            periodDays: moon.periodDays,
            gravity: moon.gravity,
            real: {
                radiusKm: moon.radiusKm,
                gravity: moon.gravity,
            },
        };
        if (moonTex && moonTex.atmosphereColor) {
            var titanHaze = createFresnelAtmosphereMesh(moonTex.atmosphereColor, 1.13, 2.5);
            moonMesh.add(titanHaze);
        }
        moonPivot.add(moonMesh);
        moonSystem.add(moonPivot);
        moons.push({
            name: moon.nameCN,
            nameEN: moon.name,
            pivot: moonPivot,
            mesh: moonMesh,
            orbitLine: orbitLine,
            orbitRadius: orbitRadius,
            periodSec: periodSec,
            periodDays: moon.periodDays,
            ratio: ratio,
            color: moon.color,
        });
    });
    return {system: moonSystem, moons: moons};
}

// 同步惯性定向组逆向抵消公转旋转，确保轴倾角与光环在世界系恒指固定天极
function syncInertialFrame(item) {
    if (item && item.inertialGroup && item.pivot) {
        item.inertialGroup.rotation.y = -item.pivot.rotation.y;
    }
}

// O(1) 视距球体 LOD 切换：聚焦或近景切高模 (64x48)，中景 (32x32)，远景切低模 (16x16)
function updatePlanetLOD(item, camDist, isFocused) {
    if (!item || !item.planet || item.isComet) return;
    var radius = item.displaySize || 10;
    var dist = Math.max(0.1, Number(camDist) || 200);
    var apparent = radius / dist;
    var targetGeo = isFocused || apparent > 0.13 ? GEO_HIGH : apparent > 0.032 ? GEO_MID : GEO_LOW;
    if (item.planet.geometry !== targetGeo) {
        item.planet.geometry = targetGeo;
    }
}

function createPlanets() {
    var moonGeometry = GEO_LOW;
    var moonOrbitPoints = [];
    for (var m = 0; m <= 64; m++) {
        var mAngle = (m / 64) * Math.PI * 2;
        moonOrbitPoints.push(new THREE.Vector3(Math.cos(mAngle), 0, Math.sin(mAngle)));
    }
    var moonOrbitGeometry = new THREE.BufferGeometry().setFromPoints(moonOrbitPoints);
    var moonOrbitMaterial = new THREE.LineBasicMaterial({color: 0x8899bb, transparent: true, opacity: 0.18});

    var initEpochMs = resolveInitialEpochMs();
    if (state.time) {
        state.time.epochMs = initEpochMs;
        if (RANDOM_SEED === null) {
            state.time.clockMs =
                ((initEpochMs - Date.UTC(2026, 0, 1)) / 86400000 / 365.25) * SIM_SECONDS_PER_YEAR * 1000;
        }
    }
    var initialEphem = RANDOM_SEED === null ? getAllHeliocentricStates(initEpochMs) : null;

    // 预计算八大行星在 Real 档下的距离及相邻间距，用于希尔球 35% 防跨轨包络
    var realDistances = PLANETS.map(function (d) {
        return d.real ? computeRealDistance(d.real.distAU) : d.distance;
    });
    var sunRealRadius = 20 * REAL_SUN_SCALE;

    PLANETS.forEach(function (data, planetIdx) {
        var pivot = new THREE.Object3D();
        if (RANDOM_SEED !== null) {
            pivot.rotation.y = random() * Math.PI * 2;
        } else {
            var ep = initialEphem && initialEphem[data.name];
            pivot.rotation.y = ep ? ep.lonRad : 0;
        }
        state.scene.add(pivot);

        // 惯性定向锚点：承载轨道径向/垂直位移，并用 rotation.y = -pivot.rotation.y 保持轴倾角在惯性空间恒定
        var inertialGroup = new THREE.Object3D();
        inertialGroup.position.set(data.distance, 0, 0);
        inertialGroup.rotation.y = -pivot.rotation.y;
        pivot.add(inertialGroup);

        var isGasGiant =
            data.name === 'Jupiter' || data.name === 'Saturn' || data.name === 'Uranus' || data.name === 'Neptune';
        var material = new THREE.MeshStandardMaterial({
            color: data.baseColor || 0x8899aa,
            roughness: isGasGiant ? 0.6 : 0.9,
            metalness: isGasGiant ? 0.2 : 0.05,
        });

        var tiltGroup = new THREE.Object3D();
        tiltGroup.rotation.z = data.tilt;
        inertialGroup.add(tiltGroup);

        var planet = new THREE.Mesh(GEO_MID, material);
        planet.scale.setScalar(data.size);
        tiltGroup.add(planet);

        // 云层（地球）：FrontSide 减半透明光栅化开销，贴图到达前隐藏避免灰白雾球闪烁
        var cloudsMesh = null;
        if (data.clouds) {
            var cloudsGeometry = new THREE.SphereGeometry(1.02, 32, 32);
            var cloudsMaterial = new THREE.MeshBasicMaterial({
                transparent: true,
                opacity: 0.3,
                blending: THREE.AdditiveBlending,
                depthWrite: false,
                side: THREE.FrontSide,
            });
            cloudsMesh = new THREE.Mesh(cloudsGeometry, cloudsMaterial);
            cloudsMesh.scale.setScalar(data.size);
            cloudsMesh.visible = false;
            tiltGroup.add(cloudsMesh);

            loadTexture(data.clouds).then(function (texture) {
                if (!texture) return;
                cloudsMesh.material.map = texture;
                cloudsMesh.material.needsUpdate = true;
                cloudsMesh.visible = true;
            });
        }

        // 大气层（地球、金星）：减负为 24x24 网格
        var atmosphereMesh = null;
        if (data.atmosphereColor) {
            atmosphereMesh = createFresnelAtmosphereMesh(data.atmosphereColor, 1.08, 3.0);
            atmosphereMesh.scale.setScalar(data.size);
            tiltGroup.add(atmosphereMesh);
        }

        // 行星环（土星宽环 / 天王星 98° 垂直细暗环，内外双环合并为单 BufferGeometry）
        var ringMaterial = null;
        var ringMesh = null;
        if (data.ring) {
            if (data.ring === 'uranus') {
                ringMaterial = createRingMaterial(data.size, 0.36);
                var uranusRingGeo = buildMergedRingGeometry([
                    {
                        innerR: 1.33,
                        outerR: 1.41,
                        colorInner: new THREE.Color(0x5a7385),
                        colorMid: new THREE.Color(0x8db2c7),
                        colorOuter: new THREE.Color(0x637d90),
                    },
                    {
                        innerR: 1.46,
                        outerR: 1.52,
                        colorInner: new THREE.Color(0x6b889c),
                        colorMid: new THREE.Color(0xa8cde0),
                        colorOuter: new THREE.Color(0x566d7e),
                    },
                ]);
                ringMesh = new THREE.Mesh(uranusRingGeo, ringMaterial);
                ringMesh.rotation.x = Math.PI / 2;
                planet.add(ringMesh);
            } else {
                ringMaterial = createRingMaterial(data.size, 0.86);
                var saturnRingGeo = buildMergedRingGeometry([
                    {
                        innerR: 1.02,
                        outerR: 1.22,
                        colorInner: new THREE.Color(0x664430),
                        colorMid: new THREE.Color(0xddbb77),
                        colorOuter: new THREE.Color(0x886644),
                    },
                    {
                        innerR: 1.28,
                        outerR: 1.5,
                        colorInner: new THREE.Color(0x775533),
                        colorMid: new THREE.Color(0xccaa66),
                        colorOuter: new THREE.Color(0x554430),
                    },
                ]);
                ringMesh = new THREE.Mesh(saturnRingGeo, ringMaterial);
                ringMesh.rotation.x = Math.PI / 2;
                planet.add(ringMesh);
            }
        }

        // 名称标签挂在 inertialGroup 上，自动同步三维倾角椭圆高度
        var label = createLabel(data.name);
        label.position.set(0, data.size + 3, 0);
        inertialGroup.add(label);

        var moonInfo = createMoonSystem(data, moonGeometry, moonOrbitGeometry, moonOrbitMaterial, initEpochMs);
        if (moonInfo.system) inertialGroup.add(moonInfo.system);

        var realSize = (function () {
            var real = data.real;
            return real ? clampNum(10 * Math.pow(real.radiusKm / 6371, 0.42), 4, 70) : data.size;
        })();
        var realDist = realDistances[planetIdx];
        var innerGap = planetIdx === 0 ? realDist - sunRealRadius : realDist - realDistances[planetIdx - 1];
        var outerGap = planetIdx < PLANETS.length - 1 ? realDistances[planetIdx + 1] - realDist : innerGap;
        var minNeighborGap = Math.max(10, Math.min(innerGap, outerGap));
        // 希尔球 35% 间距上限（对无卫星内邻的金星-地球间隙保底在地球大气层外 1.52R，仍与金星保留 >8 单位净距）
        var minSafeMoonR = data.ring ? realSize * 1.68 : realSize * 1.52;
        var realMaxMoonWorldRadius = Math.max(minSafeMoonR, minNeighborGap * 0.35);

        var item = {
            index: state.planets.length,
            pivot: pivot,
            inertialGroup: inertialGroup,
            tiltGroup: tiltGroup,
            planet: planet,
            clouds: cloudsMesh,
            atmosphere: atmosphereMesh,
            ringMaterial: ringMaterial,
            ringInner: ringMesh,
            ringOuter: null,
            label: label,
            moonSystem: moonInfo.system,
            moons: moonInfo.moons,
            data: data,
            stylizedSize: data.size,
            displaySize: data.size,
            stylizedDistance: data.distance,
            realSize: realSize,
            realDistance: realDist,
            realMaxMoonWorldRadius: realMaxMoonWorldRadius,
            stylizedOrbitRadPerSec: (function () {
                var py = data.real ? data.real.periodY : data.period;
                var stylizedYears = py <= 2 ? py : 2 * Math.pow(py / 2, 0.58);
                return (2 * Math.PI) / (stylizedYears * SIM_SECONDS_PER_YEAR);
            })(),
            realOrbitRadPerSec: (function () {
                var py = data.real ? data.real.periodY : data.period;
                return (2 * Math.PI) / (py * SIM_SECONDS_PER_YEAR);
            })(),
            orbitRadPerSec: (function () {
                var py = data.real ? data.real.periodY : data.period;
                var stylizedYears = py <= 2 ? py : 2 * Math.pow(py / 2, 0.58);
                return (2 * Math.PI) / (stylizedYears * SIM_SECONDS_PER_YEAR);
            })(),
            spinPerSec:
                data.name === 'Mercury' && data.real
                    ? 1.5 * ((2 * Math.PI) / (data.real.periodY * SIM_SECONDS_PER_YEAR))
                    : data.rotationSpeed * 60,
            cloudPerSec: data.rotationSpeed * 1.1 * 60,
            _texTier: null,
            applyUpgradedTexture: function (tex) {
                if (!tex) return;
                var prevMap = planet.material.map;
                planet.material.map = tex;
                planet.material.color.setHex(0xffffff);
                planet.material.needsUpdate = true;
                if (prevMap && prevMap !== tex && typeof prevMap.dispose === 'function') {
                    prevMap.dispose();
                }
            },
        };

        if (data.texture) {
            loadTexture(data.texture).then(function (texture) {
                if (!texture) return;
                item.applyUpgradedTexture(texture);
            });
        }

        if (data.name === 'Earth' && TEXTURES.earthNight) {
            applyEarthNightMask(material);
            loadTexture(TEXTURES.earthNight).then(function (texture) {
                if (!texture) return;
                material.emissiveMap = texture;
                material.emissive = new THREE.Color(0xffcc66);
                material.emissiveIntensity = 1.05;
                material.needsUpdate = true;
            });
        }

        state.planets.push(item);
    });

    createExtraBodies();
}

// ========== 哈雷彗星零贴图双彗尾几何（沿局部 +Y 伸展，curveX 控制尘埃尾弯曲） ==========
function createCometTailGeometry(radialSegs, heightSegs, baseR, tipR, curveX) {
    var geo = new THREE.CylinderGeometry(tipR, baseR, 1, radialSegs, heightSegs, true);
    var pos = geo.attributes.position;
    var tailProgress = new Float32Array(pos.count);
    for (var i = 0; i < pos.count; i++) {
        // CylinderGeometry 默认 y ∈ [-0.5, 0.5]（底端 -0.5 半径 baseR，顶端 +0.5 半径 tipR）
        var t = clampNum(pos.getY(i) + 0.5, 0, 1); // 0 = 彗核端, 1 = 彗尾末端
        var bx = pos.getX(i) + curveX * t * t;
        var bz = pos.getZ(i);
        pos.setXYZ(i, bx, t, bz);
        tailProgress[i] = t;
    }
    geo.setAttribute('tailT', new THREE.BufferAttribute(tailProgress, 1));
    geo.computeVertexNormals();
    return geo;
}

function createCometTailMaterial(hexColor, baseAlpha) {
    return new THREE.ShaderMaterial({
        uniforms: {
            uColor: {value: new THREE.Color(hexColor)},
            uIntensity: {value: baseAlpha},
        },
        vertexShader: `
            attribute float tailT;
            varying float vTailT;
            varying vec3 vNormal;
            varying vec3 vViewDir;
            void main() {
                vTailT = tailT;
                vec4 worldPos = modelMatrix * vec4(position, 1.0);
                vNormal = normalize(mat3(modelMatrix) * normal);
                vViewDir = normalize(cameraPosition - worldPos.xyz);
                gl_Position = projectionMatrix * viewMatrix * worldPos;
            }
        `,
        fragmentShader: `
            uniform vec3 uColor;
            uniform float uIntensity;
            varying float vTailT;
            varying vec3 vNormal;
            varying vec3 vViewDir;
            void main() {
                float axial = pow(max(0.0, 1.0 - vTailT), 1.75) * smoothstep(0.0, 0.06, vTailT);
                float edge = pow(abs(dot(normalize(vViewDir), normalize(vNormal))), 0.85);
                float alpha = uIntensity * axial * (0.35 + 0.65 * edge);
                gl_FragColor = vec4(uColor, alpha);
            }
        `,
        transparent: true,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
    });
}

function positionMinorBodyFromElements(item, mix) {
    var el = item.elements;
    var E = solveKepler(item.meanAnomaly, el.e);
    var pt = orbitPointFromEccentricAnomaly(el, E);
    var rAU = Math.max(0.05, pt.rAU);
    var invR = 1 / rAU;
    var ux = pt.xAU * invR;
    var uy = pt.yAU * invR;
    var uz = pt.zAU * invR;

    var rStylized = computeStylizedMinorRadius(item.data.name, rAU);
    var rReal = computeRealDistance(rAU);
    var worldR = rStylized + (rReal - rStylized) * mix;

    var wx = ux * worldR;
    var wy = uy * worldR;
    var wz = uz * worldR;

    item.pivot.rotation.y = pt.lonRad;
    var rHoriz = Math.sqrt(wx * wx + wz * wz);
    item.inertialGroup.position.set(rHoriz, wy, 0);
    item.inertialGroup.rotation.y = -pt.lonRad;
    item.currentAU = rAU;

    if (item.isComet && item.ionTail && item.dustTail) {
        // 太阳风活动度：过近日点 (~0.59 AU) 时暴涨，远日点 (>6 AU) 收敛为微弱彗发
        var activity = clampNum(1.65 / Math.max(0.58, rAU), 0.06, 1.0);
        var actCurve = Math.pow(activity, 1.35);
        var scaleBoost = 1 + 1.5 * mix;

        _tmpAntiSun.set(ux, uy, uz).normalize();
        // 离子尾：严格背离太阳（+antiSun）
        item.ionTail.quaternion.setFromUnitVectors(_tmpUp, _tmpAntiSun);
        var ionLen = (8 + 82 * actCurve) * scaleBoost;
        var ionWid = (1.1 + 3.0 * actCurve) * (0.85 + 0.35 * mix);
        item.ionTail.scale.set(ionWid, ionLen, ionWid);
        item.ionTail.material.uniforms.uIntensity.value = 0.08 + 0.68 * actCurve;
        item.ionTail.visible = activity > 0.08;

        // 尘埃尾：受辐射压与轨道惯性共同作用，向轨道运动反方向柔和弯曲
        var dE = 0.03;
        var ptAhead = orbitPointFromEccentricAnomaly(el, E + dE);
        _tmpVelDir.set(ptAhead.xAU - pt.xAU, ptAhead.yAU - pt.yAU, ptAhead.zAU - pt.zAU);
        if (_tmpVelDir.lengthSq() < 1e-10) _tmpVelDir.set(-uz, 0, ux);
        _tmpVelDir.normalize();

        // 构造正交基：+Y = 背日方向，+X = 逆速度尾迹投影方向
        _tmpLagX.copy(_tmpVelDir).negate();
        _tmpLagX.addScaledVector(_tmpAntiSun, -_tmpLagX.dot(_tmpAntiSun));
        if (_tmpLagX.lengthSq() < 1e-8) _tmpLagX.set(1, 0, 0);
        _tmpLagX.normalize();
        _tmpBiZ.crossVectors(_tmpLagX, _tmpAntiSun).normalize();
        _tmpLagX.crossVectors(_tmpAntiSun, _tmpBiZ).normalize();

        _tmpBasisMat.makeBasis(_tmpLagX, _tmpAntiSun, _tmpBiZ);
        item.dustTail.quaternion.setFromRotationMatrix(_tmpBasisMat);
        var dustLen = (6 + 58 * actCurve) * scaleBoost;
        var dustWid = (1.8 + 5.6 * actCurve) * (0.85 + 0.35 * mix);
        item.dustTail.scale.set(dustWid, dustLen, dustWid * 0.72);
        item.dustTail.material.uniforms.uIntensity.value = 0.06 + 0.52 * actCurve;
        item.dustTail.visible = activity > 0.08;

        if (item.comaGlow) {
            var comaScale = item.displaySize * (1.8 + 2.6 * actCurve);
            item.comaGlow.scale.setScalar(comaScale);
            item.comaGlow.material.opacity = 0.14 + 0.5 * actCurve;
        }
    }
}

// 创建冥王星与哈雷彗星（幂等：若当前场景已创建则直接返回 state.extraBodies）
function createExtraBodies() {
    if (!state.scene) return [];
    if (
        Array.isArray(state.extraBodies) &&
        state.extraBodies.length > 0 &&
        state.extraBodies[0].pivot &&
        state.extraBodies[0].pivot.parent === state.scene
    ) {
        return state.extraBodies;
    }

    state.extraBodies = [];
    var epochMs = resolveInitialEpochMs();
    var mix = state.scale ? state.scale.mix : 0;
    var cometNucleusGeo = new THREE.IcosahedronGeometry(1, 1);

    EXTRA_BODIES.forEach(function (data, idx) {
        var el = getOrbitalElements(data.name, epochMs);
        var initialM = el ? el.meanAnomalyRad : 0;
        if (RANDOM_SEED !== null) {
            // 不消耗主 random() 序列，确保既有星空 ?seed= 哈希完全不变
            var hSeed = ((RANDOM_SEED ^ (0x504c5554 + idx * 0x1986)) >>> 0) || 1;
            initialM = ((hSeed % 628318) / 100000) - Math.PI;
        }

        var pivot = new THREE.Object3D();
        state.scene.add(pivot);

        var inertialGroup = new THREE.Object3D();
        pivot.add(inertialGroup);

        var tiltGroup = new THREE.Object3D();
        tiltGroup.rotation.z = data.tilt || 0;
        inertialGroup.add(tiltGroup);

        var mat = new THREE.MeshStandardMaterial({
            color: data.baseColor || 0xcbb69d,
            roughness: data.isComet ? 0.85 : 0.88,
            metalness: 0.04,
            flatShading: !!data.isComet,
        });
        if (data.isComet) {
            mat.emissive = new THREE.Color(0x2a5c7a);
            mat.emissiveIntensity = 0.35;
        }

        var mesh = new THREE.Mesh(data.isComet ? cometNucleusGeo : GEO_MID, mat);
        var realSize = data.isComet
            ? 2.2
            : clampNum(10 * Math.pow(data.real.radiusKm / 6371, 0.42), 3.6, 70);
        var initSize = data.size + (realSize - data.size) * mix;
        if (data.isComet) {
            mesh.scale.set(initSize * 1.25, initSize * 0.82, initSize * 0.92);
        } else {
            mesh.scale.setScalar(initSize);
        }
        tiltGroup.add(mesh);

        var ionTail = null;
        var dustTail = null;
        var comaGlow = null;
        if (data.isComet) {
            var ionGeo = createCometTailGeometry(14, 10, 0.28, 1.15, 0.0);
            var ionMat = createCometTailMaterial(0x52b8ff, 0.62);
            ionTail = new THREE.Mesh(ionGeo, ionMat);
            ionTail.frustumCulled = false;
            inertialGroup.add(ionTail);

            var dustGeo = createCometTailGeometry(16, 12, 0.38, 1.65, 0.42);
            var dustMat = createCometTailMaterial(0xffe0a3, 0.48);
            dustTail = new THREE.Mesh(dustGeo, dustMat);
            dustTail.frustumCulled = false;
            inertialGroup.add(dustTail);

            var comaMat = new THREE.MeshBasicMaterial({
                color: 0x9ce2ff,
                transparent: true,
                opacity: 0.35,
                blending: THREE.AdditiveBlending,
                depthWrite: false,
            });
            comaGlow = new THREE.Mesh(GEO_LOW, comaMat);
            comaGlow.scale.setScalar(initSize * 2.4);
            inertialGroup.add(comaGlow);
        }

        var label = createLabel(data.name);
        label.position.set(0, initSize + 3, 0);
        inertialGroup.add(label);

        var py = data.real ? data.real.periodY : data.period;
        // 示意档下哈雷约 95 秒完成一圈完整近日点喷发回归，冥王星约 145 秒一圈；Real 档严格还原 75.32 年与 247.94 年
        var stylizedRadPerSec = data.isComet ? (2 * Math.PI) / 95 : (2 * Math.PI) / 145;
        var realRadPerSec = (2 * Math.PI) / (py * SIM_SECONDS_PER_YEAR);

        var extraItem = {
            index: idx,
            isExtra: true,
            isComet: !!data.isComet,
            pivot: pivot,
            inertialGroup: inertialGroup,
            tiltGroup: tiltGroup,
            planet: mesh,
            clouds: null,
            atmosphere: null,
            ringMaterial: null,
            ringInner: null,
            ringOuter: null,
            ionTail: ionTail,
            dustTail: dustTail,
            comaGlow: comaGlow,
            label: label,
            moonSystem: null,
            moons: [],
            data: data,
            elements: el,
            meanAnomaly: initialM,
            currentAU: data.real ? data.real.distAU : 20,
            stylizedSize: data.size,
            realSize: realSize,
            displaySize: initSize,
            stylizedDistance: data.distance,
            realDistance: computeRealDistance(data.real.distAU),
            stylizedOrbitRadPerSec: stylizedRadPerSec,
            realOrbitRadPerSec: realRadPerSec,
            orbitRadPerSec: stylizedRadPerSec + (realRadPerSec - stylizedRadPerSec) * mix,
            spinPerSec: (data.rotationSpeed || 0.005) * 60,
            applyUpgradedTexture: function (tex) {
                if (!tex) return;
                var prevMap = mesh.material.map;
                mesh.material.map = tex;
                mesh.material.color.setHex(0xffffff);
                mesh.material.needsUpdate = true;
                if (prevMap && prevMap !== tex && typeof prevMap.dispose === 'function') {
                    prevMap.dispose();
                }
            },
        };

        positionMinorBodyFromElements(extraItem, mix);
        state.extraBodies.push(extraItem);
    });

    return state.extraBodies;
}

var _lastExtraFrameAt = -1;

// 每帧推进冥王星与哈雷彗星开普勒轨道运动与太阳风双彗尾姿态（自带帧时间戳防重入保护）
function updateExtraBodies(simDt, epochMs, mix) {
    if (!Array.isArray(state.extraBodies) || state.extraBodies.length === 0) return;
    var now = typeof performance !== 'undefined' ? performance.now() : 0;
    var isDuplicateFrame = now > 0 && Math.abs(now - _lastExtraFrameAt) < 0.05 && simDt !== 0;
    if (!isDuplicateFrame && now > 0) {
        _lastExtraFrameAt = now;
    }
    var dt = isDuplicateFrame ? 0 : Number(simDt) || 0;
    var m = typeof mix === 'number' ? mix : state.scale ? state.scale.mix : 0;

    for (var i = 0; i < state.extraBodies.length; i++) {
        var item = state.extraBodies[i];
        item.orbitRadPerSec =
            item.stylizedOrbitRadPerSec + (item.realOrbitRadPerSec - item.stylizedOrbitRadPerSec) * m;
        var size = item.stylizedSize + (item.realSize - item.stylizedSize) * m;
        item.displaySize = size;
        if (item.isComet) {
            item.planet.scale.set(size * 1.25, size * 0.82, size * 0.92);
        } else {
            item.planet.scale.setScalar(size);
        }
        if (item.label) {
            item.label.position.set(0, size + 3, 0);
        }

        if (dt !== 0) {
            item.meanAnomaly += item.orbitRadPerSec * dt;
            item.planet.rotation.y += item.spinPerSec * dt;
        }
        if (epochMs && item._syncedEpochMs !== epochMs && dt === 0) {
            var freshEl = getOrbitalElements(item.data.name, epochMs);
            if (freshEl) item.elements = freshEl;
        }
        positionMinorBodyFromElements(item, m);
    }
}

export {
    REAL_SUN_SCALE,
    GEO_LOW,
    GEO_MID,
    GEO_HIGH,
    computeRealDistance,
    computeStylizedMinorRadius,
    createPlanets,
    createExtraBodies,
    updateExtraBodies,
    updatePlanetLOD,
    syncInertialFrame,
    getMoonOrbitRadius,
};

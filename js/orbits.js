import * as THREE from 'three';
import {state} from './state.js';
import {PLANETS, EXTRA_BODIES, clampNum, random} from './data.js';
import {J2000_MS, getOrbitalElements, orbitPointFromEccentricAnomaly} from './ephemeris.js';
import {computeRealDistance, computeStylizedMinorRadius} from './planets.js';

var ORBIT_SEGMENTS = 128;
var MINOR_SEGMENTS = 192;
var _planetOrbitMeta = [];
var _minorOrbitMeta = [];
var _mergedPositions = null;
var _mergedGeo = null;
var _appliedOrbitMix = -1;

// 预计算八大行星轨道平面的几何基底，供任意黄经 λ 处 O(1) 精确求取三维椭圆焦点偏移与倾角坐标
function buildPlanetOrbitMeta() {
    _planetOrbitMeta = PLANETS.map(function (data) {
        var el = getOrbitalElements(data.name, J2000_MS);
        var peri = orbitPointFromEccentricAnomaly(el, 0);
        var periInv = 1 / Math.max(1e-6, peri.rAU);
        // 转换回黄道右手系单位近日点向量 (X_ecl = xAU, Y_ecl = -zAU, Z_ecl = yAU)
        return {
            stylizedDist: data.distance,
            a: el.a,
            e: el.e,
            pAU: el.a * (1 - el.e * el.e),
            tanI: Math.tan(el.incRad),
            nodeRad: el.nodeRad,
            px: peri.xAU * periInv,
            py: -peri.zAU * periInv,
            pz: peri.yAU * periInv,
        };
    });
}

// 在给定日心黄经 lonRad 与比例插值 mix ∈ [0, 1] 下，计算八大行星轨道上的精确三维坐标
// 保证行星本体、合并轨道线与流动光点三者 100% 重合在同一空间曲线上
function sampleBodyPosition3D(planetIndex, lonRad, mix, out) {
    var res = out || {x: 0, y: 0, z: 0, rHoriz: 0};
    if (_planetOrbitMeta.length === 0) buildPlanetOrbitMeta();
    var meta = _planetOrbitMeta[planetIndex];
    if (!meta) {
        res.x = 0;
        res.y = 0;
        res.z = 0;
        res.rHoriz = 0;
        return res;
    }

    var cosL = Math.cos(lonRad);
    var sinL = Math.sin(lonRad);
    if (mix <= 0) {
        var d0 = meta.stylizedDist;
        res.rHoriz = d0;
        res.x = cosL * d0;
        res.y = 0;
        res.z = -sinL * d0;
        return res;
    }

    var s = meta.tanI * Math.sin(lonRad - meta.nodeRad);
    var invNorm = 1 / Math.sqrt(1 + s * s);
    var dxEcl = cosL * invNorm;
    var dyEcl = sinL * invNorm;
    var dzEcl = s * invNorm;

    var cosNu = dxEcl * meta.px + dyEcl * meta.py + dzEcl * meta.pz;
    var rAU = meta.pAU / Math.max(0.05, 1 + meta.e * cosNu);
    var realWorldR = computeRealDistance(rAU);
    var realHoriz = realWorldR * invNorm;
    var realY = realHoriz * s;

    var rHoriz = meta.stylizedDist + (realHoriz - meta.stylizedDist) * mix;
    var wy = realY * mix;

    res.rHoriz = rHoriz;
    res.x = cosL * rHoriz;
    res.y = wy;
    res.z = -sinL * rHoriz;
    return res;
}

function buildMinorOrbitMeta() {
    _minorOrbitMeta = [];
    if (!state.scene) return;
    state.extraOrbitLines = [];

    EXTRA_BODIES.forEach(function (data) {
        var el = getOrbitalElements(data.name, J2000_MS);
        if (!el) return;
        var unitDirs = new Float32Array((MINOR_SEGMENTS + 1) * 3);
        var rAUs = new Float32Array(MINOR_SEGMENTS + 1);
        var positions = new Float32Array((MINOR_SEGMENTS + 1) * 3);

        for (var k = 0; k <= MINOR_SEGMENTS; k++) {
            var E = (k / MINOR_SEGMENTS) * Math.PI * 2 - Math.PI;
            var pt = orbitPointFromEccentricAnomaly(el, E);
            var rAU = Math.max(0.05, pt.rAU);
            var invR = 1 / rAU;
            unitDirs[k * 3] = pt.xAU * invR;
            unitDirs[k * 3 + 1] = pt.yAU * invR;
            unitDirs[k * 3 + 2] = pt.zAU * invR;
            rAUs[k] = rAU;
        }

        var geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        var mat = new THREE.LineBasicMaterial({
            color: data.isComet ? 0x62b6e8 : 0x8a7bb8,
            transparent: true,
            opacity: data.isComet ? 0.34 : 0.32,
        });
        var line = new THREE.Line(geo, mat);
        line.frustumCulled = false;
        state.scene.add(line);
        state.extraOrbitLines.push(line);

        _minorOrbitMeta.push({
            name: data.name,
            geo: geo,
            positions: positions,
            unitDirs: unitDirs,
            rAUs: rAUs,
            line: line,
        });
    });
}

// 随 state.scale.mix 平滑更新合并后的八大行星轨道几何（mix=0 共面正圆 -> mix=1 三维焦点偏移椭圆 + 倾角）及冥王星/哈雷轨道
function updateOrbitsGeometry(mix) {
    var m = clampNum(Number(mix) || 0, 0, 1);
    if (_mergedGeo && _mergedPositions && Math.abs(m - _appliedOrbitMix) > 1e-6) {
        var tmp = {x: 0, y: 0, z: 0, rHoriz: 0};
        for (var p = 0; p < PLANETS.length; p++) {
            var baseVert = p * ORBIT_SEGMENTS;
            for (var k = 0; k < ORBIT_SEGMENTS; k++) {
                var theta = (k / ORBIT_SEGMENTS) * Math.PI * 2;
                sampleBodyPosition3D(p, theta, m, tmp);
                var idx3 = (baseVert + k) * 3;
                _mergedPositions[idx3] = tmp.x;
                _mergedPositions[idx3 + 1] = tmp.y;
                _mergedPositions[idx3 + 2] = tmp.z;
            }
        }
        _mergedGeo.attributes.position.needsUpdate = true;

        for (var e = 0; e < _minorOrbitMeta.length; e++) {
            var minor = _minorOrbitMeta[e];
            var posArr = minor.positions;
            var dirs = minor.unitDirs;
            var aus = minor.rAUs;
            for (var j = 0; j <= MINOR_SEGMENTS; j++) {
                var rAU = aus[j];
                var rSty = computeStylizedMinorRadius(minor.name, rAU);
                var rReal = computeRealDistance(rAU);
                var worldR = rSty + (rReal - rSty) * m;
                var j3 = j * 3;
                posArr[j3] = dirs[j3] * worldR;
                posArr[j3 + 1] = dirs[j3 + 1] * worldR;
                posArr[j3 + 2] = dirs[j3 + 2] * worldR;
            }
            minor.geo.attributes.position.needsUpdate = true;
        }
        _appliedOrbitMix = m;
    }
}

// ========== 创建轨道线（8 条主行星轨道合并为单 THREE.LineSegments：8 -> 1 Draw Call + InstancedMesh 流动粒子）==========
function createOrbits() {
    buildPlanetOrbitMeta();
    _appliedOrbitMix = -1;

    var totalVerts = PLANETS.length * ORBIT_SEGMENTS;
    _mergedPositions = new Float32Array(totalVerts * 3);
    var indices = [];

    for (var p = 0; p < PLANETS.length; p++) {
        var base = p * ORBIT_SEGMENTS;
        for (var k = 0; k < ORBIT_SEGMENTS; k++) {
            indices.push(base + k, base + ((k + 1) % ORBIT_SEGMENTS));
        }
    }

    _mergedGeo = new THREE.BufferGeometry();
    _mergedGeo.setAttribute('position', new THREE.BufferAttribute(_mergedPositions, 3));
    _mergedGeo.setIndex(indices);

    var sharedOrbitMat = new THREE.LineBasicMaterial({
        color: 0x6084c8,
        transparent: true,
        opacity: 0.5,
    });

    var mergedOrbitsMesh = new THREE.LineSegments(_mergedGeo, sharedOrbitMat);
    mergedOrbitsMesh.frustumCulled = false;
    state.orbitsLineSegments = mergedOrbitsMesh;
    state.scene.add(mergedOrbitsMesh);

    buildMinorOrbitMeta();
    updateOrbitsGeometry(state.scale ? state.scale.mix : 0);

    var dotGeo = new THREE.SphereGeometry(0.35, 8, 8);
    var dotMat = new THREE.MeshBasicMaterial({
        color: 0xffcc66,
        transparent: true,
        opacity: 0.9,
    });
    var dotsMesh = new THREE.InstancedMesh(dotGeo, dotMat, PLANETS.length);
    dotsMesh.frustumCulled = false;
    state.orbitDotsMesh = dotsMesh;
    state.scene.add(dotsMesh);

    var tmp = {x: 0, y: 0, z: 0, rHoriz: 0};
    var initMix = state.scale ? state.scale.mix : 0;

    PLANETS.forEach(function (data, planetIndex) {
        state.orbitRefs[planetIndex] = {
            base: null,
            line: mergedOrbitsMesh,
            dot: dotsMesh,
        };

        // 流动亮点（保持原有 16 次随机数调用顺序以 100% 兼容 ?seed= 星空哈希基线）
        var dotAngle = random() * Math.PI * 2;
        var dotSpeed = 0.08 + random() * 0.06;
        sampleBodyPosition3D(planetIndex, dotAngle, initMix, tmp);
        state.tmp.dotMatrix.makeTranslation(tmp.x, tmp.y, tmp.z);
        dotsMesh.setMatrixAt(planetIndex, state.tmp.dotMatrix);

        state.orbitDots[planetIndex] = {
            index: planetIndex,
            distance: tmp.rHoriz,
            angle: dotAngle,
            speed: dotSpeed,
        };
    });
    dotsMesh.instanceMatrix.needsUpdate = true;
}

export {createOrbits, updateOrbitsGeometry, sampleBodyPosition3D};

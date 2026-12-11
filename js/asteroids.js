import * as THREE from 'three';
import {state} from './state.js';
import {RANDOM_SEED, SIM_SECONDS_PER_YEAR} from './data.js';

// 独立可复现伪随机（不占用 data.js 的主 random 序列，确保既有行星/星空 ?seed= 基线不变）
function makeBeltPrng() {
    var seed =
        RANDOM_SEED !== null
            ? (RANDOM_SEED ^ 0x42454c54) >>> 0
            : Math.floor(Math.random() * 4294967296) >>> 0;
    var s = seed || 1;
    return function () {
        s = (s + 0x6d2b79f5) >>> 0;
        var t = s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

var ASTEROID_PALETTE = [
    new THREE.Color(0x7c766e), // C 型碳质小行星
    new THREE.Color(0x9e9180), // S 型硅质小行星
    new THREE.Color(0x8b8682), // M 型金属质小行星
    new THREE.Color(0xafa08c),
];

var _dummy = new THREE.Object3D();

// 创建火星与木星之间的主小行星带（2.15 ~ 3.25 AU）：
// 拆为内外两圈 InstancedMesh（共 2 次 Draw Call），日常公转仅旋转两个容器（0 CPU 矩阵上传开销），
// 仅在切换「示意 / 真实」比例过渡时重算径向位置。
function createAsteroidBelt() {
    var rand = makeBeltPrng();
    var rockGeo = new THREE.IcosahedronGeometry(1, 0);
    var rockMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.92,
        metalness: 0.08,
        flatShading: true,
    });

    var bands = [
        {
            count: 280,
            stylizedMin: 175.5,
            stylizedMax: 182.5,
            auMin: 2.15,
            auMax: 2.68,
            meanPeriodY: 3.75,
        },
        {
            count: 280,
            stylizedMin: 182.5,
            stylizedMax: 190.0,
            auMin: 2.68,
            auMax: 3.25,
            meanPeriodY: 5.1,
        },
    ];

    var layers = [];
    for (var b = 0; b < bands.length; b++) {
        var band = bands[b];
        var mesh = new THREE.InstancedMesh(rockGeo, rockMat, band.count);
        mesh.frustumCulled = false;
        var items = [];

        for (var i = 0; i < band.count; i++) {
            var t = rand();
            var angle = rand() * Math.PI * 2;
            // 高斯近似倾角分布：集中在黄道面附近，少量离散
            var yOffset = (rand() + rand() - 1) * 3.4;
            var baseScale = 0.17 + Math.pow(rand(), 2.2) * 0.44;
            var sx = baseScale * (0.7 + rand() * 0.65);
            var sy = baseScale * (0.55 + rand() * 0.6);
            var sz = baseScale * (0.7 + rand() * 0.65);
            var rx = rand() * Math.PI * 2;
            var ry = rand() * Math.PI * 2;
            var rz = rand() * Math.PI * 2;

            var stylizedR = band.stylizedMin + (band.stylizedMax - band.stylizedMin) * t;
            var au = band.auMin + (band.auMax - band.auMin) * t;
            var realR = 70 * Math.sqrt(au);

            var tint = ASTEROID_PALETTE[Math.floor(rand() * ASTEROID_PALETTE.length)];
            mesh.setColorAt(i, tint);

            items.push({
                angle: angle,
                yOffset: yOffset,
                stylizedR: stylizedR,
                realR: realR,
                sx: sx,
                sy: sy,
                sz: sz,
                rx: rx,
                ry: ry,
                rz: rz,
            });
        }
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        state.scene.add(mesh);

        layers.push({
            mesh: mesh,
            items: items,
            radPerSec: (2 * Math.PI) / (band.meanPeriodY * SIM_SECONDS_PER_YEAR),
        });
    }

    state.asteroidBelt = layers;
    updateAsteroidBeltScale(state.scale.mix);
}

function updateAsteroidBeltScale(mix) {
    if (!state.asteroidBelt) return;
    for (var l = 0; l < state.asteroidBelt.length; l++) {
        var layer = state.asteroidBelt[l];
        var mesh = layer.mesh;
        var items = layer.items;
        // 真实比例下小行星略微收敛尺寸，避免遮抢火星
        var sizeScale = 1 - 0.25 * mix;
        for (var i = 0; i < items.length; i++) {
            var it = items[i];
            var r = it.stylizedR + (it.realR - it.stylizedR) * mix;
            _dummy.position.set(Math.cos(it.angle) * r, it.yOffset, Math.sin(it.angle) * r);
            _dummy.rotation.set(it.rx, it.ry, it.rz);
            _dummy.scale.set(it.sx * sizeScale, it.sy * sizeScale, it.sz * sizeScale);
            _dummy.updateMatrix();
            mesh.setMatrixAt(i, _dummy.matrix);
        }
        mesh.instanceMatrix.needsUpdate = true;
    }
}

export {createAsteroidBelt, updateAsteroidBeltScale};

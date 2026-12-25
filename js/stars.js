import * as THREE from 'three';
import {state} from './state.js';
import {random} from './data.js';
import {TEXTURE_TIER} from './assets.js';

function makeStarSpriteTexture() {
    var canvas = document.createElement('canvas');
    canvas.width = 32;
    canvas.height = 32;
    var ctx = canvas.getContext('2d');
    var grad = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.85)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 32, 32);
    return new THREE.CanvasTexture(canvas);
}

// 恒星色温调色板（蓝白 O/B → 纯白 A/F → 暖黄 G → 微橙 K/M）
var STAR_PALETTE = [
    [0.68, 0.78, 1.0],
    [0.86, 0.91, 1.0],
    [1.0, 0.99, 0.98],
    [1.0, 0.95, 0.86],
    [1.0, 0.84, 0.66],
];

// ========== 创建星空（半径外扩至 1800..2600 防远轨穿帮，移动端粒子数自适应减半） ==========
function createStarField() {
    var starsGeometry = new THREE.BufferGeometry();
    var starCount = TEXTURE_TIER === '512' ? 7500 : 15000;
    var positions = new Float32Array(starCount * 3);
    var colors = new Float32Array(starCount * 3);

    // 先生成全部位置，保持与固定种子 (?seed=) 的随机数序列一致
    for (var i = 0; i < starCount; i++) {
        var i3 = i * 3;
        var radius = 1800 + random() * 800;
        var theta = random() * Math.PI * 2;
        var phi = Math.acos(2 * random() - 1);

        positions[i3] = radius * Math.sin(phi) * Math.cos(theta);
        positions[i3 + 1] = radius * Math.sin(phi) * Math.sin(theta);
        positions[i3 + 2] = radius * Math.cos(phi);
    }

    for (var c = 0; c < starCount; c++) {
        var c3 = c * 3;
        var tint = STAR_PALETTE[Math.min(STAR_PALETTE.length - 1, Math.floor(random() * STAR_PALETTE.length))];
        var brightness = 0.42 + 0.58 * Math.pow(random(), 1.5);
        colors[c3] = tint[0] * brightness;
        colors[c3 + 1] = tint[1] * brightness;
        colors[c3 + 2] = tint[2] * brightness;
    }

    starsGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    starsGeometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    var starsMaterial = new THREE.PointsMaterial({
        size: 2.8,
        map: makeStarSpriteTexture(),
        vertexColors: true,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
        sizeAttenuation: true,
    });

    state.starField = new THREE.Points(starsGeometry, starsMaterial);
    state.starField.frustumCulled = false;
    state.scene.add(state.starField);
}

export {createStarField};

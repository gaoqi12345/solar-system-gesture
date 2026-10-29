import * as THREE from 'three';
import {state} from './state.js';
import {random} from './data.js';

// ========== 创建星空 ==========
function createStarField() {
    var starsGeometry = new THREE.BufferGeometry();
    var starCount = 15000;
    var positions = new Float32Array(starCount * 3);

    for (var i = 0; i < starCount; i++) {
        var i3 = i * 3;
        var radius = 600 + random() * 800;
        var theta = random() * Math.PI * 2;
        var phi = Math.acos(2 * random() - 1);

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
        sizeAttenuation: true,
    });

    state.starField = new THREE.Points(starsGeometry, starsMaterial);
    state.scene.add(state.starField);
}

export {createStarField};

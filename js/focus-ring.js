import * as THREE from 'three';
import {state} from './state.js';

// ========== 创建聚焦目标高亮环 ==========
function createFocusRing() {
    var geometry = new THREE.RingGeometry(1.14, 1.21, 64);
    var material = new THREE.MeshBasicMaterial({
        color: 0x66ccff,
        transparent: true,
        opacity: 0.4,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
    });
    state.focusRing = new THREE.Mesh(geometry, material);
    state.focusRing.visible = false;
    state.scene.add(state.focusRing);
}

export {createFocusRing};

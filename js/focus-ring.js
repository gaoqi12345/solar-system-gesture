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

// 计算聚焦高亮环的世界缩放：带环行星（土星/天王星）外扩至 1.62× 避开环面穿插，并叠加相机距离最小视角保底
function computeFocusRingScale(item, focusRadius, camDist) {
    var r =
        typeof focusRadius === 'number' && isFinite(focusRadius) && focusRadius > 0
            ? focusRadius
            : (item && item.displaySize) || (item && item.data && item.data.size) || 10;
    var hasRing = Boolean(
        item && ((item.data && item.data.ring) || item.ringInner || item.ringOuter || item.ringMesh),
    );
    var baseScale = hasRing ? r * 1.62 : r;
    var minScreenScale =
        typeof camDist === 'number' && isFinite(camDist) && camDist > 0 ? camDist * 0.018 : 0;
    return Math.max(baseScale, minScreenScale);
}

export {createFocusRing, computeFocusRingScale};

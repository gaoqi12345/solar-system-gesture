import * as THREE from 'three';
import {state} from './state.js';

// ========== 添加灯光 ==========
function addLights() {
    // 太阳点光源 - 更强的光
    // r155+ 采用物理光照（decay 默认 2），场景尺度大，这里显式 decay:0 保持恒定照明
    var pointLight = new THREE.PointLight(0xffffff, 3.0, 2000, 0);
    pointLight.position.set(0, 0, 0);
    state.scene.add(pointLight);

    // 暖色调补光
    var warmLight = new THREE.PointLight(0xffaa44, 1.0, 1000, 0);
    warmLight.position.set(0, 0, 0);
    state.scene.add(warmLight);

    // 微弱环境光
    var ambientLight = new THREE.AmbientLight(0x333344, 0.4);
    state.scene.add(ambientLight);
}

export {addLights};

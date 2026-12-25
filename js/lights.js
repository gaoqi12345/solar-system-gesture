import * as THREE from 'three';
import {state} from './state.js';

// ========== 添加灯光 ==========
function addLights() {
    // 太阳主点光源：将原白光(3.0) + 暖补光(1.0) 线性等效合并为 1 盏无限射程零衰减光源，
    // 使全场景 PBR 网格直接光 BRDF 计算减半，且 distance=0 消除远外天体拓宽轨道后的光照截断
    var sunLight = new THREE.PointLight(0xffeec3, 4.0, 0, 0);
    sunLight.position.set(0, 0, 0);
    state.scene.add(sunLight);

    // 微弱深空环境补光
    var ambientLight = new THREE.AmbientLight(0x333344, 0.4);
    state.scene.add(ambientLight);
}

export {addLights};

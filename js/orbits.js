import * as THREE from 'three';
import {state} from './state.js';
import {PLANETS, random} from './data.js';

// ========== 创建轨道线（共享单位圆几何体 + InstancedMesh 合并流动粒子）==========
function createOrbits() {
    var segments = 128;
    var unitPoints = [];
    for (var i = 0; i <= segments; i++) {
        var angle = (i / segments) * Math.PI * 2;
        unitPoints.push(new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle)));
    }
    var sharedOrbitGeo = new THREE.BufferGeometry().setFromPoints(unitPoints);
    var sharedOrbitMat = new THREE.LineBasicMaterial({
        color: 0x6084c8,
        transparent: true,
        opacity: 0.5,
    });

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

    PLANETS.forEach(function (data, planetIndex) {
        var orbitLine = new THREE.Line(sharedOrbitGeo, sharedOrbitMat);
        orbitLine.scale.setScalar(data.distance);
        state.scene.add(orbitLine);

        state.orbitRefs[planetIndex] = {
            base: null,
            line: orbitLine,
            dot: dotsMesh,
        };

        // 流动亮点（保持原有随机数调用顺序以兼容 ?seed=）
        var dotAngle = random() * Math.PI * 2;
        var dotSpeed = 0.08 + random() * 0.06;
        var x = Math.cos(dotAngle) * data.distance;
        var z = Math.sin(dotAngle) * data.distance;
        state.tmp.dotMatrix.makeTranslation(x, 0, z);
        dotsMesh.setMatrixAt(planetIndex, state.tmp.dotMatrix);

        state.orbitDots[planetIndex] = {
            index: planetIndex,
            distance: data.distance,
            angle: dotAngle,
            speed: dotSpeed,
        };
    });
    dotsMesh.instanceMatrix.needsUpdate = true;
}

export {createOrbits};

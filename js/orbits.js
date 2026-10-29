import * as THREE from 'three';
import {state} from './state.js';
import {PLANETS, random} from './data.js';

// ========== 创建轨道线 ==========
function createOrbits() {
    PLANETS.forEach(function (data, planetIndex) {
        var points = [];
        var segments = 128;

        for (var i = 0; i <= segments; i++) {
            var angle = (i / segments) * Math.PI * 2;
            points.push(new THREE.Vector3(Math.cos(angle) * data.distance, 0, Math.sin(angle) * data.distance));
        }

        var geometry = new THREE.BufferGeometry().setFromPoints(points);

        // 底层：柔和暗光（模拟发光外扩）
        var orbitBase = new THREE.Line(
            geometry,
            new THREE.LineBasicMaterial({
                color: 0x223355,
                transparent: true,
                opacity: 0.15,
            }),
        );
        state.scene.add(orbitBase);

        // 上层：清晰亮线
        var orbitLine = new THREE.Line(
            geometry,
            new THREE.LineBasicMaterial({
                color: 0x6688cc,
                transparent: true,
                opacity: 0.45,
            }),
        );
        state.scene.add(orbitLine);

        state.orbitRefs[planetIndex] = {
            base: orbitBase,
            line: orbitLine,
            dot: null,
        };

        // 流动亮点（小发光粒子沿轨道匀速移动）
        var dotGeo = new THREE.SphereGeometry(0.35, 8, 8);
        var dotMat = new THREE.MeshBasicMaterial({
            color: 0xffcc66,
            transparent: true,
            opacity: 0.9,
        });
        var dot = new THREE.Mesh(dotGeo, dotMat);
        var dotAngle = random() * Math.PI * 2;
        dot.position.set(Math.cos(dotAngle) * data.distance, 0, Math.sin(dotAngle) * data.distance);
        state.scene.add(dot);

        state.orbitRefs[planetIndex].dot = dot;

        state.orbitDots[planetIndex] = {
            mesh: dot,
            distance: data.distance,
            angle: dotAngle,
            speed: 0.08 + random() * 0.06, // 每行星不同速度
        };
    });
}

export {createOrbits};

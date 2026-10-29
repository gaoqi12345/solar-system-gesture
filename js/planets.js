import * as THREE from 'three';
import {state} from './state.js';
import {TEXTURES, PLANETS, DEMO_MOONS, TIME_SCALE, clampNum, random} from './data.js';
import {loadTexture} from './assets.js';
import {createLabel} from './labels.js';

// ========== 土星环材质 ==========
// 环亮度 = 0.4 + 0.6 * max(0, dot(环径向方向, 环中心→太阳方向))，与原 CPU 逐顶点计算一致，
// 改为顶点着色器计算：CPU 每帧只需更新 uRingCenter 一个 uniform，避免重写全部顶点色并上传
function createRingMaterial() {
    return new THREE.ShaderMaterial({
        uniforms: {
            uRingCenter: {value: new THREE.Vector3()},
        },
        vertexShader: `
            attribute vec3 ringColor;
            uniform vec3 uRingCenter;
            varying vec3 vColor;
            varying float vBrightness;
            void main() {
                vColor = ringColor;
                vec4 worldPos = modelMatrix * vec4(position, 1.0);
                vec2 dir = worldPos.xz - uRingCenter.xz;
                vec2 lightDir = -uRingCenter.xz;
                float lenD = length(dir);
                float lenL = length(lightDir);
                float dotv = 0.0;
                if (lenD > 0.001 && lenL > 0.001) {
                    dotv = dot(dir / lenD, lightDir / lenL);
                }
                vBrightness = 0.4 + 0.6 * max(0.0, dotv);
                gl_Position = projectionMatrix * viewMatrix * worldPos;
            }
        `,
        fragmentShader: `
            varying vec3 vColor;
            varying float vBrightness;
            void main() {
                gl_FragColor = vec4(vColor * vBrightness, 0.85);
            }
        `,
        side: THREE.DoubleSide,
        transparent: true,
    });
}

// ========== 创建行星 ==========
// 按当前母星显示半径计算卫星轨道半径（单位：母星半径）
function getMoonOrbitRadius(size, count, index) {
    // 轨道带：2.0 ~ clamp(50/size, 4.0, 4.6) 个母星半径。
    // 内边界 2.0 保证卫星与行星表面有明确净空；上边界至少 4.0，避免大行星下卫星挤成一团；
    // 因此「50 单位本地气泡」只在 size ≤ 约 11 时生效，真实档木星（size≈27）卫星实际可达约 109 单位。
    var lo = 2.0;
    var hi = Math.max(lo * 2.0, Math.min(4.6, 50 / size));
    var t = count === 1 ? 0.65 : index / (count - 1);
    return lo * Math.pow(hi / lo, t);
}

// 创建卫星系统：容器与行星同级，避免卫星跟随行星自转
function createMoonSystem(data, geometry) {
    var moonData = DEMO_MOONS.filter(function (moon) {
        return moon.parent === data.name;
    });
    var moonSystem = new THREE.Object3D();
    moonSystem.position.x = data.distance;
    moonSystem.scale.setScalar(data.size);
    var moons = [];
    if (moonData.length === 0) return {system: null, moons: moons};

    var parentReal = data.real;
    var parentRadiusKm = parentReal ? parentReal.radiusKm : 6371;
    var previousPeriodSec = 0;

    moonData.forEach(function (moon, index) {
        var ratio = clampNum(0.42 * Math.pow(moon.radiusKm / parentRadiusKm, 0.35), 0.1, 0.3);
        var orbitRadius = getMoonOrbitRadius(data.size, moonData.length, index);
        var periodSec = Math.max(6, (Math.abs(moon.periodDays) / 365.25) * 1000);
        if (periodSec <= previousPeriodSec) periodSec = previousPeriodSec * 1.15;
        periodSec = Math.min(90, periodSec);
        previousPeriodSec = periodSec;
        if (moon.periodDays < 0) periodSec = -periodSec;

        // 卫星轨道线使用单位圆，再由轨道半径缩放；moonSystem 再按母星尺寸缩放
        var points = [];
        for (var i = 0; i <= 64; i++) {
            var angle = (i / 64) * Math.PI * 2;
            points.push(new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle)));
        }
        var orbitLine = new THREE.Line(
            new THREE.BufferGeometry().setFromPoints(points),
            new THREE.LineBasicMaterial({color: 0x8899bb, transparent: true, opacity: 0.18}),
        );
        orbitLine.scale.setScalar(orbitRadius);
        moonSystem.add(orbitLine);

        var moonPivot = new THREE.Object3D();
        moonPivot.rotation.y = random() * Math.PI * 2;
        var moonMesh = new THREE.Mesh(
            geometry,
            new THREE.MeshStandardMaterial({
                color: moon.color,
                roughness: 0.9,
                metalness: 0.02,
            }),
        );
        moonMesh.scale.setScalar(ratio);
        moonMesh.position.x = orbitRadius;
        moonMesh.userData.moon = {
            name: moon.nameCN,
            nameEN: moon.name,
            parent: data.name,
            radiusKm: moon.radiusKm,
            periodDays: moon.periodDays,
        };
        moonPivot.add(moonMesh);
        moonSystem.add(moonPivot);
        moons.push({
            name: moon.nameCN,
            pivot: moonPivot,
            mesh: moonMesh,
            orbitLine: orbitLine,
            orbitRadius: orbitRadius,
            periodSec: periodSec,
            ratio: ratio,
            color: moon.color,
        });
    });
    return {system: moonSystem, moons: moons};
}

function createPlanets() {
    var geometry = new THREE.SphereGeometry(1, 32, 32);
    var moonGeometry = new THREE.SphereGeometry(1, 16, 16);

    PLANETS.forEach(function (data) {
        // 轨道容器（随机起始角，避免八颗行星初始排成一条线）
        var pivot = new THREE.Object3D();
        pivot.rotation.y = random() * Math.PI * 2;
        state.scene.add(pivot);

        // 行星材质 - 按类型差异化
        // 气态巨行星（木星/土星/天王星/海王星）：表面光滑、有光泽
        // 岩石行星（水星/金星/地球/火星）：表面粗糙
        var isGasGiant =
            data.name === 'Jupiter' || data.name === 'Saturn' || data.name === 'Uranus' || data.name === 'Neptune';
        var material = new THREE.MeshStandardMaterial({
            roughness: isGasGiant ? 0.6 : 0.9,
            metalness: isGasGiant ? 0.2 : 0.05,
        });

        // 创建行星
        // 自转轴倾斜用父组承载：行星绕自身 Y 轴自转，避免欧拉叠加导致极点绕世界 Y 轴进动
        var tiltGroup = new THREE.Object3D();
        tiltGroup.rotation.z = data.tilt;
        pivot.add(tiltGroup);

        var planet = new THREE.Mesh(geometry, material);
        planet.scale.setScalar(data.size);
        planet.position.x = data.distance;
        tiltGroup.add(planet);

        // 加载纹理
        if (data.texture) {
            loadTexture(data.texture).then(function (texture) {
                if (!texture) return;
                planet.material.map = texture;
                planet.material.needsUpdate = true;
            });
        }

        // 地球夜晚灯光（emissiveMap 显示城市灯光，夜晚面自发光）
        if (data.name === 'Earth' && TEXTURES.earthNight) {
            loadTexture(TEXTURES.earthNight).then(function (texture) {
                if (!texture) return;
                material.emissiveMap = texture;
                material.emissive = new THREE.Color(0xffcc66); // 暖色城市灯光
                material.emissiveIntensity = 0.9;
                material.needsUpdate = true;
            });
        }

        // 云层（地球）
        var cloudsMesh = null;
        if (data.clouds) {
            var cloudsGeometry = new THREE.SphereGeometry(1.02, 32, 32);
            var cloudsMaterial = new THREE.MeshBasicMaterial({
                transparent: true,
                opacity: 0.3,
                // 云层贴图是黑底白云：加法混合让黑色完全透明，只叠加云层亮度
                blending: THREE.AdditiveBlending,
                depthWrite: false,
                side: THREE.DoubleSide,
            });
            cloudsMesh = new THREE.Mesh(cloudsGeometry, cloudsMaterial);
            cloudsMesh.scale.setScalar(data.size);
            cloudsMesh.position.x = data.distance;
            tiltGroup.add(cloudsMesh);

            loadTexture(data.clouds).then(function (texture) {
                if (!texture) return;
                cloudsMesh.material.map = texture;
                cloudsMesh.material.needsUpdate = true;
            });
        }

        // 大气层（地球、金星）- Fresnel 边缘发光着色器
        var atmosphereMesh = null;
        if (data.atmosphereColor) {
            var atmosphereGeometry = new THREE.SphereGeometry(1.08, 48, 48);
            var atmosphereMaterial = new THREE.ShaderMaterial({
                uniforms: {
                    atmColor: {value: new THREE.Color(data.atmosphereColor)},
                    intensity: {value: 3.0},
                },
                vertexShader: `
                    varying vec3 vNormal;
                    varying vec3 vViewDir;
                    void main() {
                        vec4 worldPos = modelMatrix * vec4(position, 1.0);
                        vNormal = normalize(mat3(modelMatrix) * normal);
                        vViewDir = normalize(cameraPosition - worldPos.xyz);
                        gl_Position = projectionMatrix * viewMatrix * worldPos;
                    }
                `,
                fragmentShader: `
                    uniform vec3 atmColor;
                    uniform float intensity;
                    varying vec3 vNormal;
                    varying vec3 vViewDir;
                    void main() {
                        float fresnel = pow(1.0 - abs(dot(vViewDir, vNormal)), intensity);
                        gl_FragColor = vec4(atmColor, fresnel);
                    }
                `,
                transparent: true,
                side: THREE.FrontSide,
                blending: THREE.AdditiveBlending,
                depthWrite: false,
            });
            atmosphereMesh = new THREE.Mesh(atmosphereGeometry, atmosphereMaterial);
            atmosphereMesh.scale.setScalar(data.size);
            atmosphereMesh.position.x = data.distance;
            tiltGroup.add(atmosphereMesh);
        }

        // 土星环（内外两圈 + 卡西尼缝，顶点色 + 着色器光照）
        var ringMaterial = null;
        if (data.ring) {
            function createRing(innerR, outerR, colorInner, colorMid, colorOuter) {
                var geo = new THREE.RingGeometry(innerR, outerR, 128);
                var pos = geo.attributes.position;
                var colors = new Float32Array(pos.count * 3);
                var span = outerR - innerR;
                for (var i = 0; i < pos.count; i++) {
                    var px = pos.getX(i),
                        pz = pos.getZ(i);
                    var d = Math.sqrt(px * px + pz * pz);
                    var t = (d - innerR) / span; // 0=内侧 1=外侧
                    var c;
                    if (t < 0.5) {
                        var f = t / 0.5;
                        c = new THREE.Color().lerpColors(colorInner, colorMid, f);
                    } else {
                        var f = (t - 0.5) / 0.5;
                        c = new THREE.Color().lerpColors(colorMid, colorOuter, f);
                    }
                    colors[i * 3] = c.r;
                    colors[i * 3 + 1] = c.g;
                    colors[i * 3 + 2] = c.b;
                }
                geo.setAttribute('ringColor', new THREE.BufferAttribute(colors, 3));
                return geo;
            }
            ringMaterial = createRingMaterial();
            // 内环
            var innerGeo = createRing(
                1.02,
                1.22,
                new THREE.Color(0x664430),
                new THREE.Color(0xddbb77),
                new THREE.Color(0x886644),
            );
            var innerRing = new THREE.Mesh(innerGeo, ringMaterial);
            innerRing.rotation.x = Math.PI / 2;
            planet.add(innerRing);
            // 外环
            var outerGeo = createRing(
                1.28,
                1.5,
                new THREE.Color(0x775533),
                new THREE.Color(0xccaa66),
                new THREE.Color(0x554430),
            );
            var outerRing = new THREE.Mesh(outerGeo, ringMaterial);
            outerRing.rotation.x = Math.PI / 2;
            planet.add(outerRing);
        }

        // 名称标签（行星上方，跟随轨道移动，始终面向相机）
        var label = createLabel(data.name);
        label.position.set(data.distance, data.size + 3, 0);
        pivot.add(label);

        var moonInfo = createMoonSystem(data, moonGeometry);
        if (moonInfo.system) pivot.add(moonInfo.system);

        state.planets.push({
            index: state.planets.length,
            pivot: pivot,
            planet: planet,
            clouds: cloudsMesh,
            atmosphere: atmosphereMesh,
            ringMaterial: ringMaterial,
            ringInner: innerRing || null,
            ringOuter: outerRing || null,
            label: label,
            moonSystem: moonInfo.system,
            moons: moonInfo.moons,
            data: data,
            stylizedSize: data.size,
            displaySize: data.size, // 当前显示半径（比例档过渡时更新；不再改写 PLANETS 数据）
            stylizedDistance: data.distance,
            // 真实档参数只计算一次，避免动画帧中重复 Math.pow
            realSize: (function () {
                var real = data.real;
                return real ? clampNum(10 * Math.pow(real.radiusKm / 6371, 0.42), 4, 70) : data.size;
            })(),
            realDistance: (function () {
                var real = data.real;
                return real ? 70 * Math.pow(real.distAU, 0.5) : data.distance;
            })(),
            // 每秒速率（按 60fps 标定，animate 中乘 delta 使用，保证与帧率无关）
            orbitRadPerSec: ((2 * Math.PI) / (data.period * TIME_SCALE)) * 60,
            spinPerSec: data.rotationSpeed * 60,
            cloudPerSec: data.rotationSpeed * 1.1 * 60,
        });
    });
}

export {createPlanets, getMoonOrbitRadius};

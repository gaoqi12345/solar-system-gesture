import * as THREE from 'three';
import {state} from './state.js';
import {TEXTURES, PLANETS, DEMO_MOONS, SIM_SECONDS_PER_YEAR, clampNum, random} from './data.js';
import {getMoonOrbitRadius} from './utils.js';
import {loadTexture} from './assets.js';
import {createLabel} from './labels.js';

// ========== 行星环材质（土星宽环 / 天王星垂直细暗环共用） ==========
// 逐片元计算行星 3D 球体在环面上的圆柱本影与半影过渡（自动随公转季节与轴倾角变化）
function createRingMaterial(initialRadius, baseOpacity) {
    return new THREE.ShaderMaterial({
        uniforms: {
            uRingCenter: {value: new THREE.Vector3()},
            uPlanetRadius: {value: initialRadius || 10},
            uOpacity: {value: typeof baseOpacity === 'number' ? baseOpacity : 0.86},
        },
        vertexShader: `
            attribute vec3 ringColor;
            varying vec3 vColor;
            varying vec3 vWorldPos;
            void main() {
                vColor = ringColor;
                vec4 worldPos = modelMatrix * vec4(position, 1.0);
                vWorldPos = worldPos.xyz;
                gl_Position = projectionMatrix * viewMatrix * worldPos;
            }
        `,
        fragmentShader: `
            uniform vec3 uRingCenter;
            uniform float uPlanetRadius;
            uniform float uOpacity;
            varying vec3 vColor;
            varying vec3 vWorldPos;
            void main() {
                float centerDist = length(uRingCenter);
                vec3 sunToCenter = centerDist > 0.001 ? uRingCenter / centerDist : vec3(1.0, 0.0, 0.0);
                vec3 rel = vWorldPos - uRingCenter;
                float along = dot(rel, sunToCenter);
                float shadow = 1.0;
                if (along > 0.0) {
                    float perp = length(rel - sunToCenter * along);
                    shadow = mix(0.16, 1.0, smoothstep(uPlanetRadius * 0.93, uPlanetRadius * 1.05, perp));
                }
                float phase = 0.9 + 0.1 * clamp(-along / max(uPlanetRadius * 1.5, 0.001), -1.0, 1.0);
                gl_FragColor = vec4(vColor * phase * shadow, uOpacity);
            }
        `,
        side: THREE.DoubleSide,
        transparent: true,
        depthWrite: false,
    });
}

// 程序化生成月球反照率贴图（月海 + 环形山亮缘）与 3D 凹凸贴图（独立固定种子，零网络请求）
var _cachedMoonTextures = null;
function getMoonTextures() {
    if (_cachedMoonTextures) return _cachedMoonTextures;
    if (typeof document === 'undefined') return null;
    var w = 512;
    var h = 256;
    var colorCanvas = document.createElement('canvas');
    colorCanvas.width = w;
    colorCanvas.height = h;
    var cCtx = colorCanvas.getContext('2d');

    var bumpCanvas = document.createElement('canvas');
    bumpCanvas.width = w;
    bumpCanvas.height = h;
    var bCtx = bumpCanvas.getContext('2d');
    if (!cCtx || !bCtx) return null;

    var s = 0x4d4f4f4e;
    function nextRand() {
        s = (s + 0x6d2b79f5) >>> 0;
        var t = s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }

    // 1) 月陆高地底色
    cCtx.fillStyle = '#b9b6ae';
    cCtx.fillRect(0, 0, w, h);
    bCtx.fillStyle = '#808080';
    bCtx.fillRect(0, 0, w, h);

    // 2) 月海玄武岩暗斑（风暴洋、雨海、静海等大尺度盆地模拟）
    for (var m = 0; m < 14; m++) {
        var mx = nextRand() * w;
        var my = h * (0.22 + nextRand() * 0.56);
        var mr = 22 + nextRand() * 52;
        var mg = cCtx.createRadialGradient(mx, my, mr * 0.1, mx, my, mr);
        mg.addColorStop(0, 'rgba(96, 98, 104, 0.46)');
        mg.addColorStop(0.6, 'rgba(108, 110, 114, 0.24)');
        mg.addColorStop(1, 'rgba(185, 182, 174, 0)');
        cCtx.fillStyle = mg;
        cCtx.beginPath();
        cCtx.arc(mx, my, mr, 0, Math.PI * 2);
        cCtx.fill();
    }

    // 3) 多尺度撞击环形山（按纬度修正水平拉伸，贴到球面后保持正圆）
    for (var k = 0; k < 150; k++) {
        var cx = nextRand() * w;
        var cy = h * (0.08 + nextRand() * 0.84);
        var latSin = Math.max(0.32, Math.sin((cy / h) * Math.PI));
        var cr = 2.2 + Math.pow(nextRand(), 2.4) * 18;
        var rx = cr / latSin;

        // 颜色层：亮色溅射环缘 + 微暗坑底
        cCtx.save();
        cCtx.translate(cx, cy);
        cCtx.scale(rx / cr, 1);
        var cg = cCtx.createRadialGradient(0, 0, cr * 0.2, 0, 0, cr * 1.25);
        cg.addColorStop(0, 'rgba(130, 128, 124, 0.35)');
        cg.addColorStop(0.76, 'rgba(145, 143, 138, 0.25)');
        cg.addColorStop(0.92, 'rgba(232, 230, 224, 0.48)');
        cg.addColorStop(1, 'rgba(185, 182, 174, 0)');
        cCtx.fillStyle = cg;
        cCtx.beginPath();
        cCtx.arc(0, 0, cr * 1.25, 0, Math.PI * 2);
        cCtx.fill();
        cCtx.restore();

        // 凹凸层：坑底凹陷（暗）+ 环形山壁隆起（亮）
        bCtx.save();
        bCtx.translate(cx, cy);
        bCtx.scale(rx / cr, 1);
        var bg = bCtx.createRadialGradient(0, 0, cr * 0.15, 0, 0, cr * 1.15);
        bg.addColorStop(0, 'rgba(42, 42, 42, 0.65)');
        bg.addColorStop(0.75, 'rgba(70, 70, 70, 0.45)');
        bg.addColorStop(0.93, 'rgba(235, 235, 235, 0.7)');
        bg.addColorStop(1, 'rgba(128, 128, 128, 0)');
        bCtx.fillStyle = bg;
        bCtx.beginPath();
        bCtx.arc(0, 0, cr * 1.15, 0, Math.PI * 2);
        bCtx.fill();
        bCtx.restore();
    }

    var map = new THREE.CanvasTexture(colorCanvas);
    if (map.colorSpace !== undefined) map.colorSpace = THREE.SRGBColorSpace;
    map.wrapS = THREE.RepeatWrapping;

    var bumpMap = new THREE.CanvasTexture(bumpCanvas);
    bumpMap.wrapS = THREE.RepeatWrapping;

    _cachedMoonTextures = {map: map, bumpMap: bumpMap};
    return _cachedMoonTextures;
}

// 地球夜晚城市灯光晨昏线遮罩：仅在背阳面点亮 emissiveMap，向阳面白天自动熄灭
function applyEarthNightMask(material) {
    material.onBeforeCompile = function (shader) {
        shader.vertexShader = shader.vertexShader
            .replace(
                '#include <common>',
                '#include <common>\nvarying vec3 vSsgWorldPos;\nvarying vec3 vSsgWorldNormal;',
            )
            .replace(
                '#include <project_vertex>',
                '#include <project_vertex>\nvSsgWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvSsgWorldNormal = normalize(mat3(modelMatrix) * objectNormal);',
            );
        shader.fragmentShader = shader.fragmentShader
            .replace(
                '#include <common>',
                '#include <common>\nvarying vec3 vSsgWorldPos;\nvarying vec3 vSsgWorldNormal;',
            )
            .replace(
                '#include <emissivemap_fragment>',
                '#include <emissivemap_fragment>\nvec3 ssgSunDir = normalize(-vSsgWorldPos);\nfloat ssgNightMask = smoothstep(-0.12, 0.22, -dot(normalize(vSsgWorldNormal), ssgSunDir));\ntotalEmissiveRadiance *= ssgNightMask;',
            );
    };
    material.customProgramCacheKey = function () {
        return 'earth-night-mask-v1';
    };
}

// ========== 创建行星 ==========
// 创建卫星系统：容器与行星同级，避免卫星跟随行星自转
function createMoonSystem(data, geometry, orbitGeometry, orbitMaterial) {
    var moonData = DEMO_MOONS.filter(function (moon) {
        return moon.parent === data.name;
    });
    var moonSystem = new THREE.Object3D();
    moonSystem.position.x = data.distance;
    moonSystem.rotation.z = data.tilt || 0;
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

        // 卫星轨道线复用共享单位圆几何体与材质，再由轨道半径缩放；moonSystem 按母星尺寸缩放
        var orbitLine = new THREE.Line(orbitGeometry, orbitMaterial);
        orbitLine.scale.setScalar(orbitRadius);
        moonSystem.add(orbitLine);

        var moonPivot = new THREE.Object3D();
        moonPivot.rotation.y = random() * Math.PI * 2;
        var moonTex = moon.name === 'Moon' ? getMoonTextures() : null;
        var moonMatOptions = {
            color: moonTex ? 0xffffff : moon.color,
            roughness: 0.92,
            metalness: 0.02,
        };
        if (moonTex) {
            moonMatOptions.map = moonTex.map;
            moonMatOptions.bumpMap = moonTex.bumpMap;
            moonMatOptions.bumpScale = 0.045;
        }
        var moonMesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial(moonMatOptions));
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
    var moonOrbitPoints = [];
    for (var m = 0; m <= 64; m++) {
        var mAngle = (m / 64) * Math.PI * 2;
        moonOrbitPoints.push(new THREE.Vector3(Math.cos(mAngle), 0, Math.sin(mAngle)));
    }
    var moonOrbitGeometry = new THREE.BufferGeometry().setFromPoints(moonOrbitPoints);
    var moonOrbitMaterial = new THREE.LineBasicMaterial({color: 0x8899bb, transparent: true, opacity: 0.18});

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
        // 自转轴倾斜用父组承载：轨道位置放在 tiltGroup 上，行星/云层/大气层保持局部原点，
        // 避免 tiltGroup 旋转把行星本体抬离轨道平面并导致与轨道线、卫星、标签错位
        var tiltGroup = new THREE.Object3D();
        tiltGroup.position.x = data.distance;
        tiltGroup.rotation.z = data.tilt;
        pivot.add(tiltGroup);

        var planet = new THREE.Mesh(geometry, material);
        planet.scale.setScalar(data.size);
        tiltGroup.add(planet);

        // 加载纹理
        if (data.texture) {
            loadTexture(data.texture).then(function (texture) {
                if (!texture) return;
                planet.material.map = texture;
                planet.material.needsUpdate = true;
            });
        }

        // 地球夜晚灯光（emissiveMap 显示城市灯光，仅夜晚半球与晨昏线发光）
        if (data.name === 'Earth' && TEXTURES.earthNight) {
            applyEarthNightMask(material);
            loadTexture(TEXTURES.earthNight).then(function (texture) {
                if (!texture) return;
                material.emissiveMap = texture;
                material.emissive = new THREE.Color(0xffcc66); // 暖色城市灯光
                material.emissiveIntensity = 1.05;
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
            tiltGroup.add(atmosphereMesh);
        }

        // 行星环（土星宽环与卡西尼缝 / 天王星 98° 垂直淡青细暗环，共用 3D 本影着色器）
        var ringMaterial = null;
        var innerRing = null;
        var outerRing = null;
        if (data.ring) {
            var tmpRingColor = new THREE.Color();
            function createRing(innerR, outerR, colorInner, colorMid, colorOuter) {
                // RingGeometry 位于 XY 平面（z=0），径向距离必须用 (x, y) 计算
                var geo = new THREE.RingGeometry(innerR, outerR, 128);
                var pos = geo.attributes.position;
                var colors = new Float32Array(pos.count * 3);
                var span = outerR - innerR;
                for (var i = 0; i < pos.count; i++) {
                    var px = pos.getX(i),
                        py = pos.getY(i);
                    var d = Math.sqrt(px * px + py * py);
                    var t = clampNum((d - innerR) / span, 0, 1); // 0=内侧 1=外侧
                    if (t < 0.5) {
                        tmpRingColor.lerpColors(colorInner, colorMid, t / 0.5);
                    } else {
                        tmpRingColor.lerpColors(colorMid, colorOuter, (t - 0.5) / 0.5);
                    }
                    colors[i * 3] = tmpRingColor.r;
                    colors[i * 3 + 1] = tmpRingColor.g;
                    colors[i * 3 + 2] = tmpRingColor.b;
                }
                geo.setAttribute('ringColor', new THREE.BufferAttribute(colors, 3));
                return geo;
            }
            if (data.ring === 'uranus') {
                ringMaterial = createRingMaterial(data.size, 0.36);
                var uInnerGeo = createRing(
                    1.33,
                    1.41,
                    new THREE.Color(0x5a7385),
                    new THREE.Color(0x8db2c7),
                    new THREE.Color(0x637d90),
                );
                innerRing = new THREE.Mesh(uInnerGeo, ringMaterial);
                innerRing.rotation.x = Math.PI / 2;
                planet.add(innerRing);

                var uOuterGeo = createRing(
                    1.46,
                    1.52,
                    new THREE.Color(0x6b889c),
                    new THREE.Color(0xa8cde0),
                    new THREE.Color(0x566d7e),
                );
                outerRing = new THREE.Mesh(uOuterGeo, ringMaterial);
                outerRing.rotation.x = Math.PI / 2;
                planet.add(outerRing);
            } else {
                ringMaterial = createRingMaterial(data.size, 0.86);
                // 内环
                var innerGeo = createRing(
                    1.02,
                    1.22,
                    new THREE.Color(0x664430),
                    new THREE.Color(0xddbb77),
                    new THREE.Color(0x886644),
                );
                innerRing = new THREE.Mesh(innerGeo, ringMaterial);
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
                outerRing = new THREE.Mesh(outerGeo, ringMaterial);
                outerRing.rotation.x = Math.PI / 2;
                planet.add(outerRing);
            }
        }

        // 名称标签（行星上方，跟随轨道移动，始终面向相机）
        var label = createLabel(data.name);
        label.position.set(data.distance, data.size + 3, 0);
        pivot.add(label);

        var moonInfo = createMoonSystem(data, moonGeometry, moonOrbitGeometry, moonOrbitMaterial);
        if (moonInfo.system) pivot.add(moonInfo.system);

        state.planets.push({
            index: state.planets.length,
            pivot: pivot,
            tiltGroup: tiltGroup,
            planet: planet,
            clouds: cloudsMesh,
            atmosphere: atmosphereMesh,
            ringMaterial: ringMaterial,
            ringInner: innerRing,
            ringOuter: outerRing,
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
            // 公转角速度与模拟日历（SIM_SECONDS_PER_YEAR = 60s/地球年）严格自洽：
            // 岩石内行星始终采用真实周期比；外层巨行星在示意档温和幂律压缩便于观赏，真实档回到真实周期比
            stylizedOrbitRadPerSec: (function () {
                var py = data.real ? data.real.periodY : data.period;
                var stylizedYears = py <= 2 ? py : 2 * Math.pow(py / 2, 0.58);
                return (2 * Math.PI) / (stylizedYears * SIM_SECONDS_PER_YEAR);
            })(),
            realOrbitRadPerSec: (function () {
                var py = data.real ? data.real.periodY : data.period;
                return (2 * Math.PI) / (py * SIM_SECONDS_PER_YEAR);
            })(),
            orbitRadPerSec: (function () {
                var py = data.real ? data.real.periodY : data.period;
                var stylizedYears = py <= 2 ? py : 2 * Math.pow(py / 2, 0.58);
                return (2 * Math.PI) / (stylizedYears * SIM_SECONDS_PER_YEAR);
            })(),
            spinPerSec: data.rotationSpeed * 60,
            cloudPerSec: data.rotationSpeed * 1.1 * 60,
        });
    });
}

export {createPlanets, getMoonOrbitRadius};

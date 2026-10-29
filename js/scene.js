import * as THREE from 'three';
import {state} from './state.js';
import {
    TEXTURES,
    PLANETS,
    DEMO_MOONS,
    PLANET_REAL_DATA,
    TIME_SCALE,
    clampNum,
    random,
} from './data.js';
import {loadTexture} from './assets.js';
import {createLabel} from './labels.js';
var noiseGLSL = `
    // Simplex 3D Noise
    vec4 permute(vec4 x){return mod(((x*34.0)+1.0)*x, 289.0);}
    vec4 taylorInvSqrt(vec4 r){return 1.79284291400159 - 0.85373472095314 * r;}
    
    float snoise(vec3 v){ 
        const vec2 C = vec2(1.0/6.0, 1.0/3.0);
        const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
        vec3 i  = floor(v + dot(v, C.yyy));
        vec3 x0 = v - i + dot(i, C.xxx);
        vec3 g = step(x0.yzx, x0.xyz);
        vec3 l = 1.0 - g;
        vec3 i1 = min(g.xyz, l.zxy);
        vec3 i2 = max(g.xyz, l.zxy);
        vec3 x1 = x0 - i1 + C.xxx;
        vec3 x2 = x0 - i2 + C.yyy;
        vec3 x3 = x0 - D.yyy;
        i = mod(i, 289.0);
        vec4 p = permute(permute(permute(
            i.z + vec4(0.0, i1.z, i2.z, 1.0))
            + i.y + vec4(0.0, i1.y, i2.y, 1.0))
            + i.x + vec4(0.0, i1.x, i2.x, 1.0));
        float n_ = 1.0/7.0;
        vec3 ns = n_ * D.wyz - D.xzx;
        vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
        vec4 x_ = floor(j * ns.z);
        vec4 y_ = floor(j - 7.0 * x_);
        vec4 x = x_ * ns.x + ns.yyyy;
        vec4 y = y_ * ns.x + ns.yyyy;
        vec4 h = 1.0 - abs(x) - abs(y);
        vec4 b0 = vec4(x.xy, y.xy);
        vec4 b1 = vec4(x.zw, y.zw);
        vec4 s0 = floor(b0)*2.0 + 1.0;
        vec4 s1 = floor(b1)*2.0 + 1.0;
        vec4 sh = -step(h, vec4(0.0));
        vec4 a0 = b0.xzyw + s0.xzyw*sh.xxyy;
        vec4 a1 = b1.xzyw + s1.xzyw*sh.zzww;
        vec3 p0 = vec3(a0.xy,h.x);
        vec3 p1 = vec3(a0.zw,h.y);
        vec3 p2 = vec3(a1.xy,h.z);
        vec3 p3 = vec3(a1.zw,h.w);
        vec4 norm = taylorInvSqrt(vec4(dot(p0,p0), dot(p1,p1), dot(p2,p2), dot(p3,p3)));
        p0 *= norm.x;
        p1 *= norm.y;
        p2 *= norm.z;
        p3 *= norm.w;
        vec4 m = max(0.6 - vec4(dot(x0,x0), dot(x1,x1), dot(x2,x2), dot(x3,x3)), 0.0);
        m = m * m;
        return 42.0 * dot(m*m, vec4(dot(p0,x0), dot(p1,x1), dot(p2,x2), dot(p3,x3)));
    }
`;

// ========== 日晕渐变着色器（中心亮 → 边缘淡） ==========
var glowVertexShader = `
    varying vec3 vNormal;
    varying vec3 vViewDir;
    void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vNormal = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
    }
`;

var glowFragmentShader = `
    uniform vec3 glowColor;
    uniform float baseOpacity;
    varying vec3 vNormal;
    varying vec3 vViewDir;
    void main() {
        // facing：正对相机（球心方向）≈1，边缘 ≈0
        float facing = abs(dot(normalize(vViewDir), normalize(vNormal)));
        // 中心亮、周边渐变淡化（指数越大衰减越快）
        float alpha = baseOpacity * pow(facing, 1.3);
        // 中心偏亮白，边缘偏本色
        vec3 col = mix(glowColor, glowColor * 1.4 + vec3(0.25), pow(facing, 0.5));
        gl_FragColor = vec4(col, alpha);
    }
`;

function createGlowMaterial(color, baseOpacity) {
    return new THREE.ShaderMaterial({
        uniforms: {
            glowColor: {value: new THREE.Color(color)},
            baseOpacity: {value: baseOpacity},
        },
        vertexShader: glowVertexShader,
        fragmentShader: glowFragmentShader,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.BackSide,
    });
}

// ========== 创建太阳 ==========
function createSun() {
    var geometry = new THREE.SphereGeometry(20, 128, 128);

    // 太阳 - 使用真实纹理
    var sunMaterial = new THREE.MeshBasicMaterial({
        color: 0xffdd44,
    });

    state.sun = new THREE.Mesh(geometry, sunMaterial);
    state.scene.add(state.sun);

    // 加载太阳真实纹理
    loadTexture(TEXTURES.sun).then(function (texture) {
        if (!texture) return;
        state.sun.material.map = texture;
        state.sun.material.needsUpdate = true;
    });

    // 内层日晕（渐变：中心亮、边缘淡）
    var innerGlowGeometry = new THREE.SphereGeometry(22, 32, 32);
    var innerGlowMaterial = createGlowMaterial(0xffcc55, 0.6);
    var innerGlow = new THREE.Mesh(innerGlowGeometry, innerGlowMaterial);
    innerGlow.name = 'sunInnerGlow';
    state.scene.add(innerGlow);
    state.sunGlows.push(innerGlow);

    // 外层日晕（渐变：中心亮、边缘淡）
    var outerGlowGeometry = new THREE.SphereGeometry(26, 32, 32);
    var outerGlowMaterial = createGlowMaterial(0xff8833, 0.4);
    var outerGlow = new THREE.Mesh(outerGlowGeometry, outerGlowMaterial);
    outerGlow.name = 'sunOuterGlow';
    state.scene.add(outerGlow);
    state.sunGlows.push(outerGlow);

    // 最外层光晕（渐变：中心亮、边缘淡）
    var farGlowGeometry = new THREE.SphereGeometry(32, 32, 32);
    var farGlowMaterial = createGlowMaterial(0xff6622, 0.25);
    var farGlow = new THREE.Mesh(farGlowGeometry, farGlowMaterial);
    farGlow.name = 'sunFarGlow';
    state.scene.add(farGlow);
    state.sunGlows.push(farGlow);
}

// ========== 太阳镜头光晕（Lens Flare） ==========
function createLensFlare() {
    // 生成径向渐变纹理
    function makeGlowTexture(size, stops) {
        var c = document.createElement('canvas');
        c.width = size;
        c.height = size;
        var ctx = c.getContext('2d');
        var g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
        for (var i = 0; i < stops.length; i++) {
            g.addColorStop(stops[i][0], stops[i][1]);
        }
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, size, size);
        return new THREE.CanvasTexture(c);
    }

    // 主光晕（太阳中心大渐变，随太阳移动）
    var mainGlow = new THREE.Sprite(
        new THREE.SpriteMaterial({
            map: makeGlowTexture(256, [
                [0, 'rgba(255,250,230,1)'],
                [0.15, 'rgba(255,230,170,0.7)'],
                [0.4, 'rgba(255,180,90,0.3)'],
                [1, 'rgba(255,120,40,0)'],
            ]),
            transparent: true,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
        }),
    );
    mainGlow.scale.set(90, 90, 1);
    state.scene.add(mainGlow);
    state.flareSprites.push({sprite: mainGlow, baseOpacity: 1});

    // 十字光芒（4 条细长光带，绕视线轴旋转 45° 分布）
    for (var i = 0; i < 4; i++) {
        var ray = new THREE.Sprite(
            new THREE.SpriteMaterial({
                map: makeGlowTexture(256, [
                    [0, 'rgba(255,255,255,0.9)'],
                    [0.1, 'rgba(255,240,200,0.5)'],
                    [0.4, 'rgba(255,200,120,0.1)'],
                    [1, 'rgba(255,180,100,0)'],
                ]),
                transparent: true,
                opacity: 0.35,
                blending: THREE.AdditiveBlending,
                depthWrite: false,
            }),
        );
        ray.scale.set(50, 220, 1);
        // 注意：Sprite 的对象旋转会被渲染器忽略，旋转必须设在材质上
        ray.material.rotation = (i * Math.PI) / 4;
        state.scene.add(ray);
        state.flareSprites.push({sprite: ray, baseOpacity: 0.35});
    }

    // 幽灵光斑（ghost flares，屏幕空间：位于屏幕中心到太阳连线的反向延长线）
    // animate 中根据太阳屏幕投影位置更新
    var ghostColors = ['rgba(255,140,60,', 'rgba(120,200,255,', 'rgba(255,220,120,'];
    var ghostSizes = [18, 10, 7];
    for (var i = 0; i < 3; i++) {
        var ghost = new THREE.Sprite(
            new THREE.SpriteMaterial({
                map: makeGlowTexture(128, [
                    [0, ghostColors[i] + '0.6)'],
                    [1, ghostColors[i] + '0)'],
                ]),
                transparent: true,
                blending: THREE.AdditiveBlending,
                depthWrite: false,
                depthTest: false,
            }),
        );
        ghost.scale.set(ghostSizes[i], ghostSizes[i], 1);
        ghost.visible = false;
        state.scene.add(ghost);
        state.lensFlareSprites.push(ghost);
        state.flareSprites.push({sprite: ghost, baseOpacity: 1});
        state.ghostPrevNdc.push(new THREE.Vector2(999, 999)); // 初始值远离屏幕中心，首帧不插值
    }
}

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

    var parentReal = PLANET_REAL_DATA[data.name];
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
                var real = PLANET_REAL_DATA[data.name];
                return real ? clampNum(10 * Math.pow(real.radiusKm / 6371, 0.42), 4, 70) : data.size;
            })(),
            realDistance: (function () {
                var real = PLANET_REAL_DATA[data.name];
                return real ? 70 * Math.pow(real.distAU, 0.5) : data.distance;
            })(),
            // 每秒速率（按 60fps 标定，animate 中乘 delta 使用，保证与帧率无关）
            orbitRadPerSec: ((2 * Math.PI) / (data.period * TIME_SCALE)) * 60,
            spinPerSec: data.rotationSpeed * 60,
            cloudPerSec: data.rotationSpeed * 1.1 * 60,
        });
    });
}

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
export {
    createSun,
    createRingMaterial,
    createMoonSystem,
    getMoonOrbitRadius,
    createPlanets,
    createOrbits,
    createStarField,
    createLensFlare,
    createFocusRing,
    addLights,
};

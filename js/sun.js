import * as THREE from 'three';
import {state} from './state.js';
import {TEXTURES} from './data.js';
import {loadTexture} from './assets.js';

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

export {createSun, createLensFlare};

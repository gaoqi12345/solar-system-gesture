import * as THREE from 'three';
import {state} from './state.js';
import {TEXTURES} from './data.js';
import {loadTexture} from './assets.js';

var BASE_STARBURST_SIZE = 220;
var mainStarburstSprite = null;
var currentSunScale = 1;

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
        // 中心亮、周边渐变淡化
        float alpha = baseOpacity * pow(facing, 1.35);
        // 中心偏亮白，边缘偏本色（sqrt 替代 pow(x, 0.5) 降低片元 ALU 开销）
        vec3 col = mix(glowColor, glowColor * 1.4 + vec3(0.25), sqrt(facing));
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

// 平滑缩放太阳本体、日晕球与主星芒基准尺寸（供 Real 真实比例模式放大太阳，防止木星大于太阳）
function setSunVisualScale(mult) {
    var s = Number(mult);
    if (!isFinite(s) || s <= 0) s = 1;
    currentSunScale = s;
    state.sunVisualScale = s;

    if (state.sun) {
        state.sun.scale.setScalar(s);
        state.sun.userData.visualScale = s;
    }
    if (Array.isArray(state.sunGlows)) {
        for (var i = 0; i < state.sunGlows.length; i++) {
            if (state.sunGlows[i]) state.sunGlows[i].scale.setScalar(s);
        }
    }
    if (mainStarburstSprite) {
        var burstSize = BASE_STARBURST_SIZE * s;
        mainStarburstSprite.scale.set(burstSize, burstSize, 1);
    }
}

// ========== 创建太阳 ==========
function createSun() {
    var geometry = new THREE.SphereGeometry(20, 64, 64);

    var sunMaterial = new THREE.MeshBasicMaterial({
        color: 0xffdd44,
    });

    state.sun = new THREE.Mesh(geometry, sunMaterial);
    state.sun.userData.texture = TEXTURES.sun;
    state.sun.userData.visualScale = currentSunScale;
    state.scene.add(state.sun);

    // 首屏加载 512 太阳贴图，后续由 startProgressiveTextures 按需升级 1k/2k
    loadTexture(TEXTURES.sun).then(function (texture) {
        if (!texture || !state.sun) return;
        state.sun.material.map = texture;
        state.sun.material.needsUpdate = true;
    });

    // 双层精简日晕球（由原 3 层合批精简为 2 层，降低中心屏幕透明 Overdraw）
    var innerGlowGeometry = new THREE.SphereGeometry(23, 32, 32);
    var innerGlowMaterial = createGlowMaterial(0xffcc55, 0.55);
    var innerGlow = new THREE.Mesh(innerGlowGeometry, innerGlowMaterial);
    innerGlow.name = 'sunInnerGlow';
    state.scene.add(innerGlow);
    state.sunGlows.push(innerGlow);

    var outerGlowGeometry = new THREE.SphereGeometry(30, 32, 32);
    var outerGlowMaterial = createGlowMaterial(0xff7728, 0.35);
    var outerGlow = new THREE.Mesh(outerGlowGeometry, outerGlowMaterial);
    outerGlow.name = 'sunOuterGlow';
    state.scene.add(outerGlow);
    state.sunGlows.push(outerGlow);

    if (currentSunScale !== 1) {
        setSunVisualScale(currentSunScale);
    }
}

// ========== 太阳镜头光晕（单张烘焙星芒纹理合批 + 幽灵光斑） ==========
function createLensFlare() {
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
        var tex = new THREE.CanvasTexture(c);
        tex.userData = {shared: true};
        return tex;
    }

    // 将原 mainGlow (90×90) + 4 条静态交叉星芒 ray (50×220, 45° 步进) 预烘焙进单张 256×256 纹理（5 → 1 Draw Call）
    function makeStarburstTexture(size) {
        var c = document.createElement('canvas');
        c.width = size;
        c.height = size;
        var ctx = c.getContext('2d');
        var half = size / 2;
        ctx.clearRect(0, 0, size, size);
        ctx.globalCompositeOperation = 'lighter';

        // 1) 4 条交叉细长星芒（原 scale 50×220，opacity 0.35）
        var rayAspect = 50 / BASE_STARBURST_SIZE;
        for (var r = 0; r < 4; r++) {
            ctx.save();
            ctx.translate(half, half);
            ctx.rotate((r * Math.PI) / 4);
            ctx.scale(rayAspect, 1);
            var rg = ctx.createRadialGradient(0, 0, 0, 0, 0, half);
            rg.addColorStop(0, 'rgba(255,255,255,0.315)');
            rg.addColorStop(0.1, 'rgba(255,240,200,0.175)');
            rg.addColorStop(0.4, 'rgba(255,200,120,0.035)');
            rg.addColorStop(1, 'rgba(255,180,100,0)');
            ctx.fillStyle = rg;
            ctx.beginPath();
            ctx.arc(0, 0, half, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }

        // 2) 中心太阳主光晕（原 scale 90×90 占 220 画幅半径比例 90/220）
        var coreRadius = half * (90 / BASE_STARBURST_SIZE);
        var mg = ctx.createRadialGradient(half, half, 0, half, half, coreRadius);
        mg.addColorStop(0, 'rgba(255,250,230,1)');
        mg.addColorStop(0.15, 'rgba(255,230,170,0.7)');
        mg.addColorStop(0.4, 'rgba(255,180,90,0.3)');
        mg.addColorStop(1, 'rgba(255,120,40,0)');
        ctx.fillStyle = mg;
        ctx.beginPath();
        ctx.arc(half, half, coreRadius, 0, Math.PI * 2);
        ctx.fill();

        var tex = new THREE.CanvasTexture(c);
        tex.userData = {shared: true};
        return tex;
    }

    mainStarburstSprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
            map: makeStarburstTexture(256),
            transparent: true,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
        }),
    );
    var burstScale = BASE_STARBURST_SIZE * currentSunScale;
    mainStarburstSprite.scale.set(burstScale, burstScale, 1);
    state.scene.add(mainStarburstSprite);
    state.flareSprites.push({sprite: mainStarburstSprite, baseOpacity: 1});

    // 幽灵光斑（ghost flares，屏幕空间：位于屏幕中心到太阳连线的反向延长线）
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
        state.ghostPrevNdc.push(new THREE.Vector2(999, 999));
    }
}

export {createSun, createLensFlare, setSunVisualScale};

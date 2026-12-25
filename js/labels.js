import * as THREE from 'three';
import {state} from './state.js';
import {PLANET_NAMES_CN, clampNum} from './data.js';

var BODY_I18N_KEYS = {
    Sun: 'planet.Sun',
    Mercury: 'planet.Mercury',
    Venus: 'planet.Venus',
    Earth: 'planet.Earth',
    Mars: 'planet.Mars',
    Jupiter: 'planet.Jupiter',
    Saturn: 'planet.Saturn',
    Uranus: 'planet.Uranus',
    Neptune: 'planet.Neptune',
    Pluto: 'planet.Pluto',
    Halley: 'planet.Halley',
};

var EXTRA_NAMES_CN = {
    Pluto: '冥王星',
    Halley: '哈雷彗星',
};

var BODY_PRIORITY = {
    Earth: 100,
    Jupiter: 95,
    Saturn: 94,
    Uranus: 82,
    Neptune: 80,
    Halley: 76,
    Pluto: 70,
    Mars: 65,
    Venus: 62,
    Mercury: 58,
};

var INNER_FADE_BODIES = {
    Mercury: {farStart: 300, farEnd: 460},
    Venus: {farStart: 340, farEnd: 520},
    Mars: {farStart: 380, farEnd: 580},
    Earth: {farStart: 500, farEnd: 760},
};

var LOGICAL_W = 256;
var LOGICAL_H = 64;
var _tmpBodyPos = new THREE.Vector3();
var _tmpLabelPos = new THREE.Vector3();
var _tmpNdc = new THREE.Vector3();
var _layoutSlots = [];

function getLabelDpr() {
    if (typeof window === 'undefined') return 1;
    var raw = Number(window.devicePixelRatio);
    return isFinite(raw) && raw > 1 ? Math.min(2, raw) : 1;
}

function planetDisplayName(name) {
    if (!name) return '';
    var i18n = typeof window !== 'undefined' ? window.SSG_I18N : null;
    var key = BODY_I18N_KEYS[name];
    if (i18n && key && typeof i18n.t === 'function') {
        var translated = i18n.t(key);
        if (translated && translated !== key) return translated;
    }
    var isZh = !i18n || typeof i18n.getLang !== 'function' || i18n.getLang() === 'zh';
    if (isZh) return PLANET_NAMES_CN[name] || EXTRA_NAMES_CN[name] || name;
    return name;
}

function drawLabelText(canvas, text) {
    var ctx = canvas.getContext('2d');
    if (!ctx) return;
    var scaleX = canvas.width / LOGICAL_W;
    var scaleY = canvas.height / LOGICAL_H;
    ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
    ctx.clearRect(0, 0, LOGICAL_W, LOGICAL_H);

    // 文字阴影 + 高清白色矢量字（限制最大绘制宽度 236px 防止英文长名贴边裁切）
    ctx.font = 'bold 36px "Segoe UI", "Microsoft YaHei", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.92)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetX = 2;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(text, LOGICAL_W * 0.5, LOGICAL_H * 0.5, 236);
}

function createPlanetLabel(dataOrName, bodyItem) {
    var rawName = typeof dataOrName === 'string' ? dataOrName : (dataOrName && dataOrName.name) || '';
    var displayName = planetDisplayName(rawName);
    var dpr = getLabelDpr();
    var canvas = document.createElement('canvas');
    canvas.width = Math.round(LOGICAL_W * dpr);
    canvas.height = Math.round(LOGICAL_H * dpr);
    drawLabelText(canvas, displayName);

    var texture = new THREE.CanvasTexture(canvas);
    if (texture.colorSpace !== undefined) texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;

    var material = new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        depthTest: false,
    });

    var sprite = new THREE.Sprite(material);
    sprite.scale.set(18, 4.5, 1);
    sprite.userData.isLabel = true;
    sprite.userData.bodyName = rawName;
    sprite.userData.bodyItem = bodyItem || null;
    sprite.userData.canvas = canvas;
    sprite.userData.text = displayName;
    return sprite;
}

function createLabel(name, bodyItem) {
    return createPlanetLabel(name, bodyItem);
}

function refreshSingleBodyLabel(item) {
    var label = item && item.label;
    if (!label || !label.userData || !label.userData.canvas) return;
    var name = (item.data && item.data.name) || label.userData.bodyName || '';
    var displayName = planetDisplayName(name);
    drawLabelText(label.userData.canvas, displayName);
    if (label.material && label.material.map) {
        label.material.map.needsUpdate = true;
    }
    label.userData.text = displayName;
}

function refreshPlanetLabels() {
    if (Array.isArray(state.planets)) {
        for (var i = 0; i < state.planets.length; i++) refreshSingleBodyLabel(state.planets[i]);
    }
    if (Array.isArray(state.extraBodies)) {
        for (var j = 0; j < state.extraBodies.length; j++) refreshSingleBodyLabel(state.extraBodies[j]);
    }
}

// 统一更新所有 3D 标签的尺寸、聚焦自隐、内太阳系远景分级淡出与 O(N²) 屏幕空间 NDC 碰撞避让
function updateLabelsLayout(bodies, camera, focusRef) {
    var cam = camera || state.camera;
    if (!cam) return;
    var activeFocus = focusRef !== undefined ? focusRef : state.focusRef;
    var list = bodies;
    var count = 0;

    function collectFrom(arr) {
        if (!Array.isArray(arr)) return;
        for (var idx = 0; idx < arr.length; idx++) {
            var item = arr[idx];
            if (!item || !item.label) continue;
            var label = item.label;
            var name = (item.data && item.data.name) || (label.userData && label.userData.bodyName) || '';
            if (label.userData && !label.userData.bodyItem) {
                label.userData.bodyItem = item;
            }

            // 1) 当前聚焦天体自动隐去头顶 3D 标签（左上详情卡与高亮环已锁定，避免遮挡特写球面与卫星）
            var isFocused = Boolean(
                activeFocus &&
                    (activeFocus === item ||
                        (activeFocus.data && name && activeFocus.data.name === name)),
            );
            var bodySize = item.displaySize || (item.data && item.data.size) || 8;
            var baseY = bodySize + 3.2;

            if (isFocused) {
                label.material.opacity = 0;
                label.visible = false;
                continue;
            }

            var targetObj = item.planet || item.mesh || label;
            targetObj.getWorldPosition(_tmpBodyPos);
            var bodyDist = cam.position.distanceTo(_tmpBodyPos);
            var labelSize = clampNum(bodyDist * 0.058, 3.5, 34);
            label.scale.set(labelSize, labelSize * 0.25, 1);

            // 保持父空间 x/z 不变，先复位基础高度以计算稳定投影，避免跨帧抖动振荡
            label.position.y = baseY;
            label.getWorldPosition(_tmpLabelPos);
            _tmpNdc.copy(_tmpLabelPos).project(cam);

            if (_tmpNdc.z > 1 || _tmpNdc.z < -1) {
                label.material.opacity = 0;
                label.visible = false;
                continue;
            }

            // 2) 内太阳系岩石行星远景分级提前淡出，消除俯瞰全景时水金地火在太阳旁扎堆叠字
            var fadeCfg = INNER_FADE_BODIES[name];
            var farStart = fadeCfg ? fadeCfg.farStart : 900;
            var farSpan = fadeCfg ? fadeCfg.farEnd - fadeCfg.farStart : 500;
            var nearAlpha = clampNum((bodyDist - Math.max(20, bodySize * 2.1)) / 18, 0, 1);
            var farAlpha = clampNum((farStart + farSpan - bodyDist) / farSpan, 0, 1);
            var baseAlpha = nearAlpha * farAlpha;

            if (baseAlpha <= 0.02) {
                label.material.opacity = 0;
                label.visible = false;
                continue;
            }

            var slot = _layoutSlots[count];
            if (!slot) {
                slot = {
                    label: null,
                    ndcX: 0,
                    ndcY: 0,
                    dist: 0,
                    alpha: 0,
                    baseY: 0,
                    labelSize: 0,
                    priority: 0,
                };
                _layoutSlots[count] = slot;
            }
            slot.label = label;
            slot.ndcX = _tmpNdc.x;
            slot.ndcY = _tmpNdc.y;
            slot.dist = bodyDist;
            slot.alpha = baseAlpha;
            slot.baseY = baseY;
            slot.labelSize = labelSize;
            slot.priority = (BODY_PRIORITY[name] || 50) - bodyDist * 0.005;
            count++;
        }
    }

    if (Array.isArray(list)) {
        collectFrom(list);
    } else {
        collectFrom(state.planets);
        collectFrom(state.extraBodies);
    }

    // 3) O(N²) 屏幕空间 NDC 矩形碰撞检测（N <= 10）：低优先级标签纵向错位并降透避让
    var HALF_W = 0.095;
    var HALF_H = 0.042;
    for (var a = 0; a < count; a++) {
        var sa = _layoutSlots[a];
        var nudgeY = 0;
        for (var b = 0; b < count; b++) {
            if (a === b) continue;
            var sb = _layoutSlots[b];
            if (sb.priority < sa.priority) continue;
            if (sb.priority === sa.priority && b > a) continue;
            if (sb.alpha <= 0.08) continue;

            var dx = Math.abs(sa.ndcX - sb.ndcX);
            var dy = Math.abs(sa.ndcY - sb.ndcY);
            if (dx < HALF_W * 2 && dy < HALF_H * 2) {
                var overlapRatio = (1 - dx / (HALF_W * 2)) * (1 - dy / (HALF_H * 2));
                if (overlapRatio > 0.42) {
                    sa.alpha *= 0.14;
                } else {
                    sa.alpha *= 0.36;
                }
                if (nudgeY === 0) {
                    nudgeY = (sa.ndcY >= sb.ndcY ? 1 : -0.65) * sa.labelSize * 0.24;
                }
            }
        }
        if (nudgeY !== 0) {
            sa.label.position.y = sa.baseY + nudgeY;
        }
        sa.label.material.opacity = sa.alpha;
        sa.label.visible = sa.alpha > 0.025;
    }
}

export {
    planetDisplayName,
    drawLabelText,
    createLabel,
    createPlanetLabel,
    refreshPlanetLabels,
    updateLabelsLayout,
};

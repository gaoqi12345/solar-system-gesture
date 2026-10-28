import * as THREE from 'three';
import {state} from './state.js';
import {PLANET_NAMES_CN} from './data.js';
function planetDisplayName(name) {
    return window.SSG_I18N.getLang() === 'zh' ? PLANET_NAMES_CN[name] || name : name;
}

function drawLabelText(canvas, text) {
    var ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // 文字阴影 + 白色文字
    ctx.font = 'bold 40px "Microsoft YaHei", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.9)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetX = 2;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(text, 128, 32);
}

function createLabel(name) {
    var displayName = planetDisplayName(name);
    var canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    drawLabelText(canvas, displayName);

    var texture = new THREE.CanvasTexture(canvas);
    texture.needsUpdate = true;

    var material = new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        depthTest: false, // 标签始终可见（穿透显示，便于识别）
    });

    var sprite = new THREE.Sprite(material);
    sprite.scale.set(18, 4.5, 1);
    sprite.userData.canvas = canvas;
    sprite.userData.text = displayName;
    return sprite;
}

function refreshPlanetLabels() {
    state.planets.forEach(function (item) {
        var label = item.label;
        if (!label || !label.userData || !label.userData.canvas) return;
        var displayName = planetDisplayName(item.data.name);
        drawLabelText(label.userData.canvas, displayName);
        label.material.map.needsUpdate = true;
        label.userData.text = displayName;
    });
}
export {planetDisplayName, drawLabelText, createLabel, refreshPlanetLabels};

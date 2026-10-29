import * as THREE from 'three';
import {state} from './state.js';
// ========== 纹理 LOD ==========
// 默认 1K（textures/1k/，全量约 0.7MB；2K 为 5.7MB）——首屏更快，行星在屏幕上的尺寸
// 通常只有几十像素，1K 足够；需要特写细节时用 ?tex=2k。
const texParams = new URLSearchParams(location.search);
function pickTextureTier() {
    const override = texParams.get('tex');
    if (override === '1k' || override === '2k') return override;
    return '1k';
}
const TEXTURE_TIER = pickTextureTier();
// textures/2k_sun.jpg -> textures/1k/sun.jpg
function texturePath(path) {
    if (!path || TEXTURE_TIER !== '1k') return path;
    const matched = /^textures\/2k_(.+)$/.exec(path);
    return matched ? 'textures/1k/' + matched[1] : path;
}
const loadManager = new THREE.LoadingManager();
loadManager.onProgress = function (url, loaded, total) {
    window.dispatchEvent(new CustomEvent('ssg-load-progress', {detail: {loaded: loaded, total: total}}));
};
loadManager.onLoad = function () {
    var loading = document.getElementById('loading');
    if (loading) loading.style.display = 'none';
    window.dispatchEvent(new CustomEvent('ssg-load-done', {detail: {}}));
};
const textureLoader = new THREE.TextureLoader(loadManager);
function loadTexture(path) {
    return new Promise(function (resolve) {
        if (!path) {
            resolve(null);
            return;
        }
        textureLoader.load(
            texturePath(path),
            function (texture) {
                if (texture.colorSpace !== undefined) texture.colorSpace = THREE.SRGBColorSpace;
                else if (texture.encoding !== undefined) texture.encoding = THREE.sRGBEncoding;
                if (state.renderer && state.renderer.capabilities)
                    texture.anisotropy = state.renderer.capabilities.getMaxAnisotropy();
                resolve(texture);
            },
            undefined,
            function () {
                resolve(null);
            },
        );
    });
}
function showContextMessage(text) {
    var loading = document.getElementById('loading');
    if (!loading) return;
    loading.style.display = 'block';
    loading.textContent = text;
}
function hideContextMessage() {
    var loading = document.getElementById('loading');
    if (!loading) return;
    loading.style.display = 'none';
}
export {loadManager, textureLoader, loadTexture, showContextMessage, hideContextMessage, TEXTURE_TIER, texturePath};

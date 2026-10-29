import * as THREE from 'three';
import {state} from './state.js';
// ========== 纹理 LOD ==========
// 档位：512（移动端/低内存）、1K（默认）、2K（?tex=2k 高细节）。
// 512/1K 为 WebP，1K 全量约 0.57MB、512 约 0.17MB；2K 保留原始 JPEG（5.7MB，按需）。
const texParams = new URLSearchParams(location.search);
const WEBP_SUPPORTED = (() => {
    try {
        return document.createElement('canvas').toDataURL('image/webp').indexOf('data:image/webp') === 0;
    } catch (error) {
        return false;
    }
})();
function pickTextureTier() {
    const override = texParams.get('tex');
    let tier = null;
    if (override === '512' || override === '1k' || override === '2k') tier = override;
    if (!tier) {
        const coarse = window.matchMedia ? window.matchMedia('(pointer: coarse)').matches : false;
        const memory = navigator.deviceMemory || 8;
        tier = coarse || memory <= 2 ? '512' : '1k';
    }
    // 不支持 WebP 的旧浏览器回退到 2K JPEG（仍有 2K 原始图可用）
    if (tier !== '2k' && !WEBP_SUPPORTED) tier = '2k';
    return tier;
}
const TEXTURE_TIER = pickTextureTier();
// textures/2k_sun.jpg -> textures/1k/sun.webp（或 textures/512/sun.webp）
function texturePath(path) {
    if (!path || TEXTURE_TIER === '2k') return path;
    const matched = /^textures\/2k_(.+)\.jpg$/.exec(path);
    return matched ? `textures/${TEXTURE_TIER}/${matched[1]}.webp` : path;
}
const loadManager = new THREE.LoadingManager();
loadManager.onProgress = function (url, loaded, total) {
    window.dispatchEvent(new CustomEvent('ssg-load-progress', {detail: {loaded: loaded, total: total}}));
};
loadManager.onLoad = function () {
    // 供手势模块判断"首屏纹理已完成"，回访用户的手势自动启用会等到这一时刻再开始
    window.__ssgSceneLoaded = true;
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

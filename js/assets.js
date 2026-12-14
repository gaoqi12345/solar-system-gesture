import * as THREE from 'three';
import {state} from './state.js';
import {resolveTextureTier} from './utils.js';
// ========== 纹理 LOD ==========
// 档位：512（移动端/低内存）、1K（默认）、2K（?tex=2k 高细节）。
// 512/1K 为 WebP，1K 全量约 0.57MB、512 约 0.17MB；2K 保留原始 JPEG（5.7MB，按需）。
// Three.js r165 要求 WebGL 2，对应浏览器（含 iOS/Safari 15+、微信 WKWebView）均原生支持 WebP 解码；
// 若极个别环境解码失败，loadTexture 内的 onError 会自动回退 2K JPEG。
const texParams = new URLSearchParams(location.search);
function pickTextureTier() {
    const coarse = window.matchMedia ? window.matchMedia('(pointer: coarse)').matches : false;
    const narrowTouch = ('ontouchstart' in window || navigator.maxTouchPoints > 0) && window.innerWidth <= 900;
    const memory = navigator.deviceMemory || 8;
    return resolveTextureTier({
        override: texParams.get('tex'),
        coarse: coarse,
        narrowTouch: narrowTouch,
        memory: memory,
    });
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
const textureLoader = new THREE.TextureLoader(loadManager);
var loadingFallbackTimer = null;

function cancelLoadingFallback() {
    if (loadingFallbackTimer !== null) {
        clearTimeout(loadingFallbackTimer);
        loadingFallbackTimer = null;
    }
}

function scheduleLoadingFallback(ms) {
    cancelLoadingFallback();
    loadingFallbackTimer = setTimeout(function () {
        loadingFallbackTimer = null;
        var loading = document.getElementById('loading');
        if (loading && loading.dataset.message !== '1') loading.style.display = 'none';
    }, ms);
}

loadManager.onLoad = function () {
    cancelLoadingFallback();
    // 供手势模块判断"首屏纹理已完成"，回访用户的手势自动启用会等到这一时刻再开始
    window.__ssgSceneLoaded = true;
    window.dispatchEvent(new CustomEvent('ssg-load-done', {detail: {}}));
    // 兜底隐藏（正常情况下由 ui.js 平滑淡出后隐藏）
    scheduleLoadingFallback(550);
};

function configureTexture(texture) {
    if (texture.colorSpace !== undefined) texture.colorSpace = THREE.SRGBColorSpace;
    else if (texture.encoding !== undefined) texture.encoding = THREE.sRGBEncoding;
    if (state.renderer && state.renderer.capabilities)
        texture.anisotropy = state.renderer.capabilities.getMaxAnisotropy();
    return texture;
}

function loadTexture(path) {
    return new Promise(function (resolve) {
        if (!path) {
            resolve(null);
            return;
        }
        var resolvedPath = texturePath(path);
        textureLoader.load(
            resolvedPath,
            function (texture) {
                resolve(configureTexture(texture));
            },
            undefined,
            function () {
                // WebP 失败时回退到原始 2K JPEG，避免行星裸色
                if (resolvedPath !== path) {
                    textureLoader.load(
                        path,
                        function (fallbackTexture) {
                            resolve(configureTexture(fallbackTexture));
                        },
                        undefined,
                        function () {
                            resolve(null);
                        },
                    );
                } else {
                    resolve(null);
                }
            },
        );
    });
}
function showContextMessage(text) {
    cancelLoadingFallback();
    var loading = document.getElementById('loading');
    if (!loading) return;
    loading.dataset.message = '1';
    if (loading.classList) loading.classList.remove('is-hiding');
    var track = loading.querySelector('.loading-track');
    if (track) track.style.display = 'none';
    var label = loading.querySelector('.loading-label');
    if (label) label.style.display = 'none';
    var textEl = document.getElementById('loading-text');
    if (textEl) textEl.textContent = text;
    else loading.textContent = text;
    loading.style.display = 'block';
}
function hideContextMessage() {
    var loading = document.getElementById('loading');
    if (!loading) return;
    delete loading.dataset.message;
    if (loading.classList) loading.classList.remove('is-hiding');
    var track = loading.querySelector('.loading-track');
    if (track) track.style.display = '';
    var label = loading.querySelector('.loading-label');
    if (label) label.style.display = '';
    loading.style.display = 'none';
}
export {
    loadManager,
    textureLoader,
    loadTexture,
    showContextMessage,
    hideContextMessage,
    scheduleLoadingFallback,
    cancelLoadingFallback,
    TEXTURE_TIER,
    texturePath,
};

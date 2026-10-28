import * as THREE from 'three';
import {state} from './state.js';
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
            path,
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
export {loadManager, textureLoader, loadTexture, showContextMessage, hideContextMessage};

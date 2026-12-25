import * as THREE from 'three';
import {state} from './state.js';
import {resolveTextureTier} from './utils.js';

// ========== 纹理渐进式 LOD（3M 小带宽首屏 512 秒开 + 聚焦/空闲按需升 1K/2K）==========
// 目标档位契约保持不变：512（移动端/低内存）、1k（桌面默认）、2k（?tex=2k 显式指定）。
// 首屏所有档位统一优先拉取 ~177 KiB 的 textures/512/*.webp 秒开全景并触发 ssg-load-done；
// 随后按聚焦事件（ssg-focus-state）单路升级当前天体至 1k/2k，桌面空闲串行（并发=1）静默升级核心天体至 1k。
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

const TIER_RANK = {'512': 1, '1k': 2, '2k': 3};
const KNOWN_2K_BASES = new Set([
    'sun',
    'mercury',
    'venus_surface',
    'earth_daymap',
    'earth_clouds',
    'earth_nightmap',
    'mars',
    'jupiter',
    'saturn',
    'uranus',
    'neptune',
]);

function extractTextureBase(path) {
    if (!path || typeof path !== 'string') return null;
    const matched = /^textures\/(?:2k_(.+)\.jpg|(?:512|1k)\/(.+)\.webp)$/.exec(path);
    return matched ? matched[1] || matched[2] : null;
}

function tierTexturePath(path, tier) {
    if (!path) return path;
    const base = extractTextureBase(path);
    if (!base) return path;
    const activeTier = tier || '512';
    if (activeTier === '2k') return `textures/2k_${base}.jpg`;
    return `textures/${activeTier}/${base}.webp`;
}

// 首屏路径解析：统一优先走 512 WebP，传入显式 tier 时返回对应档位路径
function texturePath(path, tier) {
    return tierTexturePath(path, tier || '512');
}

// 零网络流量 1×1 WebP 解码能力探测：区分「极老环境不支持 WebP 解码」与「普通弱网超时/断连」，
// 严禁在普通网络抖动时把几 KB 的 512/1k WebP 反向回退到 10~30 倍体积的 2K JPEG 引发 3M 带宽雪崩。
var webpSupportPromise = null;
function supportsWebpDecode() {
    if (webpSupportPromise) return webpSupportPromise;
    webpSupportPromise = new Promise(function (resolve) {
        if (typeof Image === 'undefined') {
            resolve(true);
            return;
        }
        var probe = new Image();
        probe.onload = function () {
            resolve(probe.width > 0 && probe.height > 0);
        };
        probe.onerror = function () {
            resolve(false);
        };
        probe.src = 'data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA';
    });
    return webpSupportPromise;
}

const loadManager = new THREE.LoadingManager();
loadManager.onProgress = function (url, loaded, total) {
    window.dispatchEvent(new CustomEvent('ssg-load-progress', {detail: {loaded: loaded, total: total}}));
};
const textureLoader = new THREE.TextureLoader(loadManager);
// 渐进升级专用加载器：不挂入首屏 loadManager，避免后台升级再次唤起全屏 #loading 遮罩
const upgradeTextureLoader = new THREE.TextureLoader();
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
    // 供手势模块与渐进升级队列判断"首屏 512 纹理已完成"
    window.__ssgSceneLoaded = true;
    window.dispatchEvent(new CustomEvent('ssg-load-done', {detail: {}}));
    // 兜底隐藏（正常情况下由 ui.js 平滑淡出后隐藏）
    scheduleLoadingFallback(550);
};

function configureTexture(texture) {
    if (!texture) return texture;
    if (texture.colorSpace !== undefined) texture.colorSpace = THREE.SRGBColorSpace;
    else if (texture.encoding !== undefined) texture.encoding = THREE.sRGBEncoding;
    if (state.renderer && state.renderer.capabilities) {
        var maxAniso = state.renderer.capabilities.getMaxAnisotropy() || 1;
        var anisoCap = TEXTURE_TIER === '512' ? 4 : 8;
        texture.anisotropy = Math.min(maxAniso, anisoCap);
    }
    return texture;
}

function loadTexture(path, onApply) {
    return new Promise(function (resolve) {
        if (!path) {
            resolve(null);
            return;
        }
        var resolvedPath = texturePath(path, '512');
        var finish = function (tex, tierLabel) {
            if (tex) {
                configureTexture(tex);
                tex.userData = tex.userData || {};
                tex.userData.tier = tierLabel;
                tex.userData.sourcePath = path;
                if (typeof onApply === 'function') onApply(tex);
            }
            resolve(tex);
        };
        textureLoader.load(
            resolvedPath,
            function (texture) {
                finish(texture, '512');
            },
            undefined,
            function () {
                if (resolvedPath === path) {
                    resolve(null);
                    return;
                }
                // 仅在确认当前运行环境不支持 WebP 解码时才降级原始 2K JPEG；普通网络错误直接交由特征底色兜底
                supportsWebpDecode().then(function (webpSupported) {
                    if (webpSupported) {
                        resolve(null);
                        return;
                    }
                    textureLoader.load(
                        path,
                        function (fallbackTexture) {
                            finish(fallbackTexture, '2k');
                        },
                        undefined,
                        function () {
                            resolve(null);
                        },
                    );
                });
            },
        );
    });
}

function getBodySourcePath(item) {
    if (!item) return null;
    if (typeof item.texture === 'string' && item.texture) return item.texture;
    if (item.data && typeof item.data.texture === 'string' && item.data.texture) return item.data.texture;
    if (item.sun === true || item === state.sun || item.name === 'Sun') return 'textures/2k_sun.jpg';
    var mesh = item.planet || item.mesh || (item.isMesh ? item : null);
    if (mesh && mesh.userData && typeof mesh.userData.texture === 'string') return mesh.userData.texture;
    if (mesh && mesh.material && mesh.material.map && mesh.material.map.userData) {
        return mesh.material.map.userData.sourcePath || null;
    }
    return null;
}

function getBodyMesh(item) {
    if (!item) return null;
    if (item.planet && item.planet.material) return item.planet;
    if (item.mesh && item.mesh.material) return item.mesh;
    if (item.sun === true && state.sun && state.sun.material) return state.sun;
    if (item.material) return item;
    return null;
}

var activeFocusUpgrades = 0;

function upgradeBodyTexture(item, targetTier) {
    var tier = targetTier === '2k' ? '2k' : targetTier === '1k' ? '1k' : null;
    if (!item || !tier) return Promise.resolve(null);

    var sourcePath = getBodySourcePath(item);
    var base = extractTextureBase(sourcePath);
    if (!base || !KNOWN_2K_BASES.has(base)) return Promise.resolve(null);

    var currentRank = TIER_RANK[item._texTier || '512'] || 1;
    var targetRank = TIER_RANK[tier] || 1;
    if (currentRank >= targetRank) return Promise.resolve(null);

    if (item._texInFlight && (TIER_RANK[item._texInFlightTier] || 0) >= targetRank) {
        return item._texInFlight;
    }

    var targetUrl = tierTexturePath(sourcePath, tier);
    item._texInFlightTier = tier;
    var task = new Promise(function (resolve) {
        upgradeTextureLoader.load(
            targetUrl,
            function (newTex) {
                if (item._texInFlight === task) {
                    item._texInFlight = null;
                    item._texInFlightTier = null;
                }
                var latestRank = TIER_RANK[item._texTier || '512'] || 1;
                if (latestRank >= targetRank) {
                    newTex.dispose();
                    resolve(null);
                    return;
                }
                configureTexture(newTex);
                newTex.userData = newTex.userData || {};
                newTex.userData.tier = tier;
                newTex.userData.sourcePath = sourcePath;

                if (typeof item.applyUpgradedTexture === 'function') {
                    item.applyUpgradedTexture(newTex);
                } else {
                    var mesh = getBodyMesh(item);
                    if (mesh && mesh.material) {
                        var oldMap = mesh.material.map;
                        mesh.material.map = newTex;
                        if (item.data && item.data.baseColor && mesh.material.color) {
                            mesh.material.color.setHex(0xffffff);
                        }
                        mesh.material.needsUpdate = true;
                        if (oldMap && oldMap !== newTex && !(oldMap.userData && oldMap.userData.shared)) {
                            oldMap.dispose();
                        }
                    } else {
                        newTex.dispose();
                        resolve(null);
                        return;
                    }
                }
                item._texTier = tier;
                resolve(newTex);
            },
            undefined,
            function () {
                if (item._texInFlight === task) {
                    item._texInFlight = null;
                    item._texInFlightTier = null;
                }
                resolve(null);
            },
        );
    });
    item._texInFlight = task;
    return task;
}

var progressiveStarted = false;
var registeredBodies = null;
var sunBodyAdapter = {
    name: 'Sun',
    sun: true,
    texture: 'textures/2k_sun.jpg',
    _texTier: '512',
};

function findBodyForUpgrade(name) {
    if (!name || typeof name !== 'string') return null;
    var target = name.toLowerCase();
    var pools = [];
    if (Array.isArray(registeredBodies)) pools.push(registeredBodies);
    if (Array.isArray(state.planets)) pools.push(state.planets);
    if (Array.isArray(state.extraBodies)) pools.push(state.extraBodies);

    for (var p = 0; p < pools.length; p++) {
        var list = pools[p];
        for (var i = 0; i < list.length; i++) {
            var entry = list[i];
            if (!entry) continue;
            var entryName = (entry.data && entry.data.name) || entry.name || (entry.sun ? 'Sun' : null);
            if (entryName && entryName.toLowerCase() === target) return entry;
        }
    }
    if (target === 'sun' && state.sun) {
        sunBodyAdapter.mesh = state.sun;
        return sunBodyAdapter;
    }
    return null;
}

function scheduleIdleStep(callback) {
    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback(callback, {timeout: 2500});
    } else {
        setTimeout(callback, 350);
    }
}

function isSaveDataEnabled() {
    try {
        return Boolean(navigator && navigator.connection && navigator.connection.saveData === true);
    } catch (e) {
        return false;
    }
}

function startProgressiveTextures(bodies) {
    if (Array.isArray(bodies)) registeredBodies = bodies;
    if (progressiveStarted) return;
    progressiveStarted = true;

    // 1) 按需聚焦升级：移动端升至 1k，桌面端升至 2k
    window.addEventListener('ssg-focus-state', function (event) {
        var focusName = event && event.detail && event.detail.name;
        if (!focusName) return;
        var body = findBodyForUpgrade(focusName);
        if (!body) return;
        var focusTier = TEXTURE_TIER === '512' ? '1k' : '2k';
        activeFocusUpgrades++;
        upgradeBodyTexture(body, focusTier).then(
            function () {
                activeFocusUpgrades = Math.max(0, activeFocusUpgrades - 1);
            },
            function () {
                activeFocusUpgrades = Math.max(0, activeFocusUpgrades - 1);
            },
        );
    });

    // 2) 桌面端后台空闲串行升级队列（并发度严格 = 1，省流模式或手势模型下载期间自动让路）
    if (TEXTURE_TIER === '512') return;

    var idleQueue = ['Sun', 'Earth', 'Jupiter', 'Saturn'];
    var queueIdx = 0;
    var idleBusy = false;

    function runNextIdleUpgrade() {
        if (idleBusy || queueIdx >= idleQueue.length) return;
        if (isSaveDataEnabled()) return;

        // 手势模型流式下载或聚焦高优贴图下载期间暂停让出 3M 带宽
        if (window.__ssgGestureDownloading === true || activeFocusUpgrades > 0) {
            setTimeout(function () {
                scheduleIdleStep(runNextIdleUpgrade);
            }, 800);
            return;
        }

        var nextName = idleQueue[queueIdx++];
        var body = findBodyForUpgrade(nextName);
        if (!body) {
            scheduleIdleStep(runNextIdleUpgrade);
            return;
        }

        idleBusy = true;
        upgradeBodyTexture(body, '1k').then(
            function () {
                idleBusy = false;
                if (queueIdx < idleQueue.length) scheduleIdleStep(runNextIdleUpgrade);
            },
            function () {
                idleBusy = false;
                if (queueIdx < idleQueue.length) scheduleIdleStep(runNextIdleUpgrade);
            },
        );
    }

    function kickOffIdleQueue() {
        scheduleIdleStep(runNextIdleUpgrade);
    }

    if (window.__ssgSceneLoaded) {
        kickOffIdleQueue();
    } else {
        window.addEventListener('ssg-load-done', kickOffIdleQueue, {once: true});
    }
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
    upgradeBodyTexture,
    startProgressiveTextures,
    showContextMessage,
    hideContextMessage,
    scheduleLoadingFallback,
    cancelLoadingFallback,
    TEXTURE_TIER,
    texturePath,
};

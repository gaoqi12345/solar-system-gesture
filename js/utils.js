// 纯逻辑辅助函数（不依赖 DOM / Three.js，可直接用于 Node 单元测试）

const SPEED_PRESETS = [-60, -20, -5, -2, -1, -0.5, 0.5, 1, 2, 5, 20, 60];

function clampNum(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
}

// 帧率无关指数阻尼系数：保证 30/60/120/144Hz 刷新率下相机与过渡阻尼手感完全一致
function dampFactor(rate, delta) {
    var r = Number(rate);
    var dt = Number(delta);
    if (!isFinite(r) || !isFinite(dt) || r <= 0 || dt <= 0) return 0;
    return 1 - Math.exp(-r * dt);
}

// 按设备特性决定默认纹理档位：移动端/低内存优先 512 WebP，桌面默认 1K WebP，支持 URL 显式覆盖。
// 注意：不可用 canvas.toDataURL('image/webp') 探测 WebP（iOS/Safari 支持 WebP 解码但不支持 Canvas 编码，会导致误退 2K JPEG）。
function resolveTextureTier(opts) {
    var o = opts || {};
    if (o.override === '512' || o.override === '1k' || o.override === '2k') return o.override;
    var memory = Number(o.memory);
    var lowMem = isFinite(memory) && memory > 0 && memory <= 2;
    return o.coarse || o.narrowTouch || lowMem ? '512' : '1k';
}

// 构造严格递减的自适应分辨率档位（避免低 DPR 设备“降级”时反向升到 1.5）
function buildQualityLevels(devicePixelRatio) {
    var dpr = Number(devicePixelRatio);
    var initial = clampNum(isFinite(dpr) && dpr > 0 ? dpr : 1, 0.75, 2);
    var candidates = [initial, 1.5, 1, 0.75];
    var levels = [];
    for (var i = 0; i < candidates.length; i++) {
        var v = candidates[i];
        if (v > initial) continue;
        if (levels.length === 0 || v < levels[levels.length - 1] - 0.01) {
            levels.push(v);
        }
        if (levels.length >= 3) break;
    }
    return levels;
}

// 按预置档位步进时间倍速（支持倒放档，越界时返回 null）
function nextSpeedPreset(current, direction) {
    if (!direction) return null;
    var value = Number(current);
    if (!isFinite(value)) value = 1;
    var nearestIndex = 0;
    var bestDiff = Infinity;
    for (var i = 0; i < SPEED_PRESETS.length; i++) {
        var diff = Math.abs(SPEED_PRESETS[i] - value);
        if (diff < bestDiff) {
            bestDiff = diff;
            nearestIndex = i;
        }
    }
    var nextIndex = direction > 0 ? nearestIndex + 1 : nearestIndex - 1;
    if (nextIndex < 0 || nextIndex >= SPEED_PRESETS.length) return null;
    return SPEED_PRESETS[nextIndex];
}

// 按当前母星显示半径计算卫星轨道半径（单位：母星半径；可选 maxWorldRadius 用于 Real 档希尔球防撞包络）
function getMoonOrbitRadius(size, count, index, maxWorldRadius) {
    var lo = 2.0;
    var hi = Math.max(lo * 2.0, Math.min(4.6, 50 / size));
    if (typeof maxWorldRadius === 'number' && isFinite(maxWorldRadius) && maxWorldRadius > 0 && size > 0) {
        var maxRatio = maxWorldRadius / size;
        if (maxRatio < hi) {
            lo = Math.min(lo, Math.max(1.45, maxRatio * 0.58));
            hi = Math.max(lo * 1.15, maxRatio);
        }
    }
    var t = count === 1 ? 0.65 : index / (count - 1);
    return lo * Math.pow(hi / lo, t);
}

// 体积相当于多少个地球（按体积比 (半径/地球半径)³，地球半径 6371 km）
function formatEarthTimes(radiusKm) {
    var vol = Math.pow(radiusKm / 6371, 3);
    if (vol >= 100) return Math.round(vol).toLocaleString('en-US');
    if (vol >= 1) return vol.toFixed(1);
    return vol.toFixed(2);
}

// 同时格式化半径比与体积比（供行星对比卡片与 SVG 双圆比例图使用）
function formatEarthComparison(radiusKm) {
    var r = Math.max(0, Number(radiusKm) || 0) / 6371;
    var radiusText;
    if (r >= 100) {
        radiusText = Math.round(r).toLocaleString('en-US');
    } else if (r >= 10) {
        radiusText = r.toFixed(1);
    } else if (Math.abs(r - Math.round(r * 10) / 10) < 0.005) {
        radiusText = r.toFixed(1);
    } else {
        radiusText = r.toFixed(2);
    }
    return {
        radiusRatio: radiusText,
        volumeRatio: formatEarthTimes(radiusKm),
    };
}

// 格式化卫星公转周期（正确处理逆行卫星的负周期）
function formatMoonPeriod(periodDays, translate, lang) {
    var retrograde = periodDays < 0;
    var absDays = Math.abs(periodDays);
    var text =
        absDays < 2
            ? (absDays * 24).toFixed(1) + ' ' + translate('unit.hours')
            : absDays + ' ' + translate('unit.days');
    if (!retrograde) return text;
    var retroLabel = translate('info.retrograde');
    return lang === 'zh' ? text + '（' + retroLabel + '）' : text + ' (' + retroLabel + ')';
}

function simClockToDays(clockMs, simSecondsPerYear) {
    return (clockMs / 1000 / simSecondsPerYear) * 365.25;
}

function formatTupleOneDecimal(val, expectedLen) {
    if (typeof val === 'string') {
        var trimmed = val.trim();
        return trimmed || null;
    }
    var arr = null;
    if (Array.isArray(val)) {
        arr = val;
    } else if (val && typeof val === 'object') {
        if (expectedLen === 6 && 'lx' in val) {
            arr = [val.x, val.y, val.z, val.lx, val.ly, val.lz];
        } else if (expectedLen === 3 && 'dx' in val) {
            arr = [val.dx, val.dy, val.dz];
        } else if ('x' in val && 'y' in val && 'z' in val) {
            arr = [val.x, val.y, val.z];
        }
    }
    if (!arr || arr.length !== expectedLen) return null;
    var formatted = [];
    for (var i = 0; i < expectedLen; i++) {
        var n = Number(arr[i]);
        if (!isFinite(n)) return null;
        var fixed = n.toFixed(1);
        formatted.push(fixed === '-0.0' ? '0.0' : fixed);
    }
    return formatted.join(',');
}

// 组装当前视角与仿真状态的可分享查询参数字符串（显式输出 scale/lang 防止接收端本地偏好篡改，支持历元与机位快照）
function buildShareQuery(snapshot) {
    var s = snapshot || {};
    var parts = [];
    if (typeof s.tour === 'string' && s.tour) {
        parts.push('tour=' + encodeURIComponent(s.tour));
    } else if (s.cruise === true) {
        parts.push('cruise=1');
    } else if (typeof s.focus === 'string' && s.focus) {
        parts.push('focus=' + encodeURIComponent(s.focus));
    }
    if (s.scale === 'real' || s.scale === 'stylized') {
        parts.push('scale=' + s.scale);
    }
    if (s.paused === true) {
        parts.push('paused=1');
    }
    var sp = Number(s.speed);
    if (isFinite(sp) && sp !== 0 && Math.abs(sp - 1) > 1e-6) {
        parts.push('speed_x=' + encodeURIComponent(String(sp)));
    }
    if (s.t !== undefined && s.t !== null && isFinite(Number(s.t))) {
        parts.push('t=' + String(Math.round(Number(s.t))));
    } else if (s.epochMs !== undefined && s.epochMs !== null && isFinite(Number(s.epochMs))) {
        parts.push('t=' + String(Math.round(Number(s.epochMs) / 1000)));
    }
    var ofsStr = formatTupleOneDecimal(s.ofs, 3);
    if (ofsStr) {
        parts.push('ofs=' + ofsStr);
    }
    var camStr = formatTupleOneDecimal(s.cam, 6);
    if (camStr) {
        parts.push('cam=' + camStr);
    }
    if (s.seed !== undefined && s.seed !== null && isFinite(Number(s.seed))) {
        parts.push('seed=' + String(Number(s.seed) >>> 0));
    }
    if (s.lang === 'en' || s.lang === 'zh') {
        parts.push('lang=' + s.lang);
    }
    return parts.join('&');
}

// 计算单颗球体天体对太阳圆面的视遮挡可见度（1 = 无遮挡，0 = 全食）
function computeSunOcclusion(cx, cy, cz, sunRadius, px, py, pz, planetRadius) {
    var sunDistSq = cx * cx + cy * cy + cz * cz;
    if (sunDistSq < 1e-6) return 1;
    var sunDist = Math.sqrt(sunDistSq);
    var dx = px - cx;
    var dy = py - cy;
    var dz = pz - cz;
    var proj = -(dx * cx + dy * cy + dz * cz) / sunDist;
    if (proj <= 0.001 || proj >= sunDist) return 1;
    var cpDistSq = dx * dx + dy * dy + dz * dz;
    var perpSq = Math.max(0, cpDistSq - proj * proj);
    var sepAng = Math.sqrt(perpSq) / proj;
    var sunAng = sunRadius / sunDist;
    var planetAng = planetRadius / proj;
    if (sunAng <= 1e-6) return 1;
    var outer = planetAng + sunAng;
    if (sepAng >= outer) return 1;
    var maxCover = Math.min(1, (planetAng * planetAng) / (sunAng * sunAng));
    var inner = Math.abs(planetAng - sunAng);
    if (sepAng <= inner) return 1 - maxCover;
    var t = (outer - sepAng) / Math.max(1e-6, outer - inner);
    var smooth = t * t * (3 - 2 * t);
    return 1 - maxCover * smooth;
}

export {
    SPEED_PRESETS,
    clampNum,
    dampFactor,
    resolveTextureTier,
    buildQualityLevels,
    nextSpeedPreset,
    getMoonOrbitRadius,
    formatEarthTimes,
    formatEarthComparison,
    formatMoonPeriod,
    simClockToDays,
    buildShareQuery,
    computeSunOcclusion,
};

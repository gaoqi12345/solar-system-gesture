import {state} from './state.js';
import {SUN_DATA, DEMO_MOONS} from './data.js';
import {planetDisplayName, refreshPlanetLabels} from './labels.js';
import {formatEarthTimes, formatMoonPeriod} from './utils.js';

// ========== 行星信息面板（双列键值网格 + SVG 地球对比图 + 卫星胶囊 + 地表视角 + 重力微实验）==========
var planetInfoEl = document.getElementById('planet-info');
var planetInfoNameEl = document.getElementById('planet-info-name');
var planetInfoDetailsEl = document.getElementById('planet-info-details');
var planetInfoPrevEl = document.getElementById('planet-info-prev');
var planetInfoNextEl = document.getElementById('planet-info-next');
var surfaceViewActive = false;

var BODY_COLORS = {
    Sun: '#ffb84d',
    Mercury: '#a6a29a',
    Venus: '#e6c27a',
    Earth: '#4ea1ff',
    Mars: '#d46a4c',
    Jupiter: '#d9a577',
    Saturn: '#e4c785',
    Uranus: '#86d6e8',
    Neptune: '#5b82f6',
    Pluto: '#c7b299',
    Halley: '#7ee0ff',
};

var FALLBACK_ROTATION_HOURS = {
    Mercury: 1407.6,
    Venus: -5832.5,
    Earth: 23.93,
    Mars: 24.62,
    Jupiter: 9.93,
    Saturn: 10.7,
    Uranus: -17.24,
    Neptune: 16.11,
    Pluto: -153.3,
    Halley: 52.8,
};

var FALLBACK_TILT_DEG = {
    Mercury: 0.03,
    Venus: 177.4,
    Earth: 23.4,
    Mars: 25.2,
    Jupiter: 3.1,
    Saturn: 26.7,
    Uranus: 97.8,
    Neptune: 28.3,
    Pluto: 122.5,
    Halley: 162.3,
};

var FALLBACK_GRAVITY = {
    Sun: 274.0,
    Mercury: 3.7,
    Venus: 8.87,
    Earth: 9.81,
    Mars: 3.72,
    Jupiter: 24.79,
    Saturn: 10.44,
    Uranus: 8.69,
    Neptune: 11.15,
    Pluto: 0.62,
    Halley: 0.0003,
    Moon: 1.62,
    Phobos: 0.0057,
    Deimos: 0.003,
    Io: 1.8,
    Europa: 1.31,
    Ganymede: 1.43,
    Callisto: 1.24,
    Titan: 1.35,
    Triton: 0.78,
};

var EXTRA_TYPE_KEYS = {
    Pluto: 'type.dwarf',
    Halley: 'type.comet',
};

function syncPlanetInfoBodyClass(visible) {
    if (document.body && document.body.classList) {
        document.body.classList.toggle('has-planet-info', !!visible);
    }
}

function t(key, vars) {
    return window.SSG_I18N.t(key, vars);
}

function escHtml(value) {
    return String(value == null ? '' : value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function announceFocus(displayName) {
    var announcer = document.getElementById('sr-announcer');
    if (announcer && displayName) {
        announcer.textContent = t('misc.focusedAnnounce', {name: displayName});
    }
}

function formatRadiusRatio(radiusKm) {
    var ratio = radiusKm / 6371;
    if (ratio >= 10) return ratio.toFixed(1);
    if (ratio >= 0.1) return ratio.toFixed(2);
    return ratio.toFixed(3);
}

function resolveBodyColor(name, data) {
    if (data && typeof data.baseColor === 'number') {
        return '#' + ('000000' + (data.baseColor >>> 0).toString(16)).slice(-6);
    }
    return BODY_COLORS[name] || '#b8c7e0';
}

// 纯内联 SVG「当前天体 vs 地球」双圆比例对比图
function buildEarthCompareSvg(displayName, radiusKm, bodyColor, hasRing) {
    var ratio = Math.max(0.001, radiusKm / 6371);
    var ratioLabel = formatRadiusRatio(radiusKm) + '×';
    var earthLabel = planetDisplayName('Earth') + ' 1×';
    var maxR = 20;
    var earthR;
    var bodyR;
    if (ratio >= 1) {
        var capped = Math.min(ratio, 14);
        bodyR = maxR;
        earthR = Math.max(2.2, maxR / capped);
    } else {
        earthR = maxR;
        bodyR = Math.max(2.2, maxR * ratio);
    }
    var ringSvg = hasRing
        ? '<ellipse cx="156" cy="24" rx="' +
          (bodyR * 1.65).toFixed(1) +
          '" ry="' +
          Math.max(3, bodyR * 0.48).toFixed(1) +
          '" fill="none" stroke="' +
          escHtml(bodyColor) +
          '" stroke-opacity="0.65" stroke-width="2" transform="rotate(-14 156 24)"/>'
        : '';

    return (
        '<div class="planet-compare-card" role="img" aria-label="' +
        escHtml(t('planetinfo.earthCompareAria')) +
        '">' +
        '<svg viewBox="0 0 220 56" class="planet-compare-svg" aria-hidden="true">' +
        '<line x1="18" y1="24" x2="202" y2="24" stroke="rgba(177,207,255,0.14)" stroke-dasharray="2 3"/>' +
        '<circle cx="58" cy="24" r="' +
        earthR.toFixed(1) +
        '" fill="#4ea1ff" fill-opacity="0.88" stroke="#9cc4ff" stroke-width="1"/>' +
        ringSvg +
        '<circle cx="156" cy="24" r="' +
        bodyR.toFixed(1) +
        '" fill="' +
        escHtml(bodyColor) +
        '" fill-opacity="0.9" stroke="rgba(255,255,255,0.45)" stroke-width="1"/>' +
        '<text x="58" y="51" text-anchor="middle" fill="rgba(214,228,255,0.78)" font-size="10">' +
        escHtml(earthLabel) +
        '</text>' +
        '<text x="156" y="51" text-anchor="middle" fill="#ffe2a3" font-size="10">' +
        escHtml(displayName + ' ' + ratioLabel) +
        '</text>' +
        '</svg>' +
        '</div>'
    );
}

function formatRotationText(name, info, lang) {
    var hours =
        info && typeof info.rotationHours === 'number' && isFinite(info.rotationHours)
            ? info.rotationHours
            : FALLBACK_ROTATION_HOURS[name];
    if (!isFinite(hours) || hours === 0) return null;
    var absH = Math.abs(hours);
    var base =
        absH >= 48
            ? (absH / 24).toFixed(1) + ' ' + t('unit.days')
            : absH.toFixed(1) + ' ' + t('unit.hours');
    var notes = [];
    if (hours < 0) notes.push(t('info.retrograde'));
    if (name === 'Mercury') notes.push(t('info.tidalResonance'));
    if (notes.length === 0) return base;
    var joined = notes.join(lang === 'zh' ? ' · ' : ' · ');
    return lang === 'zh' ? base + '（' + joined + '）' : base + ' (' + joined + ')';
}

function formatTiltHtml(name, data, info) {
    var deg =
        info && typeof info.tiltDeg === 'number' && isFinite(info.tiltDeg)
            ? info.tiltDeg
            : FALLBACK_TILT_DEG[name] !== undefined
              ? FALLBACK_TILT_DEG[name]
              : data && typeof data.tilt === 'number'
                ? (data.tilt * 180) / Math.PI
                : null;
    if (deg === null || !isFinite(deg)) return null;
    var degStr = deg.toFixed(deg < 1 ? 2 : 1) + t('unit.deg');
    var iconSvg =
        '<svg viewBox="0 0 16 16" class="tilt-axis-icon" aria-hidden="true">' +
        '<circle cx="8" cy="8" r="4.5" fill="none" stroke="rgba(177,207,255,0.45)" stroke-width="1.2"/>' +
        '<line x1="8" y1="1.2" x2="8" y2="14.8" stroke="#9cc4ff" stroke-width="1.4" stroke-linecap="round" transform="rotate(' +
        deg.toFixed(1) +
        ' 8 8)"/>' +
        '</svg>';
    return '<span class="tilt-readout">' + iconSvg + escHtml(degStr) + '</span>';
}

// 轻量交互式「表面重力 10m 自由落体 & 跳跃高度对比」微实验（零 3D 开销）
function buildGravityLabHtml(displayName, gravity) {
    if (!isFinite(gravity) || gravity <= 0.002) return '';
    var tDrop = Math.sqrt(20 / gravity);
    var hJump = 0.5 * (9.81 / gravity);
    var dropSecStr = tDrop >= 10 ? tDrop.toFixed(1) : tDrop.toFixed(2);
    var jumpStr = hJump >= 10 ? hJump.toFixed(1) : hJump.toFixed(2);
    var animMs = Math.round(Math.max(220, Math.min(4200, tDrop * 1000)));
    var earthLabel = planetDisplayName('Earth');

    return (
        '<div class="gravity-lab" data-drop-ms="' +
        animMs +
        '">' +
        '<div class="gravity-lab-head">' +
        '<span class="gravity-lab-title">' +
        escHtml(t('planetinfo.gravityLabTitle')) +
        '</span>' +
        '<button type="button" class="gravity-drop-btn" data-action="gravity-drop">' +
        escHtml(t('planetinfo.gravityDropBtn')) +
        '</button>' +
        '</div>' +
        '<div class="gravity-tracks" aria-hidden="true">' +
        '<div class="gravity-lane">' +
        '<span class="gravity-lane-label">' +
        escHtml(earthLabel) +
        ' (1.43s)</span>' +
        '<div class="gravity-tube"><span class="gravity-ball is-earth" style="--drop-ms:1428ms;"></span></div>' +
        '</div>' +
        '<div class="gravity-lane">' +
        '<span class="gravity-lane-label">' +
        escHtml(displayName) +
        ' (' +
        escHtml(dropSecStr) +
        's)</span>' +
        '<div class="gravity-tube"><span class="gravity-ball is-target" style="--drop-ms:' +
        animMs +
        'ms;"></span></div>' +
        '</div>' +
        '</div>' +
        '<div class="gravity-summary">' +
        escHtml(t('planetinfo.gravityResult', {t: dropSecStr, h: jumpStr})) +
        '</div>' +
        '</div>'
    );
}

function buildSurfaceActionHtml() {
    var active = Boolean(
        (window.SSG &&
            window.SSG.camera &&
            typeof window.SSG.camera.isSurfaceView === 'function' &&
            window.SSG.camera.isSurfaceView()) ||
            surfaceViewActive,
    );
    var label = active ? t('planetinfo.surfaceViewActive') : t('planetinfo.surfaceView');
    return (
        '<div class="planet-panel-toolbar">' +
        '<button type="button" class="panel-action-btn' +
        (active ? ' is-active' : '') +
        '" data-action="surface-view" aria-pressed="' +
        (active ? 'true' : 'false') +
        '">' +
        escHtml(label) +
        '</button>' +
        '</div>'
    );
}

function triggerGravityDropAnimation() {
    if (!planetInfoDetailsEl || state.reducedMotion) return;
    var balls = planetInfoDetailsEl.querySelectorAll('.gravity-ball');
    for (var i = 0; i < balls.length; i++) {
        balls[i].classList.remove('is-dropping');
        // 读取 offsetWidth 强制重排以重新触发自由落体过渡
        void balls[i].offsetWidth;
        balls[i].classList.add('is-dropping');
    }
}

function dlRow(label, valueHtml) {
    return '<dt>' + escHtml(label) + '</dt><dd>' + valueHtml + '</dd>';
}

function renderSunInfo() {
    var diameter = (SUN_DATA.radiusKm * 2).toLocaleString();
    var sunName = planetDisplayName('Sun');
    var rows =
        dlRow(t('info.type'), escHtml(t('sun.type'))) +
        dlRow(t('sun.diameter'), escHtml(t('sun.diameterValue', {n: diameter}))) +
        dlRow(t('sun.mass'), escHtml(SUN_DATA.massKg + ' ' + t('unit.kg'))) +
        dlRow(t('sun.temp'), escHtml(t('sun.tempValue'))) +
        dlRow(t('sun.age'), escHtml(t('sun.ageValue'))) +
        dlRow(t('info.gravity'), escHtml('274.0 ' + t('unit.mps2')));

    planetInfoDetailsEl.innerHTML =
        '<p class="planet-intro">' +
        escHtml(t('sun.intro')) +
        '</p>' +
        buildEarthCompareSvg(sunName, SUN_DATA.radiusKm, BODY_COLORS.Sun, false) +
        '<dl class="planet-dl">' +
        rows +
        '</dl>' +
        '<p class="planet-compare-note">' +
        escHtml(t('sun.compare', {n: Math.round((SUN_DATA.radiusKm * 2) / 12742)})) +
        '</p>' +
        buildGravityLabHtml(sunName, FALLBACK_GRAVITY.Sun);
    triggerGravityDropAnimation();
}

function showPlanetInfo(data) {
    if (!data) return;
    state.infoState = data.name === 'Sun' ? {kind: 'sun'} : {kind: 'planet', data: data};
    if (!planetInfoEl) return;
    var displayName = planetDisplayName(data.name);
    planetInfoNameEl.textContent = displayName;

    if (data.name === 'Sun') {
        renderSunInfo();
    } else {
        var info = data.real;
        var lang = window.SSG_I18N.getLang();
        var isZh = lang === 'zh';
        if (info) {
            var typeKey = info.typeKey || EXTRA_TYPE_KEYS[data.name] || 'type.rocky';
            var periodText =
                info.periodY < 1
                    ? Math.round(info.periodY * 365.25) + ' ' + t('unit.days')
                    : info.periodY + ' ' + t('unit.years');
            var openParen = isZh ? '（' : ' (';
            var closeParen = isZh ? '）' : ')';
            var distText =
                info.distAU +
                ' AU' +
                openParen +
                (info.distAU * 149597870.7).toFixed(0).replace(/\B(?=(\d{3})+(?!\d))/g, ',') +
                ' ' +
                t('unit.km') +
                closeParen;

            var rotationText = formatRotationText(data.name, info, lang);
            var tiltHtml = formatTiltHtml(data.name, data, info);
            var gravity =
                typeof info.gravity === 'number' && isFinite(info.gravity)
                    ? info.gravity
                    : FALLBACK_GRAVITY[data.name];

            var rows =
                dlRow(t('info.type'), escHtml(t(typeKey))) +
                dlRow(t('info.distance'), escHtml(distText)) +
                dlRow(t('info.period'), escHtml(periodText)) +
                (rotationText ? dlRow(t('info.rotation'), escHtml(rotationText)) : '') +
                (tiltHtml ? dlRow(t('info.tilt'), tiltHtml) : '') +
                dlRow(t('info.radius'), escHtml(info.radiusKm.toLocaleString() + ' ' + t('unit.km'))) +
                (info.massKg ? dlRow(t('info.mass'), escHtml(info.massKg + ' ' + t('unit.kg'))) : '') +
                (isFinite(gravity) && gravity > 0.01
                    ? dlRow(t('info.gravity'), escHtml(gravity + ' ' + t('unit.mps2')))
                    : '') +
                (typeof info.moons === 'number' ? dlRow(t('info.moons'), escHtml(String(info.moons))) : '');

            var demoMoons = DEMO_MOONS.filter(function (moon) {
                return moon.parent === data.name;
            });
            var moonChipsHtml = '';
            if (demoMoons.length > 0) {
                var chips = demoMoons
                    .map(function (moon) {
                        var label = isZh ? moon.nameCN : moon.name;
                        return (
                            '<button type="button" class="moon-chip" data-moon-focus="' +
                            escHtml(moon.name) +
                            '">' +
                            escHtml(label) +
                            '</button>'
                        );
                    })
                    .join('');
                moonChipsHtml =
                    '<div class="demo-moons-block">' +
                    '<span class="demo-moons-caption">' +
                    escHtml(t('info.demoMoons')) +
                    '</span>' +
                    '<div class="moon-chip-list">' +
                    chips +
                    '</div>' +
                    '</div>';
            }

            var radiusRatioStr = formatRadiusRatio(info.radiusKm);
            var volStr = formatEarthTimes(info.radiusKm);
            var bodyColor = resolveBodyColor(data.name, data);

            planetInfoDetailsEl.innerHTML =
                buildEarthCompareSvg(displayName, info.radiusKm, bodyColor, Boolean(data.ring)) +
                '<dl class="planet-dl">' +
                rows +
                '</dl>' +
                '<p class="planet-compare-note">' +
                escHtml(t('info.sizeEarths', {r: radiusRatioStr, n: volStr})) +
                '</p>' +
                moonChipsHtml +
                buildSurfaceActionHtml() +
                buildGravityLabHtml(displayName, gravity);
            triggerGravityDropAnimation();
        } else {
            planetInfoDetailsEl.innerHTML =
                '<dl class="planet-dl">' +
                dlRow(t('info.distance'), escHtml(data.distance + ' ' + t('unit.km'))) +
                dlRow(t('info.period'), escHtml(data.period + ' ' + t('unit.years'))) +
                dlRow(t('info.radius'), escHtml(data.size + ' ' + t('unit.km'))) +
                '</dl>';
        }
    }
    planetInfoEl.style.display = 'block';
    syncPlanetInfoBodyClass(true);
    announceFocus(displayName);
}

function showMoonInfo(moonMeta) {
    if (!moonMeta) return;
    state.infoState = {kind: 'moon', meta: moonMeta};
    if (!planetInfoEl) return;
    var lang = window.SSG_I18N.getLang();
    var displayName = lang === 'zh' ? moonMeta.name : moonMeta.nameEN;
    planetInfoNameEl.textContent = displayName;
    var parentName = planetDisplayName(moonMeta.parent);
    var periodText = formatMoonPeriod(moonMeta.periodDays, t, lang);
    var gravity = FALLBACK_GRAVITY[moonMeta.nameEN];
    var radiusRatioStr = formatRadiusRatio(moonMeta.radiusKm);
    var volStr = formatEarthTimes(moonMeta.radiusKm);

    var rows =
        dlRow(t('info.type'), escHtml(t('info.moonOf', {parent: parentName}))) +
        dlRow(
            t('info.radius'),
            escHtml(moonMeta.radiusKm.toLocaleString(lang === 'zh' ? 'zh-CN' : 'en-US') + ' ' + t('unit.km')),
        ) +
        dlRow(t('info.period'), escHtml(periodText)) +
        (isFinite(gravity) ? dlRow(t('info.gravity'), escHtml(gravity + ' ' + t('unit.mps2'))) : '') +
        dlRow(t('info.note'), escHtml(t('info.exaggerated')));

    planetInfoDetailsEl.innerHTML =
        '<div class="planet-panel-toolbar">' +
        '<button type="button" class="panel-action-btn" data-parent-focus="' +
        escHtml(moonMeta.parent) +
        '">' +
        escHtml(t('planetinfo.backToParent', {parent: parentName})) +
        '</button>' +
        '</div>' +
        buildEarthCompareSvg(displayName, moonMeta.radiusKm, '#c8c4bc', false) +
        '<dl class="planet-dl">' +
        rows +
        '</dl>' +
        '<p class="planet-compare-note">' +
        escHtml(t('info.sizeEarths', {r: radiusRatioStr, n: volStr})) +
        '</p>' +
        buildSurfaceActionHtml() +
        buildGravityLabHtml(displayName, gravity);

    planetInfoEl.style.display = 'block';
    syncPlanetInfoBodyClass(true);
    triggerGravityDropAnimation();
    announceFocus(displayName);
}

function hidePlanetInfo() {
    state.infoState = null;
    surfaceViewActive = false;
    if (planetInfoEl) planetInfoEl.style.display = 'none';
    syncPlanetInfoBodyClass(false);
}

function refreshOpenPanel() {
    if (!state.infoState || !planetInfoEl || planetInfoEl.style.display === 'none') return;
    if (state.infoState.kind === 'sun') showPlanetInfo(SUN_DATA);
    else if (state.infoState.kind === 'planet') showPlanetInfo(state.infoState.data);
    else showMoonInfo(state.infoState.meta);
}

// 面板内交互事件委托（卫星胶囊跳转、返回母星、地表仰望视角、重力测试球释放）
function focusMoonFallback(moonEnName) {
    if (
        window.SSG &&
        window.SSG.camera &&
        typeof window.SSG.camera.focusByName === 'function' &&
        window.SSG.camera.focusByName(moonEnName)
    ) {
        return;
    }
    if (!Array.isArray(state.planets)) return;
    for (var i = 0; i < state.planets.length; i++) {
        var moons = state.planets[i].moons || [];
        for (var j = 0; j < moons.length; j++) {
            var mesh = moons[j].mesh;
            var meta = mesh && mesh.userData && mesh.userData.moon;
            if (meta && meta.nameEN === moonEnName) {
                state.focusRef = {
                    moon: true,
                    planet: mesh,
                    displaySize: mesh.getWorldScale(state.tmp.moonScale).x,
                };
                showMoonInfo(meta);
                window.dispatchEvent(new CustomEvent('ssg-focus-state', {detail: {name: moonEnName}}));
                return;
            }
        }
    }
}

function cycleBodyFromPanel(step) {
    if (window.SSG && window.SSG.camera && typeof window.SSG.camera.cyclePlanet === 'function') {
        window.SSG.camera.cyclePlanet(step);
        return;
    }
    if (!window.SSG || !window.SSG.camera || typeof window.SSG.camera.focusByName !== 'function') return;
    var names = ['Sun'];
    if (Array.isArray(state.planets)) {
        for (var i = 0; i < state.planets.length; i++) names.push(state.planets[i].data.name);
    }
    if (Array.isArray(state.extraBodies)) {
        for (var j = 0; j < state.extraBodies.length; j++) names.push(state.extraBodies[j].data.name);
    }
    var cur = window.SSG.camera.getFocusedName ? window.SSG.camera.getFocusedName() : null;
    var idx = cur ? names.indexOf(cur) : -1;
    var nextIdx = idx < 0 ? 0 : (idx + (step > 0 ? 1 : -1) + names.length) % names.length;
    window.SSG.camera.focusByName(names[nextIdx]);
}

if (planetInfoPrevEl) {
    planetInfoPrevEl.addEventListener('click', function () {
        cycleBodyFromPanel(-1);
    });
}
if (planetInfoNextEl) {
    planetInfoNextEl.addEventListener('click', function () {
        cycleBodyFromPanel(1);
    });
}

if (planetInfoDetailsEl) {
    planetInfoDetailsEl.addEventListener('click', function (e) {
        var target = e.target && e.target.closest ? e.target.closest('button') : null;
        if (!target) return;
        var moonTarget = target.getAttribute('data-moon-focus');
        if (moonTarget) {
            focusMoonFallback(moonTarget);
            return;
        }
        var parentTarget = target.getAttribute('data-parent-focus');
        if (parentTarget && window.SSG && window.SSG.camera && typeof window.SSG.camera.focusByName === 'function') {
            window.SSG.camera.focusByName(parentTarget);
            return;
        }
        var action = target.getAttribute('data-action');
        if (action === 'gravity-drop') {
            triggerGravityDropAnimation();
        } else if (action === 'surface-view') {
            if (
                window.SSG &&
                window.SSG.camera &&
                typeof window.SSG.camera.toggleSurfaceView === 'function'
            ) {
                surfaceViewActive = Boolean(window.SSG.camera.toggleSurfaceView());
            } else {
                surfaceViewActive = !surfaceViewActive;
            }
            refreshOpenPanel();
        }
    });
}

window.addEventListener('ssg-surface-state', function (event) {
    surfaceViewActive = Boolean(event && event.detail && event.detail.enabled);
    refreshOpenPanel();
});

window.addEventListener('ssg-lang-state', function () {
    refreshPlanetLabels();
    refreshOpenPanel();
});

export {formatEarthTimes, showPlanetInfo, showMoonInfo, hidePlanetInfo, refreshOpenPanel};

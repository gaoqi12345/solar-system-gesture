import {state} from './state.js';
import {SUN_DATA, DEMO_MOONS} from './data.js';
import {planetDisplayName, refreshPlanetLabels} from './labels.js';
import {formatEarthTimes, formatMoonPeriod} from './utils.js';
// ========== 行星信息面板 ==========
var planetInfoEl = document.getElementById('planet-info');
var planetInfoNameEl = document.getElementById('planet-info-name');
var planetInfoDetailsEl = document.getElementById('planet-info-details');

function syncPlanetInfoBodyClass(visible) {
    if (document.body && document.body.classList) {
        document.body.classList.toggle('has-planet-info', !!visible);
    }
}

function t(key, vars) {
    return window.SSG_I18N.t(key, vars);
}

function renderSunInfo() {
    var diameter = (SUN_DATA.radiusKm * 2).toLocaleString();
    planetInfoDetailsEl.innerHTML =
        t('sun.intro') +
        '<br><br>' +
        t('info.type') +
        ': ' +
        t('sun.type') +
        '<br>' +
        t('sun.diameter') +
        ': ' +
        t('sun.diameterValue', {n: diameter}) +
        '<br>' +
        t('sun.mass') +
        ': ' +
        SUN_DATA.massKg +
        ' ' +
        t('unit.kg') +
        '<br>' +
        t('sun.temp') +
        ': ' +
        t('sun.tempValue') +
        '<br>' +
        t('sun.age') +
        ': ' +
        t('sun.ageValue') +
        '<br>' +
        t('sun.compare', {n: Math.round((SUN_DATA.radiusKm * 2) / 12742)});
}

function showPlanetInfo(data) {
    state.infoState = data.name === 'Sun' ? {kind: 'sun'} : {kind: 'planet', data: data};
    if (!planetInfoEl) return;
    planetInfoNameEl.textContent = planetDisplayName(data.name);
    if (data.name === 'Sun') {
        renderSunInfo();
    } else {
        var info = data.real;
        if (info) {
            var typeKey = info.typeKey;
            var periodText =
                info.periodY < 1
                    ? Math.round(info.periodY * 365.25) + ' ' + t('unit.days')
                    : info.periodY + ' ' + t('unit.years');
            var lang = window.SSG_I18N.getLang();
            var isZh = lang === 'zh';
            var demoMoons = DEMO_MOONS.filter(function (moon) {
                return moon.parent === data.name;
            });
            var demoMoonText = demoMoons
                .map(function (moon) {
                    return isZh ? moon.nameCN : moon.name;
                })
                .join(isZh ? '、' : ', ');
            var demoMoonNote = isZh
                ? '（' + t('info.exaggerated') + '）'
                : ' (' + t('info.exaggerated') + ')';
            var openParen = isZh ? '（' : ' (';
            var closeParen = isZh ? '）' : ')';
            planetInfoDetailsEl.innerHTML =
                t('info.type') +
                ': ' +
                t(typeKey) +
                '<br>' +
                t('info.distance') +
                ': ' +
                info.distAU +
                ' AU' +
                openParen +
                (info.distAU * 149597870.7).toFixed(0).replace(/\B(?=(\d{3})+(?!\d))/g, ',') +
                ' ' +
                t('unit.km') +
                closeParen +
                '<br>' +
                t('info.period') +
                ': ' +
                periodText +
                '<br>' +
                t('info.radius') +
                ': ' +
                info.radiusKm.toLocaleString() +
                ' ' +
                t('unit.km') +
                '<br>' +
                t('info.mass') +
                ': ' +
                info.massKg +
                ' ' +
                t('unit.kg') +
                '<br>' +
                t('info.moons') +
                ': ' +
                info.moons +
                '<br>' +
                (demoMoons.length ? t('info.demoMoons') + ': ' + demoMoonText + demoMoonNote + '<br>' : '') +
                t('info.sizeEarths', {n: formatEarthTimes(info.radiusKm)});
        } else {
            planetInfoDetailsEl.innerHTML =
                t('info.distance') +
                ': ' +
                data.distance +
                ' ' +
                t('unit.km') +
                '<br>' +
                t('info.period') +
                ': ' +
                data.period +
                ' ' +
                t('unit.years') +
                '<br>' +
                t('info.radius') +
                ': ' +
                data.size +
                ' ' +
                t('unit.km');
        }
    }
    planetInfoEl.style.display = 'block';
    syncPlanetInfoBodyClass(true);
}

function showMoonInfo(moonMeta) {
    state.infoState = {kind: 'moon', meta: moonMeta};
    if (!planetInfoEl) return;
    var lang = window.SSG_I18N.getLang();
    planetInfoNameEl.textContent = lang === 'zh' ? moonMeta.name : moonMeta.nameEN;
    var parentName = planetDisplayName(moonMeta.parent);
    var periodText = formatMoonPeriod(moonMeta.periodDays, t, lang);
    planetInfoDetailsEl.innerHTML =
        t('info.moonOf', {parent: parentName}) +
        '<br>' +
        t('info.radius') +
        ': ' +
        moonMeta.radiusKm.toLocaleString(lang === 'zh' ? 'zh-CN' : 'en-US') +
        ' ' +
        t('unit.km') +
        '<br>' +
        t('info.period') +
        ': ' +
        periodText +
        '<br>' +
        t('info.note') +
        ': ' +
        t('info.exaggerated');
    planetInfoEl.style.display = 'block';
    syncPlanetInfoBodyClass(true);
}

function hidePlanetInfo() {
    state.infoState = null;
    if (planetInfoEl) planetInfoEl.style.display = 'none';
    syncPlanetInfoBodyClass(false);
}

function refreshOpenPanel() {
    if (!state.infoState || !planetInfoEl || planetInfoEl.style.display === 'none') return;
    if (state.infoState.kind === 'sun') showPlanetInfo(SUN_DATA);
    else if (state.infoState.kind === 'planet') showPlanetInfo(state.infoState.data);
    else showMoonInfo(state.infoState.meta);
}
window.addEventListener('ssg-lang-state', function () {
    refreshPlanetLabels();
    refreshOpenPanel();
});
export {formatEarthTimes, showPlanetInfo, showMoonInfo, hidePlanetInfo, refreshOpenPanel};

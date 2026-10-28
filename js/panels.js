import {state} from './state.js';
import {SUN_DATA, PLANET_REAL_DATA, DEMO_MOONS} from './data.js';
import {planetDisplayName, refreshPlanetLabels} from './labels.js';
// ========== 行星信息面板 ==========
var planetInfoEl = document.getElementById('planet-info');
var planetInfoNameEl = document.getElementById('planet-info-name');
// 体积相当于多少个地球（按体积比 (半径/地球半径)³，地球半径 6371 km）
function formatEarthTimes(radiusKm) {
    var vol = Math.pow(radiusKm / 6371, 3);
    if (vol >= 100) return Math.round(vol).toLocaleString();
    if (vol >= 1) return vol.toFixed(1);
    return vol.toFixed(2);
}

var planetInfoDetailsEl = document.getElementById('planet-info-details');
var planetInfoCloseEl = document.getElementById('planet-info-close');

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
        var info = PLANET_REAL_DATA[data.name];
        if (info) {
            var typeKey =
                data.name === 'Jupiter' || data.name === 'Saturn'
                    ? 'type.gas'
                    : data.name === 'Uranus' || data.name === 'Neptune'
                      ? 'type.ice'
                      : 'type.rocky';
            var periodText =
                info.periodY < 1
                    ? Math.round(info.periodY * 365.25) + ' ' + t('unit.days')
                    : info.periodY + ' ' + t('unit.years');
            var demoMoons = DEMO_MOONS.filter(function (moon) {
                return moon.parent === data.name;
            });
            var demoMoonText = demoMoons
                .map(function (moon) {
                    return window.SSG_I18N.getLang() === 'zh' ? moon.nameCN : moon.name;
                })
                .join(window.SSG_I18N.getLang() === 'zh' ? '、' : ', ');
            var demoMoonNote =
                window.SSG_I18N.getLang() === 'zh'
                    ? '（' + t('info.exaggerated') + '）'
                    : ' (' + t('info.exaggerated') + ')';
            planetInfoDetailsEl.innerHTML =
                t('info.type') +
                ': ' +
                t(typeKey) +
                '<br>' +
                t('info.distance') +
                ': ' +
                info.distAU +
                ' AU（' +
                (info.distAU * 149597870.7).toFixed(0).replace(/\B(?=(\d{3})+(?!\d))/g, ',') +
                ' ' +
                t('unit.km') +
                '）<br>' +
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
}

function showMoonInfo(moonMeta) {
    state.infoState = {kind: 'moon', meta: moonMeta};
    if (!planetInfoEl) return;
    var lang = window.SSG_I18N.getLang();
    planetInfoNameEl.textContent = lang === 'zh' ? moonMeta.name : moonMeta.nameEN;
    var parentName = planetDisplayName(moonMeta.parent);
    var periodText =
        moonMeta.periodDays < 2
            ? (moonMeta.periodDays * 24).toFixed(1) + ' ' + t('unit.hours')
            : moonMeta.periodDays + ' ' + t('unit.days');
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
}

function hidePlanetInfo() {
    state.infoState = null;
    if (planetInfoEl) planetInfoEl.style.display = 'none';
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

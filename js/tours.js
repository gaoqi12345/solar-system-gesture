import * as THREE from 'three';
import {state} from './state.js';
import {PLANETS, SUN_RADIUS, RANDOM_SEED, clampNum} from './data.js';
import {dampFactor} from './utils.js';
import {getHeliocentricState, getAllHeliocentricStates} from './ephemeris.js';
import {
    setSimEpochMs,
    getSimEpochMs,
    setSpeed,
    setPaused,
    setScaleMode,
    registerFrameHook,
} from './time.js';
import {setSunVisualScale} from './sun.js';
import {REAL_SUN_SCALE} from './planets.js';

var _tmpBodyPos = new THREE.Vector3();
var _tmpSecondaryPos = new THREE.Vector3();
var _tmpDir = new THREE.Vector3();
var _tmpSide = new THREE.Vector3();
var _tmpDesiredCam = new THREE.Vector3();
var _tmpDesiredLook = new THREE.Vector3();
var _worldUp = new THREE.Vector3(0, 1, 0);

// ========== 5 大天文奇观剧场剧本配置（纯 JSON 关键帧驱动，零贴图流量开销） ==========
const TOURS = [
    {
        id: 'eclipse',
        titleKey: 'tour.eclipse.title',
        titleZh: '日全食与钻石环观测',
        titleEn: 'Total Solar Eclipse & Diamond Ring',
        steps: [
            {
                duration: 7.5,
                captionKey: 'tour.eclipse.step1',
                captionZh: '正在切入地球背阳本影锥，观察太阳光球逐渐被地球遮蔽…',
                captionEn: 'Entering Earth’s nightside shadow cone as the solar disk approaches occultation…',
                scaleMode: 'stylized',
                paused: true,
                speed: 0.5,
                mode: 'eclipseApproach',
            },
            {
                duration: 8.5,
                captionKey: 'tour.eclipse.step2',
                captionZh: '食既（全食阶段）：刺眼日冕眩光消隐，地球黑夜城市灯光与蓝色大气金环同时点亮！',
                captionEn: 'Totality: solar glare vanishes, revealing Earth’s night city lights framed by a glowing atmospheric ring!',
                paused: true,
                speed: 0.5,
                mode: 'eclipseTotality',
            },
            {
                duration: 8.0,
                captionKey: 'tour.eclipse.step3',
                captionZh: '生光（钻石环效应）：第一缕阳光穿透地球大气边缘，十字星芒重新绽放。',
                captionEn: 'Third Contact (Diamond Ring): sunlight pierces Earth’s atmospheric limb as the lens flare reignites.',
                paused: false,
                speed: 0.5,
                mode: 'eclipseDiamond',
            },
        ],
    },
    {
        id: 'voyager2',
        titleKey: 'tour.voyager2.title',
        titleZh: '1977 旅行者 2 号大巡游',
        titleEn: 'Voyager 2 Grand Tour (1977–1989)',
        steps: [
            {
                duration: 7.0,
                captionKey: 'tour.voyager2.step1',
                captionZh: '1977-08-20 地球启航：175 年一遇的外行星几何排列打开“四星连跳”引力弹弓窗口。',
                captionEn: '1977-08-20 Launch from Earth: a once-in-175-years outer-planet alignment opens the Grand Tour window.',
                epochMs: Date.UTC(1977, 7, 20),
                scaleMode: 'stylized',
                paused: false,
                speed: 0.5,
                target: 'Earth',
                relOffset: [18, 22, 34],
            },
            {
                duration: 7.5,
                captionKey: 'tour.voyager2.step2',
                captionZh: '1979-07-09 掠飞木星：借助太阳系最大行星的引力弹弓加速，近距观测伽利略四卫共振。',
                captionEn: '1979-07-09 Jupiter Flyby: gravity assist past the gas giant and its resonant Galilean moons.',
                epochMs: Date.UTC(1979, 6, 9),
                paused: false,
                speed: 0.5,
                target: 'Jupiter',
                relOffset: [26, 12, 36],
            },
            {
                duration: 7.5,
                captionKey: 'tour.voyager2.step3',
                captionZh: '1981-08-26 穿越土星环面：在巨行星投射于光环上的三维本影边缘掠过。',
                captionEn: '1981-08-26 Saturn Encounter: skimming the ring plane beside Saturn’s 3D umbral shadow.',
                epochMs: Date.UTC(1981, 7, 26),
                paused: false,
                speed: 0.5,
                target: 'Saturn',
                relOffset: [-28, 13, 34],
            },
            {
                duration: 7.5,
                captionKey: 'tour.voyager2.step4',
                captionZh: '1986-01-24 造访天王星：人类探测器唯一一次近距直视 98°“躺平自转”的靶心极区与垂直暗环。',
                captionEn: '1986-01-24 Uranus Flyby: humanity’s sole close look at Uranus’s 98° sideways pole and vertical rings.',
                epochMs: Date.UTC(1986, 0, 24),
                paused: false,
                speed: 0.5,
                target: 'Uranus',
                relOffset: [24, 14, 30],
            },
            {
                duration: 8.5,
                captionKey: 'tour.voyager2.step5',
                captionZh: '1989-08-25 抵达海王星：掠过深蓝冰巨星北极与逆行卫星海卫一，随后驶向星际空间。',
                captionEn: '1989-08-25 Neptune Arrival: skimming azure Neptune and retrograde Triton before entering interstellar space.',
                epochMs: Date.UTC(1989, 7, 25),
                paused: false,
                speed: 0.5,
                target: 'Neptune',
                relOffset: [-24, 12, 30],
            },
        ],
    },
    {
        id: 'cassini',
        titleKey: 'tour.cassini.title',
        titleZh: '穿越小行星带与卡西尼环缝',
        titleEn: 'Asteroid Belt & Cassini Division Flythrough',
        steps: [
            {
                duration: 8.5,
                captionKey: 'tour.cassini.step1',
                captionZh: '低空贴掠火星与木星之间的主小行星带（2.15–3.25 AU），560 颗碳质与硅质岩块在身旁差速漂移。',
                captionEn: 'Surfing through the Main Asteroid Belt (2.15–3.25 AU) amidst differentially orbiting rocky bodies.',
                scaleMode: 'stylized',
                paused: false,
                speed: 1,
                mode: 'beltSurf',
            },
            {
                duration: 8.0,
                captionKey: 'tour.cassini.step2',
                captionZh: '爬升至土星向阳面上方，俯瞰内外宽环之间的卡西尼环缝（1.22–1.28 R）。',
                captionEn: 'Ascending over sunlit Saturn to view the Cassini Division gap between inner and outer rings.',
                paused: false,
                speed: 0.5,
                mode: 'cassiniHigh',
            },
            {
                duration: 8.5,
                captionKey: 'tour.cassini.step3',
                captionZh: '以极低倾角贴着冰晶环面滑入土星本影区，感受巨行星遮天蔽日的明暗交界。',
                captionEn: 'Diving at a shallow grazing angle across the ring plane directly into Saturn’s deep ring shadow.',
                paused: false,
                speed: 0.5,
                mode: 'cassiniShadow',
            },
        ],
    },
    {
        id: 'alignment',
        titleKey: 'tour.alignment.title',
        titleZh: '八星连珠与开普勒拆散实验',
        titleEn: 'Planetary Alignment & Keplerian Dispersion',
        steps: [
            {
                duration: 6.0,
                captionKey: 'tour.alignment.step1',
                captionZh: '实验准备：将八大行星严格对齐于同一日心黄经走廊，定格罕见的“八星连珠”几何构型。',
                captionEn: 'Experiment setup: aligning all 8 planets along a single heliocentric ray in perfect syzygy.',
                scaleMode: 'stylized',
                paused: true,
                speed: 5,
                mode: 'alignmentHold',
            },
            {
                duration: 11.5,
                captionKey: 'tour.alignment.step2',
                captionZh: '释放时间（5× 加速）：内侧岩石行星飞速领跑，外侧巨行星缓慢滞后，直观演绎开普勒第三定律！',
                captionEn: 'Releasing time at 5×: inner rocky worlds sprint ahead into a spiral wave—Kepler’s 3rd Law in action!',
                paused: false,
                speed: 5,
                mode: 'alignmentRelease',
            },
        ],
    },
    {
        id: 'earthMoon',
        titleKey: 'tour.earthMoon.title',
        titleZh: '地月暗面同框回望',
        titleEn: 'Earthrise from Lunar Orbit',
        steps: [
            {
                duration: 9.0,
                captionKey: 'tour.earthMoon.step1',
                captionZh: '阿波罗 8 号经典机位：越过布满撞击坑的月球晨昏线，回望悬浮在深空中的蓝色地球与太阳。',
                captionEn: 'Apollo 8 vantage: looking across the Moon’s cratered limb toward blue Earth suspended in deep space.',
                scaleMode: 'stylized',
                paused: true,
                speed: 0.5,
                mode: 'lunarEarthrise',
            },
            {
                duration: 9.5,
                captionKey: 'tour.earthMoon.step2',
                captionZh: '地月伴飞巡弋：恢复轨道运行，近距观察月球公转与地球昼夜城市灯光晨昏线同步交织。',
                captionEn: 'Earth–Moon orbital escort: watching lunar motion and Earth’s glowing city-light terminator in tandem.',
                paused: false,
                speed: 0.5,
                mode: 'lunarOrbitEscort',
            },
        ],
    },
];

var _tourState = {
    active: false,
    tour: null,
    stepIndex: -1,
    stepElapsed: 0,
    voyagerLine: null,
    beltAngle: 0,
};

var _compare = {
    enabled: false,
    framingTimer: 0,
    savedPaused: false,
    savedCamPos: new THREE.Vector3(100, 50, 150),
    savedTarget: new THREE.Vector3(0, 0, 0),
    savedAngles: [],
    slots: [],
    sunCenterX: -599.2,
    sunScale: 21.86,
};

var _lastTourFrameAt = -1;
var _lastCompareFrameAt = -1;

function findBodyItem(name) {
    for (var i = 0; i < state.planets.length; i++) {
        if (state.planets[i].data.name === name) return state.planets[i];
    }
    if (Array.isArray(state.extraBodies)) {
        for (var j = 0; j < state.extraBodies.length; j++) {
            if (state.extraBodies[j].data.name === name) return state.extraBodies[j];
        }
    }
    return null;
}

function cleanupVoyagerTrajectory() {
    if (_tourState.voyagerLine) {
        if (state.scene) state.scene.remove(_tourState.voyagerLine);
        if (_tourState.voyagerLine.geometry) _tourState.voyagerLine.geometry.dispose();
        if (_tourState.voyagerLine.material) _tourState.voyagerLine.material.dispose();
        _tourState.voyagerLine = null;
    }
}

// 为旅行者 2 号剧本构建 1977-1989 四次引力弹弓飞掠的渐变航迹曲线
function createVoyagerTrajectoryLine() {
    cleanupVoyagerTrajectory();
    if (!state.scene) return;
    var waypoints = [
        {name: 'Earth', ms: Date.UTC(1977, 7, 20), dist: 130},
        {name: 'Jupiter', ms: Date.UTC(1979, 6, 9), dist: 200},
        {name: 'Saturn', ms: Date.UTC(1981, 7, 26), dist: 240},
        {name: 'Uranus', ms: Date.UTC(1986, 0, 24), dist: 280},
        {name: 'Neptune', ms: Date.UTC(1989, 7, 25), dist: 320},
    ];
    var ctrlPts = [new THREE.Vector3(90, -2, -90)];
    for (var i = 0; i < waypoints.length; i++) {
        var wp = waypoints[i];
        var st = getHeliocentricState(wp.name, wp.ms);
        var lon = st ? st.lonRad : i * 0.7;
        var item = findBodyItem(wp.name);
        var r = item ? item.stylizedDistance : wp.dist;
        ctrlPts.push(new THREE.Vector3(Math.cos(lon) * r, (i % 2 === 0 ? 1 : -1) * 1.5, -Math.sin(lon) * r));
    }
    ctrlPts[0].copy(ctrlPts[1]);
    var last = ctrlPts[ctrlPts.length - 1];
    ctrlPts.push(last.clone().multiplyScalar(1.18).add(new THREE.Vector3(0, -14, 0)));

    var curve = new THREE.CatmullRomCurve3(ctrlPts.slice(1));
    var pts = curve.getPoints(140);
    var geo = new THREE.BufferGeometry().setFromPoints(pts);
    var cols = new Float32Array(pts.length * 3);
    var cStart = new THREE.Color(0x48e5ff);
    var cEnd = new THREE.Color(0xffc45c);
    var cTmp = new THREE.Color();
    for (var k = 0; k < pts.length; k++) {
        cTmp.lerpColors(cStart, cEnd, k / Math.max(1, pts.length - 1));
        cols[k * 3] = cTmp.r;
        cols[k * 3 + 1] = cTmp.g;
        cols[k * 3 + 2] = cTmp.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    var mat = new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
    });
    _tourState.voyagerLine = new THREE.Line(geo, mat);
    _tourState.voyagerLine.frustumCulled = false;
    state.scene.add(_tourState.voyagerLine);
}

function dispatchTourState() {
    var active = _tourState.active && !!_tourState.tour;
    var tour = _tourState.tour;
    var step = active && tour.steps[_tourState.stepIndex] ? tour.steps[_tourState.stepIndex] : null;
    var isEn =
        typeof window !== 'undefined' &&
        window.SSG_I18N &&
        typeof window.SSG_I18N.getLang === 'function' &&
        window.SSG_I18N.getLang() === 'en';
    window.dispatchEvent(
        new CustomEvent('ssg-tour-state', {
            detail: {
                active: active,
                id: active ? tour.id : null,
                stepIndex: active ? _tourState.stepIndex : -1,
                totalSteps: active ? tour.steps.length : 0,
                titleKey: active ? tour.titleKey : null,
                captionKey: step ? step.captionKey : null,
                title: active ? (isEn ? tour.titleEn : tour.titleZh) : '',
                caption: step ? (isEn ? step.captionEn : step.captionZh) : '',
                titleZh: active ? tour.titleZh : '',
                titleEn: active ? tour.titleEn : '',
                captionZh: step ? step.captionZh : '',
                captionEn: step ? step.captionEn : '',
            },
        }),
    );
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('ssg-lang-state', function () {
        if (_tourState.active) dispatchTourState();
    });
}

function enterTourStep(index) {
    var tour = _tourState.tour;
    if (!tour || index < 0 || index >= tour.steps.length) {
        stopTour();
        return;
    }
    _tourState.stepIndex = index;
    _tourState.stepElapsed = 0;
    var step = tour.steps[index];

    if (step.scaleMode === 'stylized' || step.scaleMode === 'real') {
        setScaleMode(step.scaleMode);
    }
    if (typeof step.epochMs === 'number') {
        setSimEpochMs(step.epochMs);
    }
    if (typeof step.speed === 'number') {
        setSpeed(step.speed);
    }
    if (typeof step.paused === 'boolean') {
        setPaused(step.paused);
    }

    if (step.mode === 'alignmentHold') {
        // 将八大行星对齐到同一日心黄经射线 (lon = 0.42 rad)，直观构建连珠初始态
        var alignAngle = 0.42;
        for (var i = 0; i < state.planets.length; i++) {
            var pItem = state.planets[i];
            pItem.pivot.rotation.y = alignAngle;
            if (pItem.inertialGroup) pItem.inertialGroup.rotation.y = -alignAngle;
        }
    } else if (step.mode === 'lunarEarthrise') {
        var earthItem = findBodyItem('Earth');
        if (earthItem && earthItem.moons && earthItem.moons[0]) {
            // 将月球置于地球侧后方象限，使越肩回望时地球与远方太阳同时落入构图
            earthItem.moons[0].pivot.rotation.y = earthItem.pivot.rotation.y + 2.35;
        }
    } else if (step.mode === 'beltSurf') {
        var jup = findBodyItem('Jupiter');
        _tourState.beltAngle = jup ? jup.pivot.rotation.y - 0.36 : 0.4;
    }

    if (tour.id === 'voyager2' && index === 0) {
        createVoyagerTrajectoryLine();
    }

    dispatchTourState();
}

function startTour(id) {
    var targetTour = null;
    for (var i = 0; i < TOURS.length; i++) {
        if (TOURS[i].id === id) {
            targetTour = TOURS[i];
            break;
        }
    }
    if (!targetTour) return false;

    if (_compare.enabled) {
        setCompareMode(false);
    }
    if (window.SSG && window.SSG.cruise && typeof window.SSG.cruise.disable === 'function') {
        window.SSG.cruise.disable();
    } else if (state.cruise) {
        state.cruise.enabled = false;
    }
    try {
        if (window.ssgGesture && typeof window.ssgGesture.isEnabled === 'function' && window.ssgGesture.isEnabled()) {
            window.ssgGesture.disable({remember: false});
        }
    } catch (e) {
        /* 忽略手势未加载状态 */
    }

    state.focusRef = null;
    state.focusTarget = null;
    if (state.focusRing) state.focusRing.visible = false;
    if (state.controls) state.controls.autoRotate = false;

    cleanupVoyagerTrajectory();
    _tourState.active = true;
    _tourState.tour = targetTour;
    enterTourStep(0);
    return true;
}

function stopTour() {
    var wasActive = _tourState.active;
    cleanupVoyagerTrajectory();
    _tourState.active = false;
    _tourState.tour = null;
    _tourState.stepIndex = -1;
    _tourState.stepElapsed = 0;
    if (wasActive) {
        dispatchTourState();
    }
    return false;
}

function getActiveTour() {
    if (!_tourState.active || !_tourState.tour) return null;
    var tour = _tourState.tour;
    var step = tour.steps[_tourState.stepIndex] || null;
    return {
        id: tour.id,
        stepIndex: _tourState.stepIndex,
        totalSteps: tour.steps.length,
        titleKey: tour.titleKey,
        captionKey: step ? step.captionKey : null,
    };
}

function computeTourCameraTargets(step, dt) {
    if (!state.camera || !state.controls) return false;
    var progress = clampNum(_tourState.stepElapsed / Math.max(1, step.duration), 0, 1);

    if (step.target) {
        var body = findBodyItem(step.target);
        if (!body) return false;
        body.planet.getWorldPosition(_tmpBodyPos);
        var ofs = step.relOffset || [20, 12, 28];
        var swirl = progress * 0.45;
        var cosS = Math.cos(swirl);
        var sinS = Math.sin(swirl);
        var rx = ofs[0] * cosS - ofs[2] * sinS;
        var rz = ofs[0] * sinS + ofs[2] * cosS;
        _tmpDesiredLook.copy(_tmpBodyPos);
        _tmpDesiredCam.set(_tmpBodyPos.x + rx, _tmpBodyPos.y + ofs[1], _tmpBodyPos.z + rz);
        return true;
    }

    var earth = findBodyItem('Earth');
    var saturn = findBodyItem('Saturn');

    if (step.mode === 'eclipseApproach' || step.mode === 'eclipseTotality' || step.mode === 'eclipseDiamond') {
        if (!earth) return false;
        earth.planet.getWorldPosition(_tmpBodyPos);
        var eR = earth.displaySize || 10;
        _tmpDir.copy(_tmpBodyPos).normalize(); // 日 -> 地 本影轴向
        _tmpSide.crossVectors(_worldUp, _tmpDir).normalize();

        _tmpDesiredLook.set(0, 0, 0);
        if (step.mode === 'eclipseApproach') {
            var lateral = (1 - progress) * eR * 1.15;
            _tmpDesiredCam
                .copy(_tmpBodyPos)
                .addScaledVector(_tmpDir, eR * 3.55)
                .addScaledVector(_tmpSide, lateral)
                .addScaledVector(_worldUp, (1 - progress) * eR * 0.25);
        } else if (step.mode === 'eclipseTotality') {
            // 深入本影中心，使 computeSunOcclusion < 0.02 完整遮蔽日盘并凸显夜光城市与大气环
            _tmpDesiredCam
                .copy(_tmpBodyPos)
                .addScaledVector(_tmpDir, eR * 3.05)
                .addScaledVector(_tmpSide, Math.sin(progress * Math.PI) * eR * 0.04);
        } else {
            // 缓慢横向滑出本影边缘展现生光钻石环
            _tmpDesiredCam
                .copy(_tmpBodyPos)
                .addScaledVector(_tmpDir, eR * 3.2)
                .addScaledVector(_tmpSide, (0.26 + progress * 0.52) * eR);
        }
        return true;
    }

    if (step.mode === 'beltSurf') {
        _tourState.beltAngle += dt * 0.11;
        var beltR = 182.8;
        var bx = Math.cos(_tourState.beltAngle) * beltR;
        var bz = -Math.sin(_tourState.beltAngle) * beltR;
        var lookAng = _tourState.beltAngle + 0.34;
        _tmpDesiredCam.set(bx, 2.4 + Math.sin(progress * Math.PI * 2) * 1.6, bz);
        _tmpDesiredLook.set(Math.cos(lookAng) * (beltR + 6), 0, -Math.sin(lookAng) * (beltR + 6));
        return true;
    }

    if (step.mode === 'cassiniHigh' || step.mode === 'cassiniShadow') {
        if (!saturn) return false;
        saturn.planet.getWorldPosition(_tmpBodyPos);
        var sR = saturn.displaySize || 10;
        _tmpDir.copy(_tmpBodyPos).normalize();
        _tmpSide.crossVectors(_worldUp, _tmpDir).normalize();
        _tmpDesiredLook.copy(_tmpBodyPos);
        if (step.mode === 'cassiniHigh') {
            _tmpDesiredCam
                .copy(_tmpBodyPos)
                .addScaledVector(_tmpDir, -sR * 2.5)
                .addScaledVector(_tmpSide, sR * 2.1)
                .addScaledVector(_worldUp, sR * (1.35 - 0.35 * progress));
        } else {
            // 贴近环面切入土星背阳本影侧
            _tmpDesiredCam
                .copy(_tmpBodyPos)
                .addScaledVector(_tmpDir, sR * (1.85 + 0.85 * progress))
                .addScaledVector(_tmpSide, sR * (1.4 - 0.9 * progress))
                .addScaledVector(_worldUp, sR * 0.22);
        }
        return true;
    }

    if (step.mode === 'alignmentHold' || step.mode === 'alignmentRelease') {
        var alignLon = 0.42;
        var midR = 180;
        _tmpDesiredLook.set(Math.cos(alignLon) * midR, 0, -Math.sin(alignLon) * midR);
        if (step.mode === 'alignmentHold') {
            _tmpDesiredCam.set(-65, 138, 295);
        } else {
            _tmpDesiredCam.set(-40 + progress * 35, 185 + progress * 35, 310);
        }
        return true;
    }

    if (step.mode === 'lunarEarthrise' || step.mode === 'lunarOrbitEscort') {
        if (!earth || !earth.moons || !earth.moons[0]) return false;
        earth.planet.getWorldPosition(_tmpBodyPos);
        var moonObj = earth.moons[0];
        moonObj.mesh.getWorldPosition(_tmpSecondaryPos);
        var moonWorldR = moonObj.mesh.getWorldScale(_tmpSide).x || 2.2;
        _tmpDir.copy(_tmpSecondaryPos).sub(_tmpBodyPos).normalize();
        _tmpDesiredLook.copy(_tmpBodyPos).lerp(_tmpSecondaryPos, 0.32);
        _tmpDesiredCam
            .copy(_tmpSecondaryPos)
            .addScaledVector(_tmpDir, moonWorldR * 4.4)
            .addScaledVector(_worldUp, moonWorldR * 1.05);
        return true;
    }

    return false;
}

function updateTour(dt) {
    if (!_tourState.active || !_tourState.tour) return;
    var now = typeof performance !== 'undefined' ? performance.now() : 0;
    if (now > 0 && Math.abs(now - _lastTourFrameAt) < 0.05) return;
    if (now > 0) _lastTourFrameAt = now;

    var delta = Math.max(0, Math.min(0.1, Number(dt) || 0));
    var tour = _tourState.tour;
    var step = tour.steps[_tourState.stepIndex];
    if (!step) {
        stopTour();
        return;
    }

    _tourState.stepElapsed += delta;
    if (computeTourCameraTargets(step, delta)) {
        var camLerp = state.reducedMotion ? 1 : dampFactor(3.4, delta);
        var lookLerp = state.reducedMotion ? 1 : dampFactor(4.8, delta);
        state.camera.position.lerp(_tmpDesiredCam, camLerp);
        state.controls.target.lerp(_tmpDesiredLook, lookLerp);
        state.camera.lookAt(state.controls.target);
    }

    if (_tourState.stepElapsed >= step.duration) {
        var nextIdx = _tourState.stepIndex + 1;
        if (nextIdx < tour.steps.length) {
            enterTourStep(nextIdx);
        } else {
            // 循环回第 0 幕持续展播，直到用户主动退出或切换其他交互
            enterTourStep(0);
        }
    }
}

// ========== 同屏真实半径比大小陈列馆（1:1 真实物理赤道半径比，含太阳局部巨型弧墙） ==========
function computeCompareLayout() {
    var earthUnit = 4.0; // 地球基准半径 = 4.0 世界单位（木星 ≈ 43.9，太阳 ≈ 437.2）
    var sunCompareRadius = (696340 / 6371) * earthUnit;
    var sunLimbRightX = -162;
    _compare.sunScale = sunCompareRadius / SUN_RADIUS;
    _compare.sunCenterX = sunLimbRightX - sunCompareRadius;

    var cursorX = sunLimbRightX + 14;
    _compare.slots = [];
    for (var i = 0; i < PLANETS.length; i++) {
        var data = PLANETS[i];
        var realR = data.real ? (data.real.radiusKm / 6371) * earthUnit : earthUnit;
        var visualSpan = data.ring === true ? realR * 1.52 : data.ring === 'uranus' ? realR * 1.25 : realR;
        var pad = Math.max(5.5, visualSpan * 0.24);
        var centerX = cursorX + visualSpan;
        _compare.slots.push({
            x: centerX,
            radius: realR,
        });
        cursorX = centerX + visualSpan + pad;
    }
}

function setSceneOrbitsVisible(visible) {
    if (state.orbitsLineSegments) state.orbitsLineSegments.visible = visible;
    if (Array.isArray(state.extraOrbitLines)) {
        for (var i = 0; i < state.extraOrbitLines.length; i++) {
            state.extraOrbitLines[i].visible = visible;
        }
    }
    if (state.orbitDotsMesh) state.orbitDotsMesh.visible = visible;
    if (Array.isArray(state.asteroidBelt)) {
        for (var b = 0; b < state.asteroidBelt.length; b++) {
            if (state.asteroidBelt[b].mesh) state.asteroidBelt[b].mesh.visible = visible;
        }
    }
    if (Array.isArray(state.extraBodies)) {
        for (var e = 0; e < state.extraBodies.length; e++) {
            if (state.extraBodies[e].pivot) state.extraBodies[e].pivot.visible = visible;
        }
    }
    for (var p = 0; p < state.planets.length; p++) {
        if (state.planets[p].moonSystem) {
            state.planets[p].moonSystem.visible = visible;
        }
    }
}

function setSunPositionX(x) {
    if (state.sun) state.sun.position.set(x, 0, 0);
    if (Array.isArray(state.sunGlows)) {
        for (var i = 0; i < state.sunGlows.length; i++) {
            state.sunGlows[i].position.set(x, 0, 0);
        }
    }
    if (Array.isArray(state.flareSprites)) {
        for (var f = 0; f < state.flareSprites.length; f++) {
            var sp = state.flareSprites[f].sprite;
            if (sp && state.lensFlareSprites.indexOf(sp) < 0) {
                sp.position.set(x, 0, 0);
            }
        }
    }
}

function setCompareMode(on) {
    var next = !!on;
    if (_compare.enabled === next) return _compare.enabled;

    if (next) {
        stopTour();
        if (window.SSG && window.SSG.cruise && typeof window.SSG.cruise.disable === 'function') {
            window.SSG.cruise.disable();
        } else if (state.cruise) {
            state.cruise.enabled = false;
        }
        computeCompareLayout();
        _compare.enabled = true;
        _compare.framingTimer = 0;
        _compare.savedPaused = state.time ? state.time.paused : false;
        if (state.camera) _compare.savedCamPos.copy(state.camera.position);
        if (state.controls) {
            _compare.savedTarget.copy(state.controls.target);
            state.controls.autoRotate = false;
        }
        _compare.savedAngles = state.planets.map(function (item) {
            return item.pivot.rotation.y;
        });

        state.compareActive = true;
        state.focusRef = null;
        state.focusTarget = null;
        if (state.focusRing) state.focusRing.visible = false;
        setSceneOrbitsVisible(false);
    } else {
        _compare.enabled = false;
        state.compareActive = false;
        setSunPositionX(0);
        var mix = state.scale ? state.scale.mix : 0;
        if (typeof setSunVisualScale === 'function') {
            setSunVisualScale(1 + (REAL_SUN_SCALE - 1) * mix);
        }
        setSceneOrbitsVisible(true);

        var ephem = RANDOM_SEED === null ? getAllHeliocentricStates(getSimEpochMs()) : null;
        for (var i = 0; i < state.planets.length; i++) {
            var item = state.planets[i];
            var restoredLon =
                ephem && ephem[item.data.name]
                    ? ephem[item.data.name].lonRad
                    : typeof _compare.savedAngles[i] === 'number'
                      ? _compare.savedAngles[i]
                      : 0;
            item.pivot.rotation.y = restoredLon;
            if (item.inertialGroup) item.inertialGroup.rotation.y = -restoredLon;
        }
        if (state.scale) state.scale.applied = -1;
        if (state.camera && state.controls) {
            state.camera.position.copy(_compare.savedCamPos);
            state.controls.target.copy(_compare.savedTarget);
            state.camera.lookAt(state.controls.target);
        }
    }

    window.dispatchEvent(new CustomEvent('ssg-compare-state', {detail: {enabled: next}}));
    return next;
}

function toggleCompareMode() {
    return setCompareMode(!_compare.enabled);
}

function isCompareMode() {
    return _compare.enabled;
}

function updateCompareMode(dt) {
    if (!_compare.enabled) return;
    var now = typeof performance !== 'undefined' ? performance.now() : 0;
    if (now > 0 && Math.abs(now - _lastCompareFrameAt) < 0.05) return;
    if (now > 0) _lastCompareFrameAt = now;

    var delta = Math.max(0, Math.min(0.1, Number(dt) || 0));
    var f = state.reducedMotion ? 1 : dampFactor(5.5, delta);

    // 太阳平滑放大并移至左侧画幅边缘，呈现 109 倍地球半径的巨型日面弧墙
    var curSunX = state.sun ? state.sun.position.x : 0;
    var nextSunX = curSunX + (_compare.sunCenterX - curSunX) * f;
    setSunPositionX(nextSunX);
    if (typeof setSunVisualScale === 'function' && state.sun) {
        var curScale = state.sun.scale.x || 1;
        setSunVisualScale(curScale + (_compare.sunScale - curScale) * f);
    }

    // 八大行星冻结公转角并平滑对齐到水平基线，严格按真实赤道半径比缩放（保留自转以观察地貌）
    for (var i = 0; i < state.planets.length; i++) {
        var item = state.planets[i];
        var slot = _compare.slots[i];
        if (!slot) continue;

        item.pivot.rotation.y = 0;
        if (item.inertialGroup) {
            item.inertialGroup.rotation.y = 0;
            var curX = item.inertialGroup.position.x;
            var curY = item.inertialGroup.position.y;
            item.inertialGroup.position.set(curX + (slot.x - curX) * f, curY + (0 - curY) * f, 0);
        }

        var nextSize = item.displaySize + (slot.radius - item.displaySize) * f;
        item.displaySize = nextSize;
        item.planet.scale.setScalar(nextSize);
        if (item.clouds) item.clouds.scale.setScalar(nextSize);
        if (item.atmosphere) item.atmosphere.scale.setScalar(nextSize);
        if (item.ringMaterial && item.ringMaterial.uniforms && item.ringMaterial.uniforms.uPlanetRadius) {
            item.ringMaterial.uniforms.uPlanetRadius.value = nextSize;
        }
        if (item.label) {
            item.label.position.set(0, nextSize + 4.5, 0);
        }
    }

    // 首段 1.4 秒自动平滑取景至正面全景画廊机位，之后完全交还用户自由旋转与缩放微距检阅
    if (_compare.framingTimer < 1.4 && state.camera && state.controls) {
        _compare.framingTimer += delta;
        _tmpDesiredLook.set(22, 0, 0);
        _tmpDesiredCam.set(22, 16, 292);
        state.camera.position.lerp(_tmpDesiredCam, f);
        state.controls.target.lerp(_tmpDesiredLook, f);
        state.camera.lookAt(state.controls.target);
    }
}

// 注册至 time.js 每帧钩子（自带帧时间戳防重入，Wave 2 animate.js 显式调用时亦不会双倍步进）
registerFrameHook(function (dt) {
    updateTour(dt);
    updateCompareMode(dt);
});

export {
    TOURS,
    startTour,
    stopTour,
    getActiveTour,
    updateTour,
    setCompareMode,
    toggleCompareMode,
    isCompareMode,
    updateCompareMode,
};

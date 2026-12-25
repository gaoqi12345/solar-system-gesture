// 国际化基础模块（经典脚本，暴露 window.SSG_I18N）
// 用法：
//   SSG_I18N.t('controls.pause')                 // 取当前语言文案（支持 {name} 插值）
//   SSG_I18N.setLang('en')                       // 切换语言（写入 localStorage 并派发事件）
//   <span data-i18n="key"></span>                // 自动填充 textContent
//   <p data-i18n-html="key"></p>                 // 自动填充 innerHTML（仅限内置静态文案）
//   <span data-i18n-title="key"></span>          // 自动填充 title 属性
// 语言解析优先级：?lang=zh|en > localStorage['ssg-lang'] > navigator.language（zh* → zh，其余 en）
(function () {
    'use strict';

    var DICT = {
        zh: {
            'app.title': '太阳系手势控制',
            'app.description': '基于 Three.js 与 MediaPipe 手部识别的交互式太阳系体验，支持手势与键鼠双重控制，在浏览器中探索行星、旋转视角与聚焦信息，无需构建即可直接部署。',

            'loading.preparing': '太阳系 · 正在准备',
            'loading.text': '加载资源…',
            'loading.progress': '加载资源 {loaded}/{total}…',
            'loading.done': '完成',

            'info.title': '太阳系',
            'info.orbit': '浏览模式：左键旋转 | 滚轮前进/后退 | 右键平移 | 点击行星聚焦 | 双击回到太阳',
            'info.fly': '按 F 切换自由飞行模式：W/S 前进后退 | A/D 平移 | 拖拽旋转',
            'info.touch': '触屏：单指旋转 | 双指缩放·平移 | 点击天体聚焦 | 双击回到太阳',
            'info.gestures': '手势：✊握拳抓转 | 🖐️张掌松手 | ☝️食指前进 | 🤟单手后退 | ✌️左右切星 | 🖐️🖐️双手缩放·调速 | 👍重置',
            'info.shortcuts': '空格 暂停/继续 | ←/→ 切星 | [ ] 调速 | X 倒放 | C 巡航 | R 回太阳 | G 手势',
            'info.scale': '比例：<b>示意</b> / <b>真实</b>（控制条切换）',

            'controls.pause': '⏸ 暂停',
            'controls.resume': '▶ 继续',
            'controls.reverse': '⏪ 倒放',
            'controls.speed': '速度',
            'controls.speedStepTitle': '点击步进时间倍速',
            'controls.scale': '比例',
            'controls.scaleSchematic': '示意',
            'controls.scaleReal': '真实',
            'controls.scaleRealNotice': '已切至幂律相对比例（太阳按观察比例温和放大）',
            'controls.gestureOn': '启用手势',
            'controls.gestureOff': '关闭手势',
            'controls.cruise': '巡航',
            'controls.cruiseTitle': '自动巡航：每 10 秒切换行星并缓慢环绕（C）',
            'controls.tours': '🎬 奇观导览',
            'controls.toursTitle': '体验 5 大天文奇观互动导览剧本',
            'controls.compare': '📏 比大小',
            'controls.compareTitle': '开启同屏真实半径比大小陈列馆',
            'controls.audioOff': '🔇 声景',
            'controls.audioOn': '🔊 声景',
            'controls.audioTitle': '切换程序化宇宙声景与手势交互音效',
            'controls.gyro': '🧭 体感',
            'controls.gyroTitle': '启用移动端陀螺仪星空舷窗视角',
            'controls.more': '更多 ⋯',
            'controls.moreTitle': '展开更多控制与工具',
            'controls.screenshot': '截图',
            'controls.screenshotTitle': '保存当前画面为 PNG',
            'controls.screenshotDone': '📸 已保存当前画面截图',
            'controls.screenshotFailed': '截图失败，请稍后重试',
            'controls.share': '分享',
            'controls.shareTitle': '复制当前视角与状态链接',
            'controls.shareCopied': '✓ 已复制',
            'controls.shareFailed': '复制链接失败，请手动复制地址栏',
            'controls.fullscreen': '全屏',
            'controls.fullscreenTitle': '切换全屏',
            'controls.barAria': '场景控制',
            'controls.speedAria': '时间速度',
            'controls.scaleAria': '行星比例',
            'controls.lang': 'EN',
            'controls.langTitle': '切换语言 / Switch language',

            'date.title': '点击跳转到任意星历日期（1× 时 60 秒 = 1 地球年）',
            'date.pickerAria': '星历日期跳转面板',
            'date.pickerTitle': '📅 星历日期跳转',
            'date.inputLabel': '选择星历日期',
            'date.go': '跳转',
            'date.today': '回到今天',
            'date.birthday': '🎂 生日/纪念日',
            'date.presetVoyager': '1977 旅行者2号启程',
            'date.presetHalley': '1986 哈雷彗星近日点',
            'date.presetEclipse': '2024 北美日全食',
            'date.presetAlign': '2026 多星汇聚观测',
            'date.jumpedToast': '📅 已跳转至星历 {date}',

            'nav.toggle': '🪐 星体导航',
            'nav.aria': '快速跳转到太阳或行星',
            'planet.Sun': '太阳',
            'planet.Mercury': '水星',
            'planet.Venus': '金星',
            'planet.Earth': '地球',
            'planet.Mars': '火星',
            'planet.Jupiter': '木星',
            'planet.Saturn': '土星',
            'planet.Uranus': '天王星',
            'planet.Neptune': '海王星',
            'planet.Pluto': '冥王星',
            'planet.Halley': '哈雷彗星',

            'help.toggle': '手势速查',
            'help.panelAria': '查看手势操控速查表',
            'help.rotate': '握拳抓转',
            'help.release': '张掌松手',
            'help.forward': '食指前进',
            'help.retreat': '单手后退',
            'help.nextPlanet': '左右比V双向切星',
            'help.reset': '重置视图',
            'help.twoHands': '双手缩放 / 旋转调速',

            'planetinfo.close': '关闭',
            'planetinfo.prev': '上一颗天体',
            'planetinfo.next': '下一颗天体',
            'planetinfo.backToParent': '↩ 返回{parent}',
            'planetinfo.surfaceView': '🔭 地表仰望 / 伴飞',
            'planetinfo.surfaceViewActive': '🔭 退出地表视角',
            'planetinfo.earthCompareAria': '与地球半径比例对比图',
            'planetinfo.gravityLabTitle': '⚡ 表面重力微实验（10m 落体）',
            'planetinfo.gravityDropBtn': '▶ 释放测试球',
            'planetinfo.gravityResult': '10m 落体 {t}s · 地球跳 0.5m ≈ 此处 {h}m',

            'hud.notReady': '手势未就绪',
            'hud.off': '手势已关闭',
            'hud.noHands': '未检测到手',
            'hud.twoHands': '双手缩放 / 旋转调速',
            'hud.twoHandsShort': '双手缩放·调速',
            'hud.rotate': '抓转',
            'hud.release': '松手归位',
            'hud.forward': '前进',
            'hud.retreat': '后退',
            'hud.nextPlanet': '切换行星',
            'hud.reset': '重置视图',
            'hud.recognizing': '识别中',
            'hud.edgeWarn': '⚠️ 靠近边缘·请张掌移回中央',
            'hud.lowLight': '💡 光线偏暗·建议补光',
            'hud.confidence': '手势置信度',
            'hud.aria': '当前手势与置信度',
            'hud.coachTitle': '手势快速上手',
            'hud.coachStep1': '① 伸手入框识别骨架',
            'hud.coachStep2': '② ✊ 握拳拖动旋转',
            'hud.coachStep3': '③ 🖐️ 张掌松手 / 🤟 后退',
            'hud.coachSkip': '跳过',
            'hud.coachDone': '✓ 已掌握手势操控！',

            'gesture.loading': '手势：加载中...',
            'gesture.noHands': '未检测到手',
            'gesture.fist': '✊ 握拳拖拽 → 旋转视角',
            'gesture.open': '🖐️ 张开手掌 → 松手归位',
            'gesture.point': '☝️ 竖食指 → 沿视线前进',
            'gesture.retreat': '🤟 伸拇指小指 → 沿视线后退',
            'gesture.two': '✌️ V 手势 → 双向切换行星',
            'gesture.thumbsUp': '👍 重置视图',
            'gesture.unknown': '手势未识别',
            'gesture.twoHands': '🖐️🖐️ 双手 → 缩放 / 调速',
            'gesture.disabled': '手势已禁用',
            'gesture.tapToStart': '点击「启用手势」开始',
            'gesture.off': '手势已关闭',
            'gesture.requesting': '请求摄像头权限...',
            'gesture.loadingModel': '加载手势模型...',
            'gesture.loadingModelProgress': '加载手势引擎 {percent}%…',
            'gesture.ready': '就绪',
            'gesture.errorHttps': '需要 HTTPS 或 localhost 才能使用摄像头',
            'gesture.errorPermission': '摄像头权限被拒绝（浏览器地址栏 → 站点设置中允许）',
            'gesture.errorNotFound': '未找到摄像头设备',
            'gesture.errorBusy': '摄像头被其他应用占用',
            'gesture.errorResolution': '摄像头不支持所需分辨率',
            'gesture.errorGeneric': '摄像头/模型加载失败',
            'gesture.detectionFailing': '手势检测连续失败',

            'error.webgl': '当前浏览器不支持 WebGL 2，无法显示 3D 场景（请升级浏览器或启用硬件加速）',
            'error.init': '初始化失败：{message}',
            'error.contextLost': '图形上下文丢失，正在恢复…（长时间无响应请刷新页面）',

            'info.type': '类型',
            'info.distance': '距太阳',
            'info.period': '公转周期',
            'info.rotation': '自转周期',
            'info.tilt': '自转轴倾角',
            'info.gravity': '表面重力',
            'info.radius': '赤道半径',
            'info.mass': '质量',
            'info.moons': '已知卫星',
            'info.sizeEarths': '半径 {r}× 地球（体积约 {n} 个地球）',
            'info.moonOf': '卫星（{parent}）',
            'info.note': '备注',
            'info.exaggerated': '尺寸与轨道已放大以便观察',
            'info.retrograde': '逆行',
            'info.tidalResonance': '3:2 潮汐共振',
            'info.demoMoons': '演示卫星（点击聚焦）',
            'unit.days': '天',
            'unit.years': '地球年',
            'unit.hours': '小时',
            'unit.km': 'km',
            'unit.kg': 'kg',
            'unit.mps2': 'm/s²',
            'unit.deg': '°',
            'type.rocky': '岩石行星',
            'type.gas': '气态巨行星',
            'type.ice': '冰巨行星',
            'type.dwarf': '矮行星（柯伊伯带）',
            'type.comet': '周期彗星',

            'sun.type': '恒星（黄矮星 / G 型主序星）',
            'sun.diameter': '直径',
            'sun.mass': '质量',
            'sun.temp': '表面温度',
            'sun.age': '年龄',
            'sun.intro': '太阳是太阳系的中心天体，质量占太阳系总质量的 99.86%，核心进行着氢聚变反应，不断向外辐射光和热，是地球生命赖以生存的能量来源。',
            'sun.compare': '直径约为地球的 {n} 倍，体积相当于约 130 万个地球',
            'sun.tempValue': '约 5500 °C',
            'sun.ageValue': '约 46 亿年',
            'sun.diameterValue': '{n} km',

            'misc.tourStop': '退出导览',
            'misc.tourEclipseTitle': '🌑 日全食与钻石环',
            'misc.tourEclipseDesc': '对准月球本影锥，观赏日冕与光晕遮挡消隐',
            'misc.tourVoyagerTitle': '🛰️ 1977 旅行者2号大巡游',
            'misc.tourVoyagerDesc': '重返 1977 罕见外行星几何排列，顺访木土天海',
            'misc.tourCassiniTitle': '🪐 穿越卡西尼缝与小行星带',
            'misc.tourCassiniDesc': '掠过主小行星带碎石群，贴近土星光环本影面',
            'misc.tourAlignmentTitle': '✨ 行星汇聚与开普勒拆散',
            'misc.tourAlignmentDesc': '见证多星汇聚并快进观察开普勒第三定律差速发散',
            'misc.tourEarthMoonTitle': '🌍 地月暗面回望',
            'misc.tourEarthMoonDesc': '从月球背阳侧回望地球晨昏线与夜晚万家灯火',
            'misc.flyActive': '✈️ 自由飞行中（WASD 移动 · 点击退出）',
            'misc.compareActive': '📏 同屏真实比大小陈列中 · 点击退出',
            'misc.focusedAnnounce': '已聚焦：{name}',
            'misc.speedToast': '⏱ 时间倍速 {speed}'
        },
        en: {
            'app.title': 'Solar System · Gesture Control',
            'app.description': 'An interactive solar system built with Three.js and MediaPipe hand tracking, with gesture and mouse/keyboard controls. Explore planets, orbit the camera and focus on details — no build step required.',

            'loading.preparing': 'Solar System · Preparing',
            'loading.text': 'Loading assets…',
            'loading.progress': 'Loading {loaded}/{total}…',
            'loading.done': 'Done',

            'info.title': 'Solar System',
            'info.orbit': 'Orbit mode: drag to rotate · scroll to zoom · right-drag to pan · click a planet to focus · double-click to return to the Sun',
            'info.fly': 'Press F for free flight: W/S forward/back · A/D strafe · drag to look',
            'info.touch': 'Touch: 1-finger orbit · 2-finger zoom/pan · tap body to focus · double-tap for Sun',
            'info.gestures': 'Gestures: ✊ fist = drag rotate · 🖐️ open = release · ☝️ index = forward · 🤟 = retreat · ✌️ V = prev/next planet · 🖐️🖐️ two hands = zoom & dial · 👍 = reset',
            'info.shortcuts': 'Space pause · ←/→ switch planet · [ ] speed · X reverse · C cruise · R reset · G gestures',
            'info.scale': 'Scale: <b>Schematic</b> / <b>Real</b> (switch in the control bar)',

            'controls.pause': '⏸ Pause',
            'controls.resume': '▶ Resume',
            'controls.reverse': '⏪ Reverse',
            'controls.speed': 'Speed',
            'controls.speedStepTitle': 'Tap to cycle time speed',
            'controls.scale': 'Scale',
            'controls.scaleSchematic': 'Schematic',
            'controls.scaleReal': 'Real',
            'controls.scaleRealNotice': 'Switched to power-law relative scale (Sun moderately scaled for viewing)',
            'controls.gestureOn': 'Enable gestures',
            'controls.gestureOff': 'Disable gestures',
            'controls.cruise': 'Cruise',
            'controls.cruiseTitle': 'Auto cruise: switch planets every 10 s with a slow orbit (C)',
            'controls.tours': '🎬 Tours',
            'controls.toursTitle': 'Experience 5 guided astronomical tours',
            'controls.compare': '📏 Compare',
            'controls.compareTitle': 'Open side-by-side true radius comparison lineup',
            'controls.audioOff': '🔇 Audio',
            'controls.audioOn': '🔊 Audio',
            'controls.audioTitle': 'Toggle procedural cosmic ambience and gesture chimes',
            'controls.gyro': '🧭 Gyro',
            'controls.gyroTitle': 'Enable mobile gyroscope viewport control',
            'controls.more': 'More ⋯',
            'controls.moreTitle': 'Open additional controls and tools',
            'controls.screenshot': 'Snapshot',
            'controls.screenshotTitle': 'Save the current view as PNG',
            'controls.screenshotDone': '📸 Snapshot saved as PNG',
            'controls.screenshotFailed': 'Snapshot failed — please retry',
            'controls.share': 'Share',
            'controls.shareTitle': 'Copy link to current view and state',
            'controls.shareCopied': '✓ Copied',
            'controls.shareFailed': 'Failed to copy link — please copy URL manually',
            'controls.fullscreen': 'Fullscreen',
            'controls.fullscreenTitle': 'Toggle fullscreen',
            'controls.barAria': 'Scene controls',
            'controls.speedAria': 'Time speed',
            'controls.scaleAria': 'Planet scale',
            'controls.lang': '中文',
            'controls.langTitle': 'Switch language / 切换语言',

            'date.title': 'Click to jump to any ephemeris date (1×: 60 s = 1 Earth year)',
            'date.pickerAria': 'Ephemeris date jump panel',
            'date.pickerTitle': '📅 Ephemeris Date Jump',
            'date.inputLabel': 'Pick ephemeris date',
            'date.go': 'Go',
            'date.today': 'Today',
            'date.birthday': '🎂 Birthday / Event',
            'date.presetVoyager': '1977 Voyager 2 Launch',
            'date.presetHalley': '1986 Halley Perihelion',
            'date.presetEclipse': '2024 Total Solar Eclipse',
            'date.presetAlign': '2026 Planetary Parade',
            'date.jumpedToast': '📅 Jumped to ephemeris {date}',

            'nav.toggle': '🪐 Planets',
            'nav.aria': 'Quick jump to Sun or planets',
            'planet.Sun': 'Sun',
            'planet.Mercury': 'Mercury',
            'planet.Venus': 'Venus',
            'planet.Earth': 'Earth',
            'planet.Mars': 'Mars',
            'planet.Jupiter': 'Jupiter',
            'planet.Saturn': 'Saturn',
            'planet.Uranus': 'Uranus',
            'planet.Neptune': 'Neptune',
            'planet.Pluto': 'Pluto',
            'planet.Halley': "Halley's Comet",

            'help.toggle': 'Gesture guide',
            'help.panelAria': 'View gesture quick guide',
            'help.rotate': 'Fist · drag rotate',
            'help.release': 'Open · release',
            'help.forward': 'Index · forward',
            'help.retreat': 'Thumb+pinky · retreat',
            'help.nextPlanet': 'V tilt · prev/next planet',
            'help.reset': 'Reset view',
            'help.twoHands': 'Two hands · zoom / dial time',

            'planetinfo.close': 'Close',
            'planetinfo.prev': 'Previous body',
            'planetinfo.next': 'Next body',
            'planetinfo.backToParent': '↩ Back to {parent}',
            'planetinfo.surfaceView': '🔭 Surface / Flyby View',
            'planetinfo.surfaceViewActive': '🔭 Exit Surface View',
            'planetinfo.earthCompareAria': 'Radius comparison diagram against Earth',
            'planetinfo.gravityLabTitle': '⚡ Gravity Micro-Lab (10m Drop)',
            'planetinfo.gravityDropBtn': '▶ Test Drop',
            'planetinfo.gravityResult': '10m drop: {t}s · 0.5m Earth jump ≈ {h}m',

            'hud.notReady': 'Gesture not ready',
            'hud.off': 'Gestures off',
            'hud.noHands': 'No hands detected',
            'hud.twoHands': 'Zoom / dial time',
            'hud.twoHandsShort': 'Zoom · dial',
            'hud.rotate': 'Drag rotate',
            'hud.release': 'Release',
            'hud.forward': 'Forward',
            'hud.retreat': 'Retreat',
            'hud.nextPlanet': 'Switch planet',
            'hud.reset': 'Reset view',
            'hud.recognizing': 'Recognizing',
            'hud.edgeWarn': '⚠️ Near edge · open palm & recenter',
            'hud.lowLight': '💡 Low light · add lighting',
            'hud.confidence': 'Gesture confidence',
            'hud.aria': 'Current gesture and confidence',
            'hud.coachTitle': 'Gesture Quick Start',
            'hud.coachStep1': '① Show hand in camera frame',
            'hud.coachStep2': '② ✊ Fist drag to orbit',
            'hud.coachStep3': '③ 🖐️ Open release / 🤟 back',
            'hud.coachSkip': 'Skip',
            'hud.coachDone': '✓ Gesture control mastered!',

            'gesture.loading': 'Gesture: loading...',
            'gesture.noHands': 'No hands detected',
            'gesture.fist': '✊ Fist drag → rotate',
            'gesture.open': '🖐️ Open palm → release',
            'gesture.point': '☝️ Index → forward',
            'gesture.retreat': '🤟 Thumb & pinky → retreat',
            'gesture.two': '✌️ V sign → prev/next planet',
            'gesture.thumbsUp': '👍 Reset view',
            'gesture.unknown': 'Gesture not recognized',
            'gesture.twoHands': '🖐️🖐️ Two hands → zoom / dial',
            'gesture.disabled': 'Gestures disabled',
            'gesture.tapToStart': 'Tap "Enable gestures" to start',
            'gesture.off': 'Gestures off',
            'gesture.requesting': 'Requesting camera…',
            'gesture.loadingModel': 'Loading hand model…',
            'gesture.loadingModelProgress': 'Loading hand engine {percent}%…',
            'gesture.ready': 'Ready',
            'gesture.errorHttps': 'Camera requires HTTPS or localhost',
            'gesture.errorPermission': 'Camera permission denied (allow it in site settings)',
            'gesture.errorNotFound': 'No camera device found',
            'gesture.errorBusy': 'Camera is in use by another application',
            'gesture.errorResolution': 'Camera does not support the requested resolution',
            'gesture.errorGeneric': 'Camera / model failed to load',
            'gesture.detectionFailing': 'Gesture detection keeps failing',

            'error.webgl': 'This browser does not support WebGL 2, so the 3D scene cannot be shown (update the browser or enable hardware acceleration).',
            'error.init': 'Initialization failed: {message}',
            'error.contextLost': 'Graphics context lost — restoring… (refresh the page if it stays blank)',

            'info.type': 'Type',
            'info.distance': 'Distance',
            'info.period': 'Orbital period',
            'info.rotation': 'Rotation period',
            'info.tilt': 'Axial tilt',
            'info.gravity': 'Surface gravity',
            'info.radius': 'Equatorial radius',
            'info.mass': 'Mass',
            'info.moons': 'Known moons',
            'info.sizeEarths': 'Radius {r}× Earth (≈ {n} Earths by volume)',
            'info.moonOf': 'Moon of {parent}',
            'info.note': 'Note',
            'info.exaggerated': 'Size and orbit are exaggerated for visibility',
            'info.retrograde': 'retrograde',
            'info.tidalResonance': '3:2 spin-orbit resonance',
            'info.demoMoons': 'Demo moons (tap to focus)',
            'unit.days': 'days',
            'unit.years': 'Earth years',
            'unit.hours': 'h',
            'unit.km': 'km',
            'unit.kg': 'kg',
            'unit.mps2': 'm/s²',
            'unit.deg': '°',
            'type.rocky': 'Rocky planet',
            'type.gas': 'Gas giant',
            'type.ice': 'Ice giant',
            'type.dwarf': 'Dwarf planet (Kuiper belt)',
            'type.comet': 'Periodic comet',

            'sun.type': 'Star (yellow dwarf, G-type main sequence)',
            'sun.diameter': 'Diameter',
            'sun.mass': 'Mass',
            'sun.temp': 'Surface temperature',
            'sun.age': 'Age',
            'sun.intro': 'The Sun is the center of the solar system and holds 99.86% of its mass. Hydrogen fusion in its core radiates the light and heat that make life on Earth possible.',
            'sun.compare': 'About {n}× Earth diameter — roughly 1.3 million Earths by volume',
            'sun.tempValue': 'about 5,500 °C',
            'sun.ageValue': 'about 4.6 billion years',
            'sun.diameterValue': '{n} km',

            'misc.tourStop': 'Exit Tour',
            'misc.tourEclipseTitle': '🌑 Total Solar Eclipse',
            'misc.tourEclipseDesc': 'Align with the lunar umbra to witness solar corona occlusion',
            'misc.tourVoyagerTitle': '🛰️ 1977 Voyager 2 Grand Tour',
            'misc.tourVoyagerDesc': 'Relive the rare 1977 outer-planet alignment across 4 giants',
            'misc.tourCassiniTitle': '🪐 Cassini Gap & Asteroid Belt',
            'misc.tourCassiniDesc': "Skim the main asteroid belt and Saturn's ring shadow",
            'misc.tourAlignmentTitle': '✨ Planetary Alignment Lab',
            'misc.tourAlignmentDesc': "Watch aligned planets disperse under Kepler's third law",
            'misc.tourEarthMoonTitle': '🌍 Earthrise from Dark Side',
            'misc.tourEarthMoonDesc': "Look back past the Moon toward Earth's glowing night cities",
            'misc.flyActive': '✈️ Free Flight (WASD move · tap to exit)',
            'misc.compareActive': '📏 True-Scale Lineup Active · Tap to exit',
            'misc.focusedAnnounce': 'Focused on {name}',
            'misc.speedToast': '⏱ Time speed {speed}'
        }
    };

    var LANGS = ['zh', 'en'];

    function normalize(lang) {
        return lang === 'en' ? 'en' : (lang === 'zh' ? 'zh' : null);
    }

    function readStored() {
        try {
            return normalize(localStorage.getItem('ssg-lang'));
        } catch (error) {
            return null;
        }
    }

    function resolveInitial() {
        try {
            var urlLang = new URLSearchParams(window.location.search).get('lang');
            if (normalize(urlLang)) return normalize(urlLang);
        } catch (error) { /* 忽略 */ }
        var stored = readStored();
        if (stored) return stored;
        var nav = String(navigator.language || 'zh').toLowerCase();
        return nav.indexOf('zh') === 0 ? 'zh' : 'en';
    }

    var current = resolveInitial();

    function t(key, vars) {
        var table = DICT[current] || DICT.zh;
        var text = table[key];
        if (typeof text !== 'string') text = DICT.zh[key];
        if (typeof text !== 'string') return key;
        if (!vars) return text;
        return text.replace(/\{(\w+)\}/g, function (match, name) {
            return Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match;
        });
    }

    // 应用带 data-i18n / data-i18n-html / data-i18n-title / data-i18n-aria-label 的静态节点
    function applyStatic() {
        var nodes = document.querySelectorAll('[data-i18n]');
        for (var i = 0; i < nodes.length; i++) {
            nodes[i].textContent = t(nodes[i].getAttribute('data-i18n'));
        }
        var htmlNodes = document.querySelectorAll('[data-i18n-html]');
        for (var j = 0; j < htmlNodes.length; j++) {
            htmlNodes[j].innerHTML = t(htmlNodes[j].getAttribute('data-i18n-html'));
        }
        var titleNodes = document.querySelectorAll('[data-i18n-title]');
        for (var k = 0; k < titleNodes.length; k++) {
            titleNodes[k].setAttribute('title', t(titleNodes[k].getAttribute('data-i18n-title')));
        }
        var ariaNodes = document.querySelectorAll('[data-i18n-aria-label]');
        for (var m = 0; m < ariaNodes.length; m++) {
            ariaNodes[m].setAttribute('aria-label', t(ariaNodes[m].getAttribute('data-i18n-aria-label')));
        }
        var metaDesc = document.querySelector('meta[name="description"]');
        if (metaDesc) metaDesc.setAttribute('content', t('app.description'));
        document.documentElement.lang = current === 'zh' ? 'zh-CN' : 'en';
    }

    function setLang(next) {
        var normalized = normalize(next);
        if (!normalized || normalized === current) {
            applyStatic();
            return current;
        }
        current = normalized;
        try {
            localStorage.setItem('ssg-lang', current);
        } catch (error) { /* 忽略 */ }
        applyStatic();
        window.dispatchEvent(new CustomEvent('ssg-lang-state', { detail: { lang: current } }));
        return current;
    }

    window.SSG_I18N = {
        t: t,
        getLang: function () { return current; },
        setLang: setLang,
        otherLang: function () { return current === 'zh' ? 'en' : 'zh'; },
        applyStatic: applyStatic,
        languages: LANGS.slice()
    };

    applyStatic();
}());

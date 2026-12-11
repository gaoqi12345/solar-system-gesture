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
            'info.gestures': '手势：食指前进 | 握拳后退 | 张开旋转 | 比V信息 | 双手缩放·旋转调速 | 👍重置 | 滑动切换行星',
            'info.shortcuts': '空格 暂停/继续 | [ ] 减速/加速 | X 倒放 | R 回到太阳 | G 手势开关',
            'info.scale': '比例：<b>示意</b> / <b>真实</b>（控制条切换）',

            'controls.pause': '⏸ 暂停',
            'controls.resume': '▶ 继续',
            'controls.reverse': '⏪ 倒放',
            'controls.speed': '速度',
            'controls.scale': '比例',
            'controls.scaleSchematic': '示意',
            'controls.scaleReal': '真实',
            'controls.gestureOn': '启用手势',
            'controls.gestureOff': '关闭手势',
            'controls.cruise': '巡航',
            'controls.cruiseTitle': '自动巡航：每 10 秒切换行星并缓慢环绕（C）',
            'controls.screenshot': '截图',
            'controls.screenshotTitle': '保存当前画面为 PNG',
            'controls.share': '分享',
            'controls.shareTitle': '复制当前视角与状态链接',
            'controls.shareCopied': '✓ 已复制',
            'controls.fullscreen': '全屏',
            'controls.fullscreenTitle': '切换全屏',
            'controls.barAria': '场景控制',
            'controls.speedAria': '时间速度',
            'controls.scaleAria': '行星比例',
            'controls.lang': 'EN',
            'controls.langTitle': '切换语言 / Switch language',
            'date.title': '模拟日期（1× 时 60 秒 = 1 地球年）',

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

            'help.toggle': '手势速查',
            'help.forward': '前进',
            'help.back': '后退',
            'help.rotate': '旋转',
            'help.info': '信息',
            'help.pinch': '捏合选择',
            'help.reset': '重置视图',
            'help.swipe': '滑动切换行星（指出/握拳时左右滑）',
            'help.twoHands': '缩放 / 旋转调速',
            'planetinfo.close': '关闭',

            'hud.notReady': '手势未就绪',
            'hud.off': '手势已关闭',
            'hud.noHands': '未检测到手',
            'hud.twoHands': '双手缩放 / 旋转调速',
            'hud.twoHandsShort': '双手缩放·调速',
            'hud.forward': '前进',
            'hud.back': '后退',
            'hud.rotate': '旋转',
            'hud.info': '查看信息',
            'hud.select': '选择行星',
            'hud.reset': '重置视图',
            'hud.recognizing': '识别中',
            'hud.confidence': '手势置信度',
            'hud.aria': '当前手势与置信度',

            'gesture.loading': '手势：加载中...',
            'gesture.noHands': '未检测到手',
            'gesture.point': '单手指向 → 前进',
            'gesture.fist': '单手握拳 → 后退',
            'gesture.open': '单手张开 → 旋转',
            'gesture.two': 'V 手势 → 查看附近星球',
            'gesture.pinch': '单手捏合',
            'gesture.thumbsUp': '👍 重置视图',
            'gesture.unknown': '手势未识别',
            'gesture.twoHands': '双手 → 缩放',
            'gesture.disabled': '手势已禁用',
            'gesture.tapToStart': '点击「启用手势」开始',
            'gesture.off': '手势已关闭',
            'gesture.requesting': '请求摄像头权限...',
            'gesture.loadingModel': '加载手势模型...',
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
            'info.radius': '赤道半径',
            'info.mass': '质量',
            'info.moons': '已知卫星',
            'info.sizeEarths': '相当于 {n} 个地球大小',
            'info.moonOf': '卫星（{parent}）',
            'info.note': '备注',
            'info.exaggerated': '尺寸与轨道已放大以便观察',
            'info.retrograde': '逆行',
            'info.demoMoons': '演示卫星',
            'unit.days': '天',
            'unit.years': '地球年',
            'unit.hours': '小时',
            'unit.km': 'km',
            'unit.kg': 'kg',
            'type.rocky': '岩石行星',
            'type.gas': '气态巨行星',
            'type.ice': '冰巨行星',

            'sun.type': '恒星（黄矮星 / G 型主序星）',
            'sun.diameter': '直径',
            'sun.mass': '质量',
            'sun.temp': '表面温度',
            'sun.age': '年龄',
            'sun.intro': '太阳是太阳系的中心天体，质量占太阳系总质量的 99.86%，核心进行着氢聚变反应，不断向外辐射光和热，是地球生命赖以生存的能量来源。',
            'sun.compare': '直径约为地球的 {n} 倍，体积相当于约 130 万个地球',
            'sun.tempValue': '约 5500 °C',
            'sun.ageValue': '约 46 亿年',
            'sun.diameterValue': '{n} km'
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
            'info.gestures': 'Gestures: index = forward · fist = back · open palm = rotate · V = info · two hands = zoom + dial time · 👍 = reset · swipe = cycle planets',
            'info.shortcuts': 'Space pause · [ ] speed · X reverse · R reset · G gestures',
            'info.scale': 'Scale: <b>Schematic</b> / <b>Real</b> (switch in the control bar)',

            'controls.pause': '⏸ Pause',
            'controls.resume': '▶ Resume',
            'controls.reverse': '⏪ Reverse',
            'controls.speed': 'Speed',
            'controls.scale': 'Scale',
            'controls.scaleSchematic': 'Schematic',
            'controls.scaleReal': 'Real',
            'controls.gestureOn': 'Enable gestures',
            'controls.gestureOff': 'Disable gestures',
            'controls.cruise': 'Cruise',
            'controls.cruiseTitle': 'Auto cruise: switch planets every 10 s with a slow orbit (C)',
            'controls.screenshot': 'Snapshot',
            'controls.screenshotTitle': 'Save the current view as PNG',
            'controls.share': 'Share',
            'controls.shareTitle': 'Copy link to current view and state',
            'controls.shareCopied': '✓ Copied',
            'controls.fullscreen': 'Fullscreen',
            'controls.fullscreenTitle': 'Toggle fullscreen',
            'controls.barAria': 'Scene controls',
            'controls.speedAria': 'Time speed',
            'controls.scaleAria': 'Planet scale',
            'controls.lang': '中文',
            'controls.langTitle': 'Switch language / 切换语言',
            'date.title': 'Simulated date (1×: 60 s = 1 Earth year)',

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

            'help.toggle': 'Gesture guide',
            'help.forward': 'Forward',
            'help.back': 'Back',
            'help.rotate': 'Rotate',
            'help.info': 'Info',
            'help.pinch': 'Pinch to select',
            'help.reset': 'Reset view',
            'help.swipe': 'Swipe to cycle planets (while pointing / fist)',
            'help.twoHands': 'Zoom / dial time',
            'planetinfo.close': 'Close',

            'hud.notReady': 'Gesture not ready',
            'hud.off': 'Gestures off',
            'hud.noHands': 'No hands detected',
            'hud.twoHands': 'Zoom / dial time',
            'hud.twoHandsShort': 'Zoom · dial',
            'hud.forward': 'Forward',
            'hud.back': 'Back',
            'hud.rotate': 'Rotate',
            'hud.info': 'Info',
            'hud.select': 'Select planet',
            'hud.reset': 'Reset view',
            'hud.recognizing': 'Recognizing',
            'hud.confidence': 'Gesture confidence',
            'hud.aria': 'Current gesture and confidence',

            'gesture.loading': 'Gesture: loading...',
            'gesture.noHands': 'No hands detected',
            'gesture.point': 'Index → forward',
            'gesture.fist': 'Fist → back',
            'gesture.open': 'Open palm → rotate',
            'gesture.two': 'V sign → nearby planet info',
            'gesture.pinch': 'Pinch',
            'gesture.thumbsUp': '👍 Reset view',
            'gesture.unknown': 'Gesture not recognized',
            'gesture.twoHands': 'Two hands → zoom',
            'gesture.disabled': 'Gestures disabled',
            'gesture.tapToStart': 'Tap "Enable gestures" to start',
            'gesture.off': 'Gestures off',
            'gesture.requesting': 'Requesting camera…',
            'gesture.loadingModel': 'Loading hand model…',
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
            'info.radius': 'Equatorial radius',
            'info.mass': 'Mass',
            'info.moons': 'Known moons',
            'info.sizeEarths': '≈ {n} Earths in size',
            'info.moonOf': 'Moon of {parent}',
            'info.note': 'Note',
            'info.exaggerated': 'Size and orbit are exaggerated for visibility',
            'info.retrograde': 'retrograde',
            'info.demoMoons': 'Demo moons',
            'unit.days': 'days',
            'unit.years': 'Earth years',
            'unit.hours': 'h',
            'unit.km': 'km',
            'unit.kg': 'kg',
            'type.rocky': 'Rocky planet',
            'type.gas': 'Gas giant',
            'type.ice': 'Ice giant',

            'sun.type': 'Star (yellow dwarf, G-type main sequence)',
            'sun.diameter': 'Diameter',
            'sun.mass': 'Mass',
            'sun.temp': 'Surface temperature',
            'sun.age': 'Age',
            'sun.intro': 'The Sun is the center of the solar system and holds 99.86% of its mass. Hydrogen fusion in its core radiates the light and heat that make life on Earth possible.',
            'sun.compare': 'About {n}× Earth diameter — roughly 1.3 million Earths by volume',
            'sun.tempValue': 'about 5,500 °C',
            'sun.ageValue': 'about 4.6 billion years',
            'sun.diameterValue': '{n} km'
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

    // 应用带 data-i18n / data-i18n-html / data-i18n-title 的静态节点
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

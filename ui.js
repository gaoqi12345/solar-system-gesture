(function () {
    'use strict';

    var debugMode = new URLSearchParams(window.location.search).get('debug') === '1';
    var MOBILE_SPEED_CYCLE = [0.5, 1, 2, 5, 20, 60];

    var TOUR_META = {
        eclipse: { titleKey: 'misc.tourEclipseTitle', descKey: 'misc.tourEclipseDesc' },
        voyager2: { titleKey: 'misc.tourVoyagerTitle', descKey: 'misc.tourVoyagerDesc' },
        cassini: { titleKey: 'misc.tourCassiniTitle', descKey: 'misc.tourCassiniDesc' },
        alignment: { titleKey: 'misc.tourAlignmentTitle', descKey: 'misc.tourAlignmentDesc' },
        earthMoon: { titleKey: 'misc.tourEarthMoonTitle', descKey: 'misc.tourEarthMoonDesc' }
    };

    var EXTRA_NAV_BODIES = [
        { name: 'Pluto', key: 'planet.Pluto' },
        { name: 'Halley', key: 'planet.Halley' }
    ];

    function get(id) {
        try {
            var element = document.getElementById(id);
            return element || null;
        } catch (error) {
            return null;
        }
    }

    function on(target, eventName, handler) {
        if (!target || typeof target.addEventListener !== 'function') return;
        try {
            target.addEventListener(eventName, function (event) {
                try {
                    handler(event);
                } catch (error) {
                    // UI 辅助层异常绝不能中断渲染主循环
                }
            });
        } catch (error) { /* no-op */ }
    }

    function blurButton(button, event) {
        if (!button || typeof button.blur !== 'function') return;
        if (event && typeof event.detail === 'number' && event.detail === 0) return;
        try { button.blur(); } catch (error) { /* no-op */ }
    }

    function translate(key, fallback, vars) {
        try {
            var i18n = window.SSG_I18N;
            if (i18n && typeof i18n.t === 'function') {
                var out = i18n.t(key, vars);
                if (out && out !== key) return out;
            }
        } catch (error) { /* fallback */ }
        var base = fallback || key;
        if (!vars) return base;
        return base.replace(/\{(\w+)\}/g, function (match, name) {
            return Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match;
        });
    }

    function currentLangCode() {
        try {
            return window.SSG_I18N && typeof window.SSG_I18N.getLang === 'function'
                ? window.SSG_I18N.getLang()
                : 'zh';
        } catch (error) {
            return 'zh';
        }
    }

    var srAnnouncer = get('sr-announcer');
    var viewportBanner = get('viewport-banner');
    var viewportBannerTitle = get('viewport-banner-title');
    var viewportBannerSub = get('viewport-banner-sub');
    var viewportBannerExit = get('viewport-banner-exit');
    var viewportToast = get('viewport-toast');

    var coachmark = get('gesture-coachmark');
    var coachSkip = get('gesture-coach-skip');
    var coachStep1 = get('coach-step-1');
    var coachStep2 = get('coach-step-2');
    var coachStep3 = get('coach-step-3');

    var pauseButton = get('time-pause');
    var speedStepChip = get('speed-step-chip');
    var reverseButton = get('time-reverse');
    var dateWrap = get('date-wrap');
    var simDate = get('sim-date');
    var datePopover = get('date-popover');
    var dateInput = get('date-input');
    var dateGoButton = get('date-go');
    var dateTodayButton = get('date-today');
    var dateBirthdayButton = get('date-birthday');

    var speedGroup = get('time-speed');
    var speedCustomReadout = get('speed-custom-readout');
    var scaleGroup = get('scale-toggle');
    var gestureButton = get('gesture-toggle');
    var moreToggle = get('controls-more-toggle');
    var secondaryDrawer = get('controls-secondary');

    var toursWrap = get('tours-wrap');
    var toursToggle = get('tours-toggle');
    var toursPopover = get('tours-popover');
    var cruiseButton = get('cruise-toggle');
    var compareButton = get('compare-toggle');
    var audioButton = get('audio-toggle');
    var gyroButton = get('gyro-toggle');
    var screenshotButton = get('screenshot-toggle');
    var shareButton = get('share-toggle');
    var fullscreenButton = get('fullscreen-toggle');
    var langButton = get('lang-toggle');
    var controls = get('controls');

    var loading = get('loading');
    var loadingTrack = get('loading-track');
    var loadingBar = get('loading-bar');
    var loadingText = get('loading-text');

    var help = get('gesture-help');
    var helpToggle = get('gesture-help-toggle');
    var helpList = get('gesture-help-list');
    var topRightTools = get('top-right-tools');
    var planetNav = get('planet-nav');
    var planetNavToggle = get('planet-nav-toggle');
    var planetNavList = get('planet-nav-list');

    var gesturePanel = get('gesture-panel');
    var gestureVideo = get('gesture-video');
    var gesturePanelHelp = get('gesture-panel-help');
    var gestureHud = get('gesture-hud');
    var gestureHudIcon = get('gesture-hud-icon');
    var gestureHudLabel = get('gesture-hud-label');
    var gestureHudConf = get('gesture-hud-conf');
    var gestureHudConfFill = get('gesture-hud-conf-fill');
    var gestureHudConfText = get('gesture-hud-conf-text');
    var gestureStatus = get('gesture-status');
    var gestureLoadTrack = get('gesture-load-track');
    var gestureLoadBar = get('gesture-load-bar');

    var lastTimeState = null;
    var lastScaleMode = null;
    var lastGestureEnabled = false;
    var lastGestureReason = 'init';
    var lastGestureLoading = false;
    var loadingState = null;
    var hudTimer = null;
    var lastHudFastKey = null;
    var lastHudSnapshot = null;
    var toastTimer = null;
    var shareFeedbackTimer = null;
    var extraNavRendered = false;

    var bannerState = {
        tour: null,
        fly: false,
        compare: false
    };

    var coachState = {
        onboarded: readCoachOnboarded(),
        step: 0,
        finishing: false
    };

    function readCoachOnboarded() {
        try {
            return localStorage.getItem('ssg-gesture-onboarded') === '1';
        } catch (error) {
            return false;
        }
    }

    function markCoachOnboarded() {
        coachState.onboarded = true;
        try {
            localStorage.setItem('ssg-gesture-onboarded', '1');
        } catch (error) { /* ignore */ }
    }

    function announceSr(text) {
        if (!srAnnouncer || !text) return;
        srAnnouncer.textContent = '';
        setTimeout(function () {
            if (srAnnouncer) srAnnouncer.textContent = text;
        }, 16);
    }

    function showViewportToast(text, options) {
        if (!viewportToast || !text) return;
        var opts = options || {};
        if (toastTimer !== null) {
            clearTimeout(toastTimer);
            toastTimer = null;
        }
        viewportToast.textContent = text;
        if (viewportToast.classList) {
            if (opts.warn) viewportToast.classList.add('is-warn');
            else viewportToast.classList.remove('is-warn');
        }
        viewportToast.hidden = false;
        if (opts.announce !== false) announceSr(text);
        var duration = typeof opts.durationMs === 'number' && opts.durationMs > 200 ? opts.durationMs : 1500;
        toastTimer = setTimeout(function () {
            toastTimer = null;
            if (viewportToast) viewportToast.hidden = true;
        }, duration);
    }

    function renderViewportBanner() {
        if (!viewportBanner || !viewportBannerTitle || !viewportBannerExit) return;
        if (bannerState.tour && bannerState.tour.active) {
            var tDetail = bannerState.tour;
            var meta = TOUR_META[tDetail.id] || null;
            var title = tDetail.title
                || (tDetail.titleKey ? translate(tDetail.titleKey, '') : '')
                || (meta ? translate(meta.titleKey, tDetail.id) : String(tDetail.id || ''));
            if (typeof tDetail.stepIndex === 'number' && typeof tDetail.totalSteps === 'number' && tDetail.totalSteps > 0) {
                title += ' (' + (tDetail.stepIndex + 1) + '/' + tDetail.totalSteps + ')';
            }
            var caption = tDetail.caption
                || (tDetail.captionKey ? translate(tDetail.captionKey, '') : '')
                || (meta ? translate(meta.descKey, '') : '');
            viewportBannerTitle.textContent = title;
            if (viewportBannerSub) {
                viewportBannerSub.textContent = caption;
                viewportBannerSub.hidden = !caption;
            }
            viewportBannerExit.textContent = translate('misc.tourStop', '退出导览');
            viewportBannerExit.hidden = false;
            viewportBanner.hidden = false;
            return;
        }
        if (bannerState.compare) {
            viewportBannerTitle.textContent = translate('misc.compareActive', '📏 同屏真实比大小陈列中 · 点击退出');
            if (viewportBannerSub) viewportBannerSub.hidden = true;
            viewportBannerExit.textContent = '✕';
            viewportBannerExit.hidden = false;
            viewportBanner.hidden = false;
            return;
        }
        if (bannerState.fly) {
            viewportBannerTitle.textContent = translate('misc.flyActive', '✈️ 自由飞行中（WASD 移动 · 点击退出）');
            if (viewportBannerSub) viewportBannerSub.hidden = true;
            viewportBannerExit.textContent = '✕';
            viewportBannerExit.hidden = false;
            viewportBanner.hidden = false;
            return;
        }
        viewportBanner.hidden = true;
    }

    on(viewportBannerExit, 'click', function (event) {
        blurButton(viewportBannerExit, event);
        if (bannerState.tour && bannerState.tour.active) {
            if (window.SSG && window.SSG.tours) {
                if (typeof window.SSG.tours.stop === 'function') window.SSG.tours.stop();
                else if (typeof window.SSG.tours.stopTour === 'function') window.SSG.tours.stopTour();
            }
            bannerState.tour = null;
            syncTourButtons(null);
            renderViewportBanner();
            return;
        }
        if (bannerState.compare) {
            if (window.SSG && window.SSG.compare && typeof window.SSG.compare.toggle === 'function') {
                window.SSG.compare.toggle();
            }
            return;
        }
        if (bannerState.fly) {
            if (window.SSG && window.SSG.camera) {
                if (typeof window.SSG.camera.exitFlyMode === 'function') window.SSG.camera.exitFlyMode();
                else if (typeof window.SSG.camera.resetView === 'function') window.SSG.camera.resetView();
            }
            bannerState.fly = false;
            renderViewportBanner();
        }
    });

    // ========== ResizeObserver 实时同步底部控制栏高度到 --controls-h ==========
    function syncControlsHeight() {
        if (!controls || !document.documentElement || !document.documentElement.style) return;
        try {
            var rect = controls.getBoundingClientRect();
            if (rect && rect.height > 20) {
                document.documentElement.style.setProperty('--controls-h', Math.ceil(rect.height) + 'px');
            }
        } catch (error) { /* ignore */ }
    }

    if (controls && typeof window.ResizeObserver === 'function') {
        try {
            var ro = new window.ResizeObserver(syncControlsHeight);
            ro.observe(controls);
        } catch (error) { /* ignore */ }
    }
    on(window, 'resize', syncControlsHeight);

    function getTimeApi() {
        try {
            var ssg = window.SSG;
            return ssg && ssg.time ? ssg.time : null;
        } catch (error) {
            return null;
        }
    }

    function getScaleApi() {
        try {
            var ssg = window.SSG;
            return ssg && ssg.scale ? ssg.scale : null;
        } catch (error) {
            return null;
        }
    }

    function getGestureApi() {
        try {
            if (window.ssgGesture) return window.ssgGesture;
            if (window.SSG && window.SSG.gesture) return window.SSG.gesture;
            return null;
        } catch (error) {
            return null;
        }
    }

    // ========== 3 步手势引导条（Coachmark）==========
    function syncCoachmarkDom() {
        if (!coachmark) return;
        if (coachState.onboarded || !lastGestureEnabled) {
            if (!coachState.finishing) coachmark.hidden = true;
            return;
        }
        coachmark.hidden = false;
        var steps = [coachStep1, coachStep2, coachStep3];
        for (var i = 0; i < steps.length; i++) {
            var el = steps[i];
            if (!el || !el.classList) continue;
            if (coachState.step > i) {
                el.classList.add('is-done');
                el.classList.remove('is-current');
            } else if (coachState.step === i) {
                el.classList.add('is-current');
                el.classList.remove('is-done');
            } else {
                el.classList.remove('is-done');
                el.classList.remove('is-current');
            }
        }
    }

    function advanceCoachmark(state) {
        if (coachState.onboarded || coachState.finishing || !lastGestureEnabled || !state) return;
        var hands = Number(state.hands) || 0;
        var type = state.gestureType;
        var changed = false;
        if (coachState.step === 0 && hands >= 1) {
            coachState.step = 1;
            changed = true;
        } else if (coachState.step === 1 && hands === 1 && type === 'fist') {
            coachState.step = 2;
            changed = true;
        } else if (coachState.step === 2 && hands === 1 && (type === 'open' || type === 'retreat')) {
            coachState.step = 3;
            coachState.finishing = true;
            markCoachOnboarded();
            syncCoachmarkDom();
            showViewportToast(translate('hud.coachDone', '✓ 已掌握手势操控！'), { durationMs: 1800 });
            setTimeout(function () {
                coachState.finishing = false;
                if (coachmark) coachmark.hidden = true;
            }, 1400);
            return;
        }
        if (changed) syncCoachmarkDom();
    }

    on(coachSkip, 'click', function (event) {
        blurButton(coachSkip, event);
        markCoachOnboarded();
        if (coachmark) coachmark.hidden = true;
    });

    // ========== 手势面板与 HUD（含 seq/edge/lowLight 短路优化）==========
    function setGestureStatusVisibility(hidden) {
        if (!gestureStatus || !gestureStatus.style) return;
        var display = hidden ? 'none' : '';
        if (gestureStatus.style.display !== display) gestureStatus.style.display = display;
    }

    function syncGesturePanelAppearance(detail) {
        if (!gesturePanel || !gesturePanel.classList) return;
        var hasStream = Boolean(
            (detail && detail.streaming) ||
            (gestureVideo && gestureVideo.srcObject)
        );
        var isIdle = !lastGestureEnabled && !lastGestureLoading && lastGestureReason !== 'error' && !debugMode;
        if (hasStream) gesturePanel.classList.add('has-stream');
        else gesturePanel.classList.remove('has-stream');
        if (isIdle) gesturePanel.classList.add('is-idle');
        else gesturePanel.classList.remove('is-idle');
    }

    function useCompactTwoHandLabel() {
        try {
            if (window.matchMedia) return window.matchMedia('(max-width: 460px)').matches;
            return Number(window.innerWidth) <= 460;
        } catch (error) {
            return false;
        }
    }

    function updateGestureHud() {
        try {
            syncGesturePanelAppearance(null);
            if (!gestureHud || !gestureHudIcon || !gestureHudLabel || !gestureHudConfFill) {
                setGestureStatusVisibility(false);
                return;
            }

            var state = null;
            try { state = window.gestureState || null; } catch (error) { state = null; }

            // 快速短路：对比 seq / enabled / edge / lowLight / hands / type，无变化时零 i18n 与零 DOM 开销
            var fastKey = (state
                ? (state.ready ? 1 : 0) + '|' +
                  state.seq + '|' +
                  (state.enabled ? 1 : 0) + '|' +
                  state.hands + '|' +
                  state.gestureType + '|' +
                  (state.edge ? 1 : 0) + '|' +
                  (state.lowLight ? 1 : 0)
                : 'none') +
                '|' + (lastGestureEnabled ? 1 : 0) +
                '|' + (lastGestureLoading ? 1 : 0) +
                '|' + currentLangCode();
            if (fastKey === lastHudFastKey) return;
            lastHudFastKey = fastKey;

            var icon = '⏳';
            var label = translate('hud.notReady', '手势未就绪');
            var hudTip = '';
            var dim = true;
            var warnEdge = false;
            var warnLowLight = false;
            var confidence = 0;
            var actualGesture = false;

            if (state && state.ready === true) {
                var gestureApi = getGestureApi();
                var running = lastGestureEnabled;
                if (gestureApi && typeof gestureApi.isEnabled === 'function') {
                    try { running = gestureApi.isEnabled() === true; } catch (error) { /* ignore */ }
                }

                if (!running) {
                    icon = '⏸';
                    label = translate('hud.off', '手势已关闭');
                } else {
                    advanceCoachmark(state);
                    var hands = Number(state.hands);
                    if (hands > 0 && state.edge === true) {
                        icon = '⚠️';
                        label = translate('hud.edgeWarn', '⚠️ 靠近边缘·请张掌移回中央');
                        dim = false;
                        warnEdge = true;
                        actualGesture = true;
                    } else if (hands === 0) {
                        if (state.lowLight === true) {
                            icon = '💡';
                            label = translate('hud.lowLight', '💡 光线偏暗·建议补光');
                            warnLowLight = true;
                        } else {
                            icon = '🖐️';
                            label = translate('hud.noHands', '未检测到手');
                        }
                        actualGesture = true;
                    } else if (hands === 2) {
                        icon = '🖐️🖐️';
                        label = useCompactTwoHandLabel()
                            ? translate('hud.twoHandsShort', '双手缩放·调速')
                            : translate('hud.twoHands', '双手缩放 / 旋转调速');
                        dim = false;
                        actualGesture = true;
                    } else if (hands === 1) {
                        var type = state.gestureType;
                        var gestureLabels = {
                            fist: ['✊', translate('hud.rotate', '抓转'), translate('gesture.fist', '')],
                            open: ['🖐️', translate('hud.release', '松手归位'), translate('gesture.open', '')],
                            point: ['☝️', translate('hud.forward', '前进'), translate('gesture.point', '')],
                            retreat: ['🤟', translate('hud.retreat', '后退'), translate('gesture.retreat', '')],
                            two: ['✌️', translate('hud.nextPlanet', '切换行星'), translate('gesture.two', '')],
                            thumbsUp: ['👍', translate('hud.reset', '重置视图'), translate('gesture.thumbsUp', '')]
                        };
                        var mapped = gestureLabels[type];
                        if (mapped) {
                            icon = mapped[0];
                            label = mapped[1];
                            hudTip = mapped[2];
                        } else if (state.lowLight === true) {
                            icon = '💡';
                            label = translate('hud.lowLight', '💡 光线偏暗·建议补光');
                            warnLowLight = true;
                        } else {
                            icon = '❔';
                            label = translate('hud.recognizing', '识别中');
                        }
                        dim = false;
                        actualGesture = true;
                    }
                }

                var rawConfidence = Number(state.confidence);
                confidence = isFinite(rawConfidence) ? Math.max(0, Math.min(1, rawConfidence)) : 0;
            }

            var confPercent = confidence > 0 ? Math.round(confidence * 100) : 0;
            var confTitle = translate('hud.confidence', '手势置信度');
            var hideStatus = actualGesture && !debugMode;
            var snapshot = icon + '|' + label + '|' + confPercent + '|' + (dim ? 1 : 0) + '|' +
                (warnEdge ? 1 : 0) + '|' + (warnLowLight ? 1 : 0) + '|' + (hideStatus ? 1 : 0) + '|' + confTitle;
            if (snapshot === lastHudSnapshot) return;
            lastHudSnapshot = snapshot;

            gestureHudIcon.textContent = icon;
            gestureHudLabel.textContent = label;
            if (hudTip) gestureHud.setAttribute('title', hudTip);
            else gestureHud.removeAttribute('title');
            gestureHudConfFill.style.width = (confidence * 100) + '%';
            if (gestureHudConfText) {
                gestureHudConfText.textContent = confPercent > 0 ? confPercent + '%' : '--';
            }
            if (gestureHudConf) {
                gestureHudConf.setAttribute('title', confTitle);
            }
            setGestureStatusVisibility(hideStatus);
            if (gestureHud.classList) {
                gestureHud.classList.toggle('is-dim', dim);
                gestureHud.classList.toggle('is-warn', warnEdge);
                gestureHud.classList.toggle('is-lowlight', warnLowLight);
            }
        } catch (error) { /* ignore */ }
    }

    // ========== 时间、倍速与星历日期跳转 ==========
    function formatSpeedBadge(speed) {
        if (!isFinite(speed)) return '1×';
        var rounded = Math.abs(speed - Math.round(speed)) < 0.001
            ? String(Math.round(speed))
            : String(Number(speed.toFixed(2)));
        return rounded + '×';
    }

    function updateTimeState(detail) {
        if (!detail || typeof detail !== 'object') return;
        lastTimeState = detail;
        var paused = detail.paused === true;
        var speed = Number(detail.speed);

        if (pauseButton) {
            pauseButton.textContent = paused
                ? translate('controls.resume', '▶ 继续')
                : translate('controls.pause', '⏸ 暂停');
            pauseButton.setAttribute('aria-pressed', paused ? 'true' : 'false');
        }

        if (reverseButton) {
            reverseButton.textContent = translate('controls.reverse', '⏪ 倒放');
            var reversing = isFinite(speed) && speed < 0;
            if (reverseButton.classList) reverseButton.classList.toggle('is-active', reversing);
            reverseButton.setAttribute('aria-pressed', reversing ? 'true' : 'false');
        }

        updateSimDate(detail);

        if (!isFinite(speed)) return;
        if (speedStepChip) {
            speedStepChip.textContent = formatSpeedBadge(speed);
        }

        if (!speedGroup) return;
        var matchedAny = false;
        var speedButtons = speedGroup.querySelectorAll ? speedGroup.querySelectorAll('button[data-speed]') : [];
        for (var i = 0; i < speedButtons.length; i++) {
            var speedButton = speedButtons[i];
            var value = Number(speedButton.getAttribute('data-speed'));
            var active = isFinite(value) && Math.abs(value - Math.abs(speed)) < 0.000001;
            if (active) matchedAny = true;
            if (active) speedButton.classList.add('is-active');
            else speedButton.classList.remove('is-active');
            speedButton.setAttribute('aria-pressed', active ? 'true' : 'false');
        }

        if (speedCustomReadout) {
            if (!matchedAny) {
                speedCustomReadout.textContent = formatSpeedBadge(speed);
                speedCustomReadout.hidden = false;
            } else {
                speedCustomReadout.hidden = true;
            }
        }
    }

    function resolveCurrentEpochMs(detail) {
        if (detail && typeof detail.epochMs === 'number' && isFinite(detail.epochMs)) {
            return detail.epochMs;
        }
        var time = getTimeApi();
        if (time && typeof time.getEpochMs === 'function') {
            var apiMs = Number(time.getEpochMs());
            if (isFinite(apiMs)) return apiMs;
        }
        if (detail && isFinite(Number(detail.simDays))) {
            return Date.UTC(2026, 0, 1) + Number(detail.simDays) * 86400000;
        }
        return NaN;
    }

    function updateSimDate(detail) {
        if (!simDate || !detail || typeof detail !== 'object') return;
        try {
            var ms = resolveCurrentEpochMs(detail);
            if (!isFinite(ms)) return;
            var iso = new Date(ms).toISOString().slice(0, 10);
            if (simDate.textContent !== iso) simDate.textContent = iso;
            if (dateInput && document.activeElement !== dateInput && datePopover && datePopover.hidden) {
                dateInput.value = iso;
            }
        } catch (error) { /* retain last valid date */ }
    }

    function jumpToEpochDate(isoDateStr, saveAsBirthday) {
        if (!isoDateStr) return;
        var parsed = Date.parse(isoDateStr + 'T12:00:00Z');
        if (!isFinite(parsed)) return;
        if (saveAsBirthday) {
            try { localStorage.setItem('ssg-birthday', isoDateStr); } catch (e) { /* ignore */ }
        }
        var time = getTimeApi();
        if (time) {
            if (typeof time.setEpochMs === 'function') time.setEpochMs(parsed);
            else if (typeof time.setSimEpochMs === 'function') time.setSimEpochMs(parsed);
        }
        if (simDate) simDate.textContent = isoDateStr;
        if (dateInput) dateInput.value = isoDateStr;
        setPopoverOpen(dateWrap, simDate, datePopover, false);
        showViewportToast(translate('date.jumpedToast', '📅 已跳转至星历 {date}', { date: isoDateStr }));
    }

    function readInitialTimeState() {
        var time = getTimeApi();
        if (!time || typeof time.getState !== 'function') return;
        try { updateTimeState(time.getState()); } catch (error) { /* no-op */ }
    }

    function updateScaleState(detail, announceNotice) {
        if (!detail || typeof detail !== 'object' || !scaleGroup) return;
        var mode = detail.mode;
        if (mode !== 'stylized' && mode !== 'real') return;
        var changedToReal = announceNotice && mode === 'real' && lastScaleMode !== 'real';
        lastScaleMode = mode;

        var scaleButtons = scaleGroup.querySelectorAll ? scaleGroup.querySelectorAll('button[data-scale]') : [];
        for (var i = 0; i < scaleButtons.length; i++) {
            var scaleButton = scaleButtons[i];
            var active = scaleButton.getAttribute('data-scale') === mode;
            if (active) scaleButton.classList.add('is-active');
            else scaleButton.classList.remove('is-active');
            scaleButton.setAttribute('aria-pressed', active ? 'true' : 'false');
        }
        if (changedToReal) {
            showViewportToast(
                translate('controls.scaleRealNotice', '已切至幂律相对比例（太阳按观察比例温和放大）'),
                { durationMs: 2400 }
            );
        }
    }

    function readInitialScaleState() {
        var scale = getScaleApi();
        if (!scale || typeof scale.getMode !== 'function') return;
        try { updateScaleState({ mode: scale.getMode() }, false); } catch (error) { /* no-op */ }
    }

    on(window, 'ssg-time-state', function (event) {
        updateTimeState(event && event.detail);
    });

    on(window, 'ssg-scale-state', function (event) {
        updateScaleState(event && event.detail, true);
    });

    on(pauseButton, 'click', function (event) {
        blurButton(pauseButton, event);
        var time = getTimeApi();
        if (!time || typeof time.togglePause !== 'function') return;
        var paused = time.togglePause();
        if (typeof paused === 'boolean') updateTimeState({ paused: paused, speed: getCurrentSpeed(time) });
    });

    on(reverseButton, 'click', function (event) {
        var time = getTimeApi();
        if (time && typeof time.toggleReverse === 'function') time.toggleReverse();
        blurButton(reverseButton, event);
    });

    function getCurrentSpeed(time) {
        if (!time || typeof time.getState !== 'function') return NaN;
        var state = time.getState();
        return state && Number(state.speed);
    }

    on(speedStepChip, 'click', function (event) {
        blurButton(speedStepChip, event);
        var time = getTimeApi();
        if (!time || typeof time.setSpeed !== 'function') return;
        var current = getCurrentSpeed(time);
        var sign = isFinite(current) && current < 0 ? -1 : 1;
        var absCur = isFinite(current) ? Math.abs(current) : 1;
        var nextMag = MOBILE_SPEED_CYCLE[0];
        for (var i = 0; i < MOBILE_SPEED_CYCLE.length; i++) {
            if (MOBILE_SPEED_CYCLE[i] > absCur + 0.001) {
                nextMag = MOBILE_SPEED_CYCLE[i];
                break;
            }
        }
        var nextSigned = sign * nextMag;
        time.setSpeed(nextSigned);
        showViewportToast(translate('misc.speedToast', '⏱ 时间倍速 {speed}', { speed: formatSpeedBadge(nextSigned) }), {
            durationMs: 900
        });
    });

    if (speedGroup && typeof speedGroup.querySelectorAll === 'function') {
        var speedButtons = speedGroup.querySelectorAll('button[data-speed]');
        for (var i = 0; i < speedButtons.length; i++) {
            on(speedButtons[i], 'click', function (event) {
                var button = event && event.currentTarget ? event.currentTarget : null;
                blurButton(button, event);
                var time = getTimeApi();
                if (!time || typeof time.setSpeed !== 'function' || !button) return;
                var speed = Number(button.getAttribute('data-speed'));
                if (!isFinite(speed)) return;
                var currentSpeed = getCurrentSpeed(time);
                var signedSpeed = isFinite(currentSpeed) && currentSpeed < 0 ? -Math.abs(speed) : Math.abs(speed);
                time.setSpeed(signedSpeed);
            });
        }
    }

    if (scaleGroup && typeof scaleGroup.querySelectorAll === 'function') {
        var scaleButtons = scaleGroup.querySelectorAll('button[data-scale]');
        for (var scaleIndex = 0; scaleIndex < scaleButtons.length; scaleIndex++) {
            on(scaleButtons[scaleIndex], 'click', function (event) {
                var button = event && event.currentTarget ? event.currentTarget : null;
                blurButton(button, event);
                if (!button) return;
                var mode = button.getAttribute('data-scale');
                if (mode !== 'stylized' && mode !== 'real') return;
                var scale = getScaleApi();
                if (scale && typeof scale.setMode === 'function') scale.setMode(mode);
            });
        }
    }

    // ========== 星历日期面板事件 ==========
    on(simDate, 'click', function (event) {
        blurButton(simDate, event);
        if (!simDate || !datePopover) return;
        var nextOpen = simDate.getAttribute('aria-expanded') !== 'true';
        if (nextOpen) {
            setPopoverOpen(toursWrap, toursToggle, toursPopover, false);
            if (dateInput && simDate.textContent) dateInput.value = simDate.textContent.trim();
        }
        setPopoverOpen(dateWrap, simDate, datePopover, nextOpen);
    });

    on(dateGoButton, 'click', function (event) {
        blurButton(dateGoButton, event);
        if (dateInput && dateInput.value) jumpToEpochDate(dateInput.value, false);
    });

    on(dateInput, 'keydown', function (event) {
        if (event && event.key === 'Enter' && dateInput.value) {
            event.preventDefault();
            jumpToEpochDate(dateInput.value, false);
        }
    });

    on(dateTodayButton, 'click', function (event) {
        blurButton(dateTodayButton, event);
        var todayIso = new Date().toISOString().slice(0, 10);
        jumpToEpochDate(todayIso, false);
    });

    on(dateBirthdayButton, 'click', function (event) {
        blurButton(dateBirthdayButton, event);
        var saved = null;
        try { saved = localStorage.getItem('ssg-birthday'); } catch (e) { saved = null; }
        if (dateInput && dateInput.value && dateInput.value !== (simDate && simDate.textContent)) {
            jumpToEpochDate(dateInput.value, true);
            return;
        }
        if (saved) {
            jumpToEpochDate(saved, false);
            return;
        }
        if (dateInput) {
            dateInput.focus();
            if (typeof dateInput.showPicker === 'function') {
                try { dateInput.showPicker(); } catch (e) { /* ignore */ }
            }
        }
    });

    if (datePopover && typeof datePopover.querySelectorAll === 'function') {
        var presetBtns = datePopover.querySelectorAll('button[data-epoch-date]');
        for (var pIdx = 0; pIdx < presetBtns.length; pIdx++) {
            on(presetBtns[pIdx], 'click', function (event) {
                var btn = event && event.currentTarget ? event.currentTarget : null;
                blurButton(btn, event);
                if (btn) jumpToEpochDate(btn.getAttribute('data-epoch-date'), false);
            });
        }
    }

    // ========== 手势启用（兼容首屏移除 gesture.js 后的按需懒加载与 Wave 2 代理桩）==========
    function syncHudPolling() {
        var shouldPoll = lastGestureEnabled && !(document && document.hidden);
        if (shouldPoll && hudTimer === null) {
            hudTimer = window.setInterval(updateGestureHud, 100);
        } else if (!shouldPoll && hudTimer !== null) {
            window.clearInterval(hudTimer);
            hudTimer = null;
        }
    }

    function syncGestureLoadBar(detail) {
        if (!gestureLoadTrack || !gestureLoadBar) return;
        if (!lastGestureLoading) {
            gestureLoadTrack.hidden = true;
            gestureLoadBar.style.width = '0%';
            gestureLoadTrack.setAttribute('aria-valuenow', '0');
            return;
        }
        var progress = detail && typeof detail.progress === 'number' && isFinite(detail.progress)
            ? Math.max(2, Math.min(100, detail.progress))
            : 4;
        gestureLoadTrack.hidden = false;
        gestureLoadBar.style.width = progress + '%';
        gestureLoadTrack.setAttribute('aria-valuenow', String(Math.round(progress)));
    }

    function updateGestureState(detail) {
        if (!detail || typeof detail !== 'object') return;
        var enabled = detail.enabled === true;
        lastGestureEnabled = enabled;
        if (typeof detail.reason === 'string') lastGestureReason = detail.reason;
        lastGestureLoading = detail.loading === true;
        lastHudFastKey = null;
        syncGesturePanelAppearance(detail);
        syncGestureLoadBar(detail);
        syncCoachmarkDom();
        syncHudPolling();
        updateGestureHud();
        if (!gestureButton) return;
        gestureButton.textContent = enabled
            ? translate('controls.gestureOff', '关闭手势')
            : translate('controls.gestureOn', '启用手势');
        gestureButton.setAttribute('aria-pressed', enabled ? 'true' : 'false');
        // 首屏懒加载 gesture.js：绝不因 window.ssgGesture 尚未加载而把按钮置为 disabled
        gestureButton.disabled = lastGestureLoading;
    }

    on(window, 'ssg-gesture-state', function (event) {
        updateGestureState(event && event.detail);
    });

    on(gestureButton, 'click', function (event) {
        blurButton(gestureButton, event);
        var proxy = window.SSG && window.SSG.gesture ? window.SSG.gesture : null;
        var direct = window.ssgGesture || null;
        var enabled = false;
        try {
            if (direct && typeof direct.isEnabled === 'function') enabled = direct.isEnabled() === true;
            else if (proxy && typeof proxy.isEnabled === 'function') enabled = proxy.isEnabled() === true;
        } catch (error) { enabled = false; }

        if (enabled) {
            if (direct && typeof direct.disable === 'function') direct.disable();
            else if (proxy && typeof proxy.disable === 'function') proxy.disable();
            return;
        }

        gestureButton.disabled = true;
        var finishUnlock = function () {
            if (gestureButton) gestureButton.disabled = lastGestureLoading;
        };

        // 优先走 window.ssgGesture；若首屏尚未加载则先走 SSG.gesture.enable 代理桩，仍未加载时动态 import('./gesture.js')
        if (direct && typeof direct.enable === 'function') {
            Promise.resolve(direct.enable()).then(finishUnlock, finishUnlock);
            return;
        }
        var tryProxy = proxy && typeof proxy.enable === 'function'
            ? Promise.resolve(proxy.enable())
            : Promise.resolve(false);
        tryProxy.then(function (ok) {
            if (ok || window.ssgGesture) {
                finishUnlock();
                return;
            }
            return import('./gesture.js').then(function () {
                if (window.ssgGesture && typeof window.ssgGesture.enable === 'function') {
                    return window.ssgGesture.enable();
                }
            });
        }).then(finishUnlock, finishUnlock);
    });

    // ========== 奇观导览 / 巡航 / 比大小 / 声景 / 体感 / 截图 / 分享 / 全屏 ==========
    function syncTourButtons(activeId) {
        var active = Boolean(activeId);
        if (toursToggle) {
            toursToggle.classList.toggle('is-active', active);
        }
        if (!toursPopover || typeof toursPopover.querySelectorAll !== 'function') return;
        var opts = toursPopover.querySelectorAll('button[data-tour]');
        for (var i = 0; i < opts.length; i++) {
            var isCur = active && opts[i].getAttribute('data-tour') === activeId;
            opts[i].classList.toggle('is-active', isCur);
            opts[i].setAttribute('aria-pressed', isCur ? 'true' : 'false');
        }
    }

    on(toursToggle, 'click', function (event) {
        blurButton(toursToggle, event);
        if (!toursToggle || !toursPopover) return;
        var nextOpen = toursToggle.getAttribute('aria-expanded') !== 'true';
        if (nextOpen) {
            setPopoverOpen(dateWrap, simDate, datePopover, false);
            setMoreDrawerOpen(false);
        }
        setPopoverOpen(toursWrap, toursToggle, toursPopover, nextOpen);
    });

    if (toursPopover && typeof toursPopover.querySelectorAll === 'function') {
        var tourBtns = toursPopover.querySelectorAll('button[data-tour]');
        for (var tIdx = 0; tIdx < tourBtns.length; tIdx++) {
            on(tourBtns[tIdx], 'click', function (event) {
                var btn = event && event.currentTarget ? event.currentTarget : null;
                blurButton(btn, event);
                if (!btn) return;
                var tourId = btn.getAttribute('data-tour');
                setPopoverOpen(toursWrap, toursToggle, toursPopover, false);
                if (!tourId) return;
                var toursApi = window.SSG && window.SSG.tours ? window.SSG.tours : null;
                if (bannerState.tour && bannerState.tour.active && bannerState.tour.id === tourId) {
                    if (toursApi) {
                        if (typeof toursApi.stop === 'function') toursApi.stop();
                        else if (typeof toursApi.stopTour === 'function') toursApi.stopTour();
                    }
                    return;
                }
                if (toursApi) {
                    if (typeof toursApi.start === 'function') toursApi.start(tourId);
                    else if (typeof toursApi.startTour === 'function') toursApi.startTour(tourId);
                }
            });
        }
    }

    on(window, 'ssg-tour-state', function (event) {
        var detail = event && event.detail ? event.detail : null;
        if (detail && detail.active) {
            bannerState.tour = detail;
            syncTourButtons(detail.id);
        } else {
            bannerState.tour = null;
            syncTourButtons(null);
        }
        renderViewportBanner();
    });

    on(window, 'ssg-fly-state', function (event) {
        var detail = event && event.detail;
        bannerState.fly = Boolean(detail && (detail.active || detail.enabled || detail.mode === 'fly'));
        renderViewportBanner();
    });

    function updateToggleVisual(btn, active) {
        if (!btn) return;
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        if (btn.classList) btn.classList.toggle('is-active', active);
    }

    on(compareButton, 'click', function (event) {
        blurButton(compareButton, event);
        if (window.SSG && window.SSG.compare && typeof window.SSG.compare.toggle === 'function') {
            window.SSG.compare.toggle();
        } else if (window.SSG && window.SSG.tours && typeof window.SSG.tours.toggleCompareMode === 'function') {
            window.SSG.tours.toggleCompareMode();
        }
        setMoreDrawerOpen(false);
    });

    on(window, 'ssg-compare-state', function (event) {
        var enabled = Boolean(event && event.detail && event.detail.enabled);
        bannerState.compare = enabled;
        updateToggleVisual(compareButton, enabled);
        renderViewportBanner();
    });

    function syncAudioButton(enabled) {
        if (!audioButton) return;
        updateToggleVisual(audioButton, enabled);
        audioButton.textContent = enabled
            ? translate('controls.audioOn', '🔊 声景')
            : translate('controls.audioOff', '🔇 声景');
    }

    on(audioButton, 'click', function (event) {
        blurButton(audioButton, event);
        if (window.SSG && window.SSG.audio && typeof window.SSG.audio.toggle === 'function') {
            var next = window.SSG.audio.toggle();
            if (typeof next === 'boolean') syncAudioButton(next);
        }
    });

    on(window, 'ssg-audio-state', function (event) {
        syncAudioButton(Boolean(event && event.detail && event.detail.enabled));
    });

    function syncGyroVisibility() {
        if (!gyroButton) return;
        var apiSupported = Boolean(
            window.SSG &&
            window.SSG.gyro &&
            typeof window.SSG.gyro.isSupported === 'function' &&
            window.SSG.gyro.isSupported()
        );
        var coarseMobile = Boolean(
            window.matchMedia &&
            window.matchMedia('(pointer: coarse)').matches &&
            typeof window.DeviceOrientationEvent !== 'undefined'
        );
        gyroButton.hidden = !(apiSupported || coarseMobile);
    }

    on(gyroButton, 'click', function (event) {
        blurButton(gyroButton, event);
        if (window.SSG && window.SSG.gyro && typeof window.SSG.gyro.toggle === 'function') {
            window.SSG.gyro.toggle();
        }
    });

    on(window, 'ssg-gyro-state', function (event) {
        updateToggleVisual(gyroButton, Boolean(event && event.detail && event.detail.enabled));
    });

    on(window, 'ssg-toast', function (event) {
        var detail = event && event.detail;
        if (!detail) return;
        var msg = detail.key ? translate(detail.key, detail.message || '', detail.vars) : detail.message;
        if (msg) {
            showViewportToast(msg, {
                durationMs: detail.durationMs || 950,
                warn: Boolean(detail.warn)
            });
        }
    });

    function updateCruiseState(enabled) {
        updateToggleVisual(cruiseButton, enabled === true);
    }

    function updateFullscreenState() {
        if (!fullscreenButton) return;
        var supported = Boolean(document.fullscreenEnabled);
        // iOS Safari 等不支持 Fullscreen API 的环境直接隐藏按钮，不占控制栏空间
        fullscreenButton.hidden = !supported;
        var active = Boolean(document.fullscreenElement);
        updateToggleVisual(fullscreenButton, active);
    }

    function downloadBlob(blob) {
        var stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        var url = URL.createObjectURL(blob);
        var link = document.createElement('a');
        link.href = url;
        link.download = 'solar-system-' + stamp + '.png';
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(function () {
            URL.revokeObjectURL(url);
        }, 1000);
    }

    function takeScreenshot() {
        if (!window.SSG || typeof window.SSG.capture !== 'function') return;
        if (screenshotButton) screenshotButton.disabled = true;
        window.SSG.capture()
            .then(function (blob) {
                if (blob) {
                    downloadBlob(blob);
                    showViewportToast(translate('controls.screenshotDone', '📸 已保存当前画面截图'));
                } else {
                    showViewportToast(translate('controls.screenshotFailed', '截图失败，请稍后重试'), { warn: true });
                }
            })
            .catch(function () {
                showViewportToast(translate('controls.screenshotFailed', '截图失败，请稍后重试'), { warn: true });
            })
            .then(function () {
                if (screenshotButton) screenshotButton.disabled = false;
            });
    }

    on(cruiseButton, 'click', function (event) {
        blurButton(cruiseButton, event);
        var enabled = window.SSG && window.SSG.cruise && typeof window.SSG.cruise.toggle === 'function'
            ? window.SSG.cruise.toggle() === true
            : false;
        updateCruiseState(enabled);
        setMoreDrawerOpen(false);
    });

    on(window, 'ssg-cruise-state', function (event) {
        updateCruiseState(event && event.detail && event.detail.enabled);
    });

    function copyTextToClipboard(text) {
        if (navigator && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            return navigator.clipboard.writeText(text).then(function () { return true; }).catch(function () {
                return fallbackCopyText(text);
            });
        }
        return Promise.resolve(fallbackCopyText(text));
    }

    function fallbackCopyText(text) {
        try {
            var area = document.createElement('textarea');
            area.value = text;
            area.setAttribute('readonly', 'readonly');
            area.style.position = 'fixed';
            area.style.opacity = '0';
            area.style.pointerEvents = 'none';
            document.body.appendChild(area);
            area.select();
            var ok = document.execCommand('copy');
            area.remove();
            return Boolean(ok);
        } catch (error) {
            return false;
        }
    }

    function shareCurrentView() {
        var url = window.SSG && typeof window.SSG.getShareUrl === 'function'
            ? window.SSG.getShareUrl()
            : window.location.href;
        copyTextToClipboard(url).then(function (copied) {
            if (!copied) {
                showViewportToast(
                    translate('controls.shareFailed', '复制链接失败，请手动复制地址栏'),
                    { warn: true, durationMs: 2400 }
                );
                return;
            }
            announceSr(translate('controls.shareCopied', '✓ 已复制'));
            if (!shareButton) return;
            if (shareFeedbackTimer !== null) {
                clearTimeout(shareFeedbackTimer);
                shareFeedbackTimer = null;
            }
            shareButton.textContent = translate('controls.shareCopied', '✓ 已复制');
            if (shareButton.classList) shareButton.classList.add('is-active');
            shareFeedbackTimer = window.setTimeout(function () {
                shareFeedbackTimer = null;
                if (shareButton.classList) shareButton.classList.remove('is-active');
                shareButton.textContent = translate('controls.share', '分享');
            }, 1600);
        });
    }

    on(screenshotButton, 'click', function (event) {
        blurButton(screenshotButton, event);
        takeScreenshot();
    });

    on(shareButton, 'click', function (event) {
        blurButton(shareButton, event);
        shareCurrentView();
    });

    on(fullscreenButton, 'click', function (event) {
        blurButton(fullscreenButton, event);
        if (window.SSG && window.SSG.fullscreen && typeof window.SSG.fullscreen.toggle === 'function') {
            window.SSG.fullscreen.toggle().then(updateFullscreenState, updateFullscreenState);
        }
    });

    on(document, 'fullscreenchange', updateFullscreenState);

    // ========== 首屏加载进度条 ==========
    on(window, 'ssg-load-progress', function (event) {
        var detail = event && event.detail;
        if (!detail || !loadingBar || !loadingText) return;
        if (loading && loading.dataset && loading.dataset.message === '1') return;
        var loaded = Number(detail.loaded);
        var total = Number(detail.total);
        if (!isFinite(loaded) || !isFinite(total) || total <= 0) return;
        var progress = Math.max(0, Math.min(100, (loaded / total) * 100));
        loadingState = { loaded: loaded, total: total, done: false };
        loadingBar.style.width = progress + '%';
        if (loadingTrack) loadingTrack.setAttribute('aria-valuenow', String(Math.round(progress)));
        loadingText.textContent = translate('loading.progress', '加载资源 {loaded}/{total}…', {
            loaded: loaded,
            total: total
        });
        if (loading) {
            if (loading.classList) loading.classList.remove('is-hiding');
            loading.style.display = 'block';
        }
    });

    on(window, 'ssg-load-done', function () {
        loadingState = { done: true };
        ensureExtraNavBodies();
        syncGyroVisibility();
        if (loading && loading.dataset && loading.dataset.message === '1') return;
        if (loadingBar) loadingBar.style.width = '100%';
        if (loadingTrack) loadingTrack.setAttribute('aria-valuenow', '100');
        if (loadingText) loadingText.textContent = translate('loading.done', '完成');
        if (loading) {
            window.setTimeout(function () {
                if (loading && (!loading.dataset || loading.dataset.message !== '1')) {
                    if (loading.classList) loading.classList.add('is-hiding');
                }
            }, 140);
            window.setTimeout(function () {
                if (loading && (!loading.dataset || loading.dataset.message !== '1')) {
                    loading.style.display = 'none';
                    if (loading.classList) loading.classList.remove('is-hiding');
                }
            }, 420);
        }
    });

    // ========== 弹出菜单、更多抽屉、Escape 拦截归还焦点与 focusout 自动收起 ==========
    function setPopoverOpen(container, toggle, list, open) {
        if (!toggle || !list) return;
        toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        list.hidden = !open;
        if (container && container.classList) {
            container.classList.toggle('is-collapsed', !open);
        }
    }

    function isMoreDrawerOpen() {
        return Boolean(secondaryDrawer && secondaryDrawer.classList && secondaryDrawer.classList.contains('is-open'));
    }

    function setMoreDrawerOpen(open) {
        if (!secondaryDrawer || !moreToggle) return;
        secondaryDrawer.classList.toggle('is-open', Boolean(open));
        moreToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        moreToggle.classList.toggle('is-active', Boolean(open));
        if (!open) {
            setPopoverOpen(dateWrap, simDate, datePopover, false);
        }
        syncControlsHeight();
    }

    on(moreToggle, 'click', function (event) {
        blurButton(moreToggle, event);
        var nextOpen = !isMoreDrawerOpen();
        if (nextOpen) {
            setPopoverOpen(toursWrap, toursToggle, toursPopover, false);
        }
        setMoreDrawerOpen(nextOpen);
    });

    on(helpToggle, 'click', function (event) {
        blurButton(helpToggle, event);
        if (!helpToggle || !helpList) return;
        var nextOpen = helpToggle.getAttribute('aria-expanded') !== 'true';
        if (nextOpen) setPopoverOpen(planetNav, planetNavToggle, planetNavList, false);
        setPopoverOpen(help, helpToggle, helpList, nextOpen);
    });

    on(gesturePanelHelp, 'click', function (event) {
        blurButton(gesturePanelHelp, event);
        if (!helpToggle || !helpList) return;
        var nextOpen = helpList.hidden;
        if (nextOpen) setPopoverOpen(planetNav, planetNavToggle, planetNavList, false);
        setPopoverOpen(help, helpToggle, helpList, nextOpen);
    });

    // 动态向 #planet-nav-list 追加 state.extraBodies（冥王星 Pluto 与哈雷彗星 Halley），不破坏 index.html 静态契约
    function ensureExtraNavBodies() {
        if (extraNavRendered || !planetNavList) return;
        var items = EXTRA_NAV_BODIES;
        for (var i = 0; i < items.length; i++) {
            var entry = items[i];
            if (planetNavList.querySelector('button[data-target="' + entry.name + '"]')) continue;
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.setAttribute('data-target', entry.name);
            btn.setAttribute('data-i18n', entry.key);
            btn.textContent = translate(entry.key, entry.name);
            planetNavList.appendChild(btn);
        }
        extraNavRendered = true;
    }

    on(planetNavToggle, 'click', function (event) {
        blurButton(planetNavToggle, event);
        if (!planetNavToggle || !planetNavList) return;
        ensureExtraNavBodies();
        var nextOpen = planetNavToggle.getAttribute('aria-expanded') !== 'true';
        if (nextOpen) setPopoverOpen(help, helpToggle, helpList, false);
        setPopoverOpen(planetNav, planetNavToggle, planetNavList, nextOpen);
    });

    function updateFocusedNavTarget(targetName) {
        if (!planetNavList || typeof planetNavList.querySelectorAll !== 'function') return;
        ensureExtraNavBodies();
        var navButtons = planetNavList.querySelectorAll('button[data-target]');
        for (var i = 0; i < navButtons.length; i++) {
            var btn = navButtons[i];
            var active = Boolean(targetName) && btn.getAttribute('data-target') === targetName;
            if (active) {
                btn.classList.add('is-active');
                btn.setAttribute('aria-current', 'true');
            } else {
                btn.classList.remove('is-active');
                btn.removeAttribute('aria-current');
            }
        }
    }

    function closeAnyOpenOverlayAndRestoreFocus() {
        if (datePopover && !datePopover.hidden) {
            setPopoverOpen(dateWrap, simDate, datePopover, false);
            if (simDate && typeof simDate.focus === 'function') simDate.focus();
            return true;
        }
        if (toursPopover && !toursPopover.hidden) {
            setPopoverOpen(toursWrap, toursToggle, toursPopover, false);
            if (toursToggle && typeof toursToggle.focus === 'function') toursToggle.focus();
            return true;
        }
        if (isMoreDrawerOpen()) {
            setMoreDrawerOpen(false);
            if (moreToggle && typeof moreToggle.focus === 'function') moreToggle.focus();
            return true;
        }
        if (planetNavList && !planetNavList.hidden) {
            setPopoverOpen(planetNav, planetNavToggle, planetNavList, false);
            if (planetNavToggle && typeof planetNavToggle.focus === 'function') planetNavToggle.focus();
            return true;
        }
        if (helpList && !helpList.hidden) {
            setPopoverOpen(help, helpToggle, helpList, false);
            var backBtn = helpToggle && helpToggle.offsetParent !== null ? helpToggle : gesturePanelHelp;
            if (backBtn && typeof backBtn.focus === 'function') backBtn.focus();
            return true;
        }
        return false;
    }

    function closeAllPopovers() {
        setPopoverOpen(planetNav, planetNavToggle, planetNavList, false);
        setPopoverOpen(help, helpToggle, helpList, false);
        setPopoverOpen(toursWrap, toursToggle, toursPopover, false);
        setPopoverOpen(dateWrap, simDate, datePopover, false);
        setMoreDrawerOpen(false);
    }

    on(document, 'pointerdown', function (event) {
        var target = event && event.target;
        if (!target) return;
        var inTopRight = topRightTools && typeof topRightTools.contains === 'function' && topRightTools.contains(target);
        var inPanelHelp = gesturePanelHelp && (gesturePanelHelp === target || (gesturePanelHelp.contains && gesturePanelHelp.contains(target)));
        if (!inTopRight && !inPanelHelp) {
            setPopoverOpen(planetNav, planetNavToggle, planetNavList, false);
            setPopoverOpen(help, helpToggle, helpList, false);
        }
        if (toursWrap && typeof toursWrap.contains === 'function' && !toursWrap.contains(target)) {
            setPopoverOpen(toursWrap, toursToggle, toursPopover, false);
        }
        if (dateWrap && typeof dateWrap.contains === 'function' && !dateWrap.contains(target)) {
            setPopoverOpen(dateWrap, simDate, datePopover, false);
        }
        if (controls && typeof controls.contains === 'function' && !controls.contains(target) && isMoreDrawerOpen()) {
            setMoreDrawerOpen(false);
        }
    });

    // 键盘焦点移出弹出层容器时自动收起
    on(topRightTools, 'focusout', function (event) {
        var next = event && event.relatedTarget;
        if (!next || !topRightTools || !topRightTools.contains(next)) {
            setPopoverOpen(planetNav, planetNavToggle, planetNavList, false);
            setPopoverOpen(help, helpToggle, helpList, false);
        }
    });

    on(toursWrap, 'focusout', function (event) {
        var next = event && event.relatedTarget;
        if (!next || !toursWrap || !toursWrap.contains(next)) {
            setPopoverOpen(toursWrap, toursToggle, toursPopover, false);
        }
    });

    on(dateWrap, 'focusout', function (event) {
        var next = event && event.relatedTarget;
        if (!next || !dateWrap || !dateWrap.contains(next)) {
            setPopoverOpen(dateWrap, simDate, datePopover, false);
        }
    });

    // Escape 捕获阶段优先拦截：有已展开浮层时仅收起浮层并归还焦点，彻底阻止穿透触发 input.js 的 resetView()
    if (typeof window.addEventListener === 'function') {
        window.addEventListener('keydown', function (event) {
            if (event && event.key === 'Escape') {
                if (closeAnyOpenOverlayAndRestoreFocus()) {
                    event.preventDefault();
                    event.stopImmediatePropagation();
                }
            }
        }, true);
    }

    // 事件委托处理 #planet-nav-list（含动态渲染的冥王星与哈雷彗星），点击后全端自动收起菜单
    on(planetNavList, 'click', function (event) {
        var button = event && event.target && event.target.closest
            ? event.target.closest('button[data-target]')
            : null;
        if (!button) return;
        blurButton(button, event);
        var target = button.getAttribute('data-target');
        if (!target) return;
        if (window.SSG && window.SSG.cruise && typeof window.SSG.cruise.disable === 'function') {
            window.SSG.cruise.disable();
        }
        if (window.SSG && window.SSG.camera && typeof window.SSG.camera.focusByName === 'function') {
            window.SSG.camera.focusByName(target);
        }
        // 全端选星后统一自动收起菜单，避免遮挡场景与详情卡
        setPopoverOpen(planetNav, planetNavToggle, planetNavList, false);
    });

    on(window, 'ssg-focus-state', function (event) {
        updateFocusedNavTarget(event && event.detail ? event.detail.name : null);
    });

    // ========== 双语动态刷新 ==========
    function updateLanguageButton() {
        if (!langButton) return;
        langButton.textContent = translate('controls.lang', 'EN');
        langButton.setAttribute('title', translate('controls.langTitle', '切换语言 / Switch language'));
    }

    function refreshLanguageState() {
        lastHudFastKey = null;
        lastHudSnapshot = null;
        if (lastTimeState) updateTimeState(lastTimeState);
        else readInitialTimeState();
        updateGestureState({ enabled: lastGestureEnabled, loading: lastGestureLoading, reason: lastGestureReason });
        updateLanguageButton();
        syncAudioButton(Boolean(audioButton && audioButton.getAttribute('aria-pressed') === 'true'));
        renderViewportBanner();
        if (shareButton && shareFeedbackTimer !== null) {
            shareButton.textContent = translate('controls.shareCopied', '✓ 已复制');
        }
        if (
            loading &&
            loading.style.display !== 'none' &&
            (!loading.dataset || loading.dataset.message !== '1') &&
            loadingState &&
            loadingText
        ) {
            loadingText.textContent = loadingState.done
                ? translate('loading.done', '完成')
                : translate('loading.progress', '加载资源 {loaded}/{total}…', loadingState);
        }
        updateGestureHud();
        syncControlsHeight();
    }

    on(langButton, 'click', function (event) {
        try {
            var i18n = window.SSG_I18N;
            if (i18n && typeof i18n.setLang === 'function' && typeof i18n.otherLang === 'function') {
                i18n.setLang(i18n.otherLang());
            }
        } catch (error) { /* no-op */ }
        blurButton(langButton, event);
    });

    on(window, 'ssg-lang-state', refreshLanguageState);

    on(document, 'visibilitychange', function () {
        syncHudPolling();
        if (!document.hidden) {
            lastHudFastKey = null;
            updateGestureHud();
        }
    });

    // 初始化同步
    readInitialTimeState();
    readInitialScaleState();
    updateCruiseState(false);
    updateFullscreenState();
    syncAudioButton(false);
    syncGyroVisibility();
    updateGestureState({ enabled: lastGestureEnabled });
    updateLanguageButton();
    updateGestureHud();
    syncHudPolling();
    syncControlsHeight();
    closeAllPopovers();

    // 注册 PWA Service Worker：延后至首屏场景加载完成（window.__ssgSceneLoaded / ssg-load-done）后的空闲期，绝不抢占 3M 首屏贴图带宽
    try {
        var swOptOut = new URLSearchParams(window.location.search).get('nosw') === '1';
        var proto = window.location && window.location.protocol;
        if (!swOptOut && (proto === 'http:' || proto === 'https:') && navigator && 'serviceWorker' in navigator) {
            var swRegistered = false;
            var scheduleSw = function () {
                if (swRegistered) return;
                swRegistered = true;
                var doRegister = function () {
                    navigator.serviceWorker.register('./sw.js').catch(function () { /* ignore */ });
                };
                if (typeof window.requestIdleCallback === 'function') {
                    window.requestIdleCallback(doRegister, { timeout: 4000 });
                } else {
                    window.setTimeout(doRegister, 1200);
                }
            };
            if (window.__ssgSceneLoaded) {
                scheduleSw();
            } else {
                on(window, 'ssg-load-done', scheduleSw);
            }
        }
    } catch (error) { /* no-op */ }
}());

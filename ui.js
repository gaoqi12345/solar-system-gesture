(function () {
    'use strict';

    // ?debug=1 时保留 gesture.js 的调试状态栏（HUD 有内容时也不隐藏，便于调参）
    var debugMode = new URLSearchParams(window.location.search).get('debug') === '1';

    // UI is intentionally independent from the renderer and gesture module.
    // The other scripts may load in a different order, so every integration is
    // discovered at the moment it is used.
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
                    // A missing or partially loaded integration must never
                    // interrupt the render loop or produce an uncaught error.
                }
            });
        } catch (error) {
            // Ignore unavailable DOM implementations (useful for smoke tests).
        }
    }

    function blurButton(button, event) {
        if (!button || typeof button.blur !== 'function') return;
        // 键盘激活（detail === 0）保留焦点以支持无障碍导航；指针点击后失焦防止空格键同时触发按钮与暂停快捷键
        if (event && typeof event.detail === 'number' && event.detail === 0) return;
        try { button.blur(); } catch (error) { /* no-op */ }
    }

    function translate(key, fallback, vars) {
        try {
            var i18n = window.SSG_I18N;
            if (i18n && typeof i18n.t === 'function') return i18n.t(key, vars);
        } catch (error) {
            // Use the original Chinese copy when i18n is not available.
        }
        if (!vars) return fallback;
        return fallback.replace(/\{(\w+)\}/g, function (match, name) {
            return Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match;
        });
    }

    function getTimeApi() {
        try {
            var ssg = window.SSG;
            return ssg && ssg.time ? ssg.time : null;
        } catch (error) {
            return null;
        }
    }

    var pauseButton = get('time-pause');
    var reverseButton = get('time-reverse');
    var simDate = get('sim-date');
    var speedGroup = get('time-speed');
    var scaleGroup = get('scale-toggle');
    var gestureButton = get('gesture-toggle');
    var cruiseButton = get('cruise-toggle');
    var screenshotButton = get('screenshot-toggle');
    var shareButton = get('share-toggle');
    var fullscreenButton = get('fullscreen-toggle');
    var langButton = get('lang-toggle');
    var controls = get('controls');
    var loading = get('loading');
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
    var lastGestureEnabled = false;
    var lastGestureReason = 'init';
    var lastGestureLoading = false;
    var loadingState = null;
    var hudTimer = null;
    var lastHudSnapshot = null;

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
            var icon = '⏳';
            var label = translate('hud.notReady', '手势未就绪');
            var dim = true;
            var confidence = 0;
            var actualGesture = false;

            if (state && state.ready === true) {
                var gestureApi = getGestureApi();
                var disabled = false;
                var running = false;
                if (gestureApi && typeof gestureApi.isEnabled === 'function') {
                    try {
                        running = gestureApi.isEnabled() === true;
                        disabled = !running;
                    } catch (error) {
                        disabled = false;
                        running = false;
                    }
                }

                if (disabled) {
                    icon = '⏸';
                    label = translate('hud.off', '手势已关闭');
                } else {
                    var hands = Number(state.hands);
                    if (hands === 0) {
                        icon = '🖐️';
                        label = translate('hud.noHands', '未检测到手');
                        actualGesture = running;
                    } else if (hands === 2) {
                        icon = '🖐️🖐️';
                        // 手机上的摄像头面板更窄，使用等义短句避免挤压置信度读数。
                        label = useCompactTwoHandLabel()
                            ? translate('hud.twoHandsShort', '双手缩放·调速')
                            : translate('hud.twoHands', '双手缩放 / 旋转调速');
                        dim = false;
                        actualGesture = running;
                    } else if (hands === 1) {
                        var type = state.gestureType;
                        var gestureLabels = {
                            fist: ['✊', translate('hud.rotate', '抓转')],
                            open: ['🖐️', translate('hud.release', '松手归位')],
                            point: ['☝️', translate('hud.forward', '前进')],
                            two: ['✌️', translate('hud.nextPlanet', '切换行星')],
                            thumbsUp: ['👍', translate('hud.reset', '重置视图')]
                        };
                        var mapped = gestureLabels[type];
                        icon = mapped ? mapped[0] : '❔';
                        label = mapped ? mapped[1] : translate('hud.recognizing', '识别中');
                        dim = false;
                        actualGesture = running;
                    } else {
                        icon = '❔';
                        label = translate('hud.recognizing', '识别中');
                    }
                }

                var rawConfidence = Number(state.confidence);
                confidence = isFinite(rawConfidence) ? Math.max(0, Math.min(1, rawConfidence)) : 0;
            }

            var confPercent = confidence > 0 ? Math.round(confidence * 100) : 0;
            var confTitle = translate('hud.confidence', '手势置信度');
            var hideStatus = actualGesture && !debugMode;
            var snapshot = icon + '|' + label + '|' + confPercent + '|' + (dim ? 1 : 0) + '|' + (hideStatus ? 1 : 0) + '|' + confTitle;
            if (snapshot === lastHudSnapshot) return;
            lastHudSnapshot = snapshot;

            gestureHudIcon.textContent = icon;
            gestureHudLabel.textContent = label;
            gestureHudConfFill.style.width = (confidence * 100) + '%';
            if (gestureHudConfText) {
                gestureHudConfText.textContent = confPercent > 0 ? confPercent + '%' : '--';
            }
            if (gestureHudConf) {
                gestureHudConf.setAttribute('title', confTitle);
            }
            setGestureStatusVisibility(hideStatus);
            if (gestureHud.classList) {
                if (dim) gestureHud.classList.add('is-dim');
                else gestureHud.classList.remove('is-dim');
            }
        } catch (error) {
            // The HUD is supplemental; a partial DOM or integration must not break UI controls.
        }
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
            if (reverseButton.classList) {
                if (reversing) reverseButton.classList.add('is-active');
                else reverseButton.classList.remove('is-active');
            }
            if (typeof reverseButton.setAttribute === 'function') {
                reverseButton.setAttribute('aria-pressed', reversing ? 'true' : 'false');
            }
        }

        updateSimDate(detail);

        if (!speedGroup || !isFinite(speed)) return;
        var speedButtons = speedGroup.querySelectorAll ? speedGroup.querySelectorAll('button[data-speed]') : [];
        for (var i = 0; i < speedButtons.length; i++) {
            var speedButton = speedButtons[i];
            var value = Number(speedButton.getAttribute('data-speed'));
            var active = isFinite(value) && Math.abs(value - Math.abs(speed)) < 0.000001;
            if (active) speedButton.classList.add('is-active');
            else speedButton.classList.remove('is-active');
            speedButton.setAttribute('aria-pressed', active ? 'true' : 'false');
        }
    }

    function updateSimDate(detail) {
        if (!simDate || !detail || typeof detail !== 'object') return;
        try {
            var simDays = Number(detail.simDays);
            if (!isFinite(simDays)) return;
            var date = new Date(Date.UTC(2026, 0, 1) + simDays * 86400000);
            var value = date.toISOString().slice(0, 10);
            if (simDate.textContent !== value) simDate.textContent = value;
        } catch (error) {
            // Ignore an invalid integration value and retain the last valid date.
        }
    }

    function readInitialTimeState() {
        var time = getTimeApi();
        if (!time || typeof time.getState !== 'function') return;
        try { updateTimeState(time.getState()); } catch (error) { /* no-op */ }
    }

    function getScaleApi() {
        try {
            var ssg = window.SSG;
            return ssg && ssg.scale ? ssg.scale : null;
        } catch (error) {
            return null;
        }
    }

    function updateScaleState(detail) {
        if (!detail || typeof detail !== 'object' || !scaleGroup) return;
        var mode = detail.mode;
        if (mode !== 'stylized' && mode !== 'real') return;

        var scaleButtons = scaleGroup.querySelectorAll ? scaleGroup.querySelectorAll('button[data-scale]') : [];
        for (var i = 0; i < scaleButtons.length; i++) {
            var scaleButton = scaleButtons[i];
            var active = scaleButton.getAttribute('data-scale') === mode;
            if (active) scaleButton.classList.add('is-active');
            else scaleButton.classList.remove('is-active');
            scaleButton.setAttribute('aria-pressed', active ? 'true' : 'false');
        }
    }

    function readInitialScaleState() {
        var scale = getScaleApi();
        if (!scale || typeof scale.getMode !== 'function') return;
        try { updateScaleState({ mode: scale.getMode() }); } catch (error) { /* no-op */ }
    }

    on(window, 'ssg-time-state', function (event) {
        updateTimeState(event && event.detail);
    });

    on(window, 'ssg-scale-state', function (event) {
        updateScaleState(event && event.detail);
    });

    on(pauseButton, 'click', function (event) {
        blurButton(event && event.currentTarget ? event.currentTarget : pauseButton, event);
        var time = getTimeApi();
        if (!time || typeof time.togglePause !== 'function') return;
        try {
            var paused = time.togglePause();
            if (typeof paused === 'boolean') updateTimeState({ paused: paused, speed: getCurrentSpeed(time) });
        } catch (error) { /* no-op */ }
    });

    on(reverseButton, 'click', function (event) {
        var time = getTimeApi();
        try {
            if (time && typeof time.toggleReverse === 'function') time.toggleReverse();
        } catch (error) { /* no-op */ }
        blurButton(event && event.currentTarget ? event.currentTarget : reverseButton, event);
    });

    function getCurrentSpeed(time) {
        if (!time || typeof time.getState !== 'function') return NaN;
        try {
            var state = time.getState();
            return state && Number(state.speed);
        } catch (error) {
            return NaN;
        }
    }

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
                // 倒放模式下切换倍速保持当前方向，不静默取消倒放
                var currentSpeed = getCurrentSpeed(time);
                var signedSpeed = isFinite(currentSpeed) && currentSpeed < 0 ? -Math.abs(speed) : Math.abs(speed);
                try { time.setSpeed(signedSpeed); } catch (error) { /* no-op */ }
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
                if (!scale || typeof scale.setMode !== 'function') return;
                try { scale.setMode(mode); } catch (error) { /* no-op */ }
            });
        }
    }

    function getGestureApi() {
        try { return window.ssgGesture || null; } catch (error) { return null; }
    }

    function syncHudPolling() {
        var shouldPoll = lastGestureEnabled && !(document && document.hidden);
        if (shouldPoll && hudTimer === null) {
            try {
                hudTimer = window.setInterval(updateGestureHud, 100);
            } catch (error) { /* no-op */ }
        } else if (!shouldPoll && hudTimer !== null) {
            try { window.clearInterval(hudTimer); } catch (error) { /* no-op */ }
            hudTimer = null;
        }
    }

    function syncGestureLoadBar(detail) {
        if (!gestureLoadTrack || !gestureLoadBar) return;
        if (!lastGestureLoading) {
            gestureLoadTrack.hidden = true;
            gestureLoadBar.style.width = '0%';
            return;
        }
        var progress = detail && typeof detail.progress === 'number' && isFinite(detail.progress)
            ? Math.max(2, Math.min(100, detail.progress))
            : 4;
        gestureLoadTrack.hidden = false;
        gestureLoadBar.style.width = progress + '%';
    }

    function updateGestureState(detail) {
        if (!detail || typeof detail !== 'object') return;
        var enabled = detail.enabled === true;
        lastGestureEnabled = enabled;
        if (typeof detail.reason === 'string') lastGestureReason = detail.reason;
        lastGestureLoading = detail.loading === true;
        syncGesturePanelAppearance(detail);
        syncGestureLoadBar(detail);
        syncHudPolling();
        updateGestureHud();
        if (!gestureButton) return;
        gestureButton.textContent = enabled
            ? translate('controls.gestureOff', '关闭手势')
            : translate('controls.gestureOn', '启用手势');
        gestureButton.setAttribute('aria-pressed', enabled ? 'true' : 'false');
        // A URL opt-out is not a lock: the user can explicitly enable it.
        gestureButton.disabled = lastGestureLoading;
    }

    function updateGestureAvailability() {
        var api = getGestureApi();
        if (!gestureButton) return;
        gestureButton.disabled = lastGestureLoading || !(api && (typeof api.enable === 'function' || typeof api.disable === 'function'));
        if (!lastGestureLoading && api && typeof api.isEnabled === 'function') {
            try {
                updateGestureState({ enabled: api.isEnabled() === true, reason: lastGestureReason });
            } catch (error) { /* no-op */ }
        }
    }

    // ========== 巡航 / 截图 / 全屏 ==========
    function updateCruiseState(enabled) {
        if (!cruiseButton) return;
        var active = enabled === true;
        cruiseButton.setAttribute('aria-pressed', active ? 'true' : 'false');
        if (active) cruiseButton.classList.add('is-active');
        else cruiseButton.classList.remove('is-active');
    }

    function updateFullscreenState() {
        if (!fullscreenButton) return;
        var active = !!document.fullscreenElement;
        fullscreenButton.setAttribute('aria-pressed', active ? 'true' : 'false');
        if (active) fullscreenButton.classList.add('is-active');
        else fullscreenButton.classList.remove('is-active');
        fullscreenButton.disabled = !document.fullscreenEnabled;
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
                if (blob) downloadBlob(blob);
            })
            .catch(function (error) {
                console.warn('截图失败:', error);
            })
            .then(function () {
                if (screenshotButton) screenshotButton.disabled = false;
            });
    }

    on(window, 'ssg-gesture-state', function (event) {
        updateGestureState(event && event.detail);
        updateGestureAvailability();
    });

    on(gestureButton, 'click', function (event) {
        blurButton(event && event.currentTarget ? event.currentTarget : gestureButton, event);
        var api = getGestureApi();
        if (!api) return;
        var enabled = false;
        try {
            enabled = typeof api.isEnabled === 'function' && api.isEnabled() === true;
        } catch (error) { enabled = false; }

        try {
            if (enabled) {
                if (typeof api.disable === 'function') api.disable();
            } else if (typeof api.enable === 'function') {
                gestureButton.disabled = true;
                var result = api.enable();
                if (result && typeof result.then === 'function') {
                    result.then(function () {
                        updateGestureAvailability();
                    }, function () {
                        updateGestureAvailability();
                    });
                } else {
                    updateGestureAvailability();
                }
            }
        } catch (error) {
            updateGestureAvailability();
        }
    });

    on(cruiseButton, 'click', function (event) {
        blurButton(event && event.currentTarget ? event.currentTarget : cruiseButton, event);
        var enabled = false;
        try {
            enabled = window.SSG && window.SSG.cruise && typeof window.SSG.cruise.toggle === 'function'
                ? window.SSG.cruise.toggle() === true
                : false;
        } catch (error) { enabled = false; }
        updateCruiseState(enabled);
    });

    on(window, 'ssg-cruise-state', function (event) {
        updateCruiseState(event && event.detail && event.detail.enabled);
    });

    var shareFeedbackTimer = null;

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
        var url =
            window.SSG && typeof window.SSG.getShareUrl === 'function'
                ? window.SSG.getShareUrl()
                : window.location.href;
        copyTextToClipboard(url).then(function (copied) {
            if (!copied || !shareButton) return;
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
        blurButton(event && event.currentTarget ? event.currentTarget : screenshotButton, event);
        takeScreenshot();
    });

    on(shareButton, 'click', function (event) {
        blurButton(event && event.currentTarget ? event.currentTarget : shareButton, event);
        shareCurrentView();
    });

    on(fullscreenButton, 'click', function (event) {
        blurButton(event && event.currentTarget ? event.currentTarget : fullscreenButton, event);
        if (window.SSG && window.SSG.fullscreen && typeof window.SSG.fullscreen.toggle === 'function') {
            window.SSG.fullscreen.toggle().then(updateFullscreenState, updateFullscreenState);
        }
    });

    on(document, 'fullscreenchange', updateFullscreenState);

    on(window, 'ssg-load-progress', function (event) {
        var detail = event && event.detail;
        if (!detail || !loadingBar || !loadingText) return;
        if (loading && loading.dataset && loading.dataset.message === '1') return;
        var loaded = Number(detail.loaded);
        var total = Number(detail.total);
        if (!isFinite(loaded) || !isFinite(total) || total <= 0) return;
        var progress = Math.max(0, Math.min(100, loaded / total * 100));
        loadingState = { loaded: loaded, total: total, done: false };
        loadingBar.style.width = progress + '%';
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
        if (loading && loading.dataset && loading.dataset.message === '1') return;
        if (loadingBar) loadingBar.style.width = '100%';
        if (loadingText) loadingText.textContent = translate('loading.done', '完成');
        if (loading) {
            // 平滑淡出，消除先 none 再 block 的闪烁
            try {
                window.setTimeout(function () {
                    try {
                        if (!loading.dataset || loading.dataset.message !== '1') {
                            if (loading.classList) loading.classList.add('is-hiding');
                        }
                    } catch (error) { /* no-op */ }
                }, 140);
                window.setTimeout(function () {
                    try {
                        if (!loading.dataset || loading.dataset.message !== '1') {
                            loading.style.display = 'none';
                            if (loading.classList) loading.classList.remove('is-hiding');
                        }
                    } catch (error) { /* no-op */ }
                }, 420);
            } catch (error) { /* no-op */ }
        }
    });

    function setPopoverOpen(container, toggle, list, open) {
        if (!toggle || !list) return;
        toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        list.hidden = !open;
        if (container && container.classList) {
            if (open) container.classList.remove('is-collapsed');
            else container.classList.add('is-collapsed');
        }
    }

    on(helpToggle, 'click', function (event) {
        blurButton(event && event.currentTarget ? event.currentTarget : helpToggle, event);
        if (!helpToggle || !helpList) return;
        var nextOpen = helpToggle.getAttribute('aria-expanded') !== 'true';
        if (nextOpen) setPopoverOpen(planetNav, planetNavToggle, planetNavList, false);
        setPopoverOpen(help, helpToggle, helpList, nextOpen);
    });

    on(planetNavToggle, 'click', function (event) {
        blurButton(event && event.currentTarget ? event.currentTarget : planetNavToggle, event);
        if (!planetNavToggle || !planetNavList) return;
        var nextOpen = planetNavToggle.getAttribute('aria-expanded') !== 'true';
        if (nextOpen) setPopoverOpen(help, helpToggle, helpList, false);
        setPopoverOpen(planetNav, planetNavToggle, planetNavList, nextOpen);
    });

    function updateFocusedNavTarget(targetName) {
        if (!planetNavList || typeof planetNavList.querySelectorAll !== 'function') return;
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

    function closeAllPopovers() {
        setPopoverOpen(planetNav, planetNavToggle, planetNavList, false);
        setPopoverOpen(help, helpToggle, helpList, false);
    }

    on(document, 'pointerdown', function (event) {
        var target = event && event.target;
        if (!target || !topRightTools || typeof topRightTools.contains !== 'function') return;
        if (!topRightTools.contains(target)) {
            closeAllPopovers();
        }
    });

    on(window, 'keydown', function (event) {
        if (event && event.key === 'Escape') {
            closeAllPopovers();
        }
    });

    if (planetNavList && typeof planetNavList.querySelectorAll === 'function') {
        var navButtons = planetNavList.querySelectorAll('button[data-target]');
        for (var navIdx = 0; navIdx < navButtons.length; navIdx++) {
            on(navButtons[navIdx], 'click', function (event) {
                var button = event && event.currentTarget ? event.currentTarget : null;
                blurButton(button, event);
                if (!button) return;
                var target = button.getAttribute('data-target');
                if (!target) return;
                if (window.SSG && window.SSG.cruise && typeof window.SSG.cruise.disable === 'function') {
                    window.SSG.cruise.disable();
                }
                if (window.SSG && window.SSG.camera && typeof window.SSG.camera.focusByName === 'function') {
                    window.SSG.camera.focusByName(target);
                }
                if (window.matchMedia && window.matchMedia('(max-width: 768px)').matches) {
                    setPopoverOpen(planetNav, planetNavToggle, planetNavList, false);
                }
            });
        }
    }

    on(window, 'ssg-focus-state', function (event) {
        updateFocusedNavTarget(event && event.detail ? event.detail.name : null);
    });

    function updateLanguageButton() {
        if (!langButton) return;
        langButton.textContent = translate('controls.lang', 'EN');
        langButton.setAttribute('title', translate('controls.langTitle', '切换语言 / Switch language'));
    }

    function refreshLanguageState() {
        if (lastTimeState) updateTimeState(lastTimeState);
        else {
            readInitialTimeState();
            if (!lastTimeState && pauseButton) {
                updateTimeState({
                    paused: pauseButton.getAttribute('aria-pressed') === 'true',
                    speed: NaN
                });
            }
        }
        updateGestureState({ enabled: lastGestureEnabled });
        updateLanguageButton();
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
    }

    on(langButton, 'click', function (event) {
        var button = event && event.currentTarget ? event.currentTarget : langButton;
        try {
            var i18n = window.SSG_I18N;
            if (i18n && typeof i18n.setLang === 'function' && typeof i18n.otherLang === 'function') {
                i18n.setLang(i18n.otherLang());
            }
        } catch (error) { /* no-op */ }
        blurButton(button, event);
    });

    on(window, 'ssg-lang-state', function () {
        refreshLanguageState();
    });

    on(document, 'visibilitychange', function () {
        syncHudPolling();
        if (!document.hidden) updateGestureHud();
    });

    readInitialTimeState();
    readInitialScaleState();
    updateCruiseState(false);
    updateFullscreenState();
    updateGestureState({ enabled: lastGestureEnabled });
    updateGestureAvailability();
    updateLanguageButton();
    updateGestureHud();
    syncHudPolling();

    // 注册 PWA Service Worker（支持 ?nosw=1 跳过，避免影响特殊调试环境）
    try {
        var swOptOut = new URLSearchParams(window.location.search).get('nosw') === '1';
        var proto = window.location && window.location.protocol;
        if (!swOptOut && (proto === 'http:' || proto === 'https:') && navigator && 'serviceWorker' in navigator) {
            on(window, 'load', function () {
                navigator.serviceWorker.register('./sw.js').catch(function () { /* 忽略受限环境注册失败 */ });
            });
        }
    } catch (error) { /* no-op */ }
}());

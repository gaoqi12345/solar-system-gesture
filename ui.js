(function () {
    'use strict';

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

    function blurButton(button) {
        if (!button || typeof button.blur !== 'function') return;
        try { button.blur(); } catch (error) { /* no-op */ }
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
    var speedGroup = get('time-speed');
    var gestureButton = get('gesture-toggle');
    var controls = get('controls');
    var loading = get('loading');
    var loadingBar = get('loading-bar');
    var loadingText = get('loading-text');
    var help = get('gesture-help');
    var helpToggle = get('gesture-help-toggle');
    var helpList = get('gesture-help-list');

    function updateTimeState(detail) {
        if (!detail || typeof detail !== 'object') return;
        var paused = detail.paused === true;
        var speed = Number(detail.speed);

        if (pauseButton) {
            pauseButton.textContent = paused ? '▶ 继续' : '⏸ 暂停';
            pauseButton.setAttribute('aria-pressed', paused ? 'true' : 'false');
        }

        if (!speedGroup || !isFinite(speed)) return;
        var speedButtons = speedGroup.querySelectorAll ? speedGroup.querySelectorAll('button[data-speed]') : [];
        for (var i = 0; i < speedButtons.length; i++) {
            var speedButton = speedButtons[i];
            var value = Number(speedButton.getAttribute('data-speed'));
            var active = isFinite(value) && Math.abs(value - speed) < 0.000001;
            if (active) speedButton.classList.add('is-active');
            else speedButton.classList.remove('is-active');
            speedButton.setAttribute('aria-pressed', active ? 'true' : 'false');
        }
    }

    function readInitialTimeState() {
        var time = getTimeApi();
        if (!time || typeof time.getState !== 'function') return;
        try { updateTimeState(time.getState()); } catch (error) { /* no-op */ }
    }

    on(window, 'ssg-time-state', function (event) {
        updateTimeState(event && event.detail);
    });

    on(pauseButton, 'click', function (event) {
        blurButton(event && event.currentTarget ? event.currentTarget : pauseButton);
        var time = getTimeApi();
        if (!time || typeof time.togglePause !== 'function') return;
        try {
            var paused = time.togglePause();
            if (typeof paused === 'boolean') updateTimeState({ paused: paused, speed: getCurrentSpeed(time) });
        } catch (error) { /* no-op */ }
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
                blurButton(button);
                var time = getTimeApi();
                if (!time || typeof time.setSpeed !== 'function' || !button) return;
                var speed = Number(button.getAttribute('data-speed'));
                if (!isFinite(speed)) return;
                try { time.setSpeed(speed); } catch (error) { /* no-op */ }
            });
        }
    }

    function getGestureApi() {
        try { return window.ssgGesture || null; } catch (error) { return null; }
    }

    function updateGestureState(detail) {
        if (!detail || typeof detail !== 'object' || !gestureButton) return;
        var enabled = detail.enabled === true;
        gestureButton.textContent = enabled ? '关闭手势' : '启用手势';
        gestureButton.setAttribute('aria-pressed', enabled ? 'true' : 'false');
        // A URL opt-out is not a lock: the user can explicitly enable it.
        gestureButton.disabled = false;
    }

    function updateGestureAvailability() {
        var api = getGestureApi();
        if (!gestureButton) return;
        gestureButton.disabled = !(api && (typeof api.enable === 'function' || typeof api.disable === 'function'));
        if (api && typeof api.isEnabled === 'function') {
            try {
                updateGestureState({ enabled: api.isEnabled() === true });
            } catch (error) { /* no-op */ }
        }
    }

    on(window, 'ssg-gesture-state', function (event) {
        updateGestureState(event && event.detail);
        updateGestureAvailability();
    });

    on(gestureButton, 'click', function (event) {
        blurButton(event && event.currentTarget ? event.currentTarget : gestureButton);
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

    on(window, 'ssg-load-progress', function (event) {
        var detail = event && event.detail;
        if (!detail || !loadingBar || !loadingText) return;
        var loaded = Number(detail.loaded);
        var total = Number(detail.total);
        if (!isFinite(loaded) || !isFinite(total) || total <= 0) return;
        var progress = Math.max(0, Math.min(100, loaded / total * 100));
        loadingBar.style.width = progress + '%';
        loadingText.textContent = '加载资源 ' + loaded + '/' + total + '…';
        if (loading) loading.style.display = 'block';
    });

    on(window, 'ssg-load-done', function () {
        if (loadingBar) loadingBar.style.width = '100%';
        if (loadingText) loadingText.textContent = '完成';
        if (loading) {
            loading.style.display = 'block';
            // 留出一小段确认反馈，再交还完整画面。
            try {
                window.setTimeout(function () {
                    try { loading.style.display = 'none'; } catch (error) { /* no-op */ }
                }, 650);
            } catch (error) { /* no-op */ }
        }
    });

    on(helpToggle, 'click', function (event) {
        blurButton(event && event.currentTarget ? event.currentTarget : helpToggle);
        if (!helpToggle || !helpList) return;
        var expanded = helpToggle.getAttribute('aria-expanded') === 'true';
        helpToggle.setAttribute('aria-expanded', expanded ? 'false' : 'true');
        helpList.hidden = expanded;
        if (help) {
            if (expanded) help.classList.add('is-collapsed');
            else help.classList.remove('is-collapsed');
        }
    });

    readInitialTimeState();
    updateGestureAvailability();
}());

// MediaPipe GestureRecognizer 独立推理 Worker（经典 Worker + 动态 import，兼容内部 importScripts 加载 WASM）
// 主线程通过 createImageBitmap(video) 零拷贝投递视频帧，避免推理阻塞 Three.js 60/120fps 渲染循环。

let recognizer = null;
let lastTimestampMs = 0;

const VISION_BUNDLE_URL = new URL('../vendor/mediapipe/package/vision_bundle.mjs', self.location.href).href;
const WASM_URL = new URL('../vendor/mediapipe/package/wasm', self.location.href).href;
const GESTURE_MODEL_URL = new URL('../vendor/mediapipe/gesture_recognizer.task', self.location.href).href;

async function initRecognizer(forceCpu) {
    if (recognizer) return;
    const { FilesetResolver, GestureRecognizer } = await import(VISION_BUNDLE_URL);
    const vision = await FilesetResolver.forVisionTasks(WASM_URL);
    const buildOptions = (delegate) => ({
        baseOptions: { modelAssetPath: GESTURE_MODEL_URL, delegate },
        runningMode: 'VIDEO',
        numHands: 2,
        minHandDetectionConfidence: 0.55,
        minHandPresenceConfidence: 0.5,
        minTrackingConfidence: 0.38,
        cannedGesturesClassifierOptions: { scoreThreshold: 0.35 },
    });

    if (forceCpu || typeof OffscreenCanvas === 'undefined') {
        recognizer = await GestureRecognizer.createFromOptions(vision, buildOptions('CPU'));
        return;
    }
    try {
        recognizer = await GestureRecognizer.createFromOptions(vision, buildOptions('GPU'));
    } catch (gpuError) {
        recognizer = await GestureRecognizer.createFromOptions(vision, buildOptions('CPU'));
    }
}

self.onmessage = async function (event) {
    const data = event && event.data;
    if (!data || typeof data !== 'object') return;

    if (data.type === 'init') {
        try {
            await initRecognizer(Boolean(data.forceCpu));
            self.postMessage({ type: 'init-ok' });
        } catch (error) {
            self.postMessage({
                type: 'init-error',
                message: String((error && error.message) || error || 'worker init failed'),
            });
        }
        return;
    }

    if (data.type === 'detect') {
        const bitmap = data.bitmap;
        if (!bitmap) return;
        const started = performance.now();
        try {
            if (!recognizer) throw new Error('GestureRecognizer not initialized');
            // MediaPipe VIDEO 模式要求时间戳严格单调递增
            const ts = Math.max(lastTimestampMs + 1, Math.round(Number(data.timestampMs) || started));
            lastTimestampMs = ts;
            const results = recognizer.recognizeForVideo(bitmap, ts);
            const elapsedMs = performance.now() - started;
            self.postMessage({
                type: 'detect-ok',
                landmarks: results.landmarks || [],
                handedness: results.handedness || [],
                gestures: results.gestures || [],
                timestampMs: Number(data.timestampMs) || ts,
                elapsedMs,
            });
        } catch (error) {
            self.postMessage({
                type: 'detect-error',
                message: String((error && error.message) || error || 'detect failed'),
            });
        } finally {
            try {
                if (typeof bitmap.close === 'function') bitmap.close();
            } catch (closeErr) { /* ignore */ }
        }
    }
};

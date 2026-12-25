// MediaPipe GestureRecognizer 独立推理 Worker（经典 Worker + 动态 import，兼容内部 importScripts 加载 WASM）
// 启动时并行流式拉取 vision_bundle.mjs + vision_wasm_internal.wasm + gesture_recognizer.task，
// 实时回传 0%~100% 真实字节进度，并通过 Blob URL / modelAssetBuffer 零二次请求直接初始化。

let recognizer = null;
let lastTimestampMs = 0;
let initAbortController = null;

const VISION_BUNDLE_URL = new URL('../vendor/mediapipe/package/vision_bundle.mjs', self.location.href).href;
const WASM_LOADER_URL = new URL('../vendor/mediapipe/package/wasm/vision_wasm_internal.js', self.location.href).href;
const WASM_BINARY_URL = new URL('../vendor/mediapipe/package/wasm/vision_wasm_internal.wasm', self.location.href).href;
const GESTURE_MODEL_URL = new URL('../vendor/mediapipe/gesture_recognizer.task', self.location.href).href;

// 已知解压后原始字节数（兼容 Gzip / Brotli Content-Encoding 下 ReadableStream 返回解压后字节流的进度计算）
const WASM_EXPECTED_BYTES = 9423986;
const MODEL_EXPECTED_BYTES = 8373440;
const TOTAL_EXPECTED_BYTES = WASM_EXPECTED_BYTES + MODEL_EXPECTED_BYTES;

async function fetchBufferWithProgress(url, expectedBytes, signal, onBytes) {
    const response = await fetch(url, signal ? { signal } : undefined);
    if (!response.ok) {
        throw new Error(`HTTP ${response.status} loading ${url}`);
    }
    if (!response.body || typeof response.body.getReader !== 'function') {
        const buf = new Uint8Array(await response.arrayBuffer());
        onBytes(buf.byteLength, true);
        return buf;
    }

    const reader = response.body.getReader();
    const chunks = [];
    let received = 0;
    let lastReport = 0;

    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.byteLength) {
            chunks.push(value);
            received += value.byteLength;
            const now = performance.now();
            if (now - lastReport >= 70) {
                lastReport = now;
                onBytes(Math.min(received, expectedBytes), false);
            }
        }
    }

    const merged = new Uint8Array(received);
    let offset = 0;
    for (let i = 0; i < chunks.length; i++) {
        merged.set(chunks[i], offset);
        offset += chunks[i].byteLength;
    }
    onBytes(expectedBytes, true);
    return merged;
}

async function initRecognizer(forceCpu) {
    if (recognizer) return;
    if (initAbortController) {
        try { initAbortController.abort(); } catch (e) { /* ignore */ }
    }
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    initAbortController = controller;
    const signal = controller ? controller.signal : undefined;

    let wasmLoaded = 0;
    let modelLoaded = 0;
    const emitProgress = (compiling = false) => {
        const loaded = wasmLoaded + modelLoaded;
        const ratio = Math.min(1, loaded / TOTAL_EXPECTED_BYTES);
        const percent = compiling ? 99 : Math.max(1, Math.min(98, Math.round(ratio * 98)));
        self.postMessage({
            type: 'init-progress',
            loaded,
            total: TOTAL_EXPECTED_BYTES,
            percent,
        });
    };

    emitProgress(false);

    // 三路并行：JS bundle + WASM 二进制 + .task 模型同时下载，彻底打破串行瀑布流
    const [visionModule, wasmBytes, modelBytes] = await Promise.all([
        import(VISION_BUNDLE_URL),
        fetchBufferWithProgress(WASM_BINARY_URL, WASM_EXPECTED_BYTES, signal, (bytes) => {
            wasmLoaded = bytes;
            emitProgress(false);
        }),
        fetchBufferWithProgress(GESTURE_MODEL_URL, MODEL_EXPECTED_BYTES, signal, (bytes) => {
            modelLoaded = bytes;
            emitProgress(false);
        }),
    ]);

    if (signal && signal.aborted) {
        throw new Error('Gesture model load aborted');
    }

    emitProgress(true);
    const { GestureRecognizer } = visionModule;
    const wasmBlobUrl = URL.createObjectURL(new Blob([wasmBytes], { type: 'application/wasm' }));
    const visionFileset = {
        wasmLoaderPath: WASM_LOADER_URL,
        wasmBinaryPath: wasmBlobUrl,
    };

    const buildOptions = (delegate) => ({
        baseOptions: { modelAssetBuffer: modelBytes, delegate },
        runningMode: 'VIDEO',
        numHands: 2,
        minHandDetectionConfidence: 0.55,
        minHandPresenceConfidence: 0.5,
        minTrackingConfidence: 0.38,
        cannedGesturesClassifierOptions: { scoreThreshold: 0.35 },
    });

    try {
        if (forceCpu || typeof OffscreenCanvas === 'undefined') {
            recognizer = await GestureRecognizer.createFromOptions(visionFileset, buildOptions('CPU'));
        } else {
            try {
                recognizer = await GestureRecognizer.createFromOptions(visionFileset, buildOptions('GPU'));
            } catch (gpuError) {
                recognizer = await GestureRecognizer.createFromOptions(visionFileset, buildOptions('CPU'));
            }
        }
        self.postMessage({
            type: 'init-progress',
            loaded: TOTAL_EXPECTED_BYTES,
            total: TOTAL_EXPECTED_BYTES,
            percent: 100,
        });
    } finally {
        URL.revokeObjectURL(wasmBlobUrl);
        if (initAbortController === controller) initAbortController = null;
    }
}

self.onmessage = async function (event) {
    const data = event && event.data;
    if (!data || typeof data !== 'object') return;

    if (data.type === 'abort') {
        if (initAbortController) {
            try { initAbortController.abort(); } catch (e) { /* ignore */ }
            initAbortController = null;
        }
        return;
    }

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

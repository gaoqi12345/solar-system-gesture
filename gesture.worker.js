// gesture.worker.js - 手势检测 Web Worker
// MediaPipe 推理移入 Worker，主线程负责摄像头与绘制
import { HandLandmarker, FilesetResolver } from "./vendor/mediapipe/package/vision_bundle.mjs";

// module worker 兼容性修复：
// 1) FilesetResolver 的 Wo() 加载 wasm loader 时依赖 importScripts（module worker 无）或
//    document.createElement（worker 无）。这里用静态副作用导入预加载 wasm 内部脚本，
//    其尾部已 patch 为 self.ModuleFactory = ModuleFactory，导入后全局即可用。
// 2) 补一个 no-op importScripts，让 Wo() 走 importScripts 分支（ModuleFactory 已就绪，无需真正加载）。
import "./vendor/mediapipe/package/wasm/vision_wasm_internal.js";
self.importScripts = function () {};

const WASM_URL = "./vendor/mediapipe/package/wasm";
const MODEL_URL = "./vendor/mediapipe/hand_landmarker.task";

const IDX = {
    WRIST: 0,
    THUMB_TIP: 4,
    INDEX_TIP: 8,
    MIDDLE_TIP: 12,
    RING_TIP: 16,
    PINKY_TIP: 20,
    PALM: 9
};

let handLandmarker = null;

function dist(a, b) {
    const dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

// 握拳检测：指尖到手腕距离（归一化）。张开 ≈0.9，握拳 ≈0.4
function isFist(lm) {
    const wrist = lm[IDX.WRIST];
    const handScale = dist(wrist, lm[IDX.MIDDLE_TIP]);
    if (handScale < 0.01) return false;
    const tips = [IDX.INDEX_TIP, IDX.MIDDLE_TIP, IDX.RING_TIP, IDX.PINKY_TIP];
    let avg = 0;
    for (const t of tips) avg += dist(lm[t], wrist) / handScale;
    avg /= tips.length;
    return avg < 0.65;
}

function palmCenter(lm) {
    return { x: lm[IDX.PALM].x, y: lm[IDX.PALM].y };
}

// 计算手势状态（供主线程使用）
function computeGesture(hands, handedness) {
    const result = {
        isFist: false,
        palmX: 0,
        palmY: 0,
        pinchDistance: 0,
        leftPalm: null,
        rightPalm: null
    };
    const n = hands.length;
    if (n === 0) return result;

    if (n === 1) {
        const lm = hands[0];
        result.isFist = isFist(lm);
        const palm = palmCenter(lm);
        result.palmX = palm.x * 2 - 1;
        result.palmY = -(palm.y * 2 - 1);
    } else {
        // 双手：按 handedness 固定左右手，避免手顺序互换导致抖动
        let leftLm = null, rightLm = null;
        for (let i = 0; i < hands.length; i++) {
            const h = (handedness[i] && handedness[i][0]) ? handedness[i][0].categoryName : '';
            if (h === 'Left') leftLm = hands[i];
            else if (h === 'Right') rightLm = hands[i];
        }
        // fallback：handedness 缺失时按顺序取
        if (!leftLm && !rightLm) { leftLm = hands[0]; rightLm = hands[1]; }
        if (leftLm && rightLm) {
            const pl = palmCenter(leftLm);
            const pr = palmCenter(rightLm);
            result.leftPalm = pl;
            result.rightPalm = pr;
            result.pinchDistance = dist(pl, pr);
            // 双手时的 palm 用两手中点（归一化）
            result.palmX = ((pl.x + pr.x) / 2) * 2 - 1;
            result.palmY = -(((pl.y + pr.y) / 2) * 2 - 1);
        }
    }
    return result;
}

self.onmessage = async function (e) {
    const msg = e.data;
    if (msg.type === 'init') {
        try {
            const vision = await FilesetResolver.forVisionTasks(WASM_URL);
            handLandmarker = await HandLandmarker.createFromOptions(vision, {
                baseOptions: {
                    modelAssetPath: MODEL_URL,
                    delegate: 'GPU'
                },
                runningMode: 'VIDEO',
                numHands: 2
            });
            self.postMessage({ type: 'ready' });
        } catch (err) {
            self.postMessage({ type: 'error', message: String(err) });
        }
    } else if (msg.type === 'detect') {
        if (!handLandmarker || !msg.bitmap) return;
        try {
            const results = handLandmarker.detectForVideo(msg.bitmap, msg.timestamp);
            const hands = results.landmarks || [];
            const handedness = results.handedness || [];
            const g = computeGesture(hands, handedness);
            self.postMessage({
                type: 'result',
                hands: hands.length,
                isFist: g.isFist,
                palmX: g.palmX,
                palmY: g.palmY,
                pinchDistance: g.pinchDistance,
                // 骨架数据（主线程画 overlay 用），21 点原始坐标
                landmarks: hands.map(function (h) {
                    return h.map(function (p) { return { x: p.x, y: p.y }; });
                })
            });
        } catch (err) {
            // 单帧错误忽略，下一帧继续
        } finally {
            if (msg.bitmap) msg.bitmap.close();
        }
    }
};

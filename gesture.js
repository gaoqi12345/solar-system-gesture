// ========== 手势识别模块（ES Module） ==========
// MediaPipe 推理直接在主线程运行：
// - worker 中 GPU delegate 无法创建 WebGL2 上下文（无 document），且 vision_wasm_internal.js
//   在 module worker 中加载受限（importScripts/document 均不可用）
// - 主线程有 document，WASM 通过 <script> 动态加载，GPU delegate 正常
// 检测结果写入 window.gestureState，供 main.js 读取应用
import { HandLandmarker, FilesetResolver } from "./vendor/mediapipe/package/vision_bundle.mjs";

const WASM_URL = "./vendor/mediapipe/package/wasm";
const MODEL_URL = "./vendor/mediapipe/hand_landmarker.task";

// HandLandmarker 21 关键点索引
const IDX = {
    WRIST: 0,
    THUMB_TIP: 4,
    INDEX_TIP: 8,
    MIDDLE_TIP: 12,
    RING_TIP: 16,
    PINKY_TIP: 20,
    PALM: 9 // 中指根，作为掌心参考点
};

// 手部骨架连线（21 点连接关系）
const HAND_CONNECTIONS = [
    [0, 1], [1, 2], [2, 3], [3, 4],          // 拇指
    [0, 5], [5, 6], [6, 7], [7, 8],          // 食指
    [5, 9], [9, 10], [10, 11], [11, 12],     // 中指
    [9, 13], [13, 14], [14, 15], [15, 16],   // 无名指
    [13, 17], [17, 18], [18, 19], [19, 20],  // 小指
    [0, 17]                                   // 手腕到小指根
];

// 全局手势状态（main.js 读取）
window.gestureState = {
    ready: false,       // 模型是否加载完成
    enabled: false,     // 是否检测到手（激活手势控制）
    hands: 0,           // 手数量 0/1/2
    isFist: false,      // 单手是否握拳
    gestureType: 'unknown', // 单手手势类型: open/fist/point/unknown
    palmX: 0,           // 掌心归一化 x [-1, 1]（EMA 平滑后）
    palmY: 0,           // 掌心归一化 y [-1, 1]（EMA 平滑后）
    pinchDistance: 0,   // 双手掌心间距（EMA 平滑后）
    edge: false         // 掌心是否在画面边缘（死区，忽略旋转）
};

let video = null;
let canvas = null;
let ctx = null;
let statusEl = null;
let handLandmarker = null;
let lastDetect = 0;

// EMA 平滑参数（新值权重）
const SMOOTH = 0.4;
let smoothPalmX = 0;
let smoothPalmY = 0;
let smoothPinch = 0;

function updateStatus(text) {
    if (statusEl) statusEl.textContent = text;
}

// ---- 手势计算（与 Worker 版一致） ----

function dist(a, b) {
    const dx = a.x - b.x, dy = a.y - b.y, dz = (a.z || 0) - (b.z || 0);
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

// 手指弯曲判定：指尖到指根(MCP) 与 指根到手腕 的相对比值
// 伸直时指尖到MCP(指骨)明显大于 MCP到手腕(掌骨)（>1.2倍）；弯曲时指尖缩到指根旁（<0.8倍）
// 每根手指独立校准，不受手大小/远近影响，比全局 handScale 归一化更鲁棒
function isFingerCurled(lm, tipIdx, mcpIdx) {
    const dTipMcp = dist(lm[tipIdx], lm[mcpIdx]);
    const dMcpWrist = dist(lm[mcpIdx], lm[IDX.WRIST]);
    if (dMcpWrist < 0.001) return false;
    return dTipMcp < dMcpWrist * 0.8;
}

// 手势分类：按四指弯曲计数
// 返回: open=张开(0弯曲) fist=握拳(≥3弯曲且食指弯曲) point=竖食指(≥3弯曲且食指伸直)
//       two=V(弯曲数=2且食中指伸直) unknown=无法识别
function classifyGesture(lm) {
    const fingerMcps = [5, 9, 13, 17]; // 食/中/无名/小指根（MCP）
    const tips = [IDX.INDEX_TIP, IDX.MIDDLE_TIP, IDX.RING_TIP, IDX.PINKY_TIP];
    let curled = 0;
    for (let i = 0; i < 4; i++) {
        if (isFingerCurled(lm, tips[i], fingerMcps[i])) curled++;
    }
    if (curled === 0) return 'open';
    const indexCurled = isFingerCurled(lm, tips[0], fingerMcps[0]);
    // fist：至少三指弯曲且食指也弯曲（握拳时小指可能不完全收拢）
    if (curled >= 3 && indexCurled) return 'fist';
    // point：至少三指弯曲但食指伸直
    if (curled >= 3) return 'point';
    // V（victory）：弯曲数=2 且食指+中指都伸直（无名指+小指弯曲）。
    // 弯曲数天然区分：open=0、two=2、point/fist≥3，不会与现有手势冲突
    if (curled === 2 &&
        !isFingerCurled(lm, tips[0], fingerMcps[0]) &&
        !isFingerCurled(lm, tips[1], fingerMcps[1])) {
        return 'two';
    }
    return 'unknown';
}

// 手势类型稳定：连续 STABLE_FRAMES 帧相同才切换，抑制单帧抖动误判
let pendingType = 'unknown', pendingCount = 0, stableType = 'unknown';
function stabilizeType(newType) {
    if (newType === pendingType) {
        pendingCount++;
    } else {
        pendingType = newType;
        pendingCount = 1;
    }
    if (pendingCount >= 3) stableType = pendingType;
    return stableType;
}

function palmCenter(lm) {
    return { x: lm[IDX.PALM].x, y: lm[IDX.PALM].y };
}

// 计算手势状态（handedness 固定左右手，避免手顺序互换导致抖动）
function computeGesture(hands, handedness) {
    const result = {
        gestureType: 'unknown',
        isFist: false,
        palmX: 0,
        palmY: 0,
        pinchDistance: 0
    };
    const n = hands.length;
    if (n === 0) return result;

    if (n === 1) {
        const lm = hands[0];
        result.gestureType = classifyGesture(lm);
        result.isFist = (result.gestureType === 'fist');
        const palm = palmCenter(lm);
        result.palmX = palm.x * 2 - 1;
        result.palmY = -(palm.y * 2 - 1);
    } else {
        // 双手：按 handedness 固定左右手
        let leftLm = null, rightLm = null;
        for (let i = 0; i < hands.length; i++) {
            const h = (handedness[i] && handedness[i][0]) ? handedness[i][0].categoryName : '';
            if (h === 'Left') leftLm = hands[i];
            else if (h === 'Right') rightLm = hands[i];
        }
        if (!leftLm && !rightLm) { leftLm = hands[0]; rightLm = hands[1]; }
        if (leftLm && rightLm) {
            const pl = palmCenter(leftLm);
            const pr = palmCenter(rightLm);
            result.pinchDistance = dist(pl, pr);
            result.palmX = ((pl.x + pr.x) / 2) * 2 - 1;
            result.palmY = -(((pl.y + pr.y) / 2) * 2 - 1);
        }
    }
    return result;
}

// 处理检测结果 → 更新 window.gestureState（EMA 平滑 + 边缘死区）
function processResults(hands, handedness) {
    const g = computeGesture(hands, handedness);
    const st = window.gestureState;
    st.hands = hands.length;

    if (hands.length === 0) {
        st.enabled = false;
        st.isFist = false;
        st.edge = false;
        updateStatus('未检测到手');
        return;
    }

    st.enabled = true;
    st.gestureType = stabilizeType(g.gestureType || 'unknown');
    st.isFist = (st.gestureType === 'fist');

    // EMA 平滑：抑制抖动
    smoothPalmX = smoothPalmX * (1 - SMOOTH) + g.palmX * SMOOTH;
    smoothPalmY = smoothPalmY * (1 - SMOOTH) + g.palmY * SMOOTH;
    smoothPinch = smoothPinch * (1 - SMOOTH) + g.pinchDistance * SMOOTH;

    st.palmX = smoothPalmX;
    st.palmY = smoothPalmY;
    st.pinchDistance = smoothPinch;

    // 边缘死区：掌心太靠画面边缘时标记，main.js 忽略旋转增量
    st.edge = Math.abs(smoothPalmX) > 0.85 || Math.abs(smoothPalmY) > 0.85;

    if (hands.length === 1) {
        if (st.gestureType === 'point') updateStatus('单手指向 → 前进');
        else if (st.gestureType === 'fist') updateStatus('单手握拳 → 后退');
        else if (st.gestureType === 'open') updateStatus('单手张开 → 旋转');
        else if (st.gestureType === 'two') updateStatus('V 手势 → 查看附近星球');
        else updateStatus('手势未识别');
    } else {
        updateStatus('双手 → 缩放');
    }
}

// 画手部骨架到 overlay canvas
function drawLandmarks(hands) {
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!hands) return;
    for (const lm of hands) {
        drawHand(lm);
    }
}

function drawHand(lm) {
    const w = canvas.width;
    const h = canvas.height;

    // 画连线（直接用原始坐标，视频与 canvas 都通过 CSS 镜像对齐）
    ctx.strokeStyle = '#00ff88';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const [a, b] of HAND_CONNECTIONS) {
        ctx.moveTo(lm[a].x * w, lm[a].y * h);
        ctx.lineTo(lm[b].x * w, lm[b].y * h);
    }
    ctx.stroke();

    // 画关键点
    for (let i = 0; i < lm.length; i++) {
        const x = lm[i].x * w;
        const y = lm[i].y * h;
        const isPalm = (i === IDX.PALM);
        ctx.fillStyle = isPalm ? '#ffaa00' : '#00ff88';
        ctx.beginPath();
        ctx.arc(x, y, isPalm ? 6 : 3, 0, Math.PI * 2);
        ctx.fill();
    }
}

// 检测循环：主线程直接推理（25fps 节流，避免阻塞渲染）
function detectLoop() {
    requestAnimationFrame(detectLoop);
    const now = performance.now();
    if (!video || video.readyState < 2 || !handLandmarker) return;
    if (now - lastDetect < 40) return; // 40ms ≈ 25fps
    lastDetect = now;
    try {
        const results = handLandmarker.detectForVideo(video, now);
        const hands = results.landmarks || [];
        processResults(hands, results.handedness || []);
        drawLandmarks(hands);
    } catch (err) {
        // 单帧错误忽略，下一帧继续
    }
}

async function initGesture() {
    try {
        statusEl = document.getElementById('gesture-status');
        video = document.getElementById('gesture-video');
        canvas = document.getElementById('gesture-canvas');
        ctx = canvas.getContext('2d');

        // 检查摄像头 API 可用性（需要 HTTPS 或 localhost）
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            updateStatus('需要 HTTPS 或 localhost 才能使用摄像头');
            return;
        }

        updateStatus('请求摄像头权限...');

        // 获取摄像头
        const stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: 'user', width: 640, height: 480 }
        });
        video.srcObject = stream;
        await video.play();

        updateStatus('加载手势模型...');

        // 主线程加载 MediaPipe（有 document，WASM 通过 <script> 动态加载 + GPU delegate 正常）
        const vision = await FilesetResolver.forVisionTasks(WASM_URL);
        handLandmarker = await HandLandmarker.createFromOptions(vision, {
            baseOptions: {
                modelAssetPath: MODEL_URL,
                delegate: 'GPU'
            },
            runningMode: 'VIDEO',
            numHands: 2
        });

        window.gestureState.ready = true;
        updateStatus('就绪');
        detectLoop();
    } catch (err) {
        console.error('手势初始化失败:', err);
        updateStatus('摄像头/模型加载失败');
    }
}

initGesture();

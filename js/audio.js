// 零流量程序化宇宙声景与手势盲操音效模块（纯原生 Web Audio API 合成，0 外部音频请求）
// 默认静音，支持深空泛音共鸣、近太阳日冕低频增强、手势推进星风滤波，以及切星/调速/重置/导览/后退五类合成点按音。

var audioCtx = null;
var masterGain = null;
var droneFilter = null;
var droneGain = null;
var windFilter = null;
var windGain = null;
var enabled = false;

function dispatchAudioState() {
    if (typeof window === 'undefined' || typeof CustomEvent !== 'function') return;
    window.dispatchEvent(new CustomEvent('ssg-audio-state', { detail: { enabled: enabled } }));
}

function getAudioContextClass() {
    if (typeof window === 'undefined') return null;
    return window.AudioContext || window.webkitAudioContext || null;
}

// 生成 2 秒无缝粉红/棕红混合噪声缓冲区，用于推进掠风与深空空间底噪（固定伪随机种子，仅初始化一次）
function createNoiseBuffer(ctx) {
    var sampleRate = ctx.sampleRate || 44100;
    var length = sampleRate * 2;
    var buffer = ctx.createBuffer(1, length, sampleRate);
    var channel = buffer.getChannelData(0);
    var seed = 0x6d2b79f5;
    var b0 = 0;
    var b1 = 0;
    var b2 = 0;
    for (var i = 0; i < length; i++) {
        seed = (seed + 0x6d2b79f5) >>> 0;
        var t = seed;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        var white = (((t ^ (t >>> 14)) >>> 0) / 2147483648) - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.950 * b2 + white * 0.048;
        var sample = (b0 + b1 + b2) * 0.32;
        // 首尾 1024 采样交叉淡化避免循环接缝爆音
        if (i < 1024) sample *= i / 1024;
        else if (i > length - 1024) sample *= (length - i) / 1024;
        channel[i] = Math.max(-1, Math.min(1, sample));
    }
    return buffer;
}

function ensureAudioGraph() {
    if (audioCtx) return audioCtx;
    var Ctx = getAudioContextClass();
    if (!Ctx) return null;
    try {
        audioCtx = new Ctx();
    } catch (e) {
        audioCtx = null;
        return null;
    }

    var now = audioCtx.currentTime;
    masterGain = audioCtx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.connect(audioCtx.destination);

    // 1) 深空共鸣 Pad（A1 55Hz 基音 + E2 82.41Hz 纯五度 + 微失谐 A2 110.25Hz）
    droneFilter = audioCtx.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.setValueAtTime(140, now);
    droneFilter.Q.setValueAtTime(1.1, now);

    droneGain = audioCtx.createGain();
    droneGain.gain.setValueAtTime(0.11, now);
    droneFilter.connect(droneGain);
    droneGain.connect(masterGain);

    var freqs = [55.0, 82.41, 110.25];
    var types = ['sine', 'sine', 'triangle'];
    var gains = [0.55, 0.30, 0.15];
    for (var i = 0; i < freqs.length; i++) {
        var osc = audioCtx.createOscillator();
        var oscGain = audioCtx.createGain();
        osc.type = types[i];
        osc.frequency.setValueAtTime(freqs[i], now);
        oscGain.gain.setValueAtTime(gains[i], now);
        osc.connect(oscGain);
        oscGain.connect(droneFilter);
        osc.start(now);
    }

    // 2) 星际推进掠风通道（带通滤波粉红噪声，随手势推进按住时长平滑上扫频率）
    windFilter = audioCtx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.setValueAtTime(240, now);
    windFilter.Q.setValueAtTime(2.6, now);

    windGain = audioCtx.createGain();
    windGain.gain.setValueAtTime(0.008, now);

    var noiseSource = audioCtx.createBufferSource();
    noiseSource.buffer = createNoiseBuffer(audioCtx);
    noiseSource.loop = true;
    noiseSource.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(masterGain);
    noiseSource.start(now);

    return audioCtx;
}

function isAudioEnabled() {
    return enabled;
}

function setAudioEnabled(on) {
    var next = Boolean(on);
    if (next === enabled && (!next || audioCtx)) return enabled;
    if (next) {
        var ctx = ensureAudioGraph();
        if (!ctx) {
            enabled = false;
            dispatchAudioState();
            return false;
        }
        enabled = true;
        if (ctx.state === 'suspended' && !(typeof document !== 'undefined' && document.hidden)) {
            ctx.resume().catch(function () { /* 忽略受限自动播放策略拒绝 */ });
        }
        if (masterGain) {
            masterGain.gain.setTargetAtTime(0.32, ctx.currentTime, 0.12);
        }
    } else {
        enabled = false;
        if (audioCtx && masterGain) {
            masterGain.gain.setTargetAtTime(0.0001, audioCtx.currentTime, 0.08);
        }
        if (audioCtx && audioCtx.state === 'running') {
            setTimeout(function () {
                if (!enabled && audioCtx && audioCtx.state === 'running') {
                    audioCtx.suspend().catch(function () { /* ignore */ });
                }
            }, 260);
        }
    }
    dispatchAudioState();
    return enabled;
}

function toggleAudio() {
    return setAudioEnabled(!enabled);
}

// 每帧或低频驱动声景参数调制（太阳距离、推进按住时长、时间倍速、暂停状态）
function updateCosmicAudio(params) {
    if (!enabled || !audioCtx || audioCtx.state !== 'running') return;
    if (typeof document !== 'undefined' && document.hidden) return;
    var p = params || {};
    var sunDist = Number(p.sunDist);
    var moveHold = Number(p.moveHold);
    var speed = Number(p.speed);
    var paused = Boolean(p.paused);

    var now = audioCtx.currentTime;
    var proximity = isFinite(sunDist) && sunDist > 1 ? Math.min(1, 32 / sunDist) : 0.15;
    var hold = isFinite(moveHold) && moveHold > 0 ? Math.min(2, moveHold) : 0;
    var speedMag = paused ? 0 : (isFinite(speed) ? Math.min(60, Math.abs(speed)) : 1);
    var speedNorm = Math.min(1, Math.log2(1 + speedMag) / 6);

    if (droneFilter && droneGain) {
        var targetCutoff = 115 + proximity * 195 + speedNorm * 65;
        var targetDroneGain = 0.085 + proximity * 0.085;
        droneFilter.frequency.setTargetAtTime(targetCutoff, now, 0.14);
        droneGain.gain.setTargetAtTime(targetDroneGain, now, 0.14);
    }
    if (windFilter && windGain) {
        var windFreq = 220 + (hold / 2) * 660 + speedNorm * 140;
        var windAmp = 0.006 + (hold / 2) * 0.068 + speedNorm * 0.012;
        windFilter.frequency.setTargetAtTime(windFreq, now, 0.09);
        windGain.gain.setTargetAtTime(windAmp, now, 0.09);
    }
}

function scheduleTone(ctx, freqStart, freqEnd, type, startOffset, duration, peakGain) {
    var osc = ctx.createOscillator();
    var gain = ctx.createGain();
    var t0 = ctx.currentTime + startOffset;
    var t1 = t0 + duration;
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freqStart, t0);
    if (freqEnd && freqEnd !== freqStart) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t1);
    }
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.001, peakGain), t0 + Math.min(0.02, duration * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, t1);
    osc.connect(gain);
    gain.connect(masterGain);
    osc.onended = function () {
        try {
            osc.disconnect();
            gain.disconnect();
        } catch (e) { /* ignore */ }
    };
    osc.start(t0);
    osc.stop(t1 + 0.01);
}

// 交互反馈点按音：'planet' | 'speed' | 'reset' | 'tour' | 'retreat'
function playChime(kind) {
    if (!enabled || !audioCtx || !masterGain) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(function () { /* ignore */ });
    }
    if (kind === 'planet') {
        scheduleTone(audioCtx, 523.25, 523.25, 'sine', 0, 0.11, 0.14);
        scheduleTone(audioCtx, 783.99, 783.99, 'sine', 0.045, 0.16, 0.12);
    } else if (kind === 'speed') {
        scheduleTone(audioCtx, 659.25, 740.0, 'triangle', 0, 0.075, 0.10);
    } else if (kind === 'reset') {
        scheduleTone(audioCtx, 440.0, 440.0, 'sine', 0, 0.22, 0.13);
        scheduleTone(audioCtx, 220.0, 220.0, 'sine', 0.02, 0.26, 0.11);
    } else if (kind === 'tour') {
        scheduleTone(audioCtx, 392.0, 392.0, 'sine', 0, 0.14, 0.11);
        scheduleTone(audioCtx, 587.33, 587.33, 'sine', 0.055, 0.16, 0.11);
        scheduleTone(audioCtx, 880.0, 880.0, 'sine', 0.11, 0.22, 0.10);
    } else if (kind === 'retreat') {
        scheduleTone(audioCtx, 587.33, 440.0, 'sine', 0, 0.12, 0.11);
    }
}

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', function () {
        if (!audioCtx) return;
        if (document.hidden) {
            if (audioCtx.state === 'running') {
                audioCtx.suspend().catch(function () { /* ignore */ });
            }
        } else if (enabled && audioCtx.state === 'suspended') {
            audioCtx.resume().catch(function () { /* ignore */ });
        }
    });
}

export { isAudioEnabled, setAudioEnabled, toggleAudio, updateCosmicAudio, playChime };

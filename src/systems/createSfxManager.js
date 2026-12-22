/**
 * 全局 Web Audio 音效与环境音管理器
 * - 通过单一 masterGain 控制整体音效音量并持久化至 localStorage
 * - 首次用户手势或显式播放时懒加载并解锁 AudioContext
 * - 支持暂停/恢复（ESC 暂停、弹窗、标签页隐藏）与 stopAll（返回主菜单、重开、死亡、结局）
 */
function clamp01(v) {
  return Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));
}

export function createSfxManager({
  urls = {},
  storageKey = 'acg.sfxVolume',
  defaultVolume = 0.7,
} = {}) {
  let volume = defaultVolume;
  try {
    const raw = globalThis.localStorage?.getItem(storageKey);
    const parsed = raw === null ? NaN : Number(raw);
    if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1) {
      volume = parsed;
    }
  } catch { /* 忽略无权限存储环境 */ }

  let lastNonZeroVolume = volume > 0.01 ? volume : defaultVolume;

  let ctx = null;
  let masterGain = null;
  let worldGain = null;
  let uiGain = null;
  let noiseBuffer = null;
  let paused = false;
  let hidden = false;
  let gestureArmed = false;
  let lastHoverAt = 0;
  let lastHoloAt = 0;

  const buffers = new Map();
  const loadingKeys = new Set();

  // ---- 声道状态 ----
  // 1. 履带电机（持续循环，随速度微调音高/音量）
  const track = {
    source: null,
    gain: null,
    active: false,
    speedNorm: 0,
    stopTimer: null,
  };

  // 2. B1 场景 2 吊桥升降（每次从头播放，到位立即停）
  const drawbridge = {
    source: null,
    gain: null,
    moving: false,
    stopTimer: null,
  };

  // 3. 电梯上下（仅取前 3.0s，带 0.45s 平滑淡入淡出循环）
  const elevator = {
    moving: false,
    voices: new Set(),
    nextTimer: null,
    firstVoice: true,
    nextStartTime: 0,
  };

  // 4. 过载电流（单次，仅取前 2.5s）
  const overload = {
    source: null,
    gain: null,
    stopTimer: null,
  };

  // 5. 铁水吊桥场景背景音（上一个结束前 2.0s 触发下一个，交叉淡化）
  const machinery = {
    intensity: 0,
    active: false,
    voices: new Set(),
    master: null,
    nextTimer: null,
    nextStartTime: 0,
    firstVoice: true,
  };

  function ensureContext() {
    if (ctx) return ctx;
    const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioCtx) return null;
    try {
      ctx = new AudioCtx();
      masterGain = ctx.createGain();
      masterGain.gain.value = volume;
      masterGain.connect(ctx.destination);

      worldGain = ctx.createGain();
      worldGain.gain.value = paused ? 0.0001 : 1.0;
      worldGain.connect(masterGain);

      uiGain = ctx.createGain();
      uiGain.gain.value = 1.0;
      uiGain.connect(masterGain);

      machinery.master = ctx.createGain();
      machinery.master.gain.value = 0;
      machinery.master.connect(worldGain);

      preloadAll();
    } catch {
      ctx = null;
      masterGain = null;
      worldGain = null;
      uiGain = null;
    }
    return ctx;
  }

  function preloadBuffer(key) {
    if (!ctx || buffers.has(key) || loadingKeys.has(key)) return;
    const url = urls[key];
    if (!url) return;
    loadingKeys.add(key);
    fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then((arr) => ctx.decodeAudioData(arr))
      .then((decoded) => {
        buffers.set(key, decoded);
        loadingKeys.delete(key);
        // 解码完成后，若对应持续声道此时正处于激活状态则自动启动
        if (!paused) {
          if (key === 'trackMotor' && track.active && !track.source) {
            startTrackMotor();
          } else if (key === 'drawbridgeLift' && drawbridge.moving && !drawbridge.source) {
            startDrawbridge();
          } else if (key === 'elevatorRide' && elevator.moving && elevator.nextTimer === null) {
            startElevatorLoop();
          } else if (key === 'machineryAmbience' && machinery.active && machinery.nextTimer === null) {
            startMachineryLoop();
          }
        }
      })
      .catch(() => {
        loadingKeys.delete(key);
      });
  }

  function preloadAll() {
    for (const key of Object.keys(urls)) {
      preloadBuffer(key);
    }
  }

  function getNoiseBuffer(c) {
    if (noiseBuffer) return noiseBuffer;
    const len = Math.max(1, Math.floor(c.sampleRate * 1.0));
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
    noiseBuffer = buf;
    return buf;
  }

  function resumeIfNeeded() {
    if (!ctx || hidden) return;
    if (ctx.state === 'suspended') {
      ctx.resume()?.catch(() => {});
    }
  }

  function disarmGesture() {
    if (!gestureArmed) return;
    gestureArmed = false;
    window.removeEventListener('pointerdown', onFirstGesture, true);
    window.removeEventListener('keydown', onFirstGesture, true);
  }

  function onFirstGesture() {
    disarmGesture();
    ensureContext();
    resumeIfNeeded();
  }

  function armGesture() {
    if (gestureArmed) return;
    gestureArmed = true;
    window.addEventListener('pointerdown', onFirstGesture, true);
    window.addEventListener('keydown', onFirstGesture, true);
  }

  function ensureUnlocked() {
    const c = ensureContext();
    if (!c) return null;
    if (c.state === 'suspended' && !hidden) {
      c.resume()?.catch(() => { armGesture(); });
    }
    return c;
  }

  function safeStopNode(node) {
    if (!node) return;
    try { node.stop(); } catch { /* 已停止 */ }
    try { node.disconnect(); } catch { /* 已断开 */ }
  }

  function safeDisconnect(node) {
    if (!node) return;
    try { node.disconnect(); } catch { /* ignore */ }
  }

  function clearTimer(id) {
    if (id !== null && id !== undefined) clearTimeout(id);
    return null;
  }

  // =========================================================================
  // 1. 履带电机（持续循环）
  // =========================================================================
  function startTrackMotor() {
    const c = ensureUnlocked();
    const buf = buffers.get('trackMotor');
    if (!c || !buf || !worldGain || paused) return;

    track.stopTimer = clearTimer(track.stopTimer);
    if (track.source) return;

    const src = c.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, c.currentTime);
    src.connect(g);
    g.connect(worldGain);

    const speed = Math.min(1.5, Math.max(0, track.speedNorm));
    const targetRate = 0.90 + 0.25 * speed;
    const targetGain = 0.38 + 0.22 * Math.min(1, speed);
    src.playbackRate.setValueAtTime(targetRate, c.currentTime);
    g.gain.linearRampToValueAtTime(targetGain, c.currentTime + 0.08);
    src.start(0);

    track.source = src;
    track.gain = g;
  }

  function stopTrackMotor() {
    if (!track.source || !track.gain || !ctx) {
      track.stopTimer = clearTimer(track.stopTimer);
      safeStopNode(track.source);
      safeDisconnect(track.gain);
      track.source = null;
      track.gain = null;
      return;
    }
    const now = ctx.currentTime;
    const g = track.gain;
    const s = track.source;
    g.gain.cancelScheduledValues(now);
    g.gain.setValueAtTime(Math.max(0.0001, g.gain.value), now);
    g.gain.linearRampToValueAtTime(0.0001, now + 0.14);

    track.source = null;
    track.gain = null;
    track.stopTimer = clearTimer(track.stopTimer);
    track.stopTimer = setTimeout(() => {
      safeStopNode(s);
      safeDisconnect(g);
      track.stopTimer = null;
    }, 180);
  }

  function setTrackMotor(active, speedNorm = 0) {
    const nextActive = Boolean(active);
    track.speedNorm = Number.isFinite(speedNorm) ? speedNorm : 0;

    if (nextActive) {
      track.active = true;
      if (paused) return;
      if (!track.source) {
        startTrackMotor();
      } else if (ctx && track.gain) {
        const now = ctx.currentTime;
        const speed = Math.min(1.5, Math.max(0, track.speedNorm));
        const targetRate = 0.90 + 0.25 * speed;
        const targetGain = 0.38 + 0.22 * Math.min(1, speed);
        track.source.playbackRate.setTargetAtTime(targetRate, now, 0.06);
        track.gain.gain.setTargetAtTime(targetGain, now, 0.06);
      }
    } else if (track.active) {
      track.active = false;
      stopTrackMotor();
    }
  }

  // =========================================================================
  // 2. B1 场景 2 吊桥升降（每次从头播放，到位立即停）
  // =========================================================================
  function startDrawbridge() {
    const c = ensureUnlocked();
    const buf = buffers.get('drawbridgeLift');
    if (!c || !buf || !worldGain || paused) return;

    drawbridge.stopTimer = clearTimer(drawbridge.stopTimer);
    if (drawbridge.source) {
      safeStopNode(drawbridge.source);
      safeDisconnect(drawbridge.gain);
      drawbridge.source = null;
      drawbridge.gain = null;
    }

    const src = c.createBufferSource();
    src.buffer = buf;
    src.loop = false;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, c.currentTime);
    g.gain.linearRampToValueAtTime(0.85, c.currentTime + 0.02);
    src.connect(g);
    g.connect(worldGain);

    src.onended = () => {
      if (drawbridge.source === src) {
        drawbridge.source = null;
        drawbridge.gain = null;
      }
      safeDisconnect(src);
      safeDisconnect(g);
    };

    src.start(0, 0);
    drawbridge.source = src;
    drawbridge.gain = g;
  }

  function stopDrawbridge() {
    drawbridge.stopTimer = clearTimer(drawbridge.stopTimer);
    if (!drawbridge.source || !drawbridge.gain || !ctx) {
      safeStopNode(drawbridge.source);
      safeDisconnect(drawbridge.gain);
      drawbridge.source = null;
      drawbridge.gain = null;
      return;
    }
    const now = ctx.currentTime;
    const s = drawbridge.source;
    const g = drawbridge.gain;
    drawbridge.source = null;
    drawbridge.gain = null;

    g.gain.cancelScheduledValues(now);
    g.gain.setValueAtTime(Math.max(0.0001, g.gain.value), now);
    g.gain.linearRampToValueAtTime(0.0001, now + 0.03);
    drawbridge.stopTimer = setTimeout(() => {
      safeStopNode(s);
      safeDisconnect(g);
      drawbridge.stopTimer = null;
    }, 60);
  }

  function setDrawbridgeMoving(moving) {
    const next = Boolean(moving);
    if (next === drawbridge.moving) return;
    drawbridge.moving = next;
    if (next) {
      if (!paused) startDrawbridge();
    } else {
      stopDrawbridge();
    }
  }

  // =========================================================================
  // 3. 电梯上下（仅取前 3.0s，带 0.45s 交叉淡化循环）
  // =========================================================================
  function scheduleElevatorVoice(startAt) {
    const c = ctx;
    const buf = buffers.get('elevatorRide');
    if (!c || !buf || !worldGain || !elevator.moving || paused) return;

    const clipLen = Math.min(3.0, buf.duration);
    const crossfade = Math.min(0.45, clipLen * 0.25);
    const step = Math.max(0.25, clipLen - crossfade);
    const fadeIn = elevator.firstVoice ? 0.15 : crossfade;
    elevator.firstVoice = false;

    const src = c.createBufferSource();
    src.buffer = buf;
    src.loop = false;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, startAt);
    g.gain.linearRampToValueAtTime(0.75, startAt + fadeIn);
    g.gain.setValueAtTime(0.75, startAt + Math.max(fadeIn, clipLen - crossfade));
    g.gain.linearRampToValueAtTime(0.0001, startAt + clipLen);

    src.connect(g);
    g.connect(worldGain);

    const voice = { source: src, gain: g };
    elevator.voices.add(voice);
    src.onended = () => {
      elevator.voices.delete(voice);
      safeDisconnect(src);
      safeDisconnect(g);
    };
    src.start(startAt, 0, clipLen);

    elevator.nextStartTime = startAt + step;
    const delayMs = Math.max(30, (elevator.nextStartTime - c.currentTime - 0.15) * 1000);
    elevator.nextTimer = setTimeout(() => {
      elevator.nextTimer = null;
      if (elevator.moving && !paused && ctx) {
        const nextAt = Math.max(ctx.currentTime + 0.01, elevator.nextStartTime);
        scheduleElevatorVoice(nextAt);
      }
    }, delayMs);
  }

  function startElevatorLoop() {
    const c = ensureUnlocked();
    const buf = buffers.get('elevatorRide');
    if (!c || !buf || !worldGain || paused) return;
    elevator.nextTimer = clearTimer(elevator.nextTimer);
    elevator.firstVoice = true;
    scheduleElevatorVoice(c.currentTime + 0.01);
  }

  function stopElevatorLoop(immediate = false) {
    elevator.nextTimer = clearTimer(elevator.nextTimer);
    if (!ctx) {
      for (const v of elevator.voices) {
        safeStopNode(v.source);
        safeDisconnect(v.gain);
      }
      elevator.voices.clear();
      return;
    }
    const now = ctx.currentTime;
    const activeVoices = Array.from(elevator.voices);
    elevator.voices.clear();
    if (immediate) {
      for (const v of activeVoices) {
        safeStopNode(v.source);
        safeDisconnect(v.gain);
      }
      return;
    }
    for (const v of activeVoices) {
      v.gain.gain.cancelScheduledValues(now);
      v.gain.gain.setValueAtTime(Math.max(0.0001, v.gain.gain.value), now);
      v.gain.gain.linearRampToValueAtTime(0.0001, now + 0.2);
    }
    setTimeout(() => {
      for (const v of activeVoices) {
        safeStopNode(v.source);
        safeDisconnect(v.gain);
      }
    }, 240);
  }

  function setElevatorMoving(moving) {
    const next = Boolean(moving);
    if (next === elevator.moving) return;
    elevator.moving = next;
    if (next) {
      if (!paused) startElevatorLoop();
    } else {
      stopElevatorLoop(false);
    }
  }

  // =========================================================================
  // 4. 过载电流（单次，仅取前 2.5s）
  // =========================================================================
  function stopOverloadImmediate() {
    overload.stopTimer = clearTimer(overload.stopTimer);
    safeStopNode(overload.source);
    safeDisconnect(overload.gain);
    overload.source = null;
    overload.gain = null;
  }

  function playOverloadArc(gainScale = 1.0) {
    if (paused) return;
    const c = ensureUnlocked();
    const buf = buffers.get('overloadArc');
    if (!c || !buf || !worldGain) return;

    // 淡出上一声避免爆音
    if (overload.source && overload.gain) {
      const oldS = overload.source;
      const oldG = overload.gain;
      const now = c.currentTime;
      oldG.gain.cancelScheduledValues(now);
      oldG.gain.setValueAtTime(Math.max(0.0001, oldG.gain.value), now);
      oldG.gain.linearRampToValueAtTime(0.0001, now + 0.04);
      setTimeout(() => {
        safeStopNode(oldS);
        safeDisconnect(oldG);
      }, 60);
      overload.source = null;
      overload.gain = null;
    }
    overload.stopTimer = clearTimer(overload.stopTimer);

    const dur = Math.min(2.5, buf.duration);
    const fadeOut = Math.min(0.15, dur * 0.25);
    const level = Math.min(1, Math.max(0.05, gainScale)) * 0.85;
    const now = c.currentTime;

    const src = c.createBufferSource();
    src.buffer = buf;
    src.loop = false;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(level, now + 0.015);
    g.gain.setValueAtTime(level, now + Math.max(0.02, dur - fadeOut));
    g.gain.linearRampToValueAtTime(0.0001, now + dur);
    src.connect(g);
    g.connect(worldGain);

    src.onended = () => {
      if (overload.source === src) {
        overload.source = null;
        overload.gain = null;
      }
      safeDisconnect(src);
      safeDisconnect(g);
    };

    src.start(now, 0, dur);
    overload.source = src;
    overload.gain = g;
  }

  // =========================================================================
  // 5. 铁水吊桥场景背景音（上一个结束前 2.0s 启动下一个，交叉淡化）
  // =========================================================================
  function scheduleMachineryVoice(startAt) {
    const c = ctx;
    const buf = buffers.get('machineryAmbience');
    if (!c || !buf || !machinery.master || !machinery.active || paused) return;

    const dur = buf.duration;
    const step = Math.max(0.5, dur - 2.0);
    const fadeIn = machinery.firstVoice ? 0.6 : Math.min(0.8, step * 0.4);
    const fadeOut = Math.min(1.0, dur * 0.35);
    machinery.firstVoice = false;

    const src = c.createBufferSource();
    src.buffer = buf;
    src.loop = false;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, startAt);
    g.gain.linearRampToValueAtTime(1.0, startAt + fadeIn);
    g.gain.setValueAtTime(1.0, startAt + Math.max(fadeIn, dur - fadeOut));
    g.gain.linearRampToValueAtTime(0.0001, startAt + dur);
    src.connect(g);
    g.connect(machinery.master);

    const voice = { source: src, gain: g };
    machinery.voices.add(voice);
    src.onended = () => {
      machinery.voices.delete(voice);
      safeDisconnect(src);
      safeDisconnect(g);
    };
    src.start(startAt, 0, dur);

    machinery.nextStartTime = startAt + step;
    const delayMs = Math.max(50, (machinery.nextStartTime - c.currentTime - 0.2) * 1000);
    machinery.nextTimer = setTimeout(() => {
      machinery.nextTimer = null;
      if (machinery.active && !paused && ctx) {
        const nextAt = Math.max(ctx.currentTime + 0.01, machinery.nextStartTime);
        scheduleMachineryVoice(nextAt);
      }
    }, delayMs);
  }

  function startMachineryLoop() {
    const c = ensureUnlocked();
    const buf = buffers.get('machineryAmbience');
    if (!c || !buf || !machinery.master || paused) return;
    machinery.nextTimer = clearTimer(machinery.nextTimer);
    machinery.firstVoice = true;
    scheduleMachineryVoice(c.currentTime + 0.01);
  }

  function stopMachineryLoop(immediate = false) {
    machinery.nextTimer = clearTimer(machinery.nextTimer);
    if (!ctx || !machinery.master) {
      for (const v of machinery.voices) {
        safeStopNode(v.source);
        safeDisconnect(v.gain);
      }
      machinery.voices.clear();
      return;
    }
    const now = ctx.currentTime;
    const activeVoices = Array.from(machinery.voices);
    machinery.voices.clear();
    if (immediate) {
      machinery.master.gain.cancelScheduledValues(now);
      machinery.master.gain.setValueAtTime(0, now);
      for (const v of activeVoices) {
        safeStopNode(v.source);
        safeDisconnect(v.gain);
      }
      return;
    }
    machinery.master.gain.cancelScheduledValues(now);
    machinery.master.gain.setTargetAtTime(0, now, 0.12);
    for (const v of activeVoices) {
      v.gain.gain.cancelScheduledValues(now);
      v.gain.gain.setValueAtTime(Math.max(0.0001, v.gain.gain.value), now);
      v.gain.gain.linearRampToValueAtTime(0.0001, now + 0.4);
    }
    setTimeout(() => {
      for (const v of activeVoices) {
        safeStopNode(v.source);
        safeDisconnect(v.gain);
      }
    }, 450);
  }

  function setMachineryAmbience(intensity) {
    const clamped = clamp01(intensity);
    machinery.intensity = clamped;

    if (clamped > 0.01) {
      if (!machinery.active) {
        machinery.active = true;
        if (!paused) startMachineryLoop();
      }
      if (ctx && machinery.master && !paused) {
        machinery.master.gain.setTargetAtTime(clamped * 0.65, ctx.currentTime, 0.12);
      }
    } else if (clamped <= 0.005 && machinery.active) {
      machinery.active = false;
      stopMachineryLoop(false);
    } else if (ctx && machinery.master && !paused) {
      machinery.master.gain.setTargetAtTime(0, ctx.currentTime, 0.12);
    }
  }

  // =========================================================================
  // 6. 程序化合成 UI 音效与全息显现滋滋电流声（走 uiGain，暂停菜单仍可播放）
  // =========================================================================
  function playUiHover() {
    if (hidden || volume <= 0.001) return;
    const nowMs = globalThis.performance?.now?.() ?? Date.now();
    if (nowMs - lastHoverAt < 45) return;
    lastHoverAt = nowMs;

    const c = ensureUnlocked();
    if (!c || !uiGain || c.state !== 'running') return;
    const now = c.currentTime;

    // 轻微电子上扬微响
    const osc = c.createOscillator();
    const og = c.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(860, now);
    osc.frequency.exponentialRampToValueAtTime(1180, now + 0.042);
    og.gain.setValueAtTime(0.0001, now);
    og.gain.linearRampToValueAtTime(0.09, now + 0.005);
    og.gain.exponentialRampToValueAtTime(0.0001, now + 0.046);
    osc.connect(og);
    og.connect(uiGain);
    osc.onended = () => { safeDisconnect(osc); safeDisconnect(og); };
    osc.start(now);
    osc.stop(now + 0.052);

    // 极轻高通扫描线咔哒声
    const nSrc = c.createBufferSource();
    nSrc.buffer = getNoiseBuffer(c);
    const hp = c.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(3200, now);
    hp.Q.setValueAtTime(1.2, now);
    const ng = c.createGain();
    ng.gain.setValueAtTime(0.0001, now);
    ng.gain.linearRampToValueAtTime(0.06, now + 0.002);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.016);
    nSrc.connect(hp);
    hp.connect(ng);
    ng.connect(uiGain);
    nSrc.onended = () => { safeDisconnect(nSrc); safeDisconnect(hp); safeDisconnect(ng); };
    nSrc.start(now, Math.random() * 0.5, 0.02);
  }

  function playUiClick() {
    if (hidden || volume <= 0.001) return;
    const c = ensureUnlocked();
    if (!c || !uiGain || c.state !== 'running') return;
    const now = c.currentTime;
    const nBuf = getNoiseBuffer(c);

    // 1. 释放下坠音
    const drop = c.createOscillator();
    const dropG = c.createGain();
    drop.type = 'triangle';
    drop.frequency.setValueAtTime(390, now);
    drop.frequency.exponentialRampToValueAtTime(125, now + 0.11);
    dropG.gain.setValueAtTime(0.0001, now);
    dropG.gain.linearRampToValueAtTime(0.18, now + 0.006);
    dropG.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
    drop.connect(dropG);
    dropG.connect(uiGain);
    drop.onended = () => { safeDisconnect(drop); safeDisconnect(dropG); };
    drop.start(now);
    drop.stop(now + 0.13);

    // 2. 气压/继电器释放噗声
    const puff = c.createBufferSource();
    puff.buffer = nBuf;
    const puffBp = c.createBiquadFilter();
    puffBp.type = 'bandpass';
    puffBp.frequency.setValueAtTime(1100, now);
    puffBp.Q.setValueAtTime(1.4, now);
    const puffG = c.createGain();
    puffG.gain.setValueAtTime(0.0001, now);
    puffG.gain.linearRampToValueAtTime(0.11, now + 0.006);
    puffG.gain.exponentialRampToValueAtTime(0.0001, now + 0.092);
    puff.connect(puffBp);
    puffBp.connect(puffG);
    puffG.connect(uiGain);
    puff.onended = () => { safeDisconnect(puff); safeDisconnect(puffBp); safeDisconnect(puffG); };
    puff.start(now, Math.random() * 0.5, 0.1);

    // 3. 轻微破碎颗粒感（3 颗错开的高 Q 噪声碎片 + 细微玻璃/金属共振）
    const offsets = [0.004, 0.024, 0.052];
    const baseFreqs = [2400, 3700, 5100];
    for (let i = 0; i < offsets.length; i += 1) {
      const t = now + offsets[i];
      const jitter = 0.88 + Math.random() * 0.24;
      const freq = baseFreqs[i] * jitter;
      const dur = 0.018 + Math.random() * 0.01;

      const shardN = c.createBufferSource();
      shardN.buffer = nBuf;
      const sBp = c.createBiquadFilter();
      sBp.type = 'bandpass';
      sBp.frequency.setValueAtTime(freq, t);
      sBp.Q.setValueAtTime(6.5, t);
      const sG = c.createGain();
      sG.gain.setValueAtTime(0.0001, t);
      sG.gain.linearRampToValueAtTime(0.085, t + 0.002);
      sG.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      shardN.connect(sBp);
      sBp.connect(sG);
      sG.connect(uiGain);
      shardN.onended = () => { safeDisconnect(shardN); safeDisconnect(sBp); safeDisconnect(sG); };
      shardN.start(t, Math.random() * 0.6, dur + 0.005);

      const ping = c.createOscillator();
      const pingG = c.createGain();
      ping.type = 'sine';
      ping.frequency.setValueAtTime(freq, t);
      pingG.gain.setValueAtTime(0.0001, t);
      pingG.gain.linearRampToValueAtTime(0.04, t + 0.002);
      pingG.gain.exponentialRampToValueAtTime(0.0001, t + 0.026);
      ping.connect(pingG);
      pingG.connect(uiGain);
      ping.onended = () => { safeDisconnect(ping); safeDisconnect(pingG); };
      ping.start(t);
      ping.stop(t + 0.03);
    }
  }

  function playHoloReveal(duration = 0.42) {
    if (hidden || volume <= 0.001) return;
    const nowMs = globalThis.performance?.now?.() ?? Date.now();
    if (nowMs - lastHoloAt < 80) return;
    lastHoloAt = nowMs;

    const c = ensureUnlocked();
    if (!c || !uiGain || c.state !== 'running') return;
    const now = c.currentTime;
    const dur = Math.min(0.65, Math.max(0.24, Number.isFinite(duration) ? duration : 0.42));

    // 1. 电流底噪嗡鸣（sawtooth 110Hz 经带通 + 快速闪烁抖动）
    const buzz = c.createOscillator();
    buzz.type = 'sawtooth';
    buzz.frequency.setValueAtTime(110, now);
    const buzzBp = c.createBiquadFilter();
    buzzBp.type = 'bandpass';
    buzzBp.frequency.setValueAtTime(1450, now);
    buzzBp.Q.setValueAtTime(2.2, now);
    const buzzG = c.createGain();
    buzzG.gain.setValueAtTime(0.0001, now);
    buzzG.gain.linearRampToValueAtTime(0.075, now + 0.015);
    buzzG.gain.setValueAtTime(0.02, now + dur * 0.18);
    buzzG.gain.setValueAtTime(0.07, now + dur * 0.25);
    buzzG.gain.setValueAtTime(0.018, now + dur * 0.44);
    buzzG.gain.setValueAtTime(0.068, now + dur * 0.54);
    buzzG.gain.setValueAtTime(0.025, now + dur * 0.72);
    buzzG.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    buzz.connect(buzzBp);
    buzzBp.connect(buzzG);
    buzzG.connect(uiGain);
    buzz.onended = () => { safeDisconnect(buzz); safeDisconnect(buzzBp); safeDisconnect(buzzG); };
    buzz.start(now);
    buzz.stop(now + dur + 0.02);

    // 2. 滋滋电流噪点（白噪声带通扫频 + 碎裂幅值调制）
    const crackle = c.createBufferSource();
    crackle.buffer = getNoiseBuffer(c);
    const crBp = c.createBiquadFilter();
    crBp.type = 'bandpass';
    crBp.frequency.setValueAtTime(2600, now);
    crBp.frequency.linearRampToValueAtTime(4200, now + dur);
    crBp.Q.setValueAtTime(1.8, now);
    const crG = c.createGain();
    crG.gain.setValueAtTime(0.0001, now);
    crG.gain.linearRampToValueAtTime(0.14, now + 0.012);
    const steps = 6;
    const flutterEnd = Math.max(0.06, dur - 0.12);
    for (let s = 1; s < steps; s += 1) {
      const t = now + (flutterEnd * s) / steps;
      const amp = (s % 2 === 1) ? 0.035 + Math.random() * 0.03 : 0.11 + Math.random() * 0.03;
      crG.gain.linearRampToValueAtTime(amp, t);
    }
    crG.gain.setValueAtTime(0.09, now + flutterEnd);
    crG.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    crackle.connect(crBp);
    crBp.connect(crG);
    crG.connect(uiGain);
    crackle.onended = () => { safeDisconnect(crackle); safeDisconnect(crBp); safeDisconnect(crG); };
    crackle.start(now, Math.random() * 0.3, dur + 0.02);

    // 3. 轻柔锁定余音
    const lockStart = now + dur * 0.65;
    const shimmer = c.createOscillator();
    shimmer.type = 'sine';
    shimmer.frequency.setValueAtTime(1680, lockStart);
    shimmer.frequency.exponentialRampToValueAtTime(1320, lockStart + 0.09);
    const shG = c.createGain();
    shG.gain.setValueAtTime(0.0001, lockStart);
    shG.gain.linearRampToValueAtTime(0.035, lockStart + 0.012);
    shG.gain.exponentialRampToValueAtTime(0.0001, lockStart + 0.095);
    shimmer.connect(shG);
    shG.connect(uiGain);
    shimmer.onended = () => { safeDisconnect(shimmer); safeDisconnect(shG); };
    shimmer.start(lockStart);
    shimmer.stop(lockStart + 0.1);
  }

  // =========================================================================
  // 公共控制
  // =========================================================================
  function setPaused(nextPaused) {
    const p = Boolean(nextPaused);
    if (p === paused) return;
    paused = p;
    if (!ctx) return;
    const now = ctx.currentTime;
    if (paused) {
      elevator.nextTimer = clearTimer(elevator.nextTimer);
      machinery.nextTimer = clearTimer(machinery.nextTimer);
      stopTrackMotor();
      stopDrawbridge();
      if (worldGain) {
        worldGain.gain.cancelScheduledValues(now);
        worldGain.gain.setTargetAtTime(0.0001, now, 0.04);
      }
    } else {
      if (worldGain) {
        worldGain.gain.cancelScheduledValues(now);
        worldGain.gain.setTargetAtTime(1.0, now, 0.05);
      }
      if (!hidden) {
        if (track.active && !track.source) startTrackMotor();
        if (drawbridge.moving && !drawbridge.source) startDrawbridge();
        if (elevator.moving && elevator.nextTimer === null) startElevatorLoop();
        if (machinery.active && machinery.nextTimer === null) startMachineryLoop();
      }
    }
  }

  function setHidden(nextHidden) {
    const h = Boolean(nextHidden);
    if (h === hidden) return;
    hidden = h;
    if (!ctx) return;
    if (hidden) {
      if (ctx.state === 'running') {
        ctx.suspend()?.catch(() => {});
      }
    } else if (ctx.state === 'suspended') {
      ctx.resume()?.catch(() => { armGesture(); });
    }
  }

  function stopAll() {
    track.active = false;
    drawbridge.moving = false;
    elevator.moving = false;
    machinery.active = false;
    machinery.intensity = 0;

    track.stopTimer = clearTimer(track.stopTimer);
    safeStopNode(track.source);
    safeDisconnect(track.gain);
    track.source = null;
    track.gain = null;

    drawbridge.stopTimer = clearTimer(drawbridge.stopTimer);
    safeStopNode(drawbridge.source);
    safeDisconnect(drawbridge.gain);
    drawbridge.source = null;
    drawbridge.gain = null;

    stopElevatorLoop(true);
    stopOverloadImmediate();
    stopMachineryLoop(true);
  }

  function setVolume(next) {
    const clamped = Math.min(1, Math.max(0, Number.isFinite(next) ? next : defaultVolume));
    volume = clamped;
    if (clamped > 0.01) lastNonZeroVolume = clamped;
    if (masterGain && ctx) {
      masterGain.gain.setValueAtTime(clamped, ctx.currentTime);
    }
    try {
      globalThis.localStorage?.setItem(storageKey, clamped.toFixed(3));
    } catch { /* ignore */ }
  }

  function toggleMute() {
    if (volume > 0.001) {
      setVolume(0);
    } else {
      setVolume(lastNonZeroVolume > 0.01 ? lastNonZeroVolume : defaultVolume);
    }
    return volume;
  }

  // 注册首次交互监听以便尽早解锁并预解码音效
  armGesture();

  return {
    unlock: ensureUnlocked,
    setVolume,
    getVolume: () => volume,
    isMuted: () => volume <= 0.001,
    toggleMute,
    setPaused,
    setHidden,
    stopAll,
    setTrackMotor,
    setDrawbridgeMoving,
    setElevatorMoving,
    playOverloadArc,
    setMachineryAmbience,
    playUiHover,
    playUiClick,
    playHoloReveal,
  };
}

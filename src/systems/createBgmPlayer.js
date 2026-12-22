/**
 * 全局循环背景音乐控制器（跨主菜单与关卡持续播放，支持 localStorage 音量记忆与首次交互自动解锁）
 */
export function createBgmPlayer(url, { storageKey = 'acg.bgmVolume.v2', defaultVolume = 0.2 } = {}) {
  let volume = defaultVolume;
  try {
    const raw = globalThis.localStorage?.getItem(storageKey);
    const parsed = raw === null ? NaN : Number(raw);
    if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1) {
      volume = parsed;
    }
  } catch { /* 忽略无权限存储环境 */ }

  let lastNonZeroVolume = volume > 0.01 ? volume : defaultVolume;
  const audio = new Audio(url);
  audio.loop = true;
  audio.preload = 'auto';
  audio.volume = volume;
  audio.muted = volume <= 0.001;

  let manuallyPaused = false;
  let gestureArmed = false;

  function disarmGesture() {
    if (!gestureArmed) return;
    gestureArmed = false;
    window.removeEventListener('pointerdown', onFirstGesture, true);
    window.removeEventListener('keydown', onFirstGesture, true);
  }

  function onFirstGesture() {
    disarmGesture();
    if (!manuallyPaused) {
      audio.play()?.catch(() => {});
    }
  }

  function armGesture() {
    if (gestureArmed) return;
    gestureArmed = true;
    window.addEventListener('pointerdown', onFirstGesture, true);
    window.addEventListener('keydown', onFirstGesture, true);
  }

  function ensurePlaying() {
    manuallyPaused = false;
    if (!audio.paused) return;
    const p = audio.play();
    if (p && typeof p.then === 'function') {
      p.then(disarmGesture).catch(() => {
        armGesture();
      });
    }
  }

  function setVolume(next) {
    const clamped = Math.min(1, Math.max(0, Number.isFinite(next) ? next : defaultVolume));
    volume = clamped;
    if (clamped > 0.01) lastNonZeroVolume = clamped;
    audio.volume = clamped;
    audio.muted = clamped <= 0.001;
    try {
      globalThis.localStorage?.setItem(storageKey, clamped.toFixed(3));
    } catch { /* ignore */ }
    if (clamped > 0.001 && !manuallyPaused) {
      ensurePlaying();
    }
  }

  function toggleMute() {
    if (volume > 0.001) {
      setVolume(0);
    } else {
      setVolume(lastNonZeroVolume > 0.01 ? lastNonZeroVolume : defaultVolume);
    }
    return volume;
  }

  function pause() {
    manuallyPaused = true;
    audio.pause();
  }

  function resume() {
    ensurePlaying();
  }

  return {
    ensurePlaying,
    setVolume,
    getVolume: () => volume,
    isMuted: () => volume <= 0.001,
    toggleMute,
    pause,
    resume,
  };
}

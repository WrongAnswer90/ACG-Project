import { B1_AMBIENT, F1_AMBIENT, MACHINERY_NORTH_Z, f1LightBlend } from './scene/f1Layout.js';
import { MACHINERY_TUNING } from './scene/createMachineryHall.js';
import { mountMainMenuScene } from './scene/createMainMenuScene.js';
import { createBgmPlayer } from './systems/createBgmPlayer.js';
import { createSfxManager } from './systems/createSfxManager.js';
import bgmUrl from './music/bgm/rusted-interval.mp3';
import machineryAmbienceUrl from './music/ambience/machinery-hall-loop.mp3';
import trackMotorUrl from './music/sfx/track-motor.mp3';
import drawbridgeLiftUrl from './music/sfx/drawbridge-lift.mp3';
import elevatorRideUrl from './music/sfx/elevator-ride.mp3';
import overloadArcUrl from './music/sfx/overload-arc.mp3';
import './style.css';
import * as THREE from 'three';
import { createInput } from './input.js';
import { createPlayer } from './models/createPlayer.js';
import { preloadRobotTextures } from './models/createPbrMaterial.js';
import { createScene } from './scene/createScene.js';
import { createThirdPersonCamera } from './camera/thirdPersonCamera.js';
import { createPlayerController } from './player/playerController.js';
import { createDoorInteraction } from './systems/createDoorInteraction.js';
import { captureCheckpoint, readCheckpoint, restoreCheckpoint, saveCheckpoint } from './systems/checkpoint.js';
import { canDock, createPickupInteraction } from './systems/createPickupInteraction.js';
import { createRoom } from './scene/createRoom.js';
import { createGameRoom } from './scene/createGameRoom.js';
import { createIndustrialRoom } from './scene/createIndustrialRoom.js';
import { createPhysicsWorld } from './systems/createPhysicsWorld.js';
import { createDeathDetector } from './systems/createDeathDetector.js';
import { startTrackDebug } from './debug/startTrackDebug.js';
import { createColliderDebug } from './debug/createColliderDebug.js';
import { createDoorController } from './systems/createDoorController.js';
import { createMotionBlur } from './systems/createMotionBlur.js';
import { createImpactSparks } from './systems/createImpactSparks.js';
import { createBatteryArcFx } from './systems/createBatteryArcFx.js';
import { createOilTrackSystem } from './systems/createOilTrackSystem.js';
import { createBakedLightmapSystem } from './systems/createBakedLightmapSystem.js';
import { createMinimap } from './systems/createMinimap.js';
import { collectShaderVariantTargets, compileShaderTargetsInBatches } from './systems/shaderWarmup.js';

// 全局画面动态模糊参数（与履带专属动态模糊独立）
const globalMotionBlurSettings = {
  enabled: false,
  intensity: 0.62,  // 基础模糊拖尾强度 [0, 0.92]
  speedScale: 1.0,  // 速度响应系数 [0, 2]
};

// 临时履带调试入口，改为 false 即可恢复原游戏和开始菜单。
const TRACK_DEBUG = false;

// 主菜单标题（直接修改这两个常量即可更改标题与副标题）
const GAME_TITLE = 'LOW BATTERY';
const GAME_SUBTITLE = '低电量 // SECTOR B1–F1';

const app = document.querySelector('#app');
const bgmPlayer = createBgmPlayer(bgmUrl);
const sfxManager = createSfxManager({
  urls: {
    machineryAmbience: machineryAmbienceUrl,
    trackMotor: trackMotorUrl,
    drawbridgeLift: drawbridgeLiftUrl,
    elevatorRide: elevatorRideUrl,
    overloadArc: overloadArcUrl,
  },
});
// 全局按钮音效代理（覆盖主菜单、暂停、设置、确认框、密码盒、电梯面板、死亡/结局页等所有非禁用按钮）
let lastHoveredBtn = null;
document.addEventListener('pointerover', (event) => {
  const btn = event.target instanceof Element ? event.target.closest('button') : null;
  if (!btn || btn.disabled || btn === lastHoveredBtn) return;
  lastHoveredBtn = btn;
  sfxManager.playUiHover();
}, true);
document.addEventListener('pointerout', (event) => {
  if (!lastHoveredBtn) return;
  const related = event.relatedTarget instanceof Element ? event.relatedTarget.closest('button') : null;
  if (related !== lastHoveredBtn) lastHoveredBtn = null;
}, true);
document.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  const btn = event.target instanceof Element ? event.target.closest('button') : null;
  if (!btn || btn.disabled) return;
  sfxManager.playUiClick();
}, true);
let disposeGame;
let disposeMenuEffects;
let gameSession = 0;

function showMainMenu() {
  disposeMenuEffects?.();
  disposeMenuEffects = null;
  disposeGame?.();
  app.classList.remove('is-dead');
  sfxManager.stopAll();
  sfxManager.setPaused(false);
  bgmPlayer.ensurePlaying();
  const checkpoint = readCheckpoint();
  app.innerHTML = `
    <main class="start-menu">
      <canvas id="menu-scene-canvas" class="start-menu__canvas" aria-hidden="true"></canvas>
      <div class="start-menu__scrim" aria-hidden="true"></div>
      <div class="start-menu__optic" aria-hidden="true">
        <span class="optic-corner optic-corner--tl"></span>
        <span class="optic-corner optic-corner--tr"></span>
        <span class="optic-corner optic-corner--bl"></span>
        <span class="optic-corner optic-corner--br"></span>
        <div class="optic-meta optic-meta--tl"><span class="optic-dot"></span><span>EXT-OPTIC // CAM-01</span></div>
        <div class="optic-meta optic-meta--tr">SECTOR B1 // FOUNDRY</div>
        <div class="optic-meta optic-meta--bl">UNIT-04 STANDBY · LOW BATTERY</div>
      </div>
      <div class="start-menu__content">
        <h1 class="menu-holo-title">${GAME_TITLE}</h1>
        <div class="menu-holo-subtitle">${GAME_SUBTITLE}</div>
        <nav class="menu-actions" aria-label="主菜单操作">
          <button id="start-game" class="pause-btn pause-btn--primary" type="button">开始游戏</button>
          ${checkpoint ? '<button id="continue-game" class="pause-btn" type="button">继续存档</button>' : ''}
          <button id="menu-settings-btn" class="pause-btn" type="button">设置</button>
          <button id="menu-help-btn" class="pause-btn" type="button">玩法说明</button>
          <button id="menu-quit-btn" class="pause-btn pause-btn--danger" type="button">退出游戏</button>
        </nav>
      </div>
      <div class="start-menu__dev">
        <button id="test-game-1" class="menu-dev-btn" type="button">测试模式1</button>
        <button id="test-game-2" class="menu-dev-btn" type="button">测试模式2</button>
      </div>
      <section id="menu-settings-modal" class="tutorial-modal pause-modal" role="dialog" aria-modal="true" aria-label="系统设置" hidden>
        <div class="tutorial-panel">
          <div class="tutorial-panel__bg" aria-hidden="true"></div>
          <svg class="tutorial-panel__svg" viewBox="0 0 1000 600" preserveAspectRatio="none" aria-hidden="true">
            <polygon class="tutorial-panel__outline" points="24,20 340,20 394,74 936,74 976,114 976,576 600,576 546,522 64,522 24,482" />
            <polygon class="tutorial-panel__inner-line" points="38,34 334,34 388,88 930,88 962,120 962,562 606,562 552,508 70,508 38,476" />
            <polyline class="tutorial-panel__accent" points="24,88 24,20 112,20" />
            <polyline class="tutorial-panel__accent" points="892,576 976,576 976,496" />
          </svg>
          <div class="tutorial-panel__tab-badge">SYSTEM SETTINGS</div>
          <div class="pause-panel__content">
            <h2 class="tutorial-panel__title">系统设置</h2>
            <div class="tutorial-panel__divider" aria-hidden="true"></div>
            <div class="settings-list">
              <div class="settings-row">
                <span class="settings-label">背景音乐音量</span>
                <div class="settings-controls">
                  <input id="menu-bgm-slider" class="settings-slider" type="range" min="0" max="100" step="1" aria-label="背景音乐音量" />
                  <span id="menu-bgm-value" class="settings-value">20%</span>
                  <button id="menu-bgm-mute" class="settings-mute-btn" type="button">静音</button>
                </div>
              </div>
              <div class="settings-row">
                <span class="settings-label">游戏音效音量</span>
                <div class="settings-controls">
                  <input id="menu-sfx-slider" class="settings-slider" type="range" min="0" max="100" step="1" aria-label="游戏音效音量" />
                  <span id="menu-sfx-value" class="settings-value">70%</span>
                  <button id="menu-sfx-mute" class="settings-mute-btn" type="button">静音</button>
                </div>
              </div>
            </div>
            <div class="pause-help-actions">
              <button id="menu-settings-close" class="pause-btn" type="button">返回主菜单</button>
            </div>
          </div>
        </div>
      </section>
      <section id="menu-help-modal" class="tutorial-modal pause-modal" role="dialog" aria-modal="true" aria-label="玩法说明" hidden>
        <div class="tutorial-panel">
          <div class="tutorial-panel__bg" aria-hidden="true"></div>
          <svg class="tutorial-panel__svg" viewBox="0 0 1000 600" preserveAspectRatio="none" aria-hidden="true">
            <polygon class="tutorial-panel__outline" points="24,20 340,20 394,74 936,74 976,114 976,576 600,576 546,522 64,522 24,482" />
            <polygon class="tutorial-panel__inner-line" points="38,34 334,34 388,88 930,88 962,120 962,562 606,562 552,508 70,508 38,476" />
            <polyline class="tutorial-panel__accent" points="24,88 24,20 112,20" />
            <polyline class="tutorial-panel__accent" points="892,576 976,576 976,496" />
          </svg>
          <div class="tutorial-panel__tab-badge">FIELD MANUAL</div>
          <div class="pause-panel__content">
            <h2 class="tutorial-panel__title">操作与玩法说明</h2>
            <div class="tutorial-panel__divider" aria-hidden="true"></div>
            <div class="pause-help-grid">
              <div class="pause-help-item"><kbd>W A S D</kbd><span>前进 / 后退 / 转向</span></div>
              <div class="pause-help-item"><kbd>SHIFT</kbd><span>加速行驶（耗电加倍）</span></div>
              <div class="pause-help-item"><kbd>鼠标</kbd><span>旋转第三人称视角</span></div>
              <div class="pause-help-item"><kbd>长按 E</kbd><span>开关门、按钮与控制台</span></div>
              <div class="pause-help-item"><kbd>长按 Q</kbd><span>拾取电池 / 对接充电桩</span></div>
              <div class="pause-help-item"><kbd>双击 Q</kbd><span>消耗电池 +25% 电量并加速</span></div>
              <div class="pause-help-item"><kbd>长按 SPACE</kbd><span>进入自由视角观察</span></div>
              <div class="pause-help-item"><kbd>ESC</kbd><span>暂停 / 返回上一级</span></div>
            </div>
            <div class="pause-help-actions">
              <button id="menu-help-close" class="pause-btn" type="button">返回主菜单</button>
            </div>
          </div>
        </div>
      </section>
      <div id="menu-black-fade" class="menu-black-fade" aria-hidden="true"></div>
    </main>
  `;
  const menuCanvas = document.querySelector('#menu-scene-canvas');
  if (menuCanvas) disposeMenuEffects = mountMainMenuScene(menuCanvas);

  const helpModal = document.querySelector('#menu-help-modal');
  const settingsModal = document.querySelector('#menu-settings-modal');
  const menuBgmSlider = document.querySelector('#menu-bgm-slider');
  const menuBgmValue = document.querySelector('#menu-bgm-value');
  const menuBgmMute = document.querySelector('#menu-bgm-mute');
  const menuSfxSlider = document.querySelector('#menu-sfx-slider');
  const menuSfxValue = document.querySelector('#menu-sfx-value');
  const menuSfxMute = document.querySelector('#menu-sfx-mute');
  const syncMenuAudio = () => {
    const pct = Math.round(bgmPlayer.getVolume() * 100);
    menuBgmSlider.value = String(pct);
    menuBgmValue.textContent = `${pct}%`;
    menuBgmMute.textContent = pct === 0 ? '取消静音' : '静音';
    menuBgmMute.classList.toggle('is-muted', pct === 0);

    const sfxPct = Math.round(sfxManager.getVolume() * 100);
    menuSfxSlider.value = String(sfxPct);
    menuSfxValue.textContent = `${sfxPct}%`;
    menuSfxMute.textContent = sfxPct === 0 ? '取消静音' : '静音';
    menuSfxMute.classList.toggle('is-muted', sfxPct === 0);
  };
  syncMenuAudio();
  menuBgmSlider.addEventListener('input', () => {
    bgmPlayer.setVolume(Number(menuBgmSlider.value) / 100);
    syncMenuAudio();
  });
  menuBgmMute.addEventListener('click', () => {
    bgmPlayer.toggleMute();
    syncMenuAudio();
  });
  menuSfxSlider.addEventListener('input', () => {
    sfxManager.setVolume(Number(menuSfxSlider.value) / 100);
    syncMenuAudio();
  });
  menuSfxMute.addEventListener('click', () => {
    sfxManager.toggleMute();
    syncMenuAudio();
  });
  const openOverlay = (el) => {
    el.hidden = false;
    void el.offsetWidth;
    sfxManager.playHoloReveal(0.34);
    requestAnimationFrame(() => el.classList.add('is-visible'));
  };
  const closeOverlay = (el) => {
    el.classList.remove('is-visible');
    setTimeout(() => { if (!el.classList.contains('is-visible')) el.hidden = true; }, 320);
  };
  const openHelp = () => openOverlay(helpModal);
  const closeHelp = () => closeOverlay(helpModal);
  const openSettings = () => { syncMenuAudio(); openOverlay(settingsModal); };
  const closeSettings = () => closeOverlay(settingsModal);
  const onMenuEsc = (e) => {
    if (e.code !== 'Escape') return;
    if (!settingsModal.hidden) {
      e.preventDefault();
      closeSettings();
    } else if (!helpModal.hidden) {
      e.preventDefault();
      closeHelp();
    }
  };
  window.addEventListener('keydown', onMenuEsc);
  const blackFade = document.querySelector('#menu-black-fade');
  let launching = false;
  let launchTimer = null;
  const cleanupMenu = () => {
    window.removeEventListener('keydown', onMenuEsc);
    if (launchTimer) {
      clearTimeout(launchTimer);
      launchTimer = null;
    }
    disposeMenuEffects?.();
    disposeMenuEffects = null;
  };
  const prevDisposeFx = disposeMenuEffects;
  disposeMenuEffects = () => {
    window.removeEventListener('keydown', onMenuEsc);
    if (launchTimer) {
      clearTimeout(launchTimer);
      launchTimer = null;
    }
    prevDisposeFx?.();
  };
  const launchWithFade = (fn) => {
    if (launching) return;
    launching = true;
    blackFade?.classList.add('is-active');
    launchTimer = setTimeout(() => {
      launchTimer = null;
      cleanupMenu();
      fn();
    }, 560);
  };

  document.querySelector('#test-game-1').addEventListener('click', () => launchWithFade(() => startGame('test1')));
  document.querySelector('#test-game-2').addEventListener('click', () => launchWithFade(() => startGame('test2')));
  document.querySelector('#continue-game')?.addEventListener('click', () => launchWithFade(() => startGame('game', checkpoint)));
  document.querySelector('#start-game').addEventListener('click', () => launchWithFade(() => startGame('game')));
  document.querySelector('#menu-settings-btn').addEventListener('click', openSettings);
  document.querySelector('#menu-settings-close').addEventListener('click', closeSettings);
  document.querySelector('#menu-help-btn').addEventListener('click', openHelp);
  document.querySelector('#menu-help-close').addEventListener('click', closeHelp);
  document.querySelector('#menu-quit-btn').addEventListener('click', () => {
    cleanupMenu();
    bgmPlayer.pause();
    try { window.close(); } catch { /* ignore */ }
    showShutdownScreen();
  });
}

function showShutdownScreen() {
  disposeMenuEffects?.();
  disposeMenuEffects = null;
  disposeGame?.();
  sfxManager.stopAll();
  sfxManager.setPaused(false);
  bgmPlayer.pause();
  app.classList.remove('is-dead');
  app.innerHTML = `
    <main class="shutdown-screen">
      <section class="shutdown-card" aria-label="系统已离线">
        <div class="shutdown-card__badge">SYSTEM OFFLINE // SESSION TERMINATED</div>
        <h1>已退出运行</h1>
        <p>机体已进入休眠待机状态。由于浏览器安全限制，如标签页未自动关闭，请直接关闭当前窗口；或点击下方按钮重新唤醒。</p>
        <button id="shutdown-reboot-btn" class="pause-btn pause-btn--primary" type="button">重新唤醒 · 返回主菜单</button>
      </section>
    </main>
  `;
  document.querySelector('#shutdown-reboot-btn')?.addEventListener('click', showMainMenu, { once: true });
}

function disposeScene(scene) {
  const geometries = new Set();
  const materials = new Set();
  scene.traverse((object) => {
    if (object.geometry) {
      geometries.add(object.geometry);
    }
    const objectMaterials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of objectMaterials) {
      if (material) {
        materials.add(material);
      }
    }
    object.shadow?.dispose();
    if (object.isInstancedMesh) {
      object.dispose();
    }
  });
  geometries.forEach((geometry) => geometry.dispose());
  materials.forEach((material) => material.dispose());
}

async function startGame(mode = 'game', checkpoint = null) {
  disposeGame?.();
  bgmPlayer.ensurePlaying();
  const session = ++gameSession;
  app.classList.remove('is-dead');
  app.innerHTML = `
    <canvas id="game" aria-label="方块主角的三维场景"></canvas>
    <div id="scene-fade" class="scene-fade" aria-hidden="true">
      <div id="loading-box" class="loading-box">
        <div class="loading-box__header">
          <span id="loading-stage-label">LOADING TEXTURES</span>
          <span id="loading-progress-text">0%</span>
        </div>
        <div class="loading-box__bar">
          <div id="loading-progress-fill" class="loading-box__fill"></div>
        </div>
      </div>
    </div>
    <div class="impact-vignette" aria-hidden="true"></div>
    <div id="impact-noise" class="impact-noise" aria-hidden="true"></div>
    <div id="low-power-vignette" class="low-power-vignette" aria-hidden="true"></div>
    <div id="low-power-big-flash" class="low-power-big-flash" aria-hidden="true"></div>
    <div id="low-power-blackout" class="low-power-blackout" aria-hidden="true"></div>
    <div id="power-surge-overlay" class="power-surge-overlay" aria-hidden="true"></div>
    <div id="speed-boost-overlay" class="speed-boost-overlay" aria-hidden="true"></div>
    <div id="power-hud" class="power-hud is-holo-hidden" aria-live="polite">
      <div class="power-hud__header">
        <span>SYS POWER</span>
        <span id="power-hud-value" class="power-hud__value">100%</span>
      </div>
      <div class="power-hud__bar">
        <div id="power-hud-fill" class="power-hud__fill"></div>
      </div>
      <canvas id="power-arcs-canvas" class="battery-hud__arcs" aria-hidden="true"></canvas>
    </div>
    <div id="free-cam-hud" class="free-cam-hud" hidden aria-live="polite">
      <div id="free-cam-charge" class="free-cam-charge" hidden>
        <span class="free-cam-charge__label">HOLD SPACE // FREE CAM</span>
        <div class="free-cam-charge__bar">
          <div id="free-cam-charge-fill" class="free-cam-charge__fill"></div>
        </div>
      </div>
      <div id="free-cam-banner" class="free-cam-banner" hidden>
        <span class="free-cam-banner__badge">FREE CAM</span>
        <span class="free-cam-banner__hint">WASD 移动 · SPACE 上升 · SHIFT 下降 · 鼠标视角 · ESC 退出</span>
      </div>
    </div>
    <div id="battery-overload-toast" class="battery-overload-toast" role="status">OVERLOAD // 核心过载禁止叠充</div>
    <div id="intro-control-hint" class="intro-control-hint is-holo-hidden" role="status" aria-live="polite">
      <span class="intro-control-hint__badge">SYSTEM ONLINE</span>
      <span class="intro-control-hint__text"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> 移动 · <kbd>SHIFT</kbd> 加速 · 鼠标控制视角</span>
    </div>
    <div id="pickup-hold-hint" class="pickup-hold-hint is-holo-hidden" aria-hidden="true">
      <span class="pickup-hold-hint__text">长按进行交互</span>
      <span class="pickup-hold-hint__arrow">▶</span>
    </div>
    <section id="tutorial-modal" class="tutorial-modal" role="dialog" aria-modal="true" aria-label="系统操作说明" hidden>
      <div id="tutorial-panel" class="tutorial-panel">
        <div class="tutorial-panel__bg" aria-hidden="true"></div>
        <svg class="tutorial-panel__svg" viewBox="0 0 1000 600" preserveAspectRatio="none" aria-hidden="true">
          <polygon class="tutorial-panel__outline" points="24,20 340,20 394,74 936,74 976,114 976,576 600,576 546,522 64,522 24,482" />
          <polygon class="tutorial-panel__inner-line" points="38,34 334,34 388,88 930,88 962,120 962,562 606,562 552,508 70,508 38,476" />
          <polyline class="tutorial-panel__accent" points="24,88 24,20 112,20" />
          <polyline class="tutorial-panel__accent" points="892,576 976,576 976,496" />
        </svg>
        <div id="tutorial-badge" class="tutorial-panel__tab-badge">SYSTEM GUIDE</div>
        <div class="tutorial-panel__content">
          <h2 id="tutorial-title" class="tutorial-panel__title">说明标题</h2>
          <div class="tutorial-panel__divider" aria-hidden="true"></div>
          <div id="tutorial-body" class="tutorial-panel__body"></div>
          <div id="tutorial-tip" class="tutorial-panel__tip" hidden></div>
        </div>
        <div id="tutorial-esc-hint" class="tutorial-esc-hint">按 <kbd>ESC</kbd> 继续</div>
      </div>
    </section>
    <div id="door-prompt" class="door-prompt" hidden aria-label="按住 E 开关门">
      <svg class="door-prompt__frame" viewBox="0 0 60 60" aria-hidden="true">
        <path class="door-prompt__ticks" d="M 1 13 L 1 1 L 13 1 M 47 1 L 59 1 L 59 13 M 59 47 L 59 59 L 47 59 M 13 59 L 1 59 L 1 47" />
        <path class="door-prompt__track" d="M 14 5 L 51 5 L 55 9 L 55 46 L 46 55 L 9 55 L 5 51 L 5 14 Z" pathLength="100" />
        <path class="door-prompt__inner" d="M 16 9 L 49 9 L 51 11 L 51 44 L 44 51 L 11 51 L 9 49 L 9 16 Z" />
        <path class="door-prompt__progress" d="M 14 5 L 51 5 L 55 9 L 55 46 L 46 55 L 9 55 L 5 51 L 5 14 Z" pathLength="100" />
      </svg>
      <span class="door-prompt__key">E</span>
      <span id="door-prompt-tag" class="door-prompt__tag">DOOR</span>
    </div>
    <div id="pickup-prompt" class="door-prompt" hidden aria-label="按住 Q 拾取电池">
      <svg class="door-prompt__frame" viewBox="0 0 60 60" aria-hidden="true">
        <path class="door-prompt__ticks" d="M 1 13 L 1 1 L 13 1 M 47 1 L 59 1 L 59 13 M 59 47 L 59 59 L 47 59 M 13 59 L 1 59 L 1 47" />
        <path class="door-prompt__track" d="M 14 5 L 51 5 L 55 9 L 55 46 L 46 55 L 9 55 L 5 51 L 5 14 Z" pathLength="100" />
        <path class="door-prompt__inner" d="M 16 9 L 49 9 L 51 11 L 51 44 L 44 51 L 11 51 L 9 49 L 9 16 Z" />
        <path class="door-prompt__progress" d="M 14 5 L 51 5 L 55 9 L 55 46 L 46 55 L 9 55 L 5 51 L 5 14 Z" pathLength="100" />
      </svg>
      <span class="door-prompt__key">Q</span>
      <span class="door-prompt__tag">CELL</span>
    </div>
    <div id="save-toast" role="status" class="save-toast"></div>
    <div id="battery-hud" class="battery-hud is-holo-hidden" aria-label="电池槽位（0 / 4）">
      <div class="battery-hud__header">
        <span>CELL BAY</span>
        <span id="battery-hud-count" class="battery-hud__count">0/4</span>
      </div>
      <div class="battery-slots">
        ${Array.from({ length: 4 }, () => `
          <div class="battery-slot__wrap">
            <div class="battery-slot__led" aria-hidden="true"></div>
            <div class="battery-slot">
            <svg class="battery-slot__ghost" viewBox="0 0 50 86" aria-hidden="true">
              <!-- 空槽位半透明浅色细线电池轮廓与正负极标识 -->
              <rect x="9" y="13" width="9" height="4" fill="none" stroke="rgba(205, 228, 245, 0.34)" stroke-width="1" />
              <rect x="32" y="10" width="9" height="7" fill="none" stroke="rgba(205, 228, 245, 0.34)" stroke-width="1" />
              <text x="13.5" y="30" text-anchor="middle" fill="rgba(210, 230, 245, 0.45)" font-size="11" font-weight="700" font-family="monospace">-</text>
              <text x="36.5" y="30" text-anchor="middle" fill="rgba(210, 230, 245, 0.45)" font-size="11" font-weight="700" font-family="monospace">+</text>
              <polygon points="10,17 45,17 45,73 40,78 5,78 5,22" fill="none" stroke="rgba(195, 222, 240, 0.28)" stroke-width="1.1" />
              <line x1="6" y1="43" x2="44" y2="43" stroke="rgba(195, 222, 240, 0.2)" stroke-width="1" />
              <line x1="6" y1="57" x2="44" y2="57" stroke="rgba(195, 222, 240, 0.2)" stroke-width="1" />
              <text x="25" y="53" text-anchor="middle" fill="rgba(195, 222, 240, 0.24)" font-size="8" font-weight="700" font-family="monospace">12V</text>
            </svg>
            <svg class="battery-slot__icon" viewBox="0 0 48 88" aria-hidden="true">
              <!-- 左侧负极焊片与斜伸旧导线 -->
              <rect x="8" y="8" width="9" height="5" fill="#9ea6ad" />
              <polyline points="12,10 9,3 5,1" fill="none" stroke="#23262a" stroke-width="3" />
              <line x1="5" y1="1" x2="3" y2="-1" stroke="#b89860" stroke-width="2" />
              <!-- 右侧正极铜锈接线柱 -->
              <rect x="31" y="3" width="8" height="10" fill="#8b5a3c" />
              <rect x="31" y="3" width="8" height="3" fill="#a8704e" />
              <!-- 顶部黑胶封板与金属卷边 -->
              <rect x="3" y="12" width="42" height="5" fill="#8f979e" />
              <rect x="6" y="13" width="36" height="3" fill="#1b1e21" />
              <!-- 军绿灰铁皮壳体 -->
              <rect x="3" y="17" width="42" height="64" fill="#686d5f" />
              <rect x="3" y="17" width="7" height="64" fill="#7c8272" opacity="0.55" />
              <rect x="37" y="17" width="8" height="64" fill="#494d42" opacity="0.65" />
              <!-- 12V 字样与刮痕 -->
              <text x="24" y="34" text-anchor="middle" fill="#cdd2c6" font-size="11" font-weight="700" font-family="monospace">12V</text>
              <!-- 中部黑色布基电工胶带 -->
              <rect x="2" y="42" width="44" height="20" fill="#1e2023" />
              <rect x="3" y="44" width="20" height="16" fill="#2e3135" opacity="0.65" />
              <!-- 底部金属卷边与锈迹 -->
              <rect x="3" y="79" width="42" height="5" fill="#889098" />
              <rect x="8" y="68" width="9" height="7" fill="#7a462b" opacity="0.55" />
              <rect x="31" y="21" width="6" height="5" fill="#7a462b" opacity="0.45" />
            </svg>
            </div>
          </div>
        `).join('')}
      </div>
      <canvas id="battery-arcs-canvas" class="battery-hud__arcs" aria-hidden="true"></canvas>
    </div>
    <div id="battery-overload-toast" class="battery-overload-toast" role="status">OVERLOAD // 核心过载禁止叠充</div>
    <div id="intro-control-hint" class="intro-control-hint is-holo-hidden" role="status" aria-live="polite">
      <span class="intro-control-hint__badge">SYSTEM ONLINE</span>
      <span class="intro-control-hint__text"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> 移动 · <kbd>SHIFT</kbd> 加速 · 鼠标控制视角</span>
    </div>
    <div id="pickup-hold-hint" class="pickup-hold-hint is-holo-hidden" aria-hidden="true">
      <span class="pickup-hold-hint__text">长按进行交互</span>
      <span class="pickup-hold-hint__arrow">▶</span>
    </div>
    <section id="tutorial-modal" class="tutorial-modal" role="dialog" aria-modal="true" aria-label="系统操作说明" hidden>
      <div id="tutorial-panel" class="tutorial-panel">
        <div class="tutorial-panel__bg" aria-hidden="true"></div>
        <svg class="tutorial-panel__svg" viewBox="0 0 1000 600" preserveAspectRatio="none" aria-hidden="true">
          <polygon class="tutorial-panel__outline" points="24,20 340,20 394,74 936,74 976,114 976,576 600,576 546,522 64,522 24,482" />
          <polygon class="tutorial-panel__inner-line" points="38,34 334,34 388,88 930,88 962,120 962,562 606,562 552,508 70,508 38,476" />
          <polyline class="tutorial-panel__accent" points="24,88 24,20 112,20" />
          <polyline class="tutorial-panel__accent" points="892,576 976,576 976,496" />
        </svg>
        <div id="tutorial-badge" class="tutorial-panel__tab-badge">SYSTEM GUIDE</div>
        <div class="tutorial-panel__content">
          <h2 id="tutorial-title" class="tutorial-panel__title">说明标题</h2>
          <div class="tutorial-panel__divider" aria-hidden="true"></div>
          <div id="tutorial-body" class="tutorial-panel__body"></div>
          <div id="tutorial-tip" class="tutorial-panel__tip" hidden></div>
        </div>
        <div id="tutorial-esc-hint" class="tutorial-esc-hint">按 <kbd>ESC</kbd> 继续</div>
      </div>
    </section>
    <section id="pause-modal" class="tutorial-modal pause-modal" role="dialog" aria-modal="true" aria-label="游戏暂停菜单" hidden>
      <div id="pause-panel" class="tutorial-panel">
        <div class="tutorial-panel__bg" aria-hidden="true"></div>
        <svg class="tutorial-panel__svg" viewBox="0 0 1000 600" preserveAspectRatio="none" aria-hidden="true">
          <polygon class="tutorial-panel__outline" points="24,20 340,20 394,74 936,74 976,114 976,576 600,576 546,522 64,522 24,482" />
          <polygon class="tutorial-panel__inner-line" points="38,34 334,34 388,88 930,88 962,120 962,562 606,562 552,508 70,508 38,476" />
          <polyline class="tutorial-panel__accent" points="24,88 24,20 112,20" />
          <polyline class="tutorial-panel__accent" points="892,576 976,576 976,496" />
        </svg>
        <div class="tutorial-panel__tab-badge">SYSTEM PAUSED</div>
        <div class="pause-panel__content">
          <div id="pause-main-view">
            <h2 class="tutorial-panel__title">系统暂停</h2>
            <div class="tutorial-panel__divider" aria-hidden="true"></div>
            <div class="pause-actions">
              <button id="pause-resume-btn" class="pause-btn pause-btn--primary" type="button">继续游戏</button>
              <button id="pause-load-btn" class="pause-btn" type="button">读取存档</button>
              <button id="pause-settings-btn" class="pause-btn" type="button">设置</button>
              <button id="pause-help-btn" class="pause-btn" type="button">玩法说明</button>
              <button id="pause-menu-btn" class="pause-btn" type="button">返回主菜单</button>
              <button id="pause-quit-btn" class="pause-btn pause-btn--danger pause-btn--wide" type="button">退出游戏</button>
            </div>
          </div>
          <div id="pause-settings-view" hidden>
            <h2 class="tutorial-panel__title">系统设置</h2>
            <div class="tutorial-panel__divider" aria-hidden="true"></div>
            <div class="settings-list">
              <div class="settings-row">
                <span class="settings-label">背景音乐音量</span>
                <div class="settings-controls">
                  <input id="pause-bgm-slider" class="settings-slider" type="range" min="0" max="100" step="1" aria-label="背景音乐音量" />
                  <span id="pause-bgm-value" class="settings-value">20%</span>
                  <button id="pause-bgm-mute" class="settings-mute-btn" type="button">静音</button>
                </div>
              </div>
              <div class="settings-row">
                <span class="settings-label">游戏音效音量</span>
                <div class="settings-controls">
                  <input id="pause-sfx-slider" class="settings-slider" type="range" min="0" max="100" step="1" aria-label="游戏音效音量" />
                  <span id="pause-sfx-value" class="settings-value">70%</span>
                  <button id="pause-sfx-mute" class="settings-mute-btn" type="button">静音</button>
                </div>
              </div>
            </div>
            <div class="pause-help-actions">
              <button id="pause-settings-back-btn" class="pause-btn" type="button">返回暂停菜单</button>
            </div>
          </div>
          <div id="pause-help-view" hidden>
            <h2 class="tutorial-panel__title">操作与玩法说明</h2>
            <div class="tutorial-panel__divider" aria-hidden="true"></div>
            <div class="pause-help-grid">
              <div class="pause-help-item"><kbd>W A S D</kbd><span>前进 / 后退 / 转向</span></div>
              <div class="pause-help-item"><kbd>SHIFT</kbd><span>加速行驶（耗电加倍）</span></div>
              <div class="pause-help-item"><kbd>鼠标</kbd><span>旋转第三人称视角</span></div>
              <div class="pause-help-item"><kbd>长按 E</kbd><span>开关门、按钮与控制台</span></div>
              <div class="pause-help-item"><kbd>长按 Q</kbd><span>拾取电池 / 对接充电桩</span></div>
              <div class="pause-help-item"><kbd>双击 Q</kbd><span>消耗电池 +25% 电量并加速</span></div>
              <div class="pause-help-item"><kbd>长按 SPACE</kbd><span>进入自由视角观察</span></div>
              <div class="pause-help-item"><kbd>ESC</kbd><span>暂停 / 返回上一级</span></div>
            </div>
            <div class="pause-help-actions">
              <button id="pause-help-back-btn" class="pause-btn" type="button">返回暂停菜单</button>
            </div>
          </div>
        </div>
        <div class="tutorial-esc-hint">按 <kbd>ESC</kbd> 继续</div>
      </div>
    </section>
    <section id="pause-confirm-modal" class="tutorial-modal pause-confirm-modal" role="dialog" aria-modal="true" aria-label="确认操作" hidden>
      <div id="pause-confirm-panel" class="tutorial-panel is-alert">
        <div class="tutorial-panel__bg" aria-hidden="true"></div>
        <svg class="tutorial-panel__svg" viewBox="0 0 1000 600" preserveAspectRatio="none" aria-hidden="true">
          <polygon class="tutorial-panel__outline" points="24,20 340,20 394,74 936,74 976,114 976,576 600,576 546,522 64,522 24,482" />
          <polygon class="tutorial-panel__inner-line" points="38,34 334,34 388,88 930,88 962,120 962,562 606,562 552,508 70,508 38,476" />
          <polyline class="tutorial-panel__accent" points="24,88 24,20 112,20" />
          <polyline class="tutorial-panel__accent" points="892,576 976,576 976,496" />
        </svg>
        <div class="tutorial-panel__tab-badge">WARNING // UNSAVED</div>
        <div class="pause-confirm-panel__content">
          <h2 class="tutorial-panel__title">未保存的进度将丢失</h2>
          <div class="tutorial-panel__divider" aria-hidden="true"></div>
          <p id="pause-confirm-desc" class="pause-confirm-desc">未保存的进度将丢失，确定要继续吗？</p>
          <div class="pause-confirm-actions">
            <button id="pause-confirm-ok-btn" class="pause-btn pause-btn--danger" type="button">确认</button>
            <button id="pause-confirm-cancel-btn" class="pause-btn" type="button">取消</button>
          </div>
        </div>
      </div>
    </section>
    <section id="ending-modal" class="tutorial-modal ending-modal" role="dialog" aria-modal="true" aria-label="流程结束" hidden>
      <div id="ending-panel" class="tutorial-panel">
        <div class="tutorial-panel__bg" aria-hidden="true"></div>
        <svg class="tutorial-panel__svg" viewBox="0 0 1000 600" preserveAspectRatio="none" aria-hidden="true">
          <polygon class="tutorial-panel__outline" points="24,20 340,20 394,74 936,74 976,114 976,576 600,576 546,522 64,522 24,482" />
          <polygon class="tutorial-panel__inner-line" points="38,34 334,34 388,88 930,88 962,120 962,562 606,562 552,508 70,508 38,476" />
          <polyline class="tutorial-panel__accent" points="24,88 24,20 112,20" />
          <polyline class="tutorial-panel__accent" points="892,576 976,576 976,496" />
        </svg>
        <div class="tutorial-panel__tab-badge">SECTOR CLEAR // END</div>
        <div class="pause-panel__content">
          <h2 class="tutorial-panel__title">抵达深渊尽头</h2>
          <div class="tutorial-panel__divider" aria-hidden="true"></div>
          <p class="ending-summary">你已穿过锈蚀气闸、解开高架吊桥、搭乘双层升降机，最终越过炽热炉海抵达巨型密封闸门前。本章节流程到此结束。</p>
          <div class="ending-actions">
            <button id="ending-menu-btn" class="pause-btn pause-btn--primary" type="button">返回主菜单</button>
            <button id="ending-restart-btn" class="pause-btn" type="button">重新开始</button>
          </div>
        </div>
      </div>
    </section>
    <div class="hud" hidden>
      <h1>主角原型</h1>
      <p id="fps-status">当前帧率：采样中…</p>
      <p>W 前进 · S 后退 · A/D 转向 · Shift 加速 · 按住 E 开关门 · 按住 Q 拾取 · 长按 Space 自由视角 · 短按 Esc 退出</p>
      <p id="pointer-status" role="status">点击画面开始控制视角</p>
      <p id="keyboard-status" role="status">当前按键：无</p>
      <p id="angle-status" role="status">视角：水平 0.0° · 俯仰 25.0°　车头：0.0°</p>
      <p id="velocity-status" role="status">线速度：X 0.00 · Y 0.00 · Z 0.00 m/s</p>
      <p id="raw-angular-velocity-status" role="status">物理步后角速度：X 0.00 · Y 0.00 · Z 0.00 rad/s</p>
      <p id="angular-velocity-status" role="status">当前角速度：X 0.00 · Y 0.00 · Z 0.00 rad/s</p>
      <label class="collision-control">
        <input id="show-colliders" type="checkbox">
        显示碰撞箱（F2）
      </label>
      <label class="collision-control">
        <input id="shadows-enabled" type="checkbox" checked>
        启用实时阴影（Shadow Map）
      </label>
      <div class="collision-control">
        <button id="rebake-lightmaps" type="button">重新烘焙并保存静态光照图</button>
        <output id="lightmap-status">未加载</output>
      </div>
      <label class="collision-control">
        <input id="player-glow-enabled" type="checkbox">
        主角自身发光
      </label>
      <label class="collision-control" for="player-glow-intensity">
        发光亮度 <input id="player-glow-intensity" type="range" min="0" max="60" step="1" value="18">
        <output id="player-glow-intensity-value">18</output>
      </label>
      <label class="collision-control">
        <input id="show-hand-radius" type="checkbox" checked>
        显示手部范围圆柱
      </label>
      <label class="collision-control" for="hand-radius">
        圆柱半径 <input id="hand-radius" type="range" min="0.1" max="3" step="0.01">
        <output id="hand-radius-value"></output>
      </label>
      <label class="collision-control">
        <input id="motion-blur-enabled" type="checkbox" checked>
        启用动态模糊
      </label>
      <label class="collision-control" for="motion-blur-intensity">
        模糊强度 <input id="motion-blur-intensity" type="range" min="0" max="0.92" step="0.02" value="0.62">
        <output id="motion-blur-intensity-value">0.62</output>
      </label>
      <label class="collision-control" for="motion-blur-speed">
        速度响应 <input id="motion-blur-speed" type="range" min="0" max="2" step="0.05" value="1.00">
        <output id="motion-blur-speed-value">1.00</output>
      </label>
      <div class="collision-control power-debug-control">
        <label for="power-slider">
          电量值 <input id="power-slider" type="range" min="0" max="100" step="0.5" value="100">
          <output id="power-slider-value">100%</output>
        </label>
        <button id="power-minus-1" type="button">-1</button>
        <button id="power-plus-1" type="button">+1</button>
      </div>
      <details class="joint-controls" open>
        <summary>关节控制（Esc 释放鼠标后拖动滑块）</summary>
        <div id="joint-sliders"></div>
      </details>
    </div>
    <section id="keypad-modal" class="keypad-modal" role="dialog" aria-modal="true" aria-label="密码门禁终端" hidden>
      <div class="keypad-panel">
        <div class="keypad-header">
          <span>SECURITY KEYPAD // SEC-02</span>
          <button id="keypad-close" type="button" class="keypad-close" aria-label="关闭">ESC</button>
        </div>
        <div id="keypad-display" class="keypad-display">------</div>
        <div id="keypad-status" class="keypad-status">ENTER PASSCODE</div>
        <div class="keypad-grid">
          ${['1', '2', '3', '4', '5', '6', '7', '8', '9', 'CLR', '0', 'OK'].map((k) => `<button type="button" class="keypad-key${k === 'OK' ? ' is-ok' : ''}${k === 'CLR' ? ' is-clr' : ''}" data-key="${k}">${k}</button>`).join('')}
        </div>
      </div>
    </section>
    <section id="elevator-modal" class="keypad-modal" role="dialog" aria-modal="true" aria-label="电梯楼层终端" hidden>
      <div class="keypad-panel elevator-panel">
        <div class="keypad-header">
          <span id="elevator-title">ELEVATOR CONTROL // LIFT A</span>
          <button id="elevator-close" type="button" class="keypad-close" aria-label="关闭">ESC</button>
        </div>
        <div id="elevator-current-badge" class="elevator-floor-badge">CURRENT: B1</div>
        <div id="elevator-status" class="keypad-status">SELECT FLOOR</div>
        <div class="elevator-grid">
          <button type="button" class="elevator-key is-locked" data-floor="F4"><span>F4</span><span class="elevator-key-tag">LOCKED</span></button>
          <button type="button" class="elevator-key is-locked" data-floor="F3"><span>F3</span><span class="elevator-key-tag">LOCKED</span></button>
          <button type="button" class="elevator-key is-locked" data-floor="F2"><span>F2</span><span class="elevator-key-tag">LOCKED</span></button>
          <button type="button" class="elevator-key" data-floor="F1"><span>F1</span><span class="elevator-key-tag">ACCESS</span></button>
          <button type="button" class="elevator-key" data-floor="B1"><span>B1</span><span class="elevator-key-tag">ACCESS</span></button>
        </div>
      </div>
    </section>
    <section class="death-screen" role="dialog" aria-modal="true" aria-labelledby="failure-title" hidden>
      <div class="tutorial-panel is-dead-grey">
        <div class="tutorial-panel__bg" aria-hidden="true"></div>
        <svg class="tutorial-panel__svg" viewBox="0 0 1000 600" preserveAspectRatio="none" aria-hidden="true">
          <polygon class="tutorial-panel__outline" points="24,20 340,20 394,74 936,74 976,114 976,576 600,576 546,522 64,522 24,482" />
          <polygon class="tutorial-panel__inner-line" points="38,34 334,34 388,88 930,88 962,120 962,562 606,562 552,508 70,508 38,476" />
          <polyline class="tutorial-panel__accent" points="24,88 24,20 112,20" />
          <polyline class="tutorial-panel__accent" points="892,576 976,576 976,496" />
        </svg>
        <div class="tutorial-panel__tab-badge">POWER DEPLETED // OFFLINE</div>
        <div class="death-panel__content">
          <h1 id="failure-title">核心电量耗尽</h1>
          <div class="tutorial-panel__divider" aria-hidden="true"></div>
          <p class="death-desc">你的电量已彻底耗尽，驱动系统停止响应。机体在冰冷的厂区中陷入沉寂，未能完成自己的使命。</p>
          <div class="death-actions">
            <button id="retry-checkpoint" class="pause-btn pause-btn--grey" type="button" hidden>从存档点继续</button>
            <button id="retry-game" class="pause-btn pause-btn--grey" type="button">重新开始</button>
            <button id="return-menu" class="pause-btn pause-btn--grey" type="button">返回主菜单</button>
          </div>
        </div>
      </div>
    </section>
    <div id="minimap-backdrop" class="minimap-backdrop" aria-hidden="true"></div>
    <div id="minimap-wrap" class="minimap-wrap" hidden>
      <canvas id="minimap-canvas" class="minimap-canvas" aria-hidden="true"></canvas>
      <span id="minimap-floor" class="minimap-floor">B1</span>
      <span id="minimap-hint" class="minimap-hint"><kbd>M</kbd> 放大</span>
    </div>
  `;

  const sceneFade = document.querySelector('#scene-fade');
  const loadingBox = document.querySelector('#loading-box');
  const loadingStageLabel = document.querySelector('#loading-stage-label');
  const loadingProgressText = document.querySelector('#loading-progress-text');
  const loadingProgressFill = document.querySelector('#loading-progress-fill');
  const yieldFrame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  let loadDisplayedPct = 0;
  let loadStageMin = 0;
  let loadStageCap = 8;
  let loadLabel = 'LOADING TEXTURES';
  let loadDetail = '';
  let loadLastTs = performance.now();
  let loadRafId = 0;
  let loadStopped = false;

  function renderLoadingText() {
    loadingStageLabel.textContent = loadLabel;
    loadingProgressText.textContent = loadDetail
      ? `${Math.round(loadDisplayedPct)}% ${loadDetail}`
      : `${Math.round(loadDisplayedPct)}%`;
  }
  function tickLoadingBar(ts) {
    if (loadStopped) return;
    const dt = Math.min(0.08, Math.max(0.001, (ts - loadLastTs) * 0.001));
    loadLastTs = ts;
    if (loadDisplayedPct < loadStageMin) {
      loadDisplayedPct = loadStageMin;
    } else if (loadDisplayedPct < loadStageCap) {
      const remaining = loadStageCap - loadDisplayedPct;
      loadDisplayedPct += Math.min(remaining, Math.max(dt * 1.4, remaining * (1 - Math.exp(-dt * 0.65))));
    }
    renderLoadingText();
    loadRafId = requestAnimationFrame(tickLoadingBar);
  }
  function setLoadingStageRange(minPct, capPct, label, detail = '', glideSec = 1.4) {
    const nextMin = THREE.MathUtils.clamp(minPct, 0, 100);
    const nextCap = THREE.MathUtils.clamp(Math.max(nextMin, capPct), 0, 100);
    const capChanged = Math.abs(nextCap - loadStageCap) > 0.25 || nextMin > loadDisplayedPct + 0.5;
    loadStageMin = nextMin;
    loadStageCap = nextCap;
    if (loadDisplayedPct < loadStageMin) loadDisplayedPct = loadStageMin;
    if (label) loadLabel = label;
    loadDetail = detail;
    renderLoadingText();
    // 驱动 GPU 合成器 CSS transform 滑行，即使主线程在编译 WASM/着色器仍能平滑前进到区间上限
    if (capChanged || nextCap === 100) {
      const dur = Math.max(0.12, glideSec);
      loadingProgressFill.style.transition = `transform ${dur.toFixed(2)}s cubic-bezier(0.16, 0.84, 0.36, 1)`;
      loadingProgressFill.style.transform = `scaleX(${(loadStageCap / 100).toFixed(4)})`;
    }
  }
  function stopLoadingBar() {
    loadStopped = true;
    if (loadRafId) {
      cancelAnimationFrame(loadRafId);
      loadRafId = 0;
    }
  }
  async function finishLoadingBar() {
    setLoadingStageRange(100, 100, 'SYSTEM READY', '', 0.16);
    await new Promise((resolve) => setTimeout(resolve, 180));
    stopLoadingBar();
  }
  loadingProgressFill.style.transition = 'none';
  loadingProgressFill.style.transform = 'scaleX(0)';
  void loadingProgressFill.offsetWidth;
  loadRafId = requestAnimationFrame(tickLoadingBar);

  setLoadingStageRange(0, 8, 'LOADING TEXTURES', '', 3.2);
  await preloadRobotTextures((loaded, total) => {
    const ratio = total > 0 ? loaded / total : 1;
    const minPct = ratio * 34;
    setLoadingStageRange(minPct, Math.min(34, minPct + 6), 'LOADING TEXTURES', `(${loaded}/${total})`, 2.4);
  });
  if (session !== gameSession) {
    stopLoadingBar();
    return;
  }

  // 初始化场景和主角。
  setLoadingStageRange(34, 56, 'BUILDING ENVIRONMENT', '', 4.5);
  await yieldFrame();
  if (session !== gameSession) {
    stopLoadingBar();
    return;
  }
  let scene;
  let room;
  if (mode === 'test2') {
    scene = createScene({ outdoorLighting: true, showGrid: true, showDefaultGround: true });
    room = createRoom();
  } else if (mode === 'test1') {
    scene = createScene({ outdoorLighting: false, showGrid: true, showDefaultGround: true, indoorAmbientIntensity: 0.95 });
    room = createGameRoom();
  } else {
    scene = createScene({
      outdoorLighting: false,
      showGrid: false,
      showDefaultGround: false,
      indoorAmbientIntensity: B1_AMBIENT,
      backgroundColor: 0x0b0e12,
      fogColor: 0x0b0e12,
      fogNear: 14,
      fogFar: 72,
    });
    room = createIndustrialRoom();
  }
  const indoorAmbient = scene.children.find((child) => child.isAmbientLight);
  scene.add(room.group);
  setLoadingStageRange(56, 68, 'ASSEMBLING ROBOT', '', 3.5);
  await yieldFrame();
  if (session !== gameSession) {
    stopLoadingBar();
    disposeScene(scene);
    return;
  }
  const player = createPlayer();
  // 默认姿态下，取两手所有网格顶点到人物中心的最大水平距离。
  player.updateMatrixWorld(true);
  const handVertex = new THREE.Vector3();
  const playerInverse = player.matrixWorld.clone().invert();
  let defaultHandRadius = 0;
  for (const side of ['left', 'right']) {
    const hand = player.getObjectByName(`${side}-wrist-roll`);
    hand.traverse(object => {
      if (!object.isMesh) return;
      const positions = object.geometry.getAttribute('position');
      for (let index = 0; index < positions.count; index++) {
        handVertex.fromBufferAttribute(positions, index).applyMatrix4(object.matrixWorld).applyMatrix4(playerInverse);
        defaultHandRadius = Math.max(defaultHandRadius, Math.hypot(handVertex.x, handVertex.z));
      }
    });
  }
  if (room.spawn) {
    player.position.copy(room.spawn);
  }
  scene.add(player);
  const playerGlowLight = new THREE.PointLight(0xdaf0ff, 0, 14, 2.0);
  playerGlowLight.position.set(0, 0.95, 0);
  player.add(playerGlowLight);
  const playerGlowEnabledInput = document.querySelector('#player-glow-enabled');
  const playerGlowIntensityInput = document.querySelector('#player-glow-intensity');
  const playerGlowIntensityValue = document.querySelector('#player-glow-intensity-value');
  function updatePlayerGlow() {
    const val = Number(playerGlowIntensityInput.value);
    playerGlowIntensityValue.textContent = String(val);
    playerGlowLight.intensity = playerGlowEnabledInput.checked ? val : 0;
  }
  playerGlowEnabledInput.addEventListener('change', updatePlayerGlow);
  playerGlowIntensityInput.addEventListener('input', updatePlayerGlow);
  updatePlayerGlow();
  const handRadiusCylinder = new THREE.Mesh(
    new THREE.CylinderGeometry(1, 1, 1, 64, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x55ddff, transparent: true, opacity: 0.16,
      side: THREE.DoubleSide, depthWrite: false, forceSinglePass: true }),
  );
  handRadiusCylinder.name = 'hand-radius-cylinder';
  handRadiusCylinder.visible = false;
  scene.add(handRadiusCylinder);
  setLoadingStageRange(68, 86, 'INITIALIZING PHYSICS', '', 6.0);
  await yieldFrame();
  if (session !== gameSession) {
    stopLoadingBar();
    disposeScene(scene);
    return;
  }
  const physics = await createPhysicsWorld(room, player, (ratio) => {
    const p = 68 + ratio * 18;
    setLoadingStageRange(p, Math.min(86, p + 4), 'INITIALIZING PHYSICS', '', 3.2);
  });
  if (session !== gameSession) {
    stopLoadingBar();
    physics.dispose();
    disposeScene(scene);
    return;
  }
  const deathDetector = createDeathDetector(physics);
  const doorController = createDoorController(room, physics);
  room.attachDoorController?.(doorController);
  if (checkpoint) restoreCheckpoint(checkpoint, room, doorController, physics, player);
  const colliderDebug = createColliderDebug(physics);
  scene.add(colliderDebug.group);
  let dead = false;

  const cameraController = createThirdPersonCamera(player, room, doorController, {
    introDuration: checkpoint ? 0 : mode === 'game' ? 3.8 : 1.8,
    initialHeading: checkpoint ? getWrappedPlayerHeading(checkpoint.rotation) : 0,
  });
  const camera = cameraController.camera;
  const playerController = createPlayerController(physics);
  const POWER_MAX = 100;
  const POWER_DRAIN_IDLE = 0.2;
  const POWER_DRAIN_MOVE = 0.4;
  const POWER_DRAIN_BOOST = 0.8;
  const POWER_BLACKOUT_START = 3;
  const BATTERY_POWER_SURGE = 25;
  const POWER_SURGE_RATE = 38;
  const IMPACT_POWER_LOSS = 5;
  const BOOST_DURATION = 5;
  const DOUBLE_Q_INTERVAL_MS = 320;
  // 低电量苏醒过场参数（仅在初始废弃充电舱模式生效）。
  const WAKE_UP_DURATION = 3.8;
  const WAKE_START_POWER = 30;
  const WAKE_END_POWER = 30;
  const WAKE_HEAD_TILT_YAW = 0.22;
  const WAKE_HEAD_TILT_ROLL = 0.16;
  const WAKE_HEAD_TILT_START = 0.58;
  const WAKE_HEAD_TILT_END = 0.98;
  let wakeUpActive = mode === 'game' && !checkpoint;
  let wakeUpElapsed = 0;
  let power = checkpoint?.power ?? (wakeUpActive ? WAKE_START_POWER : POWER_MAX);

  const smoothstep01 = (edge0, edge1, x) => {
    const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  };

  if (wakeUpActive) {
    player.userData.setWakePose({
      bodyLower: -0.15,
      bodyPitch: -0.14,
      neckPitch: -0.24,
      headPitch: -0.30,
      armPitch: 0.56,
      neckYaw: 0,
      headRoll: 0,
      shiver: 0,
    });
    player.userData.updateMotion(0);
  }
  let powerSurgeRemaining = 0;
  let powerSurgeFx = 0;
  let boostRemaining = 0;
  let overloadWarnTimer = 0;
  let lastQTapTime = -Infinity;
  const powerHud = document.querySelector('#power-hud');
  const powerHudValue = document.querySelector('#power-hud-value');
  const powerHudFill = document.querySelector('#power-hud-fill');
  const lowPowerVignette = document.querySelector('#low-power-vignette');
  const powerSurgeOverlay = document.querySelector('#power-surge-overlay');
  const speedBoostOverlay = document.querySelector('#speed-boost-overlay');
  const batteryOverloadToast = document.querySelector('#battery-overload-toast');
  const batteryArcFx = createBatteryArcFx(document.querySelector('#battery-arcs-canvas'));
  const powerArcFx = createBatteryArcFx(document.querySelector('#power-arcs-canvas'));
  const powerSlider = document.querySelector('#power-slider');
  const powerSliderValue = document.querySelector('#power-slider-value');
  const powerMinus1 = document.querySelector('#power-minus-1');
  const powerPlus1 = document.querySelector('#power-plus-1');

  function updatePowerEffects(time = performance.now()) {
    const powerPercent = Math.ceil(power);
    powerHudValue.textContent = pickupInteraction.charging ? `充电中  ${Math.floor(power)}%` : `${powerPercent}%`;
    powerHudFill.style.transform = `scaleX(${(power / POWER_MAX).toFixed(5)})`;
    powerHud.classList.toggle('is-low-power', power < 20);
    powerHud.classList.toggle('is-surging', pickupInteraction.charging || powerSurgeRemaining > 0.01 || powerSurgeFx > 0.05);
    if (document.activeElement !== powerSlider) {
      powerSlider.value = power.toFixed(1);
    }
    powerSliderValue.textContent = `${Math.round(power)}%`;

    let redStrength = 0;
    if (power < 20) {
      redStrength = power <= 10 ? 1 : THREE.MathUtils.clamp((20 - power) / 10, 0, 1);
    }
    const pulse = 0.55 + 0.45 * Math.sin(time * 0.004);
    lowPowerVignette.style.setProperty('--low-power-vignette-opacity', (redStrength * pulse).toFixed(4));

    const grayFactor = power <= 5 ? THREE.MathUtils.clamp((5 - power) / 2, 0, 1) : 0;
    const blurFactor = power <= 5 ? THREE.MathUtils.clamp((5 - power) / 5, 0, 1) : 0;
    const blackoutFactor = power <= POWER_BLACKOUT_START
      ? THREE.MathUtils.clamp((POWER_BLACKOUT_START - power) / POWER_BLACKOUT_START, 0, 1)
      : 0;
    app.style.setProperty('--power-grayscale', grayFactor.toFixed(4));
    app.style.setProperty('--power-blur', `${(blurFactor * 6).toFixed(2)}px`);
    app.style.setProperty('--power-blackout', blackoutFactor.toFixed(4));
  }

  function onPowerSliderInput() {
    if (dead) return;
    power = THREE.MathUtils.clamp(Number(powerSlider.value), 0, POWER_MAX);
    updatePowerEffects();
  }
  function onPowerMinus1() {
    if (dead) return;
    power = THREE.MathUtils.clamp(power - 1, 0, POWER_MAX);
    updatePowerEffects();
  }
  function onPowerPlus1() {
    if (dead) return;
    power = THREE.MathUtils.clamp(power + 1, 0, POWER_MAX);
    updatePowerEffects();
  }
  powerSlider.addEventListener('input', onPowerSliderInput);
  powerMinus1.addEventListener('click', onPowerMinus1);
  powerPlus1.addEventListener('click', onPowerPlus1);

  let batteryCount = checkpoint?.batteryCount ?? 0;
  let playableElapsed = checkpoint ? 1 : 0;
  let powerHudRevealed = false;
  let batteryHudRevealed = false;

  // 全息横向矩形故障显影 + 局部行左右撕裂形变控制器（主面板始终保持完全静止，绝不整体抖动）
  function createHoloHudController(el, { revealDuration = 1.45, onRevealComplete = null } = {}) {
    const canvas = document.createElement('canvas');
    canvas.className = 'holo-glitch-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    app.appendChild(canvas);
    const ctx = canvas.getContext('2d');

    // 两层局部行切片副本：仅在故障瞬间截取 1~2 条横行并大幅左右错位，随后瞬间回正
    const slices = [0, 1].map(() => {
      const s = document.createElement('div');
      s.className = 'holo-slice';
      s.setAttribute('aria-hidden', 'true');
      s.hidden = true;
      app.appendChild(s);
      return s;
    });

    const REVEAL_DURATION = revealDuration;
    let state = 'hidden'; // 'hidden' | 'revealing' | 'idle'
    let revealTime = 0;
    let nextGlitchIn = 3.5 + Math.random() * 4.0;
    let glitchLeft = 0;
    let tickAccum = 0;

    function syncBounds() {
      const appRect = app.getBoundingClientRect();
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const pad = 14;
      const w = Math.ceil(rect.width + pad * 2);
      const h = Math.ceil(rect.height + pad * 2);
      canvas.style.left = `${rect.left - appRect.left - pad}px`;
      canvas.style.top = `${rect.top - appRect.top - pad}px`;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      return { appRect, rect, pad };
    }

    function hideSlices() {
      for (const s of slices) {
        s.hidden = true;
        s.style.transform = '';
        s.style.clipPath = '';
      }
    }

    function applyRowSlices(sliceCount, shiftMax, bounds) {
      if (!bounds) return;
      const { appRect, rect } = bounds;
      const baseClasses = el.className
        .split(' ')
        .filter((c) => c && c !== 'is-holo-hidden' && c !== 'is-holo-glitch')
        .join(' ');
      const activeBands = [];
      for (let i = 0; i < slices.length; i += 1) {
        const s = slices[i];
        if (i >= sliceCount) {
          s.hidden = true;
          continue;
        }
        const bandH = 12 + Math.random() * 14; // 占高度 12%~26% 的横向窄行
        const topPct = Math.random() * (98 - bandH);
        const botPct = Math.max(0, 100 - topPct - bandH);
        const shiftX = (Math.random() > 0.5 ? 1 : -1) * (10 + Math.random() * shiftMax);
        const scaleX = 1 + (Math.random() - 0.5) * 0.08;
        s.className = `${baseClasses} holo-slice`;
        s.innerHTML = el.innerHTML;
        s.style.left = `${rect.left - appRect.left}px`;
        s.style.top = `${rect.top - appRect.top}px`;
        s.style.width = `${rect.width}px`;
        s.style.height = `${rect.height}px`;
        s.style.right = 'auto';
        s.style.bottom = 'auto';
        s.style.margin = '0';
        s.style.opacity = el.style.opacity || '1';
        s.style.clipPath = `inset(${topPct.toFixed(1)}% 0 ${botPct.toFixed(1)}% 0)`;
        s.style.transform = `translateX(${shiftX.toFixed(1)}px) scaleX(${scaleX.toFixed(3)})`;
        s.hidden = false;
        activeBands.push({ topPct, bandH });
      }
      return activeBands;
    }

    function drawGlitchBars(count, alphaScale, bands = []) {
      const bounds = syncBounds();
      if (!bounds) return null;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (let i = 0; i < count; i += 1) {
        const bw = 12 + Math.random() * 62;
        const bh = 2 + Math.random() * 3.5;
        const bx = Math.random() * Math.max(1, canvas.width - bw);
        let by;
        if (bands.length && Math.random() < 0.72) {
          const b = bands[Math.floor(Math.random() * bands.length)];
          const yMin = bounds.pad + (b.topPct / 100) * bounds.rect.height;
          const ySpan = (b.bandH / 100) * bounds.rect.height;
          by = yMin + Math.random() * Math.max(1, ySpan - bh);
        } else {
          by = Math.random() * Math.max(1, canvas.height - bh);
        }
        ctx.fillStyle = Math.random() > 0.35
          ? `rgba(145, 242, 255, ${(0.48 + Math.random() * 0.42) * alphaScale})`
          : `rgba(215, 252, 255, ${(0.28 + Math.random() * 0.35) * alphaScale})`;
        ctx.fillRect(bx, by, bw, bh);
      }
      return bounds;
    }

    function clearGlitch() {
      if (canvas.width > 0 && canvas.height > 0) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
      hideSlices();
      el.style.transform = '';
    }

    return {
      triggerReveal() {
        if (state !== 'hidden') return;
        state = 'revealing';
        revealTime = 0;
        tickAccum = 0;
        el.classList.remove('is-holo-hidden', 'is-fading-out');
        el.style.opacity = '0';
        el.style.transform = '';
        syncBounds();
        sfxManager.playHoloReveal(Math.min(0.65, Math.max(0.28, revealDuration * 0.55)));
      },
      hide() {
        state = 'hidden';
        revealTime = 0;
        glitchLeft = 0;
        tickAccum = 0;
        clearGlitch();
        el.classList.remove('is-fading-out');
        el.classList.add('is-holo-hidden');
        el.style.opacity = '';
        el.style.transform = '';
      },
      update(dt) {
        if (state === 'hidden' || dt <= 0) return;
        if (state === 'revealing') {
          revealTime += dt;
          const p = THREE.MathUtils.clamp(revealTime / REVEAL_DURATION, 0, 1);
          const barCount = p < 0.42
            ? Math.round(12 + 18 * (p / 0.42))
            : Math.max(0, Math.round(24 * (1 - (p - 0.42) / 0.58)));
          const barAlpha = p < 0.42 ? 1.0 : (1 - (p - 0.42) / 0.58);
          tickAccum += dt;
          if (tickAccum >= 0.045) {
            tickAccum = 0;
            const bounds = syncBounds();
            let bands = [];
            if (p >= 0.25 && p < 0.85 && Math.random() < 0.6) {
              bands = applyRowSlices(Math.random() < 0.5 ? 1 : 2, (1 - p) * 20, bounds) || [];
            } else {
              hideSlices();
            }
            drawGlitchBars(barCount, barAlpha, bands);
          }
          const hudOpacity = p < 0.25 ? 0 : THREE.MathUtils.smoothstep(p, 0.25, 0.92);
          el.style.opacity = hudOpacity.toFixed(3);
          el.style.transform = '';
          if (p >= 1) {
            state = 'idle';
            el.style.opacity = '';
            clearGlitch();
            nextGlitchIn = 3.5 + Math.random() * 4.0;
            onRevealComplete?.();
          }
          return;
        }

        // 稳定态：主面板完全静止，低频随机对 1~2 条窄横行做大幅左右撕裂错位后回正
        if (glitchLeft > 0) {
          glitchLeft -= dt;
          tickAccum += dt;
          if (tickAccum >= 0.042) {
            tickAccum = 0;
            const bounds = syncBounds();
            const bands = applyRowSlices(Math.random() < 0.45 ? 2 : 1, 18, bounds) || [];
            drawGlitchBars(2 + Math.floor(Math.random() * 3), 0.78, bands);
          }
          if (glitchLeft <= 0) {
            clearGlitch();
            nextGlitchIn = 3.5 + Math.random() * 4.0;
          }
        } else {
          nextGlitchIn -= dt;
          if (nextGlitchIn <= 0) {
            glitchLeft = 0.12 + Math.random() * 0.07;
            tickAccum = 0.05;
          }
        }
      },
    };
  }

  const MAX_BATTERY_SLOTS = 4;
  const batteryHud = document.querySelector('#battery-hud');
  const batteryHudCount = document.querySelector('#battery-hud-count');
  const batterySlotWraps = Array.from(batteryHud.querySelectorAll('.battery-slot__wrap'));
  const batterySlots = Array.from(batteryHud.querySelectorAll('.battery-slot'));
  const introControlHint = document.querySelector('#intro-control-hint');
  const pickupHoldHint = document.querySelector('#pickup-hold-hint');
  const tutorialModal = document.querySelector('#tutorial-modal');
  const tutorialPanel = document.querySelector('#tutorial-panel');
  const tutorialBadge = document.querySelector('#tutorial-badge');
  const tutorialTitle = document.querySelector('#tutorial-title');
  const tutorialBody = document.querySelector('#tutorial-body');
  const tutorialTip = document.querySelector('#tutorial-tip');
  const pauseModal = document.querySelector('#pause-modal');
  const pausePanel = document.querySelector('#pause-panel');
  const pauseMainView = document.querySelector('#pause-main-view');
  const pauseSettingsView = document.querySelector('#pause-settings-view');
  const pauseHelpView = document.querySelector('#pause-help-view');
  const pauseResumeBtn = document.querySelector('#pause-resume-btn');
  const pauseLoadBtn = document.querySelector('#pause-load-btn');
  const pauseSettingsBtn = document.querySelector('#pause-settings-btn');
  const pauseSettingsBackBtn = document.querySelector('#pause-settings-back-btn');
  const pauseBgmSlider = document.querySelector('#pause-bgm-slider');
  const pauseBgmValue = document.querySelector('#pause-bgm-value');
  const pauseBgmMute = document.querySelector('#pause-bgm-mute');
  const pauseSfxSlider = document.querySelector('#pause-sfx-slider');
  const pauseSfxValue = document.querySelector('#pause-sfx-value');
  const pauseSfxMute = document.querySelector('#pause-sfx-mute');
  const pauseHelpBtn = document.querySelector('#pause-help-btn');
  const pauseHelpBackBtn = document.querySelector('#pause-help-back-btn');
  const pauseMenuBtn = document.querySelector('#pause-menu-btn');
  const pauseQuitBtn = document.querySelector('#pause-quit-btn');
  const pauseConfirmModal = document.querySelector('#pause-confirm-modal');
  const pauseConfirmDesc = document.querySelector('#pause-confirm-desc');
  const pauseConfirmOkBtn = document.querySelector('#pause-confirm-ok-btn');
  const pauseConfirmCancelBtn = document.querySelector('#pause-confirm-cancel-btn');
  let confirmFadeTimer = null;
  const endingModal = document.querySelector('#ending-modal');
  const endingPanel = document.querySelector('#ending-panel');
  const endingMenuBtn = document.querySelector('#ending-menu-btn');
  const endingRestartBtn = document.querySelector('#ending-restart-btn');
  const minimapBackdrop = document.querySelector('#minimap-backdrop');
  const minimapWrap = document.querySelector('#minimap-wrap');
  const minimapCanvas = document.querySelector('#minimap-canvas');
  const minimapFloorEl = document.querySelector('#minimap-floor');
  const minimapHintEl = document.querySelector('#minimap-hint');
  const minimap = createMinimap({ canvas: minimapCanvas, floorLabelEl: minimapFloorEl, wrapEl: minimapWrap });
  let minimapExpanded = false;
  const lowPowerBigFlashEl = document.querySelector('#low-power-big-flash');

  let introGuideShown = false;
  let introGuideTimer = 0;
  let pickupHoldHintShown = false;
  let pickupHoldHintTimer = 0;
  let batteryRevealLock = false;
  let batteryTutorialShown = false;
  let tutorialModalOpen = false;
  let pauseMenuOpen = false;
  let pauseHelpOpen = false;
  let pauseSettingsOpen = false;
  let pendingPauseAction = null;
  let gameEnded = false;
  let pauseFadeTimer = null;
  let endingFadeTimer = null;
  let lowPowerTutorialTriggered = Boolean(checkpoint && checkpoint.power < 20);
  let lowPowerStage = 'idle'; // 'idle' | 'wait-anim' | 'pause' | 'done'
  let lowPowerPauseTimer = 0;
  let lowPowerBigFlash = 0;

  const powerHolo = createHoloHudController(powerHud);
  const introGuideHolo = createHoloHudController(introControlHint, { revealDuration: 0.75 });
  const pickupHoldHintHolo = createHoloHudController(pickupHoldHint, { revealDuration: 0.55 });
  const tutorialPanelHolo = createHoloHudController(tutorialPanel, { revealDuration: 0.55 });
  const pausePanelHolo = createHoloHudController(pausePanel, { revealDuration: 0.45 });
  const endingPanelHolo = createHoloHudController(endingPanel, { revealDuration: 0.55 });

  const TUTORIAL_CONTENT = {
    battery: {
      badge: 'CELL MODULE // 12V 应急电池',
      title: '便携式 12V 工业电池',
      items: [
        '<strong>拾取存储：</strong>按住 <kbd>Q</kbd> 将电池收入右下角电池槽，最多可携带 <strong>4 块</strong>。',
        '<strong>应急充能与加速：</strong>快速<strong>双击 <kbd>Q</kbd></strong> 消耗一块电池，立即恢复 <strong>+25% 电量</strong>，并开启 <strong>5 秒</strong>过载加速（期间不消耗电量）。',
        '<strong>过载保护：</strong>过载加速期间禁止连续叠充，需等待本次效果结束后再使用。',
      ],
      tip: 'TIPS：建议紧急情况下再使用电池哦~',
    },
    'low-power': {
      alert: true,
      badge: 'POWER ALERT // 低电量警告',
      title: '核心电量过低警告',
      items: [
        '<strong>实时耗电速率：</strong>静止不动约 <strong>0.2% / 秒</strong>，正常移动约 <strong>0.4% / 秒</strong>，按住 <kbd>SHIFT</kbd> 加速行驶约 <strong>0.8% / 秒</strong>。',
        '<strong>低电量警示：</strong>当电量低于 <strong>20%</strong> 时，屏幕边缘会持续<strong>闪烁红光</strong>并发出失色警告。',
        '<strong>核心断电风险：</strong>当电量降至 <strong>0%</strong> 时，机体将彻底断电关机（<strong>直接死亡</strong>）。',
      ],
      tip: 'TIPS：危急时刻可快速双击 Q 使用携带的电池，立即补充 +25% 电量并获得 5 秒免耗电加速。',
    },
  };

  function openTutorialModal(kind) {
    const content = TUTORIAL_CONTENT[kind];
    if (!content || dead) return;
    doorInteraction.stop();
    pickupInteraction.stop();
    doorPrompt.hidden = true;
    pickupPrompt.hidden = true;
    if (pickupHoldHintTimer > 0) {
      pickupHoldHintTimer = 0;
      pickupHoldHintHolo.hide();
    }
    physics.playerBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
    physics.playerBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
    const bodyPos = physics.playerBody.translation();
    const bodyRot = physics.playerBody.rotation();
    currentPhysicsPosition.set(bodyPos.x, bodyPos.y, bodyPos.z);
    previousPhysicsPosition.copy(currentPhysicsPosition);
    currentPhysicsRotation.set(bodyRot.x, bodyRot.y, bodyRot.z, bodyRot.w);
    previousPhysicsRotation.copy(currentPhysicsRotation);
    previousPhysicsHeading = currentPhysicsHeading;
    physicsAccumulator = 0;
    input.resetMouseMovement();
    tutorialBadge.textContent = content.badge;
    tutorialTitle.textContent = content.title;
    tutorialBody.innerHTML = content.items
      .map((html) => `<div class="tutorial-panel__item"><span class="tutorial-panel__bullet" aria-hidden="true"></span><div>${html}</div></div>`)
      .join('');
    tutorialTip.textContent = content.tip || '';
    tutorialTip.hidden = !content.tip;
    tutorialPanel.classList.toggle('is-alert', Boolean(content.alert));
    tutorialModalOpen = true;
    tutorialModal.classList.remove('is-visible');
    tutorialModal.hidden = false;
    void tutorialModal.offsetWidth;
    requestAnimationFrame(() => {
      if (tutorialModalOpen) tutorialModal.classList.add('is-visible');
    });
    tutorialPanelHolo.hide();
    tutorialPanelHolo.triggerReveal();
    wasPointerLocked = false;
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
  }

  const PAUSE_COOLDOWN_MS = 500;
  let pauseMenuCooldownUntil = 0;
  let pendingPointerLock = false;
  const POINTER_LOCK_GESTURE_KEYS = new Set([
    'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight', 'KeyE', 'KeyQ', 'Space',
  ]);

  function armPauseCooldown(ms = PAUSE_COOLDOWN_MS) {
    pauseMenuCooldownUntil = Math.max(pauseMenuCooldownUntil, performance.now() + ms);
  }

  function requestPointerLockSilently() {
    if (dead || gameEnded) return;
    pendingPointerLock = true;
    input.requestPointerLock({ silent: true });
  }

  function onPendingPointerLockGesture(event) {
    if (!pendingPointerLock || input.pointerLocked) return;
    if (dead || gameEnded || pauseMenuOpen || tutorialModalOpen || keypadOpen || elevatorPanelOpen || document.activeElement instanceof HTMLInputElement) return;
    if (event.type === 'keydown' && !POINTER_LOCK_GESTURE_KEYS.has(event.code)) return;
    input.requestPointerLock({ silent: true });
  }
  window.addEventListener('keydown', onPendingPointerLockGesture);
  window.addEventListener('pointerdown', onPendingPointerLockGesture);

  function closeTutorialModal({ lockPointer = false } = {}) {
    if (!tutorialModalOpen) return;
    tutorialModalOpen = false;
    tutorialModal.classList.remove('is-visible');
    tutorialPanelHolo.hide();
    tutorialModal.hidden = true;
    physicsAccumulator = 0;
    previousTime = performance.now();
    input.resetMouseMovement();
    armPauseCooldown();
    if (lockPointer) requestPointerLockSilently();
  }

  function setMinimapExpanded(expanded) {
    if (minimapExpanded === expanded) return;
    minimapExpanded = expanded;
    minimapWrap.classList.toggle('is-expanded', expanded);
    minimapBackdrop.classList.toggle('is-visible', expanded);
    minimapHintEl.innerHTML = expanded ? '<kbd>ESC</kbd> / <kbd>M</kbd> 收起' : '<kbd>M</kbd> 放大';
    if (expanded) {
      freezeSimulationForOverlay();
      pendingPointerLock = false;
      wasPointerLocked = false;
      if (document.pointerLockElement) document.exitPointerLock?.();
    } else {
      armPauseCooldown();
      physicsAccumulator = 0;
      previousTime = performance.now();
      input.resetMouseMovement();
      requestPointerLockSilently();
    }
  }

  function closeExpandedMinimap() {
    setMinimapExpanded(false);
  }

  function onMinimapKeyDown(event) {
    if (event.repeat) return;
    if (event.code === 'Escape' && minimapExpanded) {
      event.preventDefault();
      event.stopImmediatePropagation();
      closeExpandedMinimap();
      return;
    }
    if (event.code === 'KeyM' && mode === 'game') {
      if (dead || gameEnded || wakeUpActive || pauseMenuOpen || tutorialModalOpen || keypadOpen || elevatorPanelOpen || cameraController.freeCamActive || document.activeElement instanceof HTMLInputElement) return;
      event.preventDefault();
      setMinimapExpanded(!minimapExpanded);
    }
  }
  window.addEventListener('keydown', onMinimapKeyDown, true);
  minimapBackdrop.addEventListener('click', closeExpandedMinimap);

  function onTutorialKeyDown(event) {
    if (!tutorialModalOpen) return;
    if (event.code === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      closeTutorialModal({ lockPointer: true });
    }
  }
  window.addEventListener('keydown', onTutorialKeyDown, true);

  function freezeSimulationForOverlay() {
    doorInteraction.stop();
    pickupInteraction.stop();
    doorPrompt.hidden = true;
    pickupPrompt.hidden = true;
    physics.playerBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
    physics.playerBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
    const bodyPos = physics.playerBody.translation();
    const bodyRot = physics.playerBody.rotation();
    currentPhysicsPosition.set(bodyPos.x, bodyPos.y, bodyPos.z);
    previousPhysicsPosition.copy(currentPhysicsPosition);
    currentPhysicsRotation.set(bodyRot.x, bodyRot.y, bodyRot.z, bodyRot.w);
    previousPhysicsRotation.copy(currentPhysicsRotation);
    previousPhysicsHeading = currentPhysicsHeading;
    physicsAccumulator = 0;
    input.resetMouseMovement();
  }

  function closePauseConfirm() {
    pendingPauseAction = null;
    pauseConfirmModal.classList.remove('is-visible');
    if (confirmFadeTimer) clearTimeout(confirmFadeTimer);
    confirmFadeTimer = setTimeout(() => {
      confirmFadeTimer = null;
      if (!pendingPauseAction) pauseConfirmModal.hidden = true;
    }, 300);
  }

  function syncPauseAudio() {
    const pct = Math.round(bgmPlayer.getVolume() * 100);
    pauseBgmSlider.value = String(pct);
    pauseBgmValue.textContent = `${pct}%`;
    pauseBgmMute.textContent = pct === 0 ? '取消静音' : '静音';
    pauseBgmMute.classList.toggle('is-muted', pct === 0);

    const sfxPct = Math.round(sfxManager.getVolume() * 100);
    pauseSfxSlider.value = String(sfxPct);
    pauseSfxValue.textContent = `${sfxPct}%`;
    pauseSfxMute.textContent = sfxPct === 0 ? '取消静音' : '静音';
    pauseSfxMute.classList.toggle('is-muted', sfxPct === 0);
  }

  function showPauseMainView() {
    pauseHelpOpen = false;
    pauseSettingsOpen = false;
    closePauseConfirm();
    pauseMainView.hidden = false;
    pauseSettingsView.hidden = true;
    pauseHelpView.hidden = true;
    const saved = readCheckpoint();
    pauseLoadBtn.disabled = !saved;
    pauseLoadBtn.textContent = saved ? '读取存档' : '读取存档（暂无存档）';
  }

  function openPauseConfirm(actionLabel, onConfirm) {
    if (confirmFadeTimer) {
      clearTimeout(confirmFadeTimer);
      confirmFadeTimer = null;
    }
    pendingPauseAction = onConfirm;
    pauseConfirmDesc.textContent = `未保存的进度将丢失，确定要${actionLabel}吗？`;
    pauseConfirmModal.classList.remove('is-visible');
    pauseConfirmModal.hidden = false;
    void pauseConfirmModal.offsetWidth;
    requestAnimationFrame(() => {
      if (pendingPauseAction) pauseConfirmModal.classList.add('is-visible');
    });
  }

  function openPauseMenu() {
    if (dead || gameEnded || minimapExpanded || tutorialModalOpen || keypadOpen || elevatorPanelOpen || wakeUpActive || pauseMenuOpen) return;
    if (performance.now() < pauseMenuCooldownUntil) return;
    if (pauseFadeTimer) {
      clearTimeout(pauseFadeTimer);
      pauseFadeTimer = null;
    }
    freezeSimulationForOverlay();
    pauseMenuOpen = true;
    pendingPointerLock = false;
    wasPointerLocked = false;
    showPauseMainView();
    pauseModal.classList.remove('is-visible');
    pauseModal.hidden = false;
    void pauseModal.offsetWidth;
    requestAnimationFrame(() => {
      if (pauseMenuOpen) pauseModal.classList.add('is-visible');
    });
    pausePanelHolo.hide();
    pausePanelHolo.triggerReveal();
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
  }

  function closePauseMenu({ lockPointer = true } = {}) {
    if (!pauseMenuOpen) return;
    pauseMenuOpen = false;
    pauseHelpOpen = false;
    pauseSettingsOpen = false;
    closePauseConfirm();
    pauseModal.classList.remove('is-visible');
    pausePanelHolo.hide();
    if (pauseFadeTimer) clearTimeout(pauseFadeTimer);
    pauseFadeTimer = setTimeout(() => {
      pauseFadeTimer = null;
      if (!pauseMenuOpen) pauseModal.hidden = true;
    }, 340);
    physicsAccumulator = 0;
    previousTime = undefined;
    input.resetMouseMovement();
    armPauseCooldown();
    if (lockPointer) requestPointerLockSilently();
  }

  function triggerGameEnding() {
    if (dead || gameEnded) return;
    if (pauseMenuOpen) closePauseMenu({ lockPointer: false });
    if (minimapExpanded) {
      minimapExpanded = false;
      minimapWrap.classList.remove('is-expanded');
      minimapBackdrop.classList.remove('is-visible');
    }
    minimapWrap.hidden = true;
    if (endingFadeTimer) {
      clearTimeout(endingFadeTimer);
      endingFadeTimer = null;
    }
    freezeSimulationForOverlay();
    sfxManager.stopAll();
    sfxManager.setPaused(false);
    gameEnded = true;
    pendingPointerLock = false;
    wasPointerLocked = false;
    endingModal.classList.remove('is-visible');
    endingModal.hidden = false;
    void endingModal.offsetWidth;
    requestAnimationFrame(() => {
      if (gameEnded) endingModal.classList.add('is-visible');
    });
    endingPanelHolo.hide();
    endingPanelHolo.triggerReveal();
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
  }

  function onPauseKeyDown(event) {
    if (event.code !== 'Escape' || event.repeat) return;
    if (pauseMenuOpen) {
      event.preventDefault();
      if (pendingPauseAction) closePauseConfirm();
      else if (pauseHelpOpen || pauseSettingsOpen) showPauseMainView();
      else closePauseMenu({ lockPointer: true });
      return;
    }
    if (dead || gameEnded || tutorialModalOpen || keypadOpen || elevatorPanelOpen || cameraController.freeCamActive || wakeUpActive || batteryRevealLock || lowPowerStage === 'pause' || document.activeElement instanceof HTMLInputElement) return;
    event.preventDefault();
    openPauseMenu();
  }

  const onPauseResumeClick = () => closePauseMenu({ lockPointer: true });
  const onPauseLoadClick = () => {
    if (!readCheckpoint()) return;
    openPauseConfirm('读取存档', () => {
      const cp = readCheckpoint();
      if (cp) startGame('game', cp);
    });
  };
  const onPauseSettingsClick = () => {
    pauseSettingsOpen = true;
    pauseHelpOpen = false;
    closePauseConfirm();
    syncPauseAudio();
    pauseMainView.hidden = true;
    pauseHelpView.hidden = true;
    pauseSettingsView.hidden = false;
  };
  const onPauseBgmInput = () => {
    bgmPlayer.setVolume(Number(pauseBgmSlider.value) / 100);
    syncPauseAudio();
  };
  const onPauseBgmMuteClick = () => {
    bgmPlayer.toggleMute();
    syncPauseAudio();
  };
  const onPauseSfxInput = () => {
    sfxManager.setVolume(Number(pauseSfxSlider.value) / 100);
    syncPauseAudio();
  };
  const onPauseSfxMuteClick = () => {
    sfxManager.toggleMute();
    syncPauseAudio();
  };
  const onPauseHelpClick = () => {
    pauseHelpOpen = true;
    pauseSettingsOpen = false;
    closePauseConfirm();
    pauseMainView.hidden = true;
    pauseSettingsView.hidden = true;
    pauseHelpView.hidden = false;
  };
  const onPauseMenuClick = () => openPauseConfirm('返回主菜单', showMainMenu);
  const onPauseQuitClick = () => openPauseConfirm('退出游戏', () => {
    try { window.close(); } catch { /* 浏览器阻止脚本关闭标签页时走待机页 */ }
    showShutdownScreen();
  });
  const onPauseConfirmOkClick = () => {
    const action = pendingPauseAction;
    closePauseConfirm();
    if (action) action();
  };
  const onEndingRestartClick = () => startGame('game');

  window.addEventListener('keydown', onPauseKeyDown);
  pauseResumeBtn.addEventListener('click', onPauseResumeClick);
  pauseLoadBtn.addEventListener('click', onPauseLoadClick);
  pauseSettingsBtn.addEventListener('click', onPauseSettingsClick);
  pauseSettingsBackBtn.addEventListener('click', showPauseMainView);
  pauseBgmSlider.addEventListener('input', onPauseBgmInput);
  pauseBgmMute.addEventListener('click', onPauseBgmMuteClick);
  pauseSfxSlider.addEventListener('input', onPauseSfxInput);
  pauseSfxMute.addEventListener('click', onPauseSfxMuteClick);
  pauseHelpBtn.addEventListener('click', onPauseHelpClick);
  pauseHelpBackBtn.addEventListener('click', showPauseMainView);
  pauseMenuBtn.addEventListener('click', onPauseMenuClick);
  pauseQuitBtn.addEventListener('click', onPauseQuitClick);
  pauseConfirmOkBtn.addEventListener('click', onPauseConfirmOkClick);
  pauseConfirmCancelBtn.addEventListener('click', closePauseConfirm);
  endingMenuBtn.addEventListener('click', showMainMenu);
  endingRestartBtn.addEventListener('click', onEndingRestartClick);

  const batteryHolo = createHoloHudController(batteryHud, {
    onRevealComplete() {
      if (batteryRevealLock) {
        batteryRevealLock = false;
        if (mode === 'game' && !batteryTutorialShown && !dead) {
          batteryTutorialShown = true;
          openTutorialModal('battery');
        }
      }
    },
  });
  if (checkpoint?.collectedIds.length) {
    batteryHudRevealed = batteryTutorialShown = pickupHoldHintShown = true;
    batteryHolo.triggerReveal();
    for (let i = 0; i < batteryCount; i++) {
      batterySlotWraps[i].classList.add('is-filled');
      batterySlots[i].classList.add('is-filled');
    }
    batteryHudCount.textContent = `${batteryCount}/${MAX_BATTERY_SLOTS}`;
    batteryHud.setAttribute('aria-label', `电池槽位（${batteryCount} / ${MAX_BATTERY_SLOTS}）`);
  }
  const saveToast = document.querySelector('#save-toast');
  let savedUntil = 0;
  function saveAtDock() {
    const data = captureCheckpoint(room, doorController, physics.playerBody, power, POWER_MAX, batteryCount);
    const ok = saveCheckpoint(data);
    savedUntil = ok ? performance.now() + 3000 : 0;
    saveToast.textContent = ok ? '✓  已自动保存' : '⚠  存档写入失败';
    saveToast.style.bottom = (batteryHud.offsetHeight + 40) + 'px';
    saveToast.classList.toggle('is-error', !ok);
    saveToast.classList.remove('is-visible');
    void saveToast.offsetWidth;
    saveToast.classList.add('is-visible');
  }
  const doorInteraction = createDoorInteraction(player, physics, doorController);
  const pickupInteraction = createPickupInteraction(player, physics, {
    onCharge: saveAtDock,
    onCollect() {
      if (pickupHoldHintTimer > 0) {
        pickupHoldHintTimer = 0;
        pickupHoldHintHolo.hide();
      }
      if (!batteryHudRevealed) {
        batteryHudRevealed = true;
        if (mode === 'game') {
          batteryRevealLock = true;
          doorInteraction.stop();
          doorPrompt.hidden = true;
          pickupPrompt.hidden = true;
        }
        batteryHolo.triggerReveal();
      }
      if (batteryCount < MAX_BATTERY_SLOTS) {
        batterySlotWraps[batteryCount]?.classList.add('is-filled');
        batterySlots[batteryCount]?.classList.add('is-filled');
      }
      batteryCount += 1;
      const shown = Math.min(batteryCount, MAX_BATTERY_SLOTS);
      batteryHudCount.textContent = `${shown}/${MAX_BATTERY_SLOTS}`;
      batteryHud.setAttribute('aria-label', `电池槽位（${shown} / ${MAX_BATTERY_SLOTS}）`);
    },
  });
  const initialPosition = physics.playerBody.translation();
  const initialRotation = physics.playerBody.rotation();
  const previousPhysicsPosition = new THREE.Vector3(
    initialPosition.x,
    initialPosition.y,
    initialPosition.z,
  );
  const currentPhysicsPosition = previousPhysicsPosition.clone();
  const previousPhysicsRotation = new THREE.Quaternion(
    initialRotation.x,
    initialRotation.y,
    initialRotation.z,
    initialRotation.w,
  );
  const currentPhysicsRotation = previousPhysicsRotation.clone();
  function getWrappedPlayerHeading(rotation) {
    return Math.atan2(
      2 * (rotation.w * rotation.y + rotation.x * rotation.z),
      1 - 2 * (rotation.y * rotation.y + rotation.z * rotation.z),
    );
  }

  let previousPhysicsHeading = getWrappedPlayerHeading(initialRotation);
  let currentPhysicsHeading = previousPhysicsHeading;
  let lastWrappedPlayerHeading = currentPhysicsHeading;

  const renderer = new THREE.WebGLRenderer({
    canvas: document.querySelector('#game'),
    antialias: true,
  });
  const motionBlur = createMotionBlur(renderer, globalMotionBlurSettings);
  const motionBlurEnabledInput = document.querySelector('#motion-blur-enabled');
  const motionBlurIntensityInput = document.querySelector('#motion-blur-intensity');
  const motionBlurIntensityValue = document.querySelector('#motion-blur-intensity-value');
  const motionBlurSpeedInput = document.querySelector('#motion-blur-speed');
  const motionBlurSpeedValue = document.querySelector('#motion-blur-speed-value');

  motionBlurEnabledInput.checked = globalMotionBlurSettings.enabled;
  motionBlurIntensityInput.value = String(globalMotionBlurSettings.intensity);
  motionBlurSpeedInput.value = String(globalMotionBlurSettings.speedScale);

  function updateMotionBlurSettings() {
    motionBlur.params.enabled = motionBlurEnabledInput.checked;
    motionBlur.params.intensity = Number(motionBlurIntensityInput.value);
    motionBlur.params.speedScale = Number(motionBlurSpeedInput.value);
    motionBlurIntensityValue.textContent = motionBlur.params.intensity.toFixed(2);
    motionBlurSpeedValue.textContent = motionBlur.params.speedScale.toFixed(2);
  }
  motionBlurEnabledInput.addEventListener('change', updateMotionBlurSettings);
  motionBlurIntensityInput.addEventListener('input', updateMotionBlurSettings);
  motionBlurSpeedInput.addEventListener('input', updateMotionBlurSettings);
  updateMotionBlurSettings();
  const impactVignette = document.querySelector('.impact-vignette');
  const impactNoise = document.querySelector('#impact-noise');
  const IMPACT_NOISE_MAX_OPACITY = 0.65;
  const IMPACT_BLUR_MAX_PX = 16;
  const IMPACT_HOLD_DURATION = 1;
  {
    const noiseCanvas = document.createElement('canvas');
    noiseCanvas.width = 256;
    noiseCanvas.height = 256;
    const nCtx = noiseCanvas.getContext('2d');
    const imgData = nCtx.createImageData(256, 256);
    for (let i = 0; i < imgData.data.length; i += 4) {
      const rnd = Math.random();
      const bright = rnd > 0.94 ? Math.round(180 + Math.random() * 75) : 0;
      imgData.data[i] = bright;
      imgData.data[i + 1] = bright;
      imgData.data[i + 2] = bright;
      imgData.data[i + 3] = bright > 0 ? Math.round(180 + Math.random() * 75) : 0;
    }
    nCtx.putImageData(imgData, 0, 0);
    impactNoise.style.backgroundImage = `url(${noiseCanvas.toDataURL()})`;
  }
  let hybridShadows = null;
  renderer.shadowMap.enabled = mode !== 'game';
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;

  const input = createInput(renderer.domElement);
  const doorPrompt = document.querySelector('#door-prompt');
  const doorPromptTag = document.querySelector('#door-prompt-tag');
  const pickupPrompt = document.querySelector('#pickup-prompt');
  const pickupTag = pickupPrompt.querySelector('.door-prompt__tag');
  const freeCamHud = document.querySelector('#free-cam-hud');
  const freeCamCharge = document.querySelector('#free-cam-charge');
  const freeCamChargeFill = document.querySelector('#free-cam-charge-fill');
  const freeCamBanner = document.querySelector('#free-cam-banner');
  // 自由视角触发与退出阈值。
  const FREE_CAM_HOLD_DURATION = 0.45;
  const FREE_CAM_CHARGE_SHOW_DELAY = 0.06;
  const FREE_CAM_ESC_SHORT_PRESS_MS = 400;
  let spaceHoldTime = 0;
  let escDownAt = null;
  let wasPointerLocked = input.pointerLocked;

  function syncFreeCamHud() {
    if (cameraController.freeCamActive) {
      freeCamHud.hidden = false;
      freeCamCharge.hidden = true;
      freeCamBanner.hidden = false;
      return;
    }
    if (spaceHoldTime >= FREE_CAM_CHARGE_SHOW_DELAY) {
      freeCamHud.hidden = false;
      freeCamCharge.hidden = false;
      freeCamBanner.hidden = true;
      const ratio = THREE.MathUtils.clamp(spaceHoldTime / FREE_CAM_HOLD_DURATION, 0, 1);
      freeCamChargeFill.style.transform = `scaleX(${ratio.toFixed(4)})`;
      return;
    }
    freeCamHud.hidden = true;
    freeCamCharge.hidden = true;
    freeCamBanner.hidden = true;
  }

  function enterFreeCamMode() {
    cameraController.enterFreeCam({ requireSpaceRelease: true });
    spaceHoldTime = 0;
    doorPrompt.hidden = true;
    pickupPrompt.hidden = true;
    syncFreeCamHud();
  }

  function exitFreeCamMode() {
    if (!cameraController.freeCamActive) return;
    cameraController.exitFreeCam();
    spaceHoldTime = 0;
    escDownAt = null;
    armPauseCooldown();
    syncFreeCamHud();
  }

  function onFreeCamKeyDown(event) {
    if (dead || gameEnded || pauseMenuOpen || wakeUpActive || batteryRevealLock || lowPowerStage === 'pause' || tutorialModalOpen || document.activeElement instanceof HTMLInputElement) return;
    if (event.code === 'Space') {
      event.preventDefault();
    }
    if (event.code === 'Escape' && !event.repeat && cameraController.freeCamActive) {
      escDownAt = performance.now();
    }
  }

  function onFreeCamKeyUp(event) {
    if (event.code === 'Escape' && escDownAt !== null) {
      const heldMs = performance.now() - escDownAt;
      escDownAt = null;
      if (heldMs <= FREE_CAM_ESC_SHORT_PRESS_MS) {
        exitFreeCamMode();
      }
    }
  }

  function onFreeCamPointerLockChange() {
    if (input.pointerLocked) {
      pendingPointerLock = false;
    } else if (wasPointerLocked && document.hasFocus()) {
      // 浏览器会在指针锁定时拦截 Esc 用于解锁，未必派发 keydown('Escape')。
      if (cameraController.freeCamActive) {
        exitFreeCamMode();
      } else if (
        performance.now() >= pauseMenuCooldownUntil
        && !dead && !gameEnded && !minimapExpanded && !tutorialModalOpen && !keypadOpen && !elevatorPanelOpen
        && !pauseMenuOpen && !wakeUpActive && !batteryRevealLock && lowPowerStage !== 'pause'
      ) {
        openPauseMenu();
      }
    }
    wasPointerLocked = input.pointerLocked;
  }

  window.addEventListener('keydown', onFreeCamKeyDown);
  window.addEventListener('keyup', onFreeCamKeyUp);
  document.addEventListener('pointerlockchange', onFreeCamPointerLockChange);
  const promptPosition = new THREE.Vector3();
  const pressTarget = new THREE.Vector3();
  const lookTarget = new THREE.Vector3();
  let pressingButton = false;
  let pressProgress = 0;
  let heldDoor = null;
  let heldPickup = null;
  let holdStartedAt = 0;
  let holdTriggered = false;
  let pickupHoldStartedAt = 0;
  let pickupHoldTriggered = false;
  const DOOR_HOLD_DURATION = 700;
  const DOCK_HOLD_DURATION = 600;
  const DOOR_BUTTON_DISTANCE = 3.4;
  const PICKUP_SEARCH_DISTANCE = 4.8;
  const PICKUP_REACH_DISTANCE = 3.5;
  // 人物中心到按钮所在平面的垂直距离小于此值时，无法转向，E 框变灰。
  const MIN_WALL_DISTANCE = 0.92;
  const DOOR_WALL_HALF_THICKNESS = 0.175;
  const promptForward = new THREE.Vector3();
  const pickupPromptPos = new THREE.Vector3();
  const dockHoldStartRef = { at: 0, triggered: false, active: false };
  const losRaycaster = new THREE.Raycaster();
  const losOrigin = new THREE.Vector3();
  const losDir = new THREE.Vector3();
  const losTargetWorld = new THREE.Vector3();
  function isLineOfSightClear(targetWorldPos, ignoreObjects = null) {
    const occluders = room.occluders;
    if (!occluders || occluders.length === 0) return true;
    losOrigin.copy(camera.position);
    losDir.subVectors(targetWorldPos, losOrigin);
    const dist = losDir.length();
    if (dist <= 0.25) return true;
    losDir.divideScalar(dist);
    losRaycaster.set(losOrigin, losDir);
    losRaycaster.near = 0.05;
    losRaycaster.far = dist - 0.18;
    const hits = losRaycaster.intersectObjects(occluders, false);
    for (let i = 0; i < hits.length; i += 1) {
      const obj = hits[i].object;
      if (!obj.visible) continue;
      let parentHidden = false;
      for (let p = obj.parent; p; p = p.parent) {
        if (!p.visible) { parentHidden = true; break; }
      }
      if (parentHidden) continue;
      if (ignoreObjects && ignoreObjects.has(obj)) continue;
      return false;
    }
    return true;
  }
  function findNearbyPickup(playerPosition) {
    const pickups = room.pickups ?? [];
    let best = null;
    let bestDist = PICKUP_SEARCH_DISTANCE;
    for (const item of pickups) {
      if (item.collected) continue;
      item.object.getWorldPosition(pickupPromptPos);
      // 垂直高度差超过 1.25m 时隐藏 Q 提示（避免从楼上隔着地板看到下方电池）
      if (Math.abs(pickupPromptPos.y - playerPosition.y) > 1.25) continue;
      const dist = Math.hypot(pickupPromptPos.x - playerPosition.x, pickupPromptPos.z - playerPosition.z);
      if (dist < bestDist) {
        best = item;
        bestDist = dist;
      }
    }
    return best;
  }
  function updateDoorPrompt(time = performance.now()) {
    pressingButton = false;
    const activeInput = document.activeElement instanceof HTMLInputElement;
    const holdingE = input.isPressed('KeyE') && !dead && !activeInput;
    const holdingQ = input.isPressed('KeyQ') && !dead && !activeInput;
    if (!holdingE) {
      holdStartedAt = time;
      holdTriggered = false;
    }
    if (!holdingQ) {
      pickupHoldStartedAt = time;
      pickupHoldTriggered = false;
      dockHoldStartRef.active = false;
      dockHoldStartRef.triggered = false;
    }
    const door = dead ? null : doorController.getNearbyDoor();
    const playerPosition = physics.playerBody.translation();
    const pickup = dead ? null : findNearbyPickup(playerPosition);
    doorPrompt.hidden = true;
    pickupPrompt.hidden = true;
    if (doorInteraction.active || pickupInteraction.active) return;

    if (!dead && canDock(room.dock, playerPosition)) {
      losTargetWorld.copy(room.dock.position);
      losTargetWorld.y += 1.05;
      if (!isLineOfSightClear(losTargetWorld)) {
        dockHoldStartRef.active = false;
        return;
      }
      if (!dockHoldStartRef.active) {
        dockHoldStartRef.active = true;
        dockHoldStartRef.at = time;
        dockHoldStartRef.triggered = false;
      }
      if (holdingQ && !dockHoldStartRef.triggered && time - dockHoldStartRef.at >= DOCK_HOLD_DURATION) {
        dockHoldStartRef.triggered = true;
        lastQTapTime = -Infinity;
        pickupInteraction.startDock(room.dock);
        cameraController.faceDock(currentPhysicsHeading);
        return;
      }
      const dockProgress = holdingQ && !dockHoldStartRef.triggered
        ? THREE.MathUtils.clamp((time - dockHoldStartRef.at) / DOCK_HOLD_DURATION, 0, 1)
        : 0;
      promptPosition.copy(room.dock.position);
      promptPosition.y += 1.85;
      promptPosition.project(camera);
      const visible = Math.abs(promptPosition.x) < 0.88 && Math.abs(promptPosition.y) < 0.8
        && Math.abs(promptPosition.z) <= 1;
      pickupPrompt.hidden = false;
      pickupTag.textContent = '长按 Q 充电';
      pickupPrompt.setAttribute('aria-label', '长按 Q 充电');
      pickupPrompt.style.left = visible ? ((1 + promptPosition.x) * 50) + '%' : '50%';
      pickupPrompt.style.top = visible ? ((1 - promptPosition.y) * 50) + '%' : '70%';
      pickupPrompt.style.setProperty('--prompt-scale', '1.2');
      const pct = (dockProgress * 100).toFixed(1);
      pickupPrompt.style.setProperty('--hold-progress', pct);
      pickupPrompt.classList.toggle('door-prompt--holding', Number(pct) > 0);
      pickupPrompt.classList.remove('door-prompt--out-of-reach');
      return;
    }
    dockHoldStartRef.active = false;
    if (pickup) {
      pickupTag.textContent = 'CELL';
      pickupPrompt.setAttribute('aria-label', '按住 Q 拾取电池');
      pickup.object.getWorldPosition(promptPosition);
      if (!isLineOfSightClear(promptPosition)) {
        heldPickup = null;
      } else {
      const distance = Math.hypot(
        promptPosition.x - playerPosition.x,
        promptPosition.z - playerPosition.z,
      );
      const inReach = distance <= PICKUP_REACH_DISTANCE;
      promptForward.set(0, 0, -1).applyQuaternion(physics.playerBody.rotation());
      const inFront = promptForward.x * (promptPosition.x - playerPosition.x)
        + promptForward.z * (promptPosition.z - playerPosition.z) >= 0;
      const canCharge = inReach && inFront;
      promptPosition.project(camera);
      if (promptPosition.z >= -1 && promptPosition.z <= 1) {
        if (heldPickup !== pickup) {
          heldPickup = pickup;
          pickupHoldStartedAt = time;
        }
        if (!canCharge) pickupHoldStartedAt = time;
        if (canCharge && holdingQ && !pickupHoldTriggered && time - pickupHoldStartedAt >= DOOR_HOLD_DURATION) {
          pickupInteraction.start(pickup);
          pickupHoldTriggered = true;
          return;
        }
        const progress = canCharge && holdingQ && !pickupHoldTriggered
          ? THREE.MathUtils.clamp((time - pickupHoldStartedAt) / DOOR_HOLD_DURATION, 0, 1)
          : 0;
        pickupPrompt.hidden = false;
        const screenX = (promptPosition.x + 1) * app.clientWidth / 2;
        const screenY = (1 - promptPosition.y) * app.clientHeight / 2;
        const proximityScale = THREE.MathUtils.clamp(1.65 - distance * 0.22, 0.9, 1.55);
        pickupPrompt.style.left = `${screenX - 58}px`;
        pickupPrompt.style.top = `${screenY}px`;
        pickupPrompt.style.setProperty('--prompt-scale', proximityScale.toFixed(3));
        const progressPercent = (progress * 100).toFixed(1);
        pickupPrompt.style.setProperty('--hold-progress', progressPercent);
        pickupPrompt.classList.toggle('door-prompt--holding', Number(progressPercent) > 0);
        pickupPrompt.classList.toggle('door-prompt--out-of-reach', !canCharge);
        if (mode === 'game' && !pickupHoldHintShown && !tutorialModalOpen && !batteryRevealLock) {
          pickupHoldHintShown = true;
          pickupHoldHintTimer = 3.0;
          pickupHoldHintHolo.triggerReveal();
        }
        if (pickupHoldHintTimer > 0) {
          pickupHoldHint.style.left = `${screenX - 58 - 42 * proximityScale}px`;
          pickupHoldHint.style.top = `${screenY}px`;
          pickupHoldHint.style.visibility = '';
        }
      } else {
        heldPickup = null;
      }
      }
    } else {
      heldPickup = null;
    }

    if (!door) {
      heldDoor = null;
      return;
    }
    const buttonFace = door.singleFace ?? (
      (door.normalAxis === 'z'
        ? playerPosition.z >= door.pivot.position.z
        : playerPosition.x >= door.pivot.position.x) ? 1 : -1
    );
    const button = door.buttons.find(({ face }) => face === buttonFace);
    button.object.getWorldPosition(promptPosition);
    if (!isLineOfSightClear(promptPosition)) {
      heldDoor = null;
      return;
    }
    const distance = Math.hypot(
      promptPosition.x - playerPosition.x,
      promptPosition.z - playerPosition.z,
    );
    pressTarget.copy(promptPosition);
    const inReach = distance <= DOOR_BUTTON_DISTANCE;
    promptForward.set(0, 0, -1).applyQuaternion(physics.playerBody.rotation());
    const inFront = promptForward.x * (promptPosition.x - playerPosition.x)
      + promptForward.z * (promptPosition.z - playerPosition.z) >= 0;
    const planeAxis = door.normalAxis ?? button.pressAxis ?? 'x';
    const buttonPlaneDistance = (
      planeAxis === 'z'
        ? (playerPosition.z - promptPosition.z)
        : (playerPosition.x - promptPosition.x)
    ) * buttonFace;
    const canCharge = inReach && inFront && buttonPlaneDistance >= MIN_WALL_DISTANCE;
    promptPosition.project(camera);
    if (promptPosition.z < -1 || promptPosition.z > 1) {
      heldDoor = null;
      return;
    }
    if (heldDoor !== door) {
      heldDoor = door;
      holdStartedAt = time;
    }
    if (!canCharge) holdStartedAt = time;
    if (canCharge && holdingE && !holdTriggered && time - holdStartedAt >= DOOR_HOLD_DURATION) {
      doorInteraction.start(door, button, buttonFace);
      holdTriggered = true;
      return;
    }
    const progress = canCharge && holdingE && !holdTriggered
      ? THREE.MathUtils.clamp((time - holdStartedAt) / DOOR_HOLD_DURATION, 0, 1)
      : 0;
    doorPrompt.hidden = false;
    doorPromptTag.textContent = door.promptTag ?? 'DOOR';
    const screenX = (promptPosition.x + 1) * app.clientWidth / 2;
    const screenY = (1 - promptPosition.y) * app.clientHeight / 2;
    const proximityScale = THREE.MathUtils.clamp(1.65 - distance * 0.22, 0.9, 1.55);
    doorPrompt.style.left = `${screenX - 68}px`;
    doorPrompt.style.top = `${screenY}px`;
    doorPrompt.style.setProperty('--prompt-scale', proximityScale.toFixed(3));
    const progressPercent = (progress * 100).toFixed(1);
    doorPrompt.style.setProperty('--hold-progress', progressPercent);
    doorPrompt.classList.toggle('door-prompt--holding', Number(progressPercent) > 0);
    doorPrompt.classList.toggle('door-prompt--out-of-reach', !canCharge);
  }
  function shakePrompt(promptElement) {
    for (const element of promptElement.children) {
      for (const animation of element.getAnimations()) animation.cancel();
      element.animate([
        { transform: 'translateX(0)' },
        { transform: 'translateX(-4px)' },
        { transform: 'translateX(4px)' },
        { transform: 'translateX(-3px)' },
        { transform: 'translateX(3px)' },
        { transform: 'translateX(0)' },
      ], { duration: 260 });
    }
  }
  let dischargeFxTimer = 0;
  function useRightmostBattery() {
    if (dead || batteryCount <= 0) return;
    if (boostRemaining > 0) {
      overloadWarnTimer = 1.25;
      batteryHud.classList.remove('is-overload-warn');
      void batteryHud.offsetWidth;
      batteryHud.classList.add('is-overload-warn');
      batteryOverloadToast.classList.add('is-visible');
      sfxManager.playOverloadArc(1.0);
      return;
    }
    batteryCount -= 1;
    const slotIndex = Math.min(batteryCount, MAX_BATTERY_SLOTS - 1);
    batterySlotWraps[slotIndex]?.classList.remove('is-filled');
    batterySlots[slotIndex]?.classList.remove('is-filled');
    batteryHudCount.textContent = `${batteryCount}/${MAX_BATTERY_SLOTS}`;
    batteryHud.setAttribute('aria-label', `电池槽位（${batteryCount} / ${MAX_BATTERY_SLOTS}）`);

    powerSurgeRemaining += BATTERY_POWER_SURGE;
    powerSurgeFx = 1.35;
    boostRemaining = BOOST_DURATION;
    dischargeFxTimer = 0.75;
    batteryArcFx.trigger(0.75);
    powerArcFx.trigger(0.75);
    sfxManager.playOverloadArc(0.85);
    batteryHud.classList.add('is-discharging');
    playerController.setSpeedMultiplier(1.5);
  }

  function onDoorPromptKeyDown(event) {
    if (event.repeat || dead || gameEnded || pauseMenuOpen || wakeUpActive || batteryRevealLock || lowPowerStage === 'pause' || tutorialModalOpen || keypadOpen || elevatorPanelOpen || cameraController.freeCamActive || document.activeElement instanceof HTMLInputElement) return;
    if (event.code === 'KeyE' && !doorPrompt.hidden && doorPrompt.classList.contains('door-prompt--out-of-reach')) {
      shakePrompt(doorPrompt);
    }
    if (pickupInteraction.docking && (event.code === 'KeyQ' || movementKeys.includes(event.code)
      || ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code))) {
      if (pickupInteraction.charging) saveAtDock();
      pickupInteraction.releaseDock();
      lastQTapTime = -Infinity;
      return;
    }
    if (event.code === 'KeyQ') {
      const now = performance.now();
      if (now - lastQTapTime <= DOUBLE_Q_INTERVAL_MS && batteryCount > 0) {
        lastQTapTime = -Infinity;
        useRightmostBattery();
        return;
      }
      lastQTapTime = now;
      if (!pickupPrompt.hidden && pickupPrompt.classList.contains('door-prompt--out-of-reach')) {
        shakePrompt(pickupPrompt);
      }
    }
  }
  window.addEventListener('keydown', onDoorPromptKeyDown);
  const jointSliders = document.querySelector('#joint-sliders');
  jointSliders.innerHTML = player.userData.joints.map((joint) => {
    const angle = Math.round(joint.getValue?.() ?? THREE.MathUtils.radToDeg(joint.pivot.rotation[joint.axis]));
    const unit = joint.unit ?? '°';
    return `
      <label class="joint-control" for="${joint.name}">
        <span>${joint.label}</span>
        <input id="${joint.name}" type="range" min="${joint.min}" max="${joint.max}" value="${angle}" step="1">
        <output for="${joint.name}" data-unit="${unit}">${angle}${unit}</output>
      </label>
    `;
  }).join('');
  function onJointInput(event) {
    const slider = event.target;
    if (!slider.matches('input[type="range"]')) {
      return;
    }
    player.userData.setJointAngle(slider.id, Number(slider.value));
    physics.syncPlayerColliders();
    colliderDebug.update();
    slider.nextElementSibling.textContent = `${slider.value}${slider.nextElementSibling.dataset.unit}`;
    renderer.render(scene, camera);
  }
  jointSliders.addEventListener('input', onJointInput);
  const hud = document.querySelector('.hud');
  const showHandRadius = document.querySelector('#show-hand-radius');
  const handRadius = document.querySelector('#hand-radius');
  const handRadiusValue = document.querySelector('#hand-radius-value');
  handRadius.value = defaultHandRadius.toFixed(2);
  function updateHandRadius() {
    const radius = Number(handRadius.value);
    handRadiusCylinder.scale.set(radius, 1, radius);
    handRadiusValue.textContent = `${radius.toFixed(2)} 米`;
    handRadiusCylinder.visible = !hud.hidden && showHandRadius.checked && !dead;
  }
  showHandRadius.addEventListener('change', updateHandRadius);
  handRadius.addEventListener('input', updateHandRadius);
  updateHandRadius();
  const showColliders = document.querySelector('#show-colliders');
  function updateColliderVisibility() {
    colliderDebug.group.visible = showColliders.checked && !dead;
    colliderDebug.update();
    motionBlur.render(scene, camera, 0, 1 / 60);
  }
  showColliders.addEventListener('change', updateColliderVisibility);
  const shadowsEnabled = document.querySelector('#shadows-enabled');
  const rebakeLightmapsBtn = document.querySelector('#rebake-lightmaps');
  const lightmapStatus = document.querySelector('#lightmap-status');
  function updateShadowEnabled() {
    if (hybridShadows) {
      hybridShadows.setEnabled(shadowsEnabled.checked);
      return;
    }
    renderer.shadowMap.enabled = shadowsEnabled.checked;
    renderer.shadowMap.needsUpdate = true;
    scene.traverse((object) => {
      if (shadowsEnabled.checked && object.shadow) {
        object.shadow.needsUpdate = true;
      }
      const mats = Array.isArray(object.material) ? object.material : [object.material];
      for (const mat of mats) {
        if (mat) mat.needsUpdate = true;
      }
    });
  }
  shadowsEnabled.addEventListener('change', updateShadowEnabled);
  async function onRebakeLightmapsClick() {
    if (!hybridShadows?.rebakeAndSave) return;
    rebakeLightmapsBtn.disabled = true;
    lightmapStatus.textContent = '烘焙中...';
    try {
      await hybridShadows.rebakeAndSave(
        () => new Promise((r) => requestAnimationFrame(r)),
        (done, total, label) => {
          lightmapStatus.textContent = `烘焙中 ${done}/${total} (${label})`;
        },
      );
      lightmapStatus.textContent = hybridShadows.getStatus?.() ?? '完成';
    } finally {
      rebakeLightmapsBtn.disabled = false;
    }
  }
  rebakeLightmapsBtn.addEventListener('click', onRebakeLightmapsClick);
  const deathScreen = document.querySelector('.death-screen');
  const returnMenuButton = document.querySelector('#return-menu');
  const retryButton = document.querySelector('#retry-game');
  returnMenuButton.addEventListener('click', showMainMenu);
  const retryCheckpoint = document.querySelector('#retry-checkpoint');
  const retryGame = () => startGame(mode);
  retryButton.addEventListener('click', retryGame);
  const keyboardStatus = document.querySelector('#keyboard-status');
  const fpsStatus = document.querySelector('#fps-status');
  const pointerStatus = document.querySelector('#pointer-status');
  const angleStatus = document.querySelector('#angle-status');
  const velocityStatus = document.querySelector('#velocity-status');
  const rawAngularVelocityStatus = document.querySelector('#raw-angular-velocity-status');
  const angularVelocityStatus = document.querySelector('#angular-velocity-status');
  const movementKeys = ['KeyW', 'KeyA', 'KeyS', 'KeyD'];
  const rawAngularVelocity = new THREE.Vector3();
  // 撞墙仅触发蓝色电火花、轻微蓝色边缘光晕与小幅震动（无惩罚/无噪点）。
  const BASE_IMPACT_THRESHOLD = 6.7;
  const IMPACT_COOLDOWN = 0.3;
  const impactPreviousVelocity = new THREE.Vector3().copy(physics.playerBody.linvel());
  const impactDirection = new THREE.Vector3();
  const impactOrigin = new THREE.Vector3();
  const impactSparks = createImpactSparks(scene);
  const oilTrackSystem = createOilTrackSystem(scene, room, player);
  if (mode === 'game' && room.hybridShadowConfig) {
    hybridShadows = createBakedLightmapSystem({
      renderer,
      scene,
      player,
      config: room.hybridShadowConfig,
      extraHideRoots: [handRadiusCylinder, colliderDebug.group],
    });
    hybridShadows.setEnabled(shadowsEnabled.checked);
  }
  let impactCooldown = 0;
  let impactBlueFlash = 0;

  // 所有死亡条件统一进入这里，后续机关或危险区域也可调用。
  function endGame(reason) {
    if (dead) {
      return;
    }
    dead = true;
    sfxManager.stopAll();
    sfxManager.setPaused(false);
    doorInteraction.stop();
    pickupInteraction.stop();
    exitFreeCamMode();
    freeCamHud.hidden = true;
    doorPrompt.hidden = true;
    pickupPrompt.hidden = true;
    deathScreen.dataset.reason = reason;
    input.dispose();
    hud.hidden = true;
    batteryHud.hidden = true;
    powerHud.hidden = true;
    lowPowerVignette.hidden = true;
    minimapWrap.hidden = true;
    minimapBackdrop.classList.remove('is-visible');
    minimapExpanded = false;
    handRadiusCylinder.visible = false;
    colliderDebug.group.visible = false;
    const saved = mode === 'game' && readCheckpoint();
    retryCheckpoint.hidden = !saved;
    if (saved) retryCheckpoint.addEventListener('click', () => startGame('game', saved), { once: true });
    deathScreen.hidden = false;
    app.classList.add('is-dead');
    retryButton.focus({ preventScroll: true });
  }

  function formatDegrees(radians) {
    return `${THREE.MathUtils.radToDeg(radians).toFixed(1)}°`;
  }

  function formatVector(vector) {
    return `X ${vector.x.toFixed(2)} · Y ${vector.y.toFixed(2)} · Z ${vector.z.toFixed(2)}`;
  }

  function resize() {
    const width = app.clientWidth;
    const height = app.clientHeight;
    // 限制最高 1.5x DPR，显著降低 2K/4K 高分屏像素填充负载并防止 GPU 驱动超时。
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height);
    motionBlur.setSize(width, height, pixelRatio);
    motionBlur.render(scene, camera, 0, 1 / 60);
  }

  function onDebugKeyDown(event) {
    if (event.code !== 'F1' && event.code !== 'F2') {
      return;
    }

    event.preventDefault();
    if (!event.repeat) {
      if (event.code === 'F1') {
        hud.hidden = !hud.hidden;
        updateHandRadius();
      } else if (!dead) {
        showColliders.checked = !showColliders.checked;
        updateColliderVisibility();
      }
    }
  }

  // 密码盒弹窗交互（支持鼠标点击 + 键盘输入，暂定为不可打开）
  const keypadModal = document.querySelector('#keypad-modal');
  const keypadDisplay = document.querySelector('#keypad-display');
  const keypadStatus = document.querySelector('#keypad-status');
  const keypadCloseBtn = document.querySelector('#keypad-close');
  const keypadPanel = keypadModal.querySelector('.keypad-panel');
  let keypadOpen = false;
  let keypadCode = '';

  function renderKeypad() {
    keypadDisplay.textContent = keypadCode.padEnd(6, '-');
  }
  function closeKeypad({ lockPointer = false } = {}) {
    if (!keypadOpen) return;
    keypadOpen = false;
    keypadModal.hidden = true;
    keypadStatus.textContent = 'ENTER PASSCODE';
    keypadStatus.classList.remove('is-error');
    keypadPanel.classList.remove('is-shake');
    armPauseCooldown();
    if (lockPointer) requestPointerLockSilently();
  }
  function openKeypad() {
    if (dead) return;
    keypadOpen = true;
    pendingPointerLock = false;
    wasPointerLocked = false;
    keypadCode = '';
    keypadStatus.textContent = 'ENTER PASSCODE';
    keypadStatus.classList.remove('is-error');
    keypadPanel.classList.remove('is-shake');
    renderKeypad();
    keypadModal.hidden = false;
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
  }
  function handleKeypadInput(key) {
    if (!keypadOpen) return;
    if (key === 'CLR' || key === 'Backspace') {
      keypadCode = key === 'CLR' ? '' : keypadCode.slice(0, -1);
      keypadStatus.textContent = 'ENTER PASSCODE';
      keypadStatus.classList.remove('is-error');
      renderKeypad();
      return;
    }
    if (key === 'OK' || key === 'Enter') {
      keypadStatus.textContent = 'ACCESS DENIED // 密码错误';
      keypadStatus.classList.add('is-error');
      keypadPanel.classList.remove('is-shake');
      void keypadPanel.offsetWidth;
      keypadPanel.classList.add('is-shake');
      keypadCode = '';
      renderKeypad();
      return;
    }
    if (/^[0-9]$/.test(key) && keypadCode.length < 6) {
      keypadCode += key;
      keypadStatus.textContent = 'ENTER PASSCODE';
      keypadStatus.classList.remove('is-error');
      renderKeypad();
    }
  }
  function onKeypadClick(e) {
    const btn = e.target.closest('.keypad-key');
    if (btn) handleKeypadInput(btn.dataset.key);
  }
  function onKeypadKeyDown(e) {
    if (!keypadOpen) return;
    if (e.code === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      closeKeypad({ lockPointer: true });
      return;
    }
    if (/^[0-9]$/.test(e.key) || e.key === 'Backspace' || e.key === 'Enter') {
      e.preventDefault();
      handleKeypadInput(e.key);
    }
  }
  const onKeypadCloseClick = () => closeKeypad({ lockPointer: true });
  keypadModal.addEventListener('click', onKeypadClick);
  keypadCloseBtn.addEventListener('click', onKeypadCloseClick);
  window.addEventListener('keydown', onKeypadKeyDown, true);
  room.setOnOpenKeypad?.(openKeypad);

  // 电梯楼层选择终端（B1 ↔ F1，F2–F4 权限不足）
  const elevatorModal = document.querySelector('#elevator-modal');
  const elevatorCloseBtn = document.querySelector('#elevator-close');
  const elevatorCurrentBadge = document.querySelector('#elevator-current-badge');
  const elevatorStatus = document.querySelector('#elevator-status');
  const elevatorPanel = elevatorModal.querySelector('.elevator-panel');
  const elevatorKeys = Array.from(elevatorModal.querySelectorAll('.elevator-key'));
  let elevatorPanelOpen = false;
  let elevatorCloseTimer = 0;

  function renderElevatorPanel() {
    const { floor, lift } = room.getElevatorState?.() ?? { floor: 'B1' };
    document.querySelector('#elevator-title').textContent = `ELEVATOR CONTROL // LIFT ${lift ?? 'A'}`;
    elevatorCurrentBadge.textContent = `CURRENT: ${floor}`;
    for (const btn of elevatorKeys) {
      btn.classList.toggle('is-current', btn.dataset.floor === floor);
      const locked = ['F2', 'F3', 'F4'].includes(btn.dataset.floor);
      btn.classList.toggle('is-locked', locked);
    }
  }
  function closeElevatorPanel({ lockPointer = false } = {}) {
    if (elevatorCloseTimer) {
      clearTimeout(elevatorCloseTimer);
      elevatorCloseTimer = 0;
    }
    if (!elevatorPanelOpen) return;
    elevatorPanelOpen = false;
    elevatorModal.hidden = true;
    elevatorStatus.textContent = 'SELECT FLOOR';
    elevatorStatus.classList.remove('is-error', 'is-ok');
    elevatorPanel.classList.remove('is-shake');
    armPauseCooldown();
    if (lockPointer) requestPointerLockSilently();
  }
  function openElevatorPanel() {
    if (dead) return;
    const { busy } = room.getElevatorState?.() ?? { busy: false };
    if (busy) return;
    elevatorPanelOpen = true;
    pendingPointerLock = false;
    wasPointerLocked = false;
    elevatorStatus.textContent = 'SELECT FLOOR';
    elevatorStatus.classList.remove('is-error', 'is-ok');
    elevatorPanel.classList.remove('is-shake');
    renderElevatorPanel();
    elevatorModal.hidden = false;
    if (document.pointerLockElement) {
      document.exitPointerLock?.();
    }
  }
  function handleElevatorSelect(floor) {
    if (!elevatorPanelOpen) return;
    const { floor: curFloor, busy } = room.getElevatorState?.() ?? { floor: 'B1', busy: false };
    if (busy) return;
    if (floor === 'F2' || floor === 'F3' || floor === 'F4') {
      elevatorStatus.textContent = 'ACCESS DENIED // 权限不足';
      elevatorStatus.classList.remove('is-ok');
      elevatorStatus.classList.add('is-error');
      elevatorPanel.classList.remove('is-shake');
      void elevatorPanel.offsetWidth;
      elevatorPanel.classList.add('is-shake');
      return;
    }
    if (floor === curFloor) {
      const res = room.openCurrentElevatorDoor?.();
      if (res === 'already-open') {
        elevatorStatus.textContent = 'DOOR ALREADY OPEN // 当前楼层门已开启';
        elevatorStatus.classList.remove('is-error', 'is-ok');
        return;
      }
      if (res === 'closing-outer' || res === 'opening') {
        elevatorStatus.textContent = res === 'closing-outer'
          ? 'AIRLOCK INTERLOCK // 先关闭外侧门再开启电梯门'
          : `OPENING // 正在开启 ${curFloor} 电梯门`;
        elevatorStatus.classList.remove('is-error');
        elevatorStatus.classList.add('is-ok');
        requestPointerLockSilently();
        if (elevatorCloseTimer) clearTimeout(elevatorCloseTimer);
        elevatorCloseTimer = setTimeout(() => {
          elevatorCloseTimer = 0;
          closeElevatorPanel({ lockPointer: false });
        }, 350);
        return;
      }
      elevatorStatus.textContent = 'SYSTEM BUSY // 门控运行中';
      elevatorStatus.classList.remove('is-ok');
      return;
    }
    if (floor === 'F1' || floor === 'B1') {
      if (!room.requestElevatorFloor?.(floor)) return;
      elevatorStatus.textContent = `CONFIRMED // 正在前往 ${floor}`;
      elevatorStatus.classList.remove('is-error');
      elevatorStatus.classList.add('is-ok');
      requestPointerLockSilently();
      if (elevatorCloseTimer) clearTimeout(elevatorCloseTimer);
      elevatorCloseTimer = setTimeout(() => {
        elevatorCloseTimer = 0;
        closeElevatorPanel({ lockPointer: false });
      }, 350);
    }
  }
  function onElevatorClick(e) {
    const btn = e.target.closest('.elevator-key');
    if (btn) handleElevatorSelect(btn.dataset.floor);
  }
  function onElevatorKeyDown(e) {
    if (!elevatorPanelOpen) return;
    if (e.code === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      closeElevatorPanel({ lockPointer: true });
      return;
    }
    if (e.key === '1') { e.preventDefault(); handleElevatorSelect('F1'); }
    else if (e.key === '2') { e.preventDefault(); handleElevatorSelect('F2'); }
    else if (e.key === '3') { e.preventDefault(); handleElevatorSelect('F3'); }
    else if (e.key === '4') { e.preventDefault(); handleElevatorSelect('F4'); }
    else if (e.key === 'b' || e.key === 'B') { e.preventDefault(); handleElevatorSelect('B1'); }
  }
  const onElevatorCloseClick = () => closeElevatorPanel({ lockPointer: true });
  elevatorModal.addEventListener('click', onElevatorClick);
  elevatorCloseBtn.addEventListener('click', onElevatorCloseClick);
  window.addEventListener('keydown', onElevatorKeyDown, true);
  room.setOnOpenElevator?.(openElevatorPanel);

  const b1FogColor = new THREE.Color(0x0b0e12);
  const f1FogColor = new THREE.Color(0xeef5fc);

  function teleportTo(x, y, z, elevatorFloor = null) {
    if (dead || gameEnded || pauseMenuOpen) return;
    doorInteraction.stop();
    pickupInteraction.stop();
    closeKeypad();
    closeElevatorPanel();
    closeTutorialModal();
    batteryRevealLock = false;
    if (lowPowerStage === 'pause') lowPowerStage = 'done';
    if (cameraController.freeCamActive) exitFreeCamMode();
    if (wakeUpActive) {
      wakeUpActive = false;
      wakeUpElapsed = WAKE_UP_DURATION;
      player.userData.setWakePose?.(null);
    }
    if (elevatorFloor) {
      room.setElevatorFloorImmediate?.(elevatorFloor);
    }
    const idRot = { x: 0, y: 0, z: 0, w: 1 };
    physics.playerBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
    physics.playerBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
    physics.playerBody.setTranslation({ x, y, z }, true);
    physics.playerBody.setRotation(idRot, true);
    physics.syncPlayerColliders();
    player.position.set(x, y, z);
    player.quaternion.set(0, 0, 0, 1);
    previousPhysicsPosition.set(x, y, z);
    currentPhysicsPosition.set(x, y, z);
    previousPhysicsRotation.set(0, 0, 0, 1);
    currentPhysicsRotation.set(0, 0, 0, 1);
    const heading = getWrappedPlayerHeading(idRot);
    previousPhysicsHeading = heading;
    currentPhysicsHeading = heading;
  }

  function onTeleportKeyDown(event) {
    if (event.ctrlKey || event.metaKey) {
      if (['Equal', 'Minus', 'NumpadAdd', 'NumpadSubtract', 'Digit0', 'Numpad0'].includes(event.code)) {
        event.preventDefault();
        return;
      }
      if (event.repeat || document.activeElement instanceof HTMLInputElement) return;
      if (event.code === 'Digit1') {
        event.preventDefault();
        teleportTo(0, 0.54, 4.8);
      } else if (event.code === 'Digit2') {
        event.preventDefault();
        teleportTo(0, 0.54, -16.2);
      } else if (event.code === 'Digit3') {
        event.preventDefault();
        teleportTo(0, 0.54, -42.22, 'B1');
      } else if (event.code === 'Digit4') {
        event.preventDefault();
        teleportTo(0, 14.54, -54.0, 'F1');
      } else if (event.code === 'Digit5') {
        event.preventDefault();
        teleportTo(0, 0.54, -97.5);
      }
    }
  }
  window.addEventListener('keydown', onTeleportKeyDown);

  window.addEventListener('keydown', onDebugKeyDown);
  window.addEventListener('resize', resize);
  resize();

  let previousTime;
  let physicsAccumulator = 0;
  let fpsSampleStart;
  let fpsFrameCount = 0;
  let contextLost = false;

  function onVisibilityChange() {
    if (document.hidden) {
      sfxManager.setHidden(true);
      sfxManager.setPaused(true);
      physicsAccumulator = 0;
      input.resetMouseMovement();
    } else {
      sfxManager.setHidden(false);
      sfxManager.setPaused(pauseMenuOpen || tutorialModalOpen || minimapExpanded);
      previousTime = undefined;
      physicsAccumulator = 0;
      fpsSampleStart = undefined;
      fpsFrameCount = 0;
      input.resetMouseMovement();
    }
  }
  function onContextLost(event) {
    event.preventDefault();
    contextLost = true;
    renderer.setAnimationLoop(null);
    console.warn('[WebGL] Context lost; paused render loop to protect browser responsiveness.');
  }
  function onContextRestored() {
    contextLost = false;
    previousTime = undefined;
    physicsAccumulator = 0;
    if (!dead && session === gameSession) {
      renderer.setAnimationLoop(frame);
    }
  }
  document.addEventListener('visibilitychange', onVisibilityChange);
  renderer.domElement.addEventListener('webglcontextlost', onContextLost);
  renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

  // 固定步长更新物理，再同步机器人模型和相机，最后绘制。
  function frame(time) {
    if (contextLost || document.hidden) {
      previousTime = undefined;
      return;
    }
    previousTime ??= time;
    const deltaTime = Math.max(0, Math.min((time - previousTime) / 1000, 0.05));
    previousTime = time;

    if (!dead && (tutorialModalOpen || pauseMenuOpen || gameEnded || minimapExpanded)) {
      sfxManager.setPaused(true);
      powerHolo.update(deltaTime);
      batteryHolo.update(deltaTime);
      introGuideHolo.update(deltaTime);
      pickupHoldHintHolo.update(deltaTime);
      tutorialPanelHolo.update(deltaTime);
      pausePanelHolo.update(deltaTime);
      endingPanelHolo.update(deltaTime);
      if (minimapExpanded && mode === 'game') {
        minimap.update(player.position, displayedPlayerHeading, true);
      }
      if (lowPowerBigFlash > 0) {
        lowPowerBigFlash = Math.max(0, lowPowerBigFlash - deltaTime / 0.6);
        lowPowerBigFlashEl.style.setProperty('--big-flash-opacity', Math.pow(lowPowerBigFlash, 1.35).toFixed(4));
      }
      input.resetMouseMovement();
      physicsAccumulator = 0;
      motionBlur.render(scene, camera, 0, deltaTime);
      return;
    }
    sfxManager.setPaused(false);

    if (!dead) {
      const typing = document.activeElement instanceof HTMLInputElement;
      if (!cameraController.freeCamActive && !wakeUpActive && !batteryRevealLock && lowPowerStage !== 'pause' && !tutorialModalOpen) {
        if (input.isPressed('Space') && !typing && !pickupInteraction.docking) {
          spaceHoldTime = Math.min(FREE_CAM_HOLD_DURATION, spaceHoldTime + deltaTime);
          if (spaceHoldTime >= FREE_CAM_HOLD_DURATION) {
            enterFreeCamMode();
          }
        } else {
          spaceHoldTime = 0;
        }
      } else {
        spaceHoldTime = 0;
      }
      syncFreeCamHud();
    }

    if (!dead && wakeUpActive) {
      wakeUpElapsed = Math.min(WAKE_UP_DURATION, wakeUpElapsed + deltaTime);
      const t = wakeUpElapsed / WAKE_UP_DURATION;
      const liftT = smoothstep01(0.18, 0.68, t);
      const headT = smoothstep01(0.32, 0.76, t);
      const shiver = (t > 0.16 && t < 0.30) ? Math.sin(t * 95) * 0.03 : 0;
      let neckYaw = 0;
      let headRoll = 0;
      if (t > WAKE_HEAD_TILT_START && t < WAKE_HEAD_TILT_END) {
        const lt = (t - WAKE_HEAD_TILT_START) / (WAKE_HEAD_TILT_END - WAKE_HEAD_TILT_START);
        let tiltFactor = 1;
        if (lt < 0.32) {
          tiltFactor = smoothstep01(0, 0.32, lt);
        } else if (lt < 0.68) {
          tiltFactor = 1;
        } else {
          tiltFactor = 1 - smoothstep01(0.68, 1.0, lt);
        }
        neckYaw = WAKE_HEAD_TILT_YAW * tiltFactor;
        headRoll = WAKE_HEAD_TILT_ROLL * tiltFactor;
      }
      power = WAKE_END_POWER;
      player.userData.setWakePose({
        bodyLower: -0.15 * (1 - liftT),
        bodyPitch: -0.14 * (1 - liftT),
        armPitch: 0.56 * (1 - liftT),
        neckPitch: -0.24 * (1 - headT),
        headPitch: -0.30 * (1 - headT),
        neckYaw,
        headRoll,
        shiver,
      });
      if (wakeUpElapsed >= WAKE_UP_DURATION) {
        wakeUpActive = false;
        player.userData.setWakePose(null);
        if (mode === 'game' && !introGuideShown) {
          introGuideShown = true;
          introGuideTimer = 5.5;
          introGuideHolo.triggerReveal();
        }
      }
    } else if (!dead && !powerHudRevealed && !tutorialModalOpen && !batteryRevealLock) {
      playableElapsed += deltaTime;
      if (playableElapsed >= 1.0) {
        powerHudRevealed = true;
        powerHolo.triggerReveal();
      }
    }
    if (!dead) {
      powerHolo.update(deltaTime);
      batteryHolo.update(deltaTime);
      introGuideHolo.update(deltaTime);
      pickupHoldHintHolo.update(deltaTime);
      tutorialPanelHolo.update(deltaTime);
      if (introGuideTimer > 0 && !tutorialModalOpen) {
        introGuideTimer = Math.max(0, introGuideTimer - deltaTime);
        if (introGuideTimer <= 0.6) introControlHint.classList.add('is-fading-out');
        if (introGuideTimer === 0) introGuideHolo.hide();
      }
      if (pickupHoldHintTimer > 0 && !tutorialModalOpen) {
        pickupHoldHintTimer = Math.max(0, pickupHoldHintTimer - deltaTime);
        if (pickupPrompt.hidden) pickupHoldHint.style.visibility = 'hidden';
        if (pickupHoldHintTimer <= 0.45) pickupHoldHint.classList.add('is-fading-out');
        if (pickupHoldHintTimer === 0) {
          pickupHoldHint.style.visibility = '';
          pickupHoldHintHolo.hide();
        }
      }
      if (mode === 'game' && !lowPowerTutorialTriggered && power < 20) {
        // Wait for forced animations (pickup, battery reveal, wake-up, docking/charging) to finish.
        const forcedAnimActive = wakeUpActive || pickupInteraction.active || batteryRevealLock;
        if (forcedAnimActive) {
          lowPowerStage = 'wait-anim';
        } else {
          // Interrupt non-forced actions immediately (door press, keypad, elevator panel, free cam).
          lowPowerTutorialTriggered = true;
          doorInteraction.stop();
          closeKeypad();
          closeElevatorPanel();
          if (cameraController.freeCamActive) exitFreeCamMode();
          doorPrompt.hidden = true;
          pickupPrompt.hidden = true;
          physics.playerBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
          physics.playerBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
          lowPowerBigFlash = 1.0;
          lowPowerBigFlashEl.style.setProperty('--big-flash-opacity', '1');
          sfxManager.playOverloadArc(0.95);
          lowPowerStage = 'pause';
          lowPowerPauseTimer = 1.0;
        }
      } else if (lowPowerStage === 'wait-anim'
        && !wakeUpActive
        && !pickupInteraction.active
        && !batteryRevealLock) {
        lowPowerTutorialTriggered = true;
        doorInteraction.stop();
        closeKeypad();
        closeElevatorPanel();
        if (cameraController.freeCamActive) exitFreeCamMode();
        doorPrompt.hidden = true;
        pickupPrompt.hidden = true;
        physics.playerBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
        physics.playerBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
        lowPowerBigFlash = 1.0;
        lowPowerBigFlashEl.style.setProperty('--big-flash-opacity', '1');
        sfxManager.playOverloadArc(0.95);
        lowPowerStage = 'pause';
        lowPowerPauseTimer = 1.0;
      }
      if (lowPowerStage === 'pause') {
        lowPowerPauseTimer = Math.max(0, lowPowerPauseTimer - deltaTime);
        if (lowPowerPauseTimer === 0) {
          lowPowerStage = 'done';
          openTutorialModal('low-power');
        }
      }
      if (lowPowerBigFlash > 0) {
        lowPowerBigFlash = Math.max(0, lowPowerBigFlash - deltaTime / 0.6);
        lowPowerBigFlashEl.style.setProperty('--big-flash-opacity', Math.pow(lowPowerBigFlash, 1.35).toFixed(4));
      }
    }

    physicsAccumulator = Math.min(physicsAccumulator + deltaTime, physics.fixedTimeStep * 4);
    let physicsSteps = 0;
    while (!dead && physicsAccumulator >= physics.fixedTimeStep && physicsSteps < 4) {
      physicsSteps += 1;
      previousPhysicsPosition.copy(currentPhysicsPosition);
      previousPhysicsRotation.copy(currentPhysicsRotation);
      previousPhysicsHeading = currentPhysicsHeading;
      if (lowPowerStage === 'pause') {
        const vel = physics.playerBody.linvel();
        physics.playerBody.setLinvel({ x: 0, y: vel.y, z: 0 }, true);
        physics.playerBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
      } else if (cameraController.freeCamActive || wakeUpActive || batteryRevealLock || tutorialModalOpen || keypadOpen || elevatorPanelOpen) {
        const vel = physics.playerBody.linvel();
        const ang = physics.playerBody.angvel();
        const linDamp = Math.exp(-8 * physics.fixedTimeStep);
        const angDamp = Math.exp(-10 * physics.fixedTimeStep);
        physics.playerBody.setLinvel({ x: vel.x * linDamp, y: vel.y, z: vel.z * linDamp }, true);
        physics.playerBody.setAngvel({ x: ang.x, y: ang.y * angDamp, z: ang.z }, true);
      } else {
        if (!pickupInteraction.docking && pickupInteraction.canCancel && movementKeys.some(key => input.isPressed(key))) {
          pickupInteraction.stop();
        }
        if (!pickupInteraction.active) {
          playerController.update(input, physics.playerBody, physics.fixedTimeStep);
        }
        if (doorInteraction.active && movementKeys.some(key => input.isPressed(key))) doorInteraction.stop();
      }
      doorInteraction.update(physics.fixedTimeStep);
      pickupInteraction.update(physics.fixedTimeStep);
      physics.syncPlayerColliders();
      doorController.update(physics.fixedTimeStep);
      const transfer = room.stepPhysics?.(physics.fixedTimeStep, physics.playerBody.translation());
      if (transfer) {
        const pos = physics.playerBody.translation();
        pos.z += transfer.zOffset;
        physics.playerBody.setTranslation(pos, true);
        previousPhysicsPosition.z += transfer.zOffset;
        currentPhysicsPosition.z += transfer.zOffset;
        player.position.z += transfer.zOffset;
        cameraController.rebaseLift(transfer.zOffset);
      }
      physics.world.step();
      const bodyAngularVelocity = physics.playerBody.angvel();
      const bodyLinearVelocity = physics.playerBody.linvel();
      impactDirection.copy(bodyLinearVelocity).sub(impactPreviousVelocity);
      const linearChange = impactDirection.length();
      impactPreviousVelocity.copy(bodyLinearVelocity);
      impactCooldown = Math.max(0, impactCooldown - physics.fixedTimeStep);
      if (impactCooldown === 0 && linearChange >= BASE_IMPACT_THRESHOLD) {
        const strength = THREE.MathUtils.clamp(linearChange / (BASE_IMPACT_THRESHOLD * 2), 0, 1);
        impactCooldown = IMPACT_COOLDOWN;
        impactBlueFlash = Math.max(impactBlueFlash, Math.max(0.55, strength));
        cameraController.triggerImpact(strength * 0.45);
        const pos = physics.playerBody.translation();
        const dir = impactDirection.clone().setY(0);
        if (dir.lengthSq() > 1e-4) dir.normalize();
        const forwardVec = new THREE.Vector3(0, 0, -1).applyQuaternion(player.quaternion);
        const rightVec = new THREE.Vector3(1, 0, 0).applyQuaternion(player.quaternion);
        const forwardImpact = dir.dot(forwardVec);
        player.userData.triggerBodyImpact(Math.max(0.25, strength * 0.45), forwardImpact >= 0 ? -1 : 1);
        const sparkStrength = Math.max(0.55, strength);
        for (const side of [-1, 1]) {
          impactOrigin.set(
            pos.x + rightVec.x * side * 0.49 - dir.x * 0.18,
            Math.max(0.08, pos.y - 0.34),
            pos.z + rightVec.z * side * 0.49 - dir.z * 0.18,
          );
          const sideDir = rightVec.clone().multiplyScalar(side);
          impactSparks.emit(impactOrigin, sideDir, sparkStrength);
        }
      }
      rawAngularVelocity.set(
        bodyAngularVelocity.x,
        bodyAngularVelocity.y,
        bodyAngularVelocity.z,
      );
      playerController.limitLateralSlip(physics.playerBody, physics.fixedTimeStep);
      playerController.limitSpeed(physics.playerBody);
      playerController.limitTurnSpeed(physics.playerBody);
      player.userData.updateTracks(
        physics.playerBody.linvel(),
        physics.playerBody.angvel(),
        physics.playerBody.rotation(),
        physics.fixedTimeStep,
      );
      const bodyPosition = physics.playerBody.translation();
      const bodyRotation = physics.playerBody.rotation();
      currentPhysicsPosition.set(bodyPosition.x, bodyPosition.y, bodyPosition.z);
      currentPhysicsRotation.set(
        bodyRotation.x,
        bodyRotation.y,
        bodyRotation.z,
        bodyRotation.w,
      );
      const wrappedPlayerHeading = getWrappedPlayerHeading(bodyRotation);
      const headingChange = Math.atan2(
        Math.sin(wrappedPlayerHeading - lastWrappedPlayerHeading),
        Math.cos(wrappedPlayerHeading - lastWrappedPlayerHeading),
      );
      currentPhysicsHeading += headingChange;
      lastWrappedPlayerHeading = wrappedPlayerHeading;
      physicsAccumulator -= physics.fixedTimeStep;
    }

    if (!dead) {
      const lvPower = physics.playerBody.linvel();
      const avPower = physics.playerBody.angvel();
      const shiftHeld = input.isPressed('ShiftLeft') || input.isPressed('ShiftRight');
      const forwardBackHeld = input.isPressed('KeyW') || input.isPressed('KeyS');
      const turnHeld = input.isPressed('KeyA') || input.isPressed('KeyD');
      const manualActive = !pickupInteraction.active && !doorInteraction.active;
      const isBoosting = manualActive && shiftHeld && forwardBackHeld;
      const isMoving = (manualActive && (forwardBackHeld || turnHeld))
        || Math.hypot(lvPower.x, lvPower.z) > 0.08
        || Math.abs(avPower.y) > 0.08;
      const speedNorm = Math.hypot(lvPower.x, lvPower.z) / 4.2 + Math.abs(avPower.y) / 3.0;
      sfxManager.setTrackMotor(
        !wakeUpActive && !cameraController.freeCamActive && !batteryRevealLock && lowPowerStage !== 'pause' && isMoving,
        speedNorm,
      );
      const drainRate = (boostRemaining > 0 || cameraController.freeCamActive || wakeUpActive || batteryRevealLock || lowPowerStage === 'pause' || tutorialModalOpen)
        ? 0
        : (isBoosting
          ? POWER_DRAIN_BOOST
          : (isMoving ? POWER_DRAIN_MOVE : POWER_DRAIN_IDLE));
      if (pickupInteraction.charging) {
        power = pickupInteraction.charge(power, POWER_MAX, deltaTime);
        if (power === POWER_MAX) saveAtDock();
      } else if (powerSurgeRemaining > 0) {
        const gain = Math.min(powerSurgeRemaining, POWER_SURGE_RATE * deltaTime);
        power = Math.min(POWER_MAX, power + gain);
        powerSurgeRemaining -= gain;
      } else {
        power = Math.max(0, power - drainRate * deltaTime);
      }
      if (boostRemaining > 0) {
        boostRemaining = Math.max(0, boostRemaining - deltaTime);
        if (boostRemaining === 0) {
          playerController.setSpeedMultiplier(1);
        }
      }
      if (dischargeFxTimer > 0) {
        dischargeFxTimer = Math.max(0, dischargeFxTimer - deltaTime);
        if (dischargeFxTimer === 0) batteryHud.classList.remove('is-discharging');
      }
      if (overloadWarnTimer > 0) {
        overloadWarnTimer = Math.max(0, overloadWarnTimer - deltaTime);
        if (overloadWarnTimer === 0) {
          batteryHud.classList.remove('is-overload-warn');
          batteryOverloadToast.classList.remove('is-visible');
        }
      }
      powerSurgeFx *= Math.exp(-2.4 * deltaTime);
      if (powerSurgeFx < 0.005) powerSurgeFx = 0;
      powerSurgeOverlay.style.setProperty('--power-surge-opacity', Math.min(1, powerSurgeFx).toFixed(4));
      const boostOpacity = boostRemaining > 0 ? (0.45 + 0.15 * Math.sin(time * 0.01)) : 0;
      speedBoostOverlay.style.setProperty('--speed-boost-opacity', boostOpacity.toFixed(4));
      cameraController.updateBoostFov(boostRemaining > 0, deltaTime);
      updatePowerEffects(time);

      if (power <= 0) {
        previousPhysicsPosition.copy(currentPhysicsPosition);
        previousPhysicsRotation.copy(currentPhysicsRotation);
        previousPhysicsHeading = currentPhysicsHeading;
        physicsAccumulator = 0;
        endGame('power-depleted');
      }
    }

    const interpolation = physicsAccumulator / physics.fixedTimeStep;
    player.position.lerpVectors(
      previousPhysicsPosition,
      currentPhysicsPosition,
      interpolation,
    );
    player.quaternion.slerpQuaternions(
      previousPhysicsRotation,
      currentPhysicsRotation,
      interpolation,
    );
    handRadiusCylinder.position.copy(player.position);
    const displayedPlayerHeading = THREE.MathUtils.lerp(
      previousPhysicsHeading,
      currentPhysicsHeading,
      interpolation,
    );

    room.dock?.update(time / 1000, pickupInteraction.charging, power / POWER_MAX, time < savedUntil);
    player.userData.setBodyLower(pickupInteraction.lowering, deltaTime);
    player.userData.updateMotion(deltaTime);
    impactSparks.update(deltaTime);
    oilTrackSystem.update(deltaTime, player.position, player.quaternion, physics.hasPlayerGroundContact() && player.position.y < 4.0);
    batteryArcFx.update(deltaTime);
    powerArcFx.update(deltaTime);
    physics.syncPlayerColliders();
    doorController.syncVisuals();
    room.update?.(time * 0.001, deltaTime, {
      wakeUpActive,
      wakeProgress: WAKE_UP_DURATION > 0 ? wakeUpElapsed / WAKE_UP_DURATION : 1,
      playerPosition: player.position,
      playerLinvel: physics.playerBody.linvel(),
      playerActive: pickupInteraction.active || doorInteraction.active,
      renderer,
    });
    const framePortalState = room.getPortalState?.();
    sfxManager.setDrawbridgeMoving(!dead && Boolean(framePortalState?.drawbridgeMoving));
    sfxManager.setElevatorMoving(!dead && Boolean(framePortalState?.elevatorMoving));

    if (cameraController.freeCamActive) {
      cameraController.updateFreeCam(input, deltaTime);
      doorPrompt.hidden = true;
      pickupPrompt.hidden = true;
    } else if (keypadOpen || elevatorPanelOpen || tutorialModalOpen) {
      doorPrompt.hidden = true;
      pickupPrompt.hidden = true;
    } else {
      cameraController.updateRotation(input.mouse, displayedPlayerHeading, deltaTime);
      cameraController.updateZoom(input.mouse.wheelDelta);
      cameraController.updateMotion(physics.playerBody.linvel(), physics.playerBody.angvel(), deltaTime);
      cameraController.updatePosition(deltaTime);
    }
    if (mode === 'game' && !dead && !gameEnded && !cameraController.freeCamActive
      && player.position.z <= MACHINERY_NORTH_Z + 2.2 && Math.abs(player.position.x) <= 2.2) {
      triggerGameEnding();
      return;
    }
    if (mode === 'game' && scene.fog) {
      if (!dead && !gameEnded && !wakeUpActive) {
        minimapWrap.hidden = false;
        minimap.update(player.position, displayedPlayerHeading, minimapExpanded);
      } else {
        minimapWrap.hidden = true;
      }
      const f1Factor = f1LightBlend(player.position, framePortalState);
      const machineryFactor = THREE.MathUtils.smoothstep(-player.position.z, 94.0, 97.5) * (1 - f1Factor);
      sfxManager.setMachineryAmbience(!dead && mode === 'game' ? machineryFactor : 0);
      const baseAmbient = THREE.MathUtils.lerp(B1_AMBIENT, MACHINERY_TUNING.hallAmbientIntensity, machineryFactor);
      indoorAmbient.intensity = THREE.MathUtils.lerp(baseAmbient, F1_AMBIENT, f1Factor);
      renderer.domElement.style.filter = '';
      scene.fog.color.lerpColors(b1FogColor, f1FogColor, f1Factor);
      scene.fog.near = THREE.MathUtils.lerp(14, 36, f1Factor);
      scene.fog.far = THREE.MathUtils.lerp(72, 140, f1Factor);
      scene.background.lerpColors(b1FogColor, f1FogColor, f1Factor);
    } else {
      sfxManager.setMachineryAmbience(0);
    }
    impactBlueFlash *= Math.exp(-5.5 * deltaTime);
    if (impactBlueFlash < 0.005) impactBlueFlash = 0;
    impactVignette.style.opacity = impactBlueFlash.toFixed(4);
    camera.updateMatrixWorld(true);
    if (!cameraController.freeCamActive && !wakeUpActive && !batteryRevealLock && lowPowerStage !== 'pause' && !tutorialModalOpen) {
      updateDoorPrompt(time);
    } else {
      doorPrompt.hidden = true;
      pickupPrompt.hidden = true;
    }
    let mouseDeltaSpeed = Math.hypot(input.mouse.deltaX, input.mouse.deltaY) / 28;
    if (pickupInteraction.active) {
      pressingButton = false;
      pressProgress = 0;
      player.userData.updateButtonPress(null, 0, deltaTime,
        physics.limitArmExtension, 'right', null);
      pickupInteraction.finishIfDone();
    } else {
      pressingButton = doorInteraction.pressing;
      pressProgress = pressingButton ? 1 : 0;
      if (pressingButton) doorInteraction.target.getWorldPosition(pressTarget);
      const lookingAtButton = doorInteraction.looking;
      if (lookingAtButton) doorInteraction.target.getWorldPosition(lookTarget);
      player.userData.updateButtonPress(pressingButton ? pressTarget : null, pressProgress, deltaTime,
        physics.limitArmExtension, doorInteraction.hand, lookingAtButton ? lookTarget : null);
      doorInteraction.finishIfReached();
    }
    input.resetMouseMovement();

    const pointerText = input.pointerLockError || (
      input.pointerLocked ? '鼠标已锁定，按 Esc 释放' : '点击画面开始控制视角'
    );
    if (pointerStatus.textContent !== pointerText) {
      pointerStatus.textContent = pointerText;
    }

    const pressedKeys = movementKeys.filter((code) => input.isPressed(code));
    const label = pressedKeys.map((code) => code.slice(3)).join(' + ') || '无';
    const text = `当前按键：${label}`;
    if (keyboardStatus.textContent !== text) {
      keyboardStatus.textContent = text;
    }

    if (!hud.hidden) {
      const cameraOffset = cameraController.yaw - displayedPlayerHeading;
      angleStatus.textContent = `视角：水平 ${formatDegrees(cameraController.yaw)} · 俯仰 ${formatDegrees(cameraController.pitch)}　车头：${formatDegrees(displayedPlayerHeading)} · 相机相对车头：${formatDegrees(cameraOffset)}`;
      velocityStatus.textContent = `线速度：${formatVector(physics.playerBody.linvel())} m/s`;
      rawAngularVelocityStatus.textContent = `物理步后角速度：${formatVector(rawAngularVelocity)} rad/s`;
      angularVelocityStatus.textContent = `角速度：${formatVector(physics.playerBody.angvel())} rad/s`;
    }
    colliderDebug.update();
    const lv = physics.playerBody.linvel();
    const av = physics.playerBody.angvel();
    const motionSpeed = Math.max(
      Math.hypot(lv.x, lv.y, lv.z) / 3.5,
      Math.hypot(av.x, av.y, av.z) / 2.5,
      mouseDeltaSpeed,
    );
    hybridShadows?.update(camera);
    motionBlur.render(scene, camera, cameraController.freeCamActive ? 0 : motionSpeed, deltaTime);
    // 用渲染循环的真实时间间隔统计，每半秒更新一次。
    fpsSampleStart ??= time;
    const fpsSampleDuration = time - fpsSampleStart;
    if (fpsSampleDuration >= 500) {
      fpsStatus.textContent = `当前帧率：${(fpsFrameCount * 1000 / fpsSampleDuration).toFixed(1)} FPS`;
      fpsSampleStart = time;
      fpsFrameCount = 0;
    }
    fpsFrameCount += 1;
    if (dead) {
      renderer.setAnimationLoop(null);
    }
  }

  // 预热所有纹理与着色器（含初始镜头视野之外的物体），消除初次转视角卡顿
  setLoadingStageRange(86, 98, 'WARMING GPU SHADERS', '', 4.5);
  await yieldFrame();
  if (session !== gameSession) {
    stopLoadingBar();
    input.dispose();
    physics.dispose();
    disposeScene(scene);
    return;
  }
  {
    const texKeys = [
      'map',
      'normalMap',
      'roughnessMap',
      'metalnessMap',
      'aoMap',
      'emissiveMap',
      'alphaMap',
      'bumpMap',
    ];
    const uniqueTextures = new Set();
    const savedCullStates = [];
    scene.updateMatrixWorld(true);
    scene.traverse((obj) => {
      if (!obj.isMesh) return;
      savedCullStates.push([obj, obj.frustumCulled]);
      obj.frustumCulled = false;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (!mat) continue;
        for (const key of texKeys) {
          const tex = mat[key];
          if (tex && tex.isTexture) {
            uniqueTextures.add(tex);
          }
        }
      }
    });
    const texList = Array.from(uniqueTextures);
    for (let i = 0; i < texList.length; i += 4) {
      const end = Math.min(texList.length, i + 4);
      for (let j = i; j < end; j += 1) {
        renderer.initTexture(texList[j]);
      }
      const subMin = 86 + (end / Math.max(1, texList.length)) * 10;
      setLoadingStageRange(subMin, Math.min(98, subMin + 4), 'WARMING GPU SHADERS', `(${end}/${texList.length})`, 2.2);
      await new Promise((r) => requestAnimationFrame(r));
      if (session !== gameSession) {
        stopLoadingBar();
        input.dispose();
        physics.dispose();
        disposeScene(scene);
        return;
      }
    }
    if (hybridShadows) {
      setLoadingStageRange(90, 95, 'LOADING / BAKING LIGHTMAPS', '', 3.5);
      await hybridShadows.bakeStaticAtlasAsync(
        () => new Promise((r) => requestAnimationFrame(r)),
        (done, total) => {
          const sub = 90 + (done / Math.max(1, total)) * 5;
          setLoadingStageRange(sub, Math.min(95, sub + 2), 'BAKING LIGHTMAPS', `(${done}/${total})`, 2.0);
        },
      );
      lightmapStatus.textContent = hybridShadows.getStatus?.() ?? '完成';
      if (session !== gameSession) {
        stopLoadingBar();
        input.dispose();
        physics.dispose();
        hybridShadows.dispose();
        disposeScene(scene);
        return;
      }
      hybridShadows.update(camera);
    }
    await yieldFrame();
    if (session !== gameSession) {
      stopLoadingBar();
      input.dispose();
      physics.dispose();
      hybridShadows?.dispose();
      disposeScene(scene);
      return;
    }
    {
      // 按真实 WebGLProgram 变体特征去重后，分批并发 compileAsync 预热全场景着色器。
      const { targets } = collectShaderVariantTargets(scene, {
        shadowMapEnabled: renderer.shadowMap.enabled,
      });
      const result = await compileShaderTargetsInBatches({
        renderer,
        scene,
        camera,
        targets,
        batchSize: 8,
        onProgress: (done, total) => {
          const sub = 95 + (done / Math.max(1, total)) * 4;
          setLoadingStageRange(sub, Math.min(99, sub + 2), 'COMPILING SHADERS', `(${done}/${total})`, 2.0);
        },
        isCancelled: () => session !== gameSession,
        yieldFrame: () => new Promise((resolve) => requestAnimationFrame(resolve)),
      });
      if (result.cancelled || session !== gameSession) {
        stopLoadingBar();
        input.dispose();
        physics.dispose();
        hybridShadows?.dispose();
        disposeScene(scene);
        return;
      }
    }
    await yieldFrame();
    if (session !== gameSession) {
      stopLoadingBar();
      input.dispose();
      physics.dispose();
      hybridShadows?.dispose();
      disposeScene(scene);
      return;
    }
    room.warmupGpu?.(renderer);
    renderer.render(scene, camera);
    for (const [obj, prevCull] of savedCullStates) {
      obj.frustumCulled = prevCull;
    }
  }
  await finishLoadingBar();
  if (session !== gameSession) {
    input.dispose();
    physics.dispose();
    disposeScene(scene);
    return;
  }
  loadingBox.hidden = true;

  renderer.setAnimationLoop(frame);
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      if (session === gameSession) {
        cameraController.startIntro();
        sceneFade.classList.add('is-faded');
      }
    });
  });

  // 重试、返回菜单和热更新共用同一套资源清理。
  disposeGame = () => {
    disposeGame = undefined;
    gameSession += 1;
    sfxManager.stopAll();
    sfxManager.setPaused(false);
    renderer.setAnimationLoop(null);
    input.dispose();
    physics.dispose();
    jointSliders.removeEventListener('input', onJointInput);
    motionBlurEnabledInput.removeEventListener('change', updateMotionBlurSettings);
    motionBlurIntensityInput.removeEventListener('input', updateMotionBlurSettings);
    motionBlurSpeedInput.removeEventListener('input', updateMotionBlurSettings);
    powerSlider.removeEventListener('input', onPowerSliderInput);
    powerMinus1.removeEventListener('click', onPowerMinus1);
    powerPlus1.removeEventListener('click', onPowerPlus1);
    showColliders.removeEventListener('change', updateColliderVisibility);
    shadowsEnabled.removeEventListener('change', updateShadowEnabled);
    rebakeLightmapsBtn.removeEventListener('click', onRebakeLightmapsClick);
    playerGlowEnabledInput.removeEventListener('change', updatePlayerGlow);
    playerGlowIntensityInput.removeEventListener('input', updatePlayerGlow);
    keypadModal.removeEventListener('click', onKeypadClick);
    keypadCloseBtn.removeEventListener('click', onKeypadCloseClick);
    window.removeEventListener('keydown', onKeypadKeyDown, true);
    window.removeEventListener('keydown', onTutorialKeyDown, true);
    window.removeEventListener('keydown', onMinimapKeyDown, true);
    minimapBackdrop.removeEventListener('click', closeExpandedMinimap);
    window.removeEventListener('keydown', onPendingPointerLockGesture);
    window.removeEventListener('pointerdown', onPendingPointerLockGesture);
    window.removeEventListener('keydown', onPauseKeyDown);
    if (pauseFadeTimer) clearTimeout(pauseFadeTimer);
    if (confirmFadeTimer) clearTimeout(confirmFadeTimer);
    if (endingFadeTimer) clearTimeout(endingFadeTimer);
    pauseResumeBtn.removeEventListener('click', onPauseResumeClick);
    pauseLoadBtn.removeEventListener('click', onPauseLoadClick);
    pauseSettingsBtn.removeEventListener('click', onPauseSettingsClick);
    pauseSettingsBackBtn.removeEventListener('click', showPauseMainView);
    pauseBgmSlider.removeEventListener('input', onPauseBgmInput);
    pauseBgmMute.removeEventListener('click', onPauseBgmMuteClick);
    pauseSfxSlider.removeEventListener('input', onPauseSfxInput);
    pauseSfxMute.removeEventListener('click', onPauseSfxMuteClick);
    pauseHelpBtn.removeEventListener('click', onPauseHelpClick);
    pauseHelpBackBtn.removeEventListener('click', showPauseMainView);
    pauseMenuBtn.removeEventListener('click', onPauseMenuClick);
    pauseQuitBtn.removeEventListener('click', onPauseQuitClick);
    pauseConfirmOkBtn.removeEventListener('click', onPauseConfirmOkClick);
    pauseConfirmCancelBtn.removeEventListener('click', closePauseConfirm);
    endingMenuBtn.removeEventListener('click', showMainMenu);
    endingRestartBtn.removeEventListener('click', onEndingRestartClick);
    if (elevatorCloseTimer) clearTimeout(elevatorCloseTimer);
    elevatorModal.removeEventListener('click', onElevatorClick);
    elevatorCloseBtn.removeEventListener('click', onElevatorCloseClick);
    window.removeEventListener('keydown', onElevatorKeyDown, true);
    window.removeEventListener('keydown', onTeleportKeyDown);
    stopLoadingBar();
    window.removeEventListener('keydown', onDebugKeyDown);
    window.removeEventListener('keydown', onDoorPromptKeyDown);
    window.removeEventListener('keydown', onFreeCamKeyDown);
    window.removeEventListener('keyup', onFreeCamKeyUp);
    document.removeEventListener('pointerlockchange', onFreeCamPointerLockChange);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
    renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
    window.removeEventListener('resize', resize);
    returnMenuButton.removeEventListener('click', showMainMenu);
    retryButton.removeEventListener('click', retryGame);
    motionBlur.dispose();
    impactSparks.dispose();
    oilTrackSystem.dispose();
    hybridShadows?.dispose();
    disposeScene(scene);
    renderer.dispose();
  };
}

if (TRACK_DEBUG) {
  disposeGame = startTrackDebug(app, disposeScene);
} else {
  preloadRobotTextures();
  showMainMenu();
}

// 禁用浏览器 Ctrl/Cmd + 滚轮缩放，防止缩放游戏 UI
window.addEventListener('wheel', (event) => {
  if (event.ctrlKey || event.metaKey) {
    event.preventDefault();
  }
}, { passive: false });

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    gameSession += 1;
    disposeGame?.();
  });
}

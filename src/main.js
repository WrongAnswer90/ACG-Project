import './style.css';
import * as THREE from 'three';
import { createInput } from './input.js';
import { createPlayer } from './models/createPlayer.js';
import { createScene } from './scene/createScene.js';
import { createThirdPersonCamera } from './camera/thirdPersonCamera.js';
import { createPlayerController } from './player/playerController.js';
import { createDoorInteraction } from './systems/createDoorInteraction.js';
import { createRoom } from './scene/createRoom.js';
import { createGameRoom } from './scene/createGameRoom.js';
import { createPhysicsWorld } from './systems/createPhysicsWorld.js';
import { createDeathDetector } from './systems/createDeathDetector.js';
import { startTrackDebug } from './debug/startTrackDebug.js';
import { createColliderDebug } from './debug/createColliderDebug.js';
import { createDoorController } from './systems/createDoorController.js';
import { createMotionBlur } from './systems/createMotionBlur.js';

// 全局画面动态模糊参数（与履带专属动态模糊独立）
const globalMotionBlurSettings = {
  enabled: false,
  intensity: 0.62,  // 基础模糊拖尾强度 [0, 0.92]
  speedScale: 1.0,  // 速度响应系数 [0, 2]
};

// 临时履带调试入口，改为 false 即可恢复原游戏和开始菜单。
const TRACK_DEBUG = false;

const app = document.querySelector('#app');
let disposeGame;
let gameSession = 0;

function showMainMenu() {
  disposeGame?.();
  app.classList.remove('is-dead');
  app.innerHTML = `
    <main class="start-menu">
      <div class="menu-actions">
        <button id="test-game" type="button">测试模式</button>
        <button id="start-game" type="button">开始游戏</button>
      </div>
    </main>
  `;
  document.querySelector('#test-game').addEventListener('click', () => startGame('test'), { once: true });
  document.querySelector('#start-game').addEventListener('click', () => startGame('game'), { once: true });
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

async function startGame(mode = 'game') {
  disposeGame?.();
  const session = ++gameSession;
  app.classList.remove('is-dead');
  app.innerHTML = `
    <canvas id="game" aria-label="方块主角的三维场景"></canvas>
    <div class="impact-vignette" aria-hidden="true"></div>
    <div id="door-prompt" class="door-prompt" hidden aria-label="按住 E 开关门">
      <svg class="door-prompt__frame" viewBox="0 0 52 52" aria-hidden="true">
        <rect class="door-prompt__track" x="3" y="3" width="46" height="46" rx="10" pathLength="100" />
        <rect class="door-prompt__progress" x="3" y="3" width="46" height="46" rx="10" pathLength="100" />
      </svg>
      <span class="door-prompt__key">E</span>
    </div>
    <div class="hud" hidden>
      <h1>主角原型</h1>
      <p id="fps-status">当前帧率：采样中…</p>
      <p>W 前进 · S 后退 · A/D 转向 · Shift 加速 · 按住 E 开关门 · 点击锁定鼠标 · 鼠标环绕观察 · 滚轮调整远近 · Esc 释放</p>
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
      <details class="joint-controls" open>
        <summary>关节控制（Esc 释放鼠标后拖动滑块）</summary>
        <div id="joint-sliders"></div>
      </details>
    </div>
    <section class="death-screen" role="dialog" aria-modal="true" aria-labelledby="failure-title" hidden>
      <div class="death-content">
        <h1 id="failure-title">失败</h1>
        <div class="death-actions">
          <button id="return-menu" type="button">返回主菜单</button>
          <button id="retry-game" type="button">重试</button>
        </div>
      </div>
    </section>
  `;

  // 初始化场景和主角。
  const scene = createScene({ outdoorLighting: mode === 'test' });
  const room = mode === 'test' ? createRoom() : createGameRoom();
  scene.add(room.group);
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
  const handRadiusCylinder = new THREE.Mesh(
    new THREE.CylinderGeometry(1, 1, 1, 64, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x55ddff, transparent: true, opacity: 0.16,
      side: THREE.DoubleSide, depthWrite: false, forceSinglePass: true }),
  );
  handRadiusCylinder.name = 'hand-radius-cylinder';
  handRadiusCylinder.visible = false;
  scene.add(handRadiusCylinder);
  const physics = await createPhysicsWorld(room, player);
  if (session !== gameSession) {
    physics.dispose();
    disposeScene(scene);
    return;
  }
  const deathDetector = createDeathDetector(physics);
  const doorController = createDoorController(room, physics);
  const colliderDebug = createColliderDebug(physics);
  scene.add(colliderDebug.group);
  let dead = false;

  const cameraController = createThirdPersonCamera(player, room, doorController);
  const camera = cameraController.camera;
  const playerController = createPlayerController(physics);
  const doorInteraction = createDoorInteraction(player, physics, doorController);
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
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;

  const input = createInput(renderer.domElement);
  const doorPrompt = document.querySelector('#door-prompt');
  const promptPosition = new THREE.Vector3();
  const pressTarget = new THREE.Vector3();
  const lookTarget = new THREE.Vector3();
  let pressingButton = false;
  let pressProgress = 0;
  let heldDoor = null;
  let holdStartedAt = 0;
  let holdTriggered = false;
  const DOOR_HOLD_DURATION = 700;
  const DOOR_BUTTON_DISTANCE = 2;
  // 人物中心到门所在墙面小于此距离时，E 显示为灰色。
  const MIN_WALL_DISTANCE = 0.92;
  const DOOR_WALL_HALF_THICKNESS = 0.175;
  const promptForward = new THREE.Vector3();
  function updateDoorPrompt(time = performance.now()) {
    pressingButton = false;
    const holding = input.isPressed('KeyE') && !dead
      && !(document.activeElement instanceof HTMLInputElement);
    if (!holding) {
      holdStartedAt = time;
      holdTriggered = false;
    }
    const door = dead ? null : doorController.getNearbyDoor();
    doorPrompt.hidden = true;
    if (doorInteraction.active) return;
    if (!door) {
      heldDoor = null;
      return;
    }
    const playerPosition = physics.playerBody.translation();
    const buttonFace = playerPosition.x >= door.pivot.position.x ? 1 : -1;
    const button = door.buttons.find(({ face }) => face === buttonFace);
    button.object.getWorldPosition(promptPosition);
    const distance = Math.hypot(
      promptPosition.x - playerPosition.x,
      promptPosition.z - playerPosition.z,
    );
    pressTarget.copy(promptPosition);
    const inReach = distance <= DOOR_BUTTON_DISTANCE;
    promptForward.set(0, 0, -1).applyQuaternion(physics.playerBody.rotation());
    const inFront = promptForward.x * (promptPosition.x - playerPosition.x)
      + promptForward.z * (promptPosition.z - playerPosition.z) >= 0;
    const wallDistance = Math.abs(playerPosition.x - door.pivot.position.x) - DOOR_WALL_HALF_THICKNESS;
    const canCharge = inReach && inFront && wallDistance >= MIN_WALL_DISTANCE;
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
    if (canCharge && holding && !holdTriggered && time - holdStartedAt >= DOOR_HOLD_DURATION) {
      doorInteraction.start(door, button, buttonFace);
      holdTriggered = true;
      return;
    }
    const progress = canCharge && holding && !holdTriggered
      ? THREE.MathUtils.clamp((time - holdStartedAt) / DOOR_HOLD_DURATION, 0, 1)
      : 0;
    doorPrompt.hidden = false;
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
  function onDoorPromptKeyDown(event) {
    if (event.code !== 'KeyE' || event.repeat || dead || doorPrompt.hidden ||
        !doorPrompt.classList.contains('door-prompt--out-of-reach') ||
        document.activeElement instanceof HTMLInputElement) return;
    for (const element of doorPrompt.children) {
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
  const deathScreen = document.querySelector('.death-screen');
  const returnMenuButton = document.querySelector('#return-menu');
  const retryButton = document.querySelector('#retry-game');
  returnMenuButton.addEventListener('click', showMainMenu);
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
  // 单个物理步的线速度突变阈值，以及事件最短间隔。
  const IMPACT_LINEAR_THRESHOLD = 8;
  const IMPACT_COOLDOWN = 0.3;
  const impactPreviousVelocity = new THREE.Vector3().copy(physics.playerBody.linvel());
  let impactCooldown = 0;
  let impactGrayscale = 0;

  // 所有死亡条件统一进入这里，后续机关或危险区域也可调用。
  function endGame(reason) {
    if (dead) {
      return;
    }
    dead = true;
    doorInteraction.stop();
    doorPrompt.hidden = true;
    deathScreen.dataset.reason = reason;
    input.dispose();
    hud.hidden = true;
    handRadiusCylinder.visible = false;
    colliderDebug.group.visible = false;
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
    const pixelRatio = Math.min(window.devicePixelRatio, 2);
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

  window.addEventListener('keydown', onDebugKeyDown);
  window.addEventListener('resize', resize);
  resize();

  let previousTime;
  let physicsAccumulator = 0;
  let fpsSampleStart;
  let fpsFrameCount = 0;

  // 固定步长更新物理，再同步机器人模型和相机，最后绘制。
  function frame(time) {
    previousTime ??= time;
    const deltaTime = Math.min((time - previousTime) / 1000, 0.05);
    previousTime = time;

    physicsAccumulator += deltaTime;
    while (!dead && physicsAccumulator >= physics.fixedTimeStep) {
      previousPhysicsPosition.copy(currentPhysicsPosition);
      previousPhysicsRotation.copy(currentPhysicsRotation);
      previousPhysicsHeading = currentPhysicsHeading;
      playerController.update(input, physics.playerBody, physics.fixedTimeStep);
      if (doorInteraction.active && movementKeys.some(key => input.isPressed(key))) doorInteraction.stop();
      doorInteraction.update(physics.fixedTimeStep);
      physics.syncPlayerColliders();
      doorController.update(physics.fixedTimeStep);
      physics.world.step();
      const bodyAngularVelocity = physics.playerBody.angvel();
      const bodyLinearVelocity = physics.playerBody.linvel();
      const linearChange = impactPreviousVelocity.distanceTo(bodyLinearVelocity);
      impactPreviousVelocity.copy(bodyLinearVelocity);
      impactCooldown = Math.max(0, impactCooldown - physics.fixedTimeStep);
      if (impactCooldown === 0 && linearChange >= IMPACT_LINEAR_THRESHOLD) {
        const strength = THREE.MathUtils.clamp(linearChange / (IMPACT_LINEAR_THRESHOLD * 2), 0, 1);
        impactCooldown = IMPACT_COOLDOWN;
        impactGrayscale = Math.max(impactGrayscale, strength * 0.3);
        cameraController.triggerImpact(strength);
        window.dispatchEvent(new CustomEvent('robot-velocity-impact', {
          detail: { linearChange, strength },
        }));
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

      const deathReason = deathDetector.update(physics.fixedTimeStep);
      if (deathReason) {
        previousPhysicsPosition.copy(currentPhysicsPosition);
        previousPhysicsRotation.copy(currentPhysicsRotation);
        previousPhysicsHeading = currentPhysicsHeading;
        physicsAccumulator = 0;
        endGame(deathReason);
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

    player.userData.updateMotion(deltaTime);
    physics.syncPlayerColliders();
    doorController.syncVisuals();

    cameraController.updateRotation(input.mouse, displayedPlayerHeading, deltaTime);
    cameraController.updateZoom(input.mouse.wheelDelta);
    cameraController.updateMotion(physics.playerBody.linvel(), physics.playerBody.angvel(), deltaTime);
    cameraController.updatePosition(deltaTime);
    impactGrayscale *= Math.exp(-4 * deltaTime);
    renderer.domElement.style.setProperty('--impact-grayscale', impactGrayscale.toFixed(4));
    impactVignette.style.opacity = (impactGrayscale / 0.3 * 0.55).toFixed(4);
    camera.updateMatrixWorld(true);
    updateDoorPrompt(time);
    pressingButton = doorInteraction.pressing;
    pressProgress = pressingButton ? 1 : 0;
    if (pressingButton) doorInteraction.target.getWorldPosition(pressTarget);
    const lookingAtButton = doorInteraction.looking;
    if (lookingAtButton) doorInteraction.target.getWorldPosition(lookTarget);
    player.userData.updateButtonPress(pressingButton ? pressTarget : null, pressProgress, deltaTime,
      physics.limitArmExtension, doorInteraction.hand, lookingAtButton ? lookTarget : null);
    const mouseDeltaSpeed = Math.hypot(input.mouse.deltaX, input.mouse.deltaY) / 28;
    doorInteraction.finishIfReached();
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

    const cameraOffset = cameraController.yaw - displayedPlayerHeading;
    angleStatus.textContent = `视角：水平 ${formatDegrees(cameraController.yaw)} · 俯仰 ${formatDegrees(cameraController.pitch)}　车头：${formatDegrees(displayedPlayerHeading)} · 相机相对车头：${formatDegrees(cameraOffset)}`;
    velocityStatus.textContent = `线速度：${formatVector(physics.playerBody.linvel())} m/s`;
    rawAngularVelocityStatus.textContent = `物理步后角速度：${formatVector(rawAngularVelocity)} rad/s`;
    angularVelocityStatus.textContent = `角速度：${formatVector(physics.playerBody.angvel())} rad/s`;
    colliderDebug.update();
    const lv = physics.playerBody.linvel();
    const av = physics.playerBody.angvel();
    const motionSpeed = Math.max(
      Math.hypot(lv.x, lv.y, lv.z) / 3.5,
      Math.hypot(av.x, av.y, av.z) / 2.5,
      mouseDeltaSpeed,
    );
    motionBlur.render(scene, camera, motionSpeed, deltaTime);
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

  renderer.setAnimationLoop(frame);

  // 重试、返回菜单和热更新共用同一套资源清理。
  disposeGame = () => {
    disposeGame = undefined;
    gameSession += 1;
    renderer.setAnimationLoop(null);
    input.dispose();
    physics.dispose();
    jointSliders.removeEventListener('input', onJointInput);
    motionBlurEnabledInput.removeEventListener('change', updateMotionBlurSettings);
    motionBlurIntensityInput.removeEventListener('input', updateMotionBlurSettings);
    motionBlurSpeedInput.removeEventListener('input', updateMotionBlurSettings);
    showColliders.removeEventListener('change', updateColliderVisibility);
    window.removeEventListener('keydown', onDebugKeyDown);
    window.removeEventListener('keydown', onDoorPromptKeyDown);
    window.removeEventListener('resize', resize);
    returnMenuButton.removeEventListener('click', showMainMenu);
    retryButton.removeEventListener('click', retryGame);
    motionBlur.dispose();
    disposeScene(scene);
    renderer.dispose();
  };
}

if (TRACK_DEBUG) {
  disposeGame = startTrackDebug(app, disposeScene);
} else {
  showMainMenu();
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    gameSession += 1;
    disposeGame?.();
  });
}

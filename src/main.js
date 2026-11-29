import './style.css';
import * as THREE from 'three';
import { createInput } from './input.js';
import { createPlayer } from './models/createPlayer.js';
import { createScene } from './scene/createScene.js';
import { createThirdPersonCamera } from './camera/thirdPersonCamera.js';
import { createPlayerController } from './player/playerController.js';
import { createRoom } from './scene/createRoom.js';
import { createGameRoom } from './scene/createGameRoom.js';
import { createPhysicsWorld } from './systems/createPhysicsWorld.js';
import { createDeathDetector } from './systems/createDeathDetector.js';
import { startTrackDebug } from './debug/startTrackDebug.js';
import { createColliderDebug } from './debug/createColliderDebug.js';
import { createDoorController } from './systems/createDoorController.js';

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
    <div id="door-prompt" class="door-prompt" hidden aria-label="按住 E 开关门">
      <svg class="door-prompt__frame" viewBox="0 0 52 52" aria-hidden="true">
        <rect class="door-prompt__track" x="3" y="3" width="46" height="46" rx="10" pathLength="100" />
        <rect class="door-prompt__progress" x="3" y="3" width="46" height="46" rx="10" pathLength="100" />
      </svg>
      <span class="door-prompt__key">E</span>
    </div>
    <div class="hud" hidden>
      <h1>主角原型</h1>
      <p>W 前进 · S 后退 · A/D 转向 · Shift 加速 · 按住 E 开关门 · 点击锁定鼠标 · 鼠标环绕观察 · 滚轮调整远近 · Esc 释放</p>
      <p id="pointer-status" role="status">点击画面开始控制视角</p>
      <p id="keyboard-status" role="status">当前按键：无</p>
      <p id="angle-status" role="status">视角：水平 0.0° · 俯仰 25.0°　车头：0.0°</p>
      <p id="velocity-status" role="status">线速度：X 0.00 · Y 0.00 · Z 0.00 m/s</p>
      <p id="raw-angular-velocity-status" role="status">物理步后角速度：X 0.00 · Y 0.00 · Z 0.00 rad/s</p>
      <p id="angular-velocity-status" role="status">当前角速度：X 0.00 · Y 0.00 · Z 0.00 rad/s</p>
      <label class="collision-control">
        <input id="show-colliders" type="checkbox">
        显示碰撞箱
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
  const scene = createScene();
  const room = mode === 'test' ? createRoom() : createGameRoom();
  scene.add(room.group);
  const player = createPlayer();
  if (room.spawn) {
    player.position.copy(room.spawn);
  }
  scene.add(player);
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
    stencil: true,
  });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;

  const input = createInput(renderer.domElement);
  const doorPrompt = document.querySelector('#door-prompt');
  const promptPosition = new THREE.Vector3();
  let heldDoor = null;
  let holdStartedAt = 0;
  let holdTriggered = false;
  const DOOR_HOLD_DURATION = 700;
  function updateDoorPrompt(time = performance.now()) {
    const holding = input.isPressed('KeyE') && !dead
      && !(document.activeElement instanceof HTMLInputElement);
    if (!holding) {
      holdStartedAt = time;
      holdTriggered = false;
    }
    const door = dead ? null : doorController.getAvailableDoor();
    doorPrompt.hidden = true;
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
    promptPosition.project(camera);
    if (promptPosition.z < -1 || promptPosition.z > 1) {
      heldDoor = null;
      return;
    }
    if (heldDoor !== door) {
      heldDoor = door;
      holdStartedAt = time;
    }
    if (holding && !holdTriggered && time - holdStartedAt >= DOOR_HOLD_DURATION) {
      holdTriggered = doorController.interact(door);
      if (holdTriggered) {
        return;
      }
    }
    const progress = holding && !holdTriggered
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
  }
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
  const showColliders = document.querySelector('#show-colliders');
  function updateColliderVisibility() {
    colliderDebug.group.visible = showColliders.checked && !hud.hidden;
    colliderDebug.update();
    renderer.render(scene, camera);
  }
  showColliders.addEventListener('change', updateColliderVisibility);
  const deathScreen = document.querySelector('.death-screen');
  const returnMenuButton = document.querySelector('#return-menu');
  const retryButton = document.querySelector('#retry-game');
  returnMenuButton.addEventListener('click', showMainMenu);
  const retryGame = () => startGame(mode);
  retryButton.addEventListener('click', retryGame);
  const keyboardStatus = document.querySelector('#keyboard-status');
  const pointerStatus = document.querySelector('#pointer-status');
  const angleStatus = document.querySelector('#angle-status');
  const velocityStatus = document.querySelector('#velocity-status');
  const rawAngularVelocityStatus = document.querySelector('#raw-angular-velocity-status');
  const angularVelocityStatus = document.querySelector('#angular-velocity-status');
  const movementKeys = ['KeyW', 'KeyA', 'KeyS', 'KeyD'];
  const rawAngularVelocity = new THREE.Vector3();

  // 所有死亡条件统一进入这里，后续机关或危险区域也可调用。
  function endGame(reason) {
    if (dead) {
      return;
    }
    dead = true;
    doorPrompt.hidden = true;
    deathScreen.dataset.reason = reason;
    input.dispose();
    hud.hidden = true;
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
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.render(scene, camera);
  }

  function onDebugKeyDown(event) {
    if (event.code !== 'F1') {
      return;
    }

    event.preventDefault();
    if (!event.repeat) {
      hud.hidden = !hud.hidden;
      updateColliderVisibility();
    }
  }

  window.addEventListener('keydown', onDebugKeyDown);
  window.addEventListener('resize', resize);
  resize();

  let previousTime;
  let physicsAccumulator = 0;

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
      physics.syncPlayerColliders();
      doorController.update(physics.fixedTimeStep);
      physics.world.step();
      const bodyAngularVelocity = physics.playerBody.angvel();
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
    camera.updateMatrixWorld(true);
    updateDoorPrompt(time);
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
    renderer.render(scene, camera);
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
    cameraController.dispose();
    jointSliders.removeEventListener('input', onJointInput);
    showColliders.removeEventListener('change', updateColliderVisibility);
    window.removeEventListener('keydown', onDebugKeyDown);
    window.removeEventListener('resize', resize);
    returnMenuButton.removeEventListener('click', showMainMenu);
    retryButton.removeEventListener('click', retryGame);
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

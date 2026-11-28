import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createScene } from '../scene/createScene.js';
import { createRoom } from '../scene/createRoom.js';
import { createTrack } from '../models/createTrack.js';

export function startTrackDebug(app, disposeScene) {
  app.classList.remove('is-dead');
  app.innerHTML = '<canvas id="game" aria-label="三角履带模型调试，鼠标拖动观察，滚轮缩放，W 前滚，S 后滚"></canvas>';

  const scene = createScene();
  const room = createRoom();
  scene.add(room.group);
  const track = createTrack();
  // 放在房间中央偏左的位置，便于围绕模型观察。
  track.group.position.x = -1;
  scene.add(track.group);

  const renderer = new THREE.WebGLRenderer({ canvas: app.querySelector('#game'), antialias: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.domElement.style.touchAction = 'none';

  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
  camera.position.set(3.2, 2.7, 4.2);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(-1, 0.95, 0);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.minDistance = 1.8;
  controls.maxDistance = 9;
  controls.maxPolarAngle = Math.PI / 2 - 0.03;
  controls.update();

  const pressedKeys = new Set();
  function onKeyDown(event) {
    if (event.code === 'KeyW' || event.code === 'KeyS') {
      event.preventDefault();
      pressedKeys.add(event.code);
    }
  }
  function onKeyUp(event) {
    pressedKeys.delete(event.code);
  }
  function clearKeys() {
    pressedKeys.clear();
  }
  function onVisibilityChange() {
    if (document.hidden) {
      clearKeys();
    }
    previousTime = undefined;
  }
  function resize() {
    const width = app.clientWidth;
    const height = app.clientHeight;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
  }
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', clearKeys);
  window.addEventListener('resize', resize);
  document.addEventListener('visibilitychange', onVisibilityChange);
  resize();

  let previousTime;
  renderer.setAnimationLoop((time) => {
    previousTime ??= time;
    const deltaTime = Math.min((time - previousTime) / 1000, 0.05);
    previousTime = time;
    const direction = Number(pressedKeys.has('KeyW')) - Number(pressedKeys.has('KeyS'));
    if (direction !== 0) {
      track.update(direction * 1.4 * deltaTime);
    }
    controls.update();
    renderer.render(scene, camera);
  });

  return () => {
    renderer.setAnimationLoop(null);
    controls.dispose();
    clearKeys();
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', clearKeys);
    window.removeEventListener('resize', resize);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    disposeScene(scene);
    renderer.dispose();
  };
}

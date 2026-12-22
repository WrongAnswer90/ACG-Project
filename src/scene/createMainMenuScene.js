import * as THREE from 'three';
import { createPlayer } from '../models/createPlayer.js';
import {
  createRobotPbrMaterial,
  createBoxGeometryWithWorldUV,
  applyTriplanarUV,
  applyWorldSpaceRust,
} from '../models/createPbrMaterial.js';

/**
 * 构建主菜单破损充电桩的碎裂低电量屏幕贴图（仅剩最后一格暗红电条）
 */
function createDamagedBatteryScreenTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // 脏污深黑玻璃底
  const bg = ctx.createRadialGradient(size * 0.5, size * 0.55, 24, size * 0.5, size * 0.5, size * 0.72);
  bg.addColorStop(0, '#1e0807');
  bg.addColorStop(0.55, '#0b0909');
  bg.addColorStop(1, '#050607');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // 扫描线
  ctx.fillStyle = 'rgba(255, 90, 50, 0.05)';
  for (let y = 0; y < size; y += 6) {
    ctx.fillRect(0, y, size, 2);
  }

  // 发光低电量电池轮廓
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 58, 32, 0.92)';
  ctx.shadowColor = '#ff2e14';
  ctx.shadowBlur = 24;
  ctx.lineWidth = 14;
  ctx.strokeRect(168, 118, 176, 286);
  // 顶部正极帽
  ctx.fillStyle = 'rgba(255, 58, 32, 0.88)';
  ctx.fillRect(216, 86, 80, 26);

  // 极低电量：仅剩底部最后一格赤红电条
  ctx.shadowBlur = 32;
  ctx.fillStyle = '#ff3618';
  ctx.fillRect(190, 336, 132, 48);

  // 内部暗红残影格线
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(160, 28, 16, 0.28)';
  ctx.lineWidth = 4;
  for (const gy of [276, 216, 156]) {
    ctx.strokeRect(190, gy, 132, 44);
  }
  ctx.restore();

  // 极简低电警示字样
  ctx.fillStyle = 'rgba(255, 86, 52, 0.78)';
  ctx.font = 'bold 28px ui-monospace, Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.fillText('LOW BAT  04%', size * 0.5, 462);

  // 蛛网裂纹（玻璃碎裂痕迹）
  ctx.save();
  ctx.strokeStyle = 'rgba(215, 226, 232, 0.42)';
  ctx.lineWidth = 2.2;
  const cx = 316;
  const cy = 224;
  const rays = [
    [-190, -130], [-250, -30], [-210, 95], [-115, 195], [-25, 225],
    [85, 175], [160, 60], [165, -90], [65, -185], [-60, -195],
  ];
  for (const [dx, dy] of rays) {
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    const mx = cx + dx * 0.48 + (Math.sin(dx * 0.1) * 18);
    const my = cy + dy * 0.48 + (Math.cos(dy * 0.1) * 16);
    ctx.lineTo(mx, my);
    ctx.lineTo(cx + dx, cy + dy);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(190, 206, 214, 0.24)';
  ctx.lineWidth = 1.4;
  for (const r of [42, 86, 132]) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();

  // 边角油污暗角
  const vig = ctx.createRadialGradient(size * 0.5, size * 0.5, size * 0.24, size * 0.5, size * 0.5, size * 0.72);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.68)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * 挂载主菜单实时 3D 场景：
 * 昏暗锈蚀维护通道 + 破损闪烁低电量充电桩 + 蹲伏待机的实体主角机器人
 */
export function mountMainMenuScene(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x05080c);
  scene.fog = new THREE.FogExp2(0x05080c, 0.088);

  const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 45);
  const baseCamPos = new THREE.Vector3(-0.38, 1.38, 4.18);
  const baseLookAt = new THREE.Vector3(0.62, 0.80, -0.15);
  camera.position.copy(baseCamPos);
  camera.lookAt(baseLookAt);

  function resize() {
    const w = Math.max(1, canvas.clientWidth || window.innerWidth);
    const h = Math.max(1, canvas.clientHeight || window.innerHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  resize();
  window.addEventListener('resize', resize);

  // 复用项目现有 PBR 贴图与世界空间锈渍
  const floorMat = applyWorldSpaceRust(createRobotPbrMaterial('envRustFloor'), {
    mode: 'floor',
    seed: 11.4,
    rustScale: 0.45,
    rustStrength: 0.65,
  });
  const wallMat = applyWorldSpaceRust(createRobotPbrMaterial('envRustWall'), {
    mode: 'wall',
    seed: 23.7,
    rustScale: 0.48,
    rustStrength: 0.72,
  });
  const steelWallMat = createRobotPbrMaterial('envSteelWall');
  const darkSteelMat = applyWorldSpaceRust(createRobotPbrMaterial('headDark'), {
    mode: 'metal',
    seed: 41.2,
    rustScale: 0.55,
    rustStrength: 0.62,
  });
  const rustHeavyMat = createRobotPbrMaterial('gearRust2');
  const rustDarkMat = createRobotPbrMaterial('gearRust4');
  const pipeMat = createRobotPbrMaterial('envPipeMetal');
  const cableMat = new THREE.MeshStandardMaterial({ color: 0x16191d, roughness: 0.78, metalness: 0.18 });
  const wireRedMat = new THREE.MeshStandardMaterial({ color: 0x6b221a, roughness: 0.65, metalness: 0.15 });
  const wireCopperMat = new THREE.MeshStandardMaterial({ color: 0x8a5832, roughness: 0.48, metalness: 0.72 });

  function addBox(name, size, pos, mat, tile = 2.4, { cast = false, receive = true, rot = null, parent = scene } = {}) {
    const mesh = new THREE.Mesh(createBoxGeometryWithWorldUV(size[0], size[1], size[2], tile), mat);
    mesh.name = name;
    mesh.position.set(...pos);
    if (rot) mesh.rotation.set(...rot);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    parent.add(mesh);
    return mesh;
  }

  function addCable(points, radius, mat, parent = scene) {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
    const geo = applyTriplanarUV(new THREE.TubeGeometry(curve, 24, radius, 8, false), 1.2);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  // ------------------------------------------------------------------
  // 1. 昏暗破败维护通道场景
  // ------------------------------------------------------------------
  addBox('menu-floor', [14.0, 0.3, 10.5], [0, -0.15, 0.6], floorMat, 2.6);
  // 左侧加深凹暗走廊 + 右后主墙
  addBox('menu-back-wall', [6.8, 5.2, 0.4], [1.4, 2.6, -1.7], wallMat, 2.8);
  addBox('menu-corridor-back', [7.2, 5.2, 0.4], [-5.2, 2.6, -5.6], steelWallMat, 3.0);
  addBox('menu-corridor-left', [0.4, 5.2, 10.0], [-6.8, 2.6, -0.8], wallMat, 2.8);
  addBox('menu-right-wall', [0.4, 5.2, 10.0], [4.4, 2.6, 0.6], wallMat, 2.6);
  addBox('menu-ceiling', [14.0, 0.4, 11.0], [0, 4.9, -0.4], darkSteelMat, 3.0);
  // 门洞钢框架强化前后景层次
  addBox('menu-arch-post-r', [0.36, 4.8, 0.48], [-1.75, 2.4, -1.6], darkSteelMat, 1.6, { cast: true });
  addBox('menu-arch-post-l', [0.36, 4.8, 0.48], [-5.4, 2.4, -1.6], darkSteelMat, 1.6);
  addBox('menu-arch-lintel', [4.2, 0.44, 0.52], [-3.58, 4.18, -1.6], darkSteelMat, 1.8);

  // 垂直钢壁柱与墙面工业管线
  for (const px of [-0.6, 2.85, 4.15]) {
    addBox(`menu-pilaster-${px}`, [0.24, 4.8, 0.28], [px, 2.4, -1.42], rustDarkMat, 1.4, { cast: true });
  }
  for (const [py, pr, mat] of [[2.85, 0.08, pipeMat], [2.58, 0.055, rustHeavyMat], [3.22, 0.045, pipeMat]]) {
    const pGeo = applyTriplanarUV(new THREE.CylinderGeometry(pr, pr, 6.2, 12), 1.4);
    const pMesh = new THREE.Mesh(pGeo, mat);
    pMesh.rotation.z = Math.PI / 2;
    pMesh.position.set(1.4, py, -1.36);
    pMesh.castShadow = true;
    pMesh.receiveShadow = true;
    scene.add(pMesh);
  }
  // 垂挂锈蚀电缆与铁链
  addCable([[-2.8, 4.4, -1.2], [-1.2, 3.2, -1.15], [0.45, 2.75, -0.7], [0.48, 2.15, -0.58]], 0.028, cableMat);
  addCable([[0.9, 4.5, -1.0], [2.1, 3.35, -1.15], [3.35, 3.7, -0.9], [4.1, 4.1, -0.4]], 0.026, cableMat);
  addCable([[-0.2, 0.02, -0.8], [-1.1, 0.03, -0.2], [-2.0, 0.02, 0.45]], 0.024, cableMat);

  // 顶部冷青工业灯具（远侧微光）+ 柔和体积光锥
  const lampHousing = addBox('menu-lamp-housing', [1.45, 0.14, 0.42], [-2.05, 4.58, -1.15], darkSteelMat, 1.2);
  lampHousing.rotation.z = -0.06;
  const lampTubeMat = new THREE.MeshStandardMaterial({
    color: 0xbde8f8,
    emissive: 0x7fd2f2,
    emissiveIntensity: 1.9,
    roughness: 0.3,
  });
  const lampTube = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.05, 0.22), lampTubeMat);
  lampTube.position.set(-2.05, 4.49, -1.15);
  lampTube.rotation.z = -0.06;
  scene.add(lampTube);

  const hazeGeo = new THREE.ConeGeometry(2.6, 5.2, 24, 1, true);
  const hazeMat = new THREE.MeshBasicMaterial({
    color: 0x7dc6e8,
    transparent: true,
    opacity: 0.048,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const hazeCone = new THREE.Mesh(hazeGeo, hazeMat);
  hazeCone.position.set(-1.65, 2.0, -0.95);
  hazeCone.rotation.z = 0.16;
  scene.add(hazeCone);

  // 基础环境照明（保持昏暗明暗对比）
  scene.add(new THREE.AmbientLight(0x16222e, 0.18));
  scene.add(new THREE.HemisphereLight(0x4a6b84, 0x160c08, 0.26));

  const overheadSpot = new THREE.SpotLight(0x90ccf0, 26, 13.5, Math.PI / 3.3, 0.68, 1.55);
  overheadSpot.position.set(-1.95, 4.35, -1.05);
  overheadSpot.target.position.set(0.45, 0.0, -0.05);
  overheadSpot.castShadow = true;
  overheadSpot.shadow.mapSize.set(2048, 2048);
  overheadSpot.shadow.camera.near = 0.8;
  overheadSpot.shadow.camera.far = 13.5;
  overheadSpot.shadow.bias = -0.0004;
  scene.add(overheadSpot, overheadSpot.target);

  // ------------------------------------------------------------------
  // 2. 破损重锈低电量充电桩
  // ------------------------------------------------------------------
  const dockGroup = new THREE.Group();
  dockGroup.name = 'menu-damaged-dock';
  dockGroup.position.set(0.50, 0, -0.58);
  dockGroup.rotation.y = 0.24;
  scene.add(dockGroup);

  addBox('dock-base', [1.18, 0.18, 0.82], [0, 0.09, 0], rustDarkMat, 1.2, { cast: true, parent: dockGroup });
  addBox('dock-body', [0.98, 1.98, 0.66], [0, 1.15, 0], rustHeavyMat, 1.1, { cast: true, parent: dockGroup });
  addBox('dock-crown', [1.06, 0.16, 0.72], [0, 2.20, 0.01], rustDarkMat, 1.0, { cast: true, parent: dockGroup });
  addBox('dock-screen-bezel', [0.80, 0.90, 0.08], [0, 1.58, 0.34], darkSteelMat, 1.0, { cast: true, parent: dockGroup });
  // 侧边微凹散热格栅与插座
  addBox('dock-side-panel', [0.06, 0.62, 0.38], [0.50, 1.18, 0.02], darkSteelMat, 1.0, { cast: true, parent: dockGroup });
  const socketGeo = new THREE.CylinderGeometry(0.085, 0.095, 0.12, 12);
  const socket = new THREE.Mesh(socketGeo, darkSteelMat);
  socket.rotation.z = Math.PI / 2;
  socket.position.set(0.54, 1.08, 0.08);
  dockGroup.add(socket);

  // 破损微开的下部检修门（歪斜脱落感）
  const hatch = addBox('dock-broken-hatch', [0.76, 0.56, 0.05], [0.05, 0.64, 0.37], rustDarkMat, 0.9, { cast: true, parent: dockGroup });
  hatch.rotation.y = 0.28;
  hatch.rotation.z = -0.11;
  // 破损内腔黑槽 + 露出的断线与裸铜线
  addBox('dock-cavity', [0.68, 0.48, 0.06], [0, 0.68, 0.32], new THREE.MeshStandardMaterial({ color: 0x090a0c, roughness: 0.95 }), 1.0, { parent: dockGroup });
  addCable([[0.04, 0.84, 0.34], [-0.02, 0.60, 0.44], [-0.14, 0.44, 0.41], [-0.18, 0.34, 0.38]], 0.014, wireRedMat, dockGroup);
  addCable([[0.12, 0.82, 0.34], [0.16, 0.58, 0.46], [0.08, 0.40, 0.43]], 0.013, cableMat, dockGroup);
  addCable([[-0.08, 0.80, 0.34], [-0.06, 0.62, 0.42], [0.02, 0.52, 0.44]], 0.010, wireCopperMat, dockGroup);

  // 碎裂低电量屏幕
  const screenTex = createDamagedBatteryScreenTexture();
  const screenMat = new THREE.MeshStandardMaterial({
    map: screenTex,
    emissive: 0xff2f14,
    emissiveMap: screenTex,
    emissiveIntensity: 1.85,
    roughness: 0.22,
    metalness: 0.15,
  });
  const screenMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.66, 0.74), screenMat);
  screenMesh.position.set(0, 1.58, 0.385);
  dockGroup.add(screenMesh);

  // 顶部极低电量警示红灯珠
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0xff4020,
    emissive: 0xff2a0e,
    emissiveIntensity: 2.2,
    roughness: 0.25,
  });
  const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.08, 12), beaconMat);
  beacon.position.set(-0.34, 2.31, 0.18);
  dockGroup.add(beacon);

  // 屏幕前暗红点光源（照亮锈蚀钢板地面与蹲伏机器人）
  const dockRedLight = new THREE.PointLight(0xff3814, 7.5, 6.8, 1.75);
  dockRedLight.position.set(0.06, 1.38, 0.88);
  dockRedLight.castShadow = true;
  dockRedLight.shadow.mapSize.set(2048, 2048);
  dockRedLight.shadow.bias = -0.0005;
  dockGroup.add(dockRedLight);

  // 破损电线短路电火花微光
  const sparkLight = new THREE.PointLight(0xffaa44, 0, 3.6, 2.0);
  sparkLight.position.set(0.06, 0.56, 0.58);
  dockGroup.add(sparkLight);

  // 粗壮输电电缆连接充电桩右侧与蹲伏机器人
  addCable([
    [1.06, 1.08, -0.60],
    [1.30, 0.62, -0.45],
    [1.26, 0.08, -0.18],
    [1.42, 0.06, 0.14],
    [1.58, 0.42, 0.24],
  ], 0.036, cableMat);

  // ------------------------------------------------------------------
  // 3. 蹲伏待机的实体 3D 机器人主角
  // ------------------------------------------------------------------
  const robot = createPlayer();
  robot.position.set(1.74, 0.54, 0.22);
  robot.rotation.y = Math.PI - 0.58;
  robot.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
  scene.add(robot);

  // ------------------------------------------------------------------
  // 4. 空气浮尘 & 破损充电桩电火花粒子
  // ------------------------------------------------------------------
  const dustCount = 110;
  const dustPos = new Float32Array(dustCount * 3);
  const dustSeed = new Float32Array(dustCount);
  for (let i = 0; i < dustCount; i += 1) {
    dustPos[i * 3] = (Math.random() - 0.5) * 7.8 + 0.2;
    dustPos[i * 3 + 1] = Math.random() * 4.2 + 0.1;
    dustPos[i * 3 + 2] = (Math.random() - 0.5) * 5.2 + 0.2;
    dustSeed[i] = Math.random() * Math.PI * 2;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dustMat = new THREE.PointsMaterial({
    color: 0xaad4e8,
    size: 0.026,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  scene.add(new THREE.Points(dustGeo, dustMat));

  const sparkCount = 26;
  const sparkPos = new Float32Array(sparkCount * 3);
  const sparkVel = Array.from({ length: sparkCount }, () => new THREE.Vector3());
  const sparkAge = new Float32Array(sparkCount);
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
  const sparkMat = new THREE.PointsMaterial({
    color: 0xffc66e,
    size: 0.042,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const sparkPoints = new THREE.Points(sparkGeo, sparkMat);
  dockGroup.add(sparkPoints);

  function triggerSparks() {
    for (let i = 0; i < sparkCount; i += 1) {
      sparkPos[i * 3] = (Math.random() - 0.5) * 0.12;
      sparkPos[i * 3 + 1] = 0.56 + (Math.random() - 0.5) * 0.08;
      sparkPos[i * 3 + 2] = 0.44;
      sparkVel[i].set(
        (Math.random() - 0.5) * 2.1,
        0.55 + Math.random() * 1.45,
        0.85 + Math.random() * 1.6,
      );
      sparkAge[i] = 0.01;
    }
    sparkGeo.attributes.position.needsUpdate = true;
  }
  for (let i = 0; i < sparkCount; i += 1) sparkPos[i * 3 + 1] = -99;

  // 鼠标轻微视差
  let targetParallaxX = 0;
  let targetParallaxY = 0;
  let curParallaxX = 0;
  let curParallaxY = 0;
  function onMouseMove(e) {
    targetParallaxX = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
    targetParallaxY = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
  }
  window.addEventListener('mousemove', onMouseMove);

  let rafId = 0;
  let disposed = false;
  let prevTime = performance.now();
  let elapsed = 0;
  let nextSparkAt = 1.6;
  let sparkFlash = 0;

  function animate(now) {
    if (disposed) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - prevTime) / 1000));
    prevTime = now;
    elapsed += dt;

    // 充电桩濒死低电量不规则闪烁（缓慢微呼吸 + 周期性电压不稳闪灭）
    const slowPulse = 0.58 + 0.34 * Math.sin(elapsed * 2.1);
    const brownoutWindow = Math.sin(elapsed * 0.85) > 0.72;
    const stutter = brownoutWindow
      ? (Math.sin(elapsed * 43.0) * Math.sin(elapsed * 19.7) > 0.12 ? 0.14 : 1.05)
      : 1.0;
    const lampLevel = Math.max(0.08, Math.min(1.25, slowPulse * stutter));
    screenMat.emissiveIntensity = 0.25 + lampLevel * 2.15;
    beaconMat.emissiveIntensity = 0.2 + lampLevel * 2.8;
    dockRedLight.intensity = 1.4 + lampLevel * 7.8;

    // 破损线路随机短路电火花
    if (elapsed >= nextSparkAt) {
      triggerSparks();
      sparkFlash = 1.0;
      nextSparkAt = elapsed + 2.8 + Math.random() * 3.0;
    }
    if (sparkFlash > 0) {
      sparkFlash = Math.max(0, sparkFlash - dt * 5.2);
      sparkLight.intensity = sparkFlash * 11.0;
    } else {
      sparkLight.intensity = 0;
    }
    let anySpark = false;
    for (let i = 0; i < sparkCount; i += 1) {
      if (sparkAge[i] <= 0) continue;
      anySpark = true;
      sparkAge[i] += dt;
      sparkVel[i].y -= 6.8 * dt;
      sparkPos[i * 3] += sparkVel[i].x * dt;
      sparkPos[i * 3 + 1] += sparkVel[i].y * dt;
      sparkPos[i * 3 + 2] += sparkVel[i].z * dt;
      if (sparkPos[i * 3 + 1] < 0.02) {
        sparkPos[i * 3 + 1] = 0.02;
        sparkVel[i].y *= -0.35;
        sparkVel[i].x *= 0.6;
        sparkVel[i].z *= 0.6;
      }
      if (sparkAge[i] > 0.72) {
        sparkAge[i] = 0;
        sparkPos[i * 3 + 1] = -99;
      }
    }
    if (anySpark) sparkGeo.attributes.position.needsUpdate = true;

    // 机器人低电量蹲伏微呼吸 + 电压骤降时极轻微颤动
    const breathe = Math.sin(elapsed * 1.15) * 0.006;
    const shiver = (brownoutWindow && lampLevel < 0.35) ? Math.sin(elapsed * 36.0) * 0.004 : 0;
    robot.userData.setWakePose({
      bodyLower: -0.15 + breathe,
      bodyPitch: -0.14 + breathe * 0.5,
      neckPitch: -0.28,
      headPitch: -0.34 + Math.sin(elapsed * 0.65) * 0.012,
      armPitch: -0.12,
      neckYaw: -0.14 + Math.sin(elapsed * 0.38) * 0.02,
      headRoll: -0.09,
      shiver,
    });
    robot.userData.updateMotion(dt);

    // 空气浮尘缓慢上升飘动
    const dAttr = dustGeo.attributes.position;
    for (let i = 0; i < dustCount; i += 1) {
      dAttr.array[i * 3 + 1] += dt * 0.045;
      dAttr.array[i * 3] += Math.sin(elapsed * 0.4 + dustSeed[i]) * dt * 0.02;
      if (dAttr.array[i * 3 + 1] > 4.35) dAttr.array[i * 3 + 1] = 0.1;
    }
    dAttr.needsUpdate = true;

    // 相机缓慢呼吸 + 鼠标视差
    curParallaxX = THREE.MathUtils.damp(curParallaxX, targetParallaxX, 3.2, dt);
    curParallaxY = THREE.MathUtils.damp(curParallaxY, targetParallaxY, 3.2, dt);
    camera.position.set(
      baseCamPos.x + curParallaxX * 0.16 + Math.sin(elapsed * 0.28) * 0.05,
      baseCamPos.y - curParallaxY * 0.07 + Math.sin(elapsed * 0.36) * 0.025,
      baseCamPos.z,
    );
    camera.lookAt(
      baseLookAt.x + curParallaxX * 0.06,
      baseLookAt.y - curParallaxY * 0.04,
      baseLookAt.z,
    );

    renderer.render(scene, camera);
    rafId = requestAnimationFrame(animate);
  }
  rafId = requestAnimationFrame(animate);

  return () => {
    disposed = true;
    cancelAnimationFrame(rafId);
    window.removeEventListener('resize', resize);
    window.removeEventListener('mousemove', onMouseMove);
    const geos = new Set();
    const mats = new Set();
    scene.traverse((obj) => {
      if (obj.geometry) geos.add(obj.geometry);
      if (obj.material) {
        const arr = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of arr) if (m) mats.add(m);
      }
      obj.shadow?.dispose?.();
    });
    geos.forEach((g) => g.dispose());
    mats.forEach((m) => m.dispose());
    screenTex.dispose();
    renderer.dispose();
  };
}

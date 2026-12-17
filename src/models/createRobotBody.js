import * as THREE from 'three';
import { createSocketRivetGeometry } from './createPbrMaterial.js';

const CAVITY_DEPTH = 2 / 3;
const HATCH_HEIGHT = 0.67;
const BODY_HALF = 0.5;
const CHAMFER = 0.038;
const FLAT_HALF = BODY_HALF - CHAMFER; // 0.462，保证肩座等部件完全落在平面内
const MAX_HATCH_ANGLE = THREE.MathUtils.degToRad(64);
const hatchMotionSettings = {
  accelerationSwing: 0.75, // 启停时的惯性摆动强度
  drivingInwardAngle: 0.045, // 行驶时向内偏转的角度，弧度
  vibrationAngle: 0.018, // 盖板震动幅度，弧度
  maxSwingAngle: 0.14, // 惯性摆动上限，弧度
  recoveryFrequency: 9, // 回正速度，越大越快
};

/**
 * 创建 1x1x1 切角正方体外壳几何体：12 条边均按 45° 切角，8 个顶角切出三角斜面，正面留出舱口。
 */
function createChamferedBodyGeometry() {
  const H = BODY_HALF;
  const F = FLAT_HALF;
  const ox = 0.4;
  const oy = 0.35;
  const backZ = CAVITY_DEPTH / 2;

  const sideLeftPositions = [];
  const sideRightPositions = [];
  const bottomPositions = [];
  const topPositions = [];
  const backPositions = [];
  const frontPositions = [];
  const innerPositions = [];

  function pushTri(list, a, b, c, outward) {
    const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
    const acx = c[0] - a[0], acy = c[1] - a[1], acz = c[2] - a[2];
    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;
    if (nx * outward[0] + ny * outward[1] + nz * outward[2] >= 0) {
      list.push(...a, ...b, ...c);
    } else {
      list.push(...a, ...c, ...b);
    }
  }

  function pushQuad(list, a, b, c, d, outward) {
    pushTri(list, a, b, c, outward);
    pushTri(list, a, c, d, outward);
  }

  // 1. 四个完整外平面 + 背面 (+Z)
  pushQuad(topPositions, [-F, H, F], [F, H, F], [F, H, -F], [-F, H, -F], [0, 1, 0]);
  pushQuad(bottomPositions, [-F, -H, -F], [F, -H, -F], [F, -H, F], [-F, -H, F], [0, -1, 0]);
  pushQuad(sideRightPositions, [H, -F, F], [H, -F, -F], [H, F, -F], [H, F, F], [1, 0, 0]);
  pushQuad(sideLeftPositions, [-H, -F, -F], [-H, -F, F], [-H, F, F], [-H, F, -F], [-1, 0, 0]);
  pushQuad(backPositions, [-F, -F, H], [F, -F, H], [F, F, H], [-F, F, H], [0, 0, 1]);

  // 2. 正面 (-Z) 口字形外框平面
  pushQuad(frontPositions, [-F, F, -H], [F, F, -H], [F, oy, -H], [-F, oy, -H], [0, 0, -1]);
  pushQuad(frontPositions, [-F, -oy, -H], [F, -oy, -H], [F, -F, -H], [-F, -F, -H], [0, 0, -1]);
  pushQuad(frontPositions, [-F, oy, -H], [-ox, oy, -H], [-ox, -oy, -H], [-F, -oy, -H], [0, 0, -1]);
  pushQuad(frontPositions, [ox, oy, -H], [F, oy, -H], [F, -oy, -H], [ox, -oy, -H], [0, 0, -1]);

  // 3. 12 条 45° 切角棱边（背面归 back，正面归 front，顶左右归 top，底左右归 side）
  pushQuad(frontPositions, [-F, H, -F], [F, H, -F], [F, F, -H], [-F, F, -H], [0, 1, -1]);
  pushQuad(backPositions, [-F, F, H], [F, F, H], [F, H, F], [-F, H, F], [0, 1, 1]);
  pushQuad(frontPositions, [-F, -F, -H], [F, -F, -H], [F, -H, -F], [-F, -H, -F], [0, -1, -1]);
  pushQuad(backPositions, [-F, -H, F], [F, -H, F], [F, -F, H], [-F, -F, H], [0, -1, 1]);

  pushQuad(frontPositions, [F, -F, -H], [H, -F, -F], [H, F, -F], [F, F, -H], [1, 0, -1]);
  pushQuad(backPositions, [H, -F, F], [F, -F, H], [F, F, H], [H, F, F], [1, 0, 1]);
  pushQuad(frontPositions, [-H, -F, -F], [-F, -F, -H], [-F, F, -H], [-H, F, -F], [-1, 0, -1]);
  pushQuad(backPositions, [-F, -F, H], [-H, -F, F], [-H, F, F], [-F, F, H], [-1, 0, 1]);

  pushQuad(topPositions, [F, H, -F], [H, F, -F], [H, F, F], [F, H, F], [1, 1, 0]);
  pushQuad(topPositions, [-H, F, -F], [-F, H, -F], [-F, H, F], [-H, F, F], [-1, 1, 0]);
  pushQuad(sideRightPositions, [H, -F, -F], [F, -H, -F], [F, -H, F], [H, -F, F], [1, -1, 0]);
  pushQuad(sideLeftPositions, [-F, -H, -F], [-H, -F, -F], [-H, -F, F], [-F, -H, F], [-1, -1, 0]);

  // 4. 8 个顶角切面（背面 4 个角归 back，正面 4 个角归 front）
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        pushTri(
          sz > 0 ? backPositions : frontPositions,
          [sx * H, sy * F, sz * F],
          [sx * F, sy * H, sz * F],
          [sx * F, sy * F, sz * H],
          [sx, sy, sz],
        );
      }
    }
  }

  // 5. 内部舱室 5 个面
  pushQuad(innerPositions, [-ox, -oy, -H], [-ox, oy, -H], [-ox, oy, backZ], [-ox, -oy, backZ], [1, 0, 0]);
  pushQuad(innerPositions, [ox, -oy, backZ], [ox, oy, backZ], [ox, oy, -H], [ox, -oy, -H], [-1, 0, 0]);
  pushQuad(innerPositions, [-ox, oy, -H], [ox, oy, -H], [ox, oy, backZ], [-ox, oy, backZ], [0, -1, 0]);
  pushQuad(innerPositions, [-ox, -oy, backZ], [ox, -oy, backZ], [ox, -oy, -H], [-ox, -oy, -H], [0, 1, 0]);
  pushQuad(innerPositions, [-ox, -oy, backZ], [-ox, oy, backZ], [ox, oy, backZ], [ox, -oy, backZ], [0, 0, -1]);

  const sections = [
    { data: sideLeftPositions, matIndex: 0, project: (x, y, z) => [(z + H) / (2 * H), (y + H) / (2 * H)] },
    { data: sideRightPositions, matIndex: 0, project: (x, y, z) => [(H - z) / (2 * H), (y + H) / (2 * H)] },
    { data: bottomPositions, matIndex: 0, project: (x, y, z) => [(x + H) / (2 * H), (z + H) / (2 * H)] },
    { data: topPositions, matIndex: 3, project: (x, y, z) => [(x + H) / (2 * H), (H - z) / (2 * H)] },
    { data: backPositions, matIndex: 2, project: (x, y, z) => [(x + H) / (2 * H), (y + H) / (2 * H)] },
    { data: frontPositions, matIndex: 4, project: (x, y, z) => [(x + H) / (2 * H), (y + H) / (2 * H)] },
    { data: innerPositions, matIndex: 1, project: () => [0, 0] },
  ];

  let totalVerts = 0;
  for (const s of sections) totalVerts += s.data.length / 3;

  const allPositions = new Float32Array(totalVerts * 3);
  const allUvs = new Float32Array(totalVerts * 2);
  const geometry = new THREE.BufferGeometry();

  let vertOffset = 0;
  for (const s of sections) {
    const count = s.data.length / 3;
    allPositions.set(s.data, vertOffset * 3);
    for (let i = 0; i < count; i++) {
      const [u, v] = s.project(s.data[i * 3], s.data[i * 3 + 1], s.data[i * 3 + 2]);
      allUvs[(vertOffset + i) * 2] = u;
      allUvs[(vertOffset + i) * 2 + 1] = v;
    }
    geometry.addGroup(vertOffset, count, s.matIndex);
    vertOffset += count;
  }

  geometry.setAttribute('position', new THREE.BufferAttribute(allPositions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(allUvs, 2));
  geometry.computeVertexNormals();
  return geometry;
}

export function createRobotBody(materials) {
  const group = new THREE.Group();
  group.name = 'player-cube';
  const colliders = [];
  const interior = new THREE.MeshStandardMaterial({
    color: 0x655b47, metalness: 0.3, roughness: 0.8,
  });

  function addBox(parent, name, size, position, material, { collider = true } = {}) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
    mesh.name = name;
    mesh.position.set(...position);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    if (collider) {
      colliders.push({ type: 'box', object: mesh, halfExtents: size.map(value => value / 2) });
    }
    return mesh;
  }

  function addColliderBox(name, size, position) {
    const anchor = new THREE.Object3D();
    anchor.name = name;
    anchor.position.set(...position);
    group.add(anchor);
    colliders.push({ type: 'box', object: anchor, halfExtents: size.map(value => value / 2) });
  }

  const rivetGeometry = createSocketRivetGeometry(0.015, 0.0072, 0.011, 20);
  const rivetMaterial = materials.rivet ?? materials.dark;
  function addRivet(parent, name, position, axis = 'z') {
    const rivet = new THREE.Mesh(rivetGeometry, rivetMaterial);
    rivet.name = name;
    rivet.position.set(...position);
    if (axis === 'z') rivet.rotation.x = position[2] < 0 ? -Math.PI / 2 : Math.PI / 2;
    else if (axis === 'x') rivet.rotation.z = position[0] < 0 ? Math.PI / 2 : -Math.PI / 2;
    rivet.castShadow = true;
    rivet.receiveShadow = true;
    parent.add(rivet);
    return rivet;
  }

  // 12 边 45° 切角 + 8 角切面的全黄车身外壳（各面使用独立非重复贴图材质）
  const bodyShell = new THREE.Mesh(
    createChamferedBodyGeometry(),
    [
      materials.body,
      interior,
      materials.back ?? materials.body,
      materials.topDeck ?? materials.body,
      materials.frontFrame ?? materials.body,
    ],
  );
  bodyShell.name = 'body-chamfered-shell';
  bodyShell.castShadow = true;
  bodyShell.receiveShadow = true;
  group.add(bodyShell);

  // 背面 3D 散热百叶窗（缩短格栅避免与四角铆钉穿模）
  addBox(group, 'back-vent-frame', [0.23, 0.145, 0.016], [-0.225, 0.34, 0.504],
    materials.dark, { collider: false });
  for (let i = 0; i < 4; i++) {
    const slat = addBox(group, `back-vent-slat-${i}`, [0.155, 0.014, 0.02],
      [-0.225, 0.292 + i * 0.032, 0.511], materials.trim, { collider: false });
    slat.rotation.x = 0.28;
  }
  for (const [rx, ry] of [[-0.322, 0.397], [-0.128, 0.397], [-0.322, 0.283], [-0.128, 0.283]]) {
    addRivet(group, `back-vent-rivet-${rx}-${ry}`, [rx, ry, 0.512], 'z');
  }

  // 顶面、背面与两侧稀疏 3D 六角铆钉（背面包含原贴图面板上的 6 颗真铆钉）
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addRivet(group, `top-rivet-${sx}-${sz}`, [sx * 0.39, 0.503, sz * 0.39], 'y');
      addRivet(group, `back-rivet-${sx}-${sz}`, [sx * 0.39, sz * 0.39, 0.503], 'z');
    }
    for (const [ry, rz] of [[-0.38, -0.36], [-0.38, 0.36], [0.36, -0.36]]) {
      addRivet(group, `side-rivet-${sx}-${ry}-${rz}`, [sx * 0.503, ry, rz], 'x');
    }
  }
  for (const [rx, ry] of [
    [-0.381, 0.225], [-0.133, 0.225], [-0.059, 0.225], [0.377, 0.225],
    [-0.133, -0.426], [-0.059, -0.426],
  ]) {
    addRivet(group, `back-panel-rivet-${rx}-${ry}`, [rx, ry, 0.503], 'z');
  }

  // 保留与原腔体一致的物理碰撞盒
  addColliderBox('body-side--1-col', [0.1, 1, 1], [-0.45, 0, 0]);
  addColliderBox('body-side-1-col', [0.1, 1, 1], [0.45, 0, 0]);
  addColliderBox('body-upper-panel-col', [0.8, 0.15, 1], [0, 0.425, 0]);
  addColliderBox('body-lower-panel-col', [0.8, 0.15, 1], [0, -0.425, 0]);
  addColliderBox('body-back-panel-col', [0.8, 0.7, 1 - CAVITY_DEPTH], [0, 0, CAVITY_DEPTH / 2]);

  const hinge = new THREE.Group();
  hinge.name = 'front-hatch-pivot';
  hinge.position.set(0, HATCH_HEIGHT / 2, -0.45);
  group.add(hinge);
  const hatchMotion = new THREE.Group();
  hinge.add(hatchMotion);
  addBox(hatchMotion, 'front-hatch-cover', [0.76, HATCH_HEIGHT, 0.035],
    [0, -HATCH_HEIGHT / 2, -0.0175],
    [materials.body, materials.body, materials.body, materials.body, interior, materials.front]);
 //addBox(hatchMotion, 'front-hatch-handle', [0.12, 0.045, 0.04],
   // [0, -HATCH_HEIGHT + 0.11, -0.055], materials.dark);
  for (const [rx, ry] of [[-0.300, -0.07], [0.300, -0.07], [-0.300, -HATCH_HEIGHT + 0.07], [0.300, -HATCH_HEIGHT + 0.07]]) {
    addRivet(hatchMotion, `front-hatch-rivet-${rx}-${ry}`, [rx, ry, -0.038], 'z');
  }

  const stopPinGeometry = new THREE.CylinderGeometry(0.007, 0.007, 0.055, 20);
  for (const side of [-1, 1]) {
    // 底部两侧短短的银白色金属圆柱挡块，缩在框内不穿模也不超出身体前面
    const stopPin = new THREE.Mesh(stopPinGeometry, materials.trim);
    stopPin.name = `front-hatch-stop-pin-${side}`;
    stopPin.rotation.z = Math.PI / 2;
    stopPin.position.set(side * 0.382, -0.27, -0.4925);
    stopPin.castShadow = true;
    stopPin.receiveShadow = true;
    group.add(stopPin);

    const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.12, 16), materials.dark);
    pin.name = `front-hatch-hinge-${side}`;
    pin.rotation.z = Math.PI / 2;
    pin.position.set(side * 0.29, HATCH_HEIGHT / 2, -0.45);
    pin.castShadow = true;
    pin.receiveShadow = true;
    group.add(pin);
  }

  let swingAngle = 0;
  let swingVelocity = 0;
  let vibration = 0;

  function syncHatch() {
    const angle = THREE.MathUtils.clamp(hinge.rotation.x + swingAngle + vibration, -MAX_HATCH_ANGLE, 0);
    hatchMotion.rotation.x = angle - hinge.rotation.x;
  }

  return {
    group,
    colliders,
    joint: { name: hinge.name, label: '前舱盖开合', pivot: hinge, axis: 'x', min: -64, max: 0 },
    syncHatch,
    applyMotionImpulse(speedChange) {
      swingVelocity -= THREE.MathUtils.clamp(speedChange, -4, 4) * hatchMotionSettings.accelerationSwing;
    },
    updateMotion(time, strength, deltaTime) {
      const target = -strength * hatchMotionSettings.drivingInwardAngle;
      const frequency = hatchMotionSettings.recoveryFrequency;
      const error = swingAngle - target;
      const step = (swingVelocity + frequency * error) * deltaTime;
      const decay = Math.exp(-frequency * deltaTime);
      swingAngle = THREE.MathUtils.clamp(target + (error + step) * decay, -hatchMotionSettings.maxSwingAngle, 0);
      swingVelocity = (swingVelocity - frequency * step) * decay;
      if (swingAngle === 0 && swingVelocity > 0) {
        swingVelocity *= -0.15;
      }
      vibration = strength * hatchMotionSettings.vibrationAngle
        * (Math.sin(time * 43) * 0.7 + Math.sin(time * 67 + 0.4) * 0.3);
      syncHatch();
    },
  };
}

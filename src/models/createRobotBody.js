import * as THREE from 'three';

const CAVITY_DEPTH = 2 / 3;
const HATCH_HEIGHT = 0.67;
const TOP_LID_THICKNESS = 0.06;
const SHELL_TOP = 0.5 - TOP_LID_THICKNESS;
const MAX_HATCH_ANGLE = THREE.MathUtils.degToRad(64);
const hatchMotionSettings = {
  accelerationSwing: 0.75, // 启停时的惯性摆动强度
  drivingInwardAngle: 0.045, // 行驶时向内偏转的角度，弧度
  vibrationAngle: 0.018, // 盖板震动幅度，弧度
  maxSwingAngle: 0.14, // 惯性摆动上限，弧度
  recoveryFrequency: 9, // 回正速度，越大越快
};

export function createRobotBody(materials) {
  const group = new THREE.Group();
  group.name = 'player-cube';
  const colliders = [];
  const interior = new THREE.MeshStandardMaterial({
    color: 0x655b47, metalness: 0.3, roughness: 0.8,
  });

  function addBox(parent, name, size, position, material) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
    mesh.name = name;
    mesh.position.set(...position);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    colliders.push({ type: 'box', object: mesh, halfExtents: size.map(value => value / 2) });
    return mesh;
  }

  // 五块实体板围成前方开口的舱体，背板内表面决定可用深度。
  for (const side of [-1, 1]) {
    const panelMaterials = Array(6).fill(materials.body);
    panelMaterials[side < 0 ? 0 : 1] = interior;
    // 壳体在顶盖底面处结束，为顶盖保留独立的厚度层。
    addBox(group, `body-side-${side}`, [0.1, SHELL_TOP + 0.5, 1],
      [side * 0.45, (SHELL_TOP - 0.5) / 2, 0], panelMaterials);
  }
  addBox(group, 'body-upper-panel', [0.8, SHELL_TOP - 0.35, 1], [0, (SHELL_TOP + 0.35) / 2, 0],
    [materials.body, materials.body, materials.trim, interior, materials.body, materials.front]);
  addBox(group, 'body-lower-panel', [0.8, 0.15, 1], [0, -0.425, 0],
    [materials.body, materials.body, interior, materials.body, materials.body, materials.front]);
  addBox(group, 'body-back-panel', [0.8, 0.7, 1 - CAVITY_DEPTH], [0, 0, CAVITY_DEPTH / 2],
    [materials.body, materials.body, materials.body, materials.body, materials.body, interior]);
  addBox(group, 'body-top-lid', [1.03, TOP_LID_THICKNESS, 1.03],
    [0, SHELL_TOP + TOP_LID_THICKNESS / 2, 0], materials.trim);

  const hinge = new THREE.Group();
  hinge.name = 'front-hatch-pivot';
  hinge.position.set(0, HATCH_HEIGHT / 2, -0.45);
  group.add(hinge);
  const hatchMotion = new THREE.Group();
  hinge.add(hatchMotion);
  addBox(hatchMotion, 'front-hatch-cover', [0.76, HATCH_HEIGHT, 0.035],
    [0, -HATCH_HEIGHT / 2, -0.0175],
    [materials.body, materials.body, materials.body, materials.body, interior, materials.front]);
  addBox(hatchMotion, 'front-hatch-handle', [0.12, 0.045, 0.04],
    [0, -HATCH_HEIGHT + 0.11, -0.055], materials.dark);

  for (const side of [-1, 1]) {
    // 固定凸块压住盖板外侧，关闭时形成阻止盖板外翻的限位。
    addBox(group, `front-hatch-stop-${side}`, [0.07, 0.06, 0.07],
      [side * 0.365, 0.28, -0.525], materials.dark);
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

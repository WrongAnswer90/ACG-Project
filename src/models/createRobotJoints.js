import * as THREE from 'three';
import { createHydraulicArm } from './createHydraulicArm.js';
import { createBoxGeometryWithWorldUV, createSocketRivetGeometry, applyTriplanarUV } from './createPbrMaterial.js';

const ARM_SCALE = 2;
// 按按钮时手臂伸出和收回的速度，越小越慢。
const BUTTON_ARM_SPEED = 5;
// 按按钮时头部转向按钮的速度，以及按完后头部摆回的速度（稍慢）。
const HEAD_LOOK_SPEED = 7;
const HEAD_RETURN_SPEED = 2;
// 头部转动最大角度限制（避免与车身穿模）。
const HEAD_MAX_YAW = THREE.MathUtils.degToRad(60);
const HEAD_MIN_PITCH = THREE.MathUtils.degToRad(-18);
const HEAD_MAX_PITCH = THREE.MathUtils.degToRad(26);

// 自然静止状态下的待机动作参数：头部间歇性偏转观察，手部保持持续的极细微呼吸摆动
export const idleMotionSettings = {
  enabled: true,
  minInterval: 4.0,     // 两次转头之间的最短间隔（秒）
  maxInterval: 9.0,     // 两次转头之间的最长间隔（秒）
  headDuration: 2.4,    // 转头观察总时间（含停顿 1~2 秒）
  headYawAmp: 0.15,     // 转头偏转幅度（弧度，约 8.5°）
  headRollAmp: 0.04,    // 轻微歪头幅度（弧度）
  armSwayFreq: 1.2,     // 手臂持续微摆频率（rad/s）
  armSwayAmp: 0.018,    // 手臂持续微摆幅度（弧度，约 1°）
  wristRollFreq: 0.9,   // 手腕持续微摇频率（rad/s）
  wristRollAmp: 0.045,  // 手腕持续微摇幅度（弧度，约 2.5°）
  fadeSpeed: 0.08,      // 进出待机状态的平滑过渡系数
};

export function createRobotJoints(materials) {
  const group = new THREE.Group();
  group.name = 'robot-articulation';
  const joints = [];
  const jointMotions = [];
  const colliders = [];
  const arms = [];
  const buttonTarget = new THREE.Vector3();
  const headTargetLocal = new THREE.Vector3();
  let pressingArm = null;
  let pressAmount = 0;
  let headLookYaw = 0;
  let headLookPitch = 0;
  let idleStrength = 1;
  let lastMotionTime = null;
  let idleCooldown = 3.0;
  let activeGesture = null;
  let lastGestureIndex = -1;

  function randomInterval() {
    const min = idleMotionSettings.minInterval;
    const max = Math.max(min, idleMotionSettings.maxInterval);
    return min + Math.random() * (max - min);
  }

  function pickNextGesture() {
    const dir = Math.random() < 0.5 ? 1 : -1;
    return { type: 'head-shake', dir, elapsed: 0, duration: idleMotionSettings.headDuration };
  }

  function addBox(parent, size, position, material, tileSize = 0.65) {
    const mesh = new THREE.Mesh(createBoxGeometryWithWorldUV(...size, tileSize), material);
    mesh.position.set(...position);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  function addJoint(parent, name, label, position, axis, min, max, initial = 0) {
    const pivot = new THREE.Group();
    pivot.name = name;
    pivot.position.set(...position);
    pivot.rotation[axis] = THREE.MathUtils.degToRad(initial);
    parent.add(pivot);
    joints.push({ name, label, pivot, axis, min, max });
    // 行驶振动叠加在手动关节角度之后，滑块仍控制原始姿态。
    const motion = new THREE.Group();
    pivot.add(motion);
    jointMotions.push({ name, motion, axis, phase: jointMotions.length * 1.7 });
    return motion;
  }

  function addHinge(parent, radius = 0.065) {
    const hinge = new THREE.Mesh(new THREE.SphereGeometry(radius, 12, 8), materials.dark);
    hinge.castShadow = true;
    hinge.receiveShadow = true;
    parent.add(hinge);
  }

  function addTelescopicSegment(parent, name, label, length, travel, radius, side) {
    const hydraulic = createHydraulicArm({ name, length, travel, radius, side, materials });
    hydraulic.group.scale.setScalar(ARM_SCALE);
    // 末端恢复单位缩放，使手腕和手部按各自尺寸建模。
    hydraulic.end.scale.setScalar(1 / ARM_SCALE);
    parent.add(hydraulic.group);
    // 手臂与手部共用一个长方体，手臂伸缩时同步调整长度和中心。
    const handAllowance = 0.38;
    const initialColliderLength = length * ARM_SCALE + handAllowance;
    const colliderObject = new THREE.Group();
    colliderObject.name = `${name}-collider`;
    colliderObject.position.y = -initialColliderLength / 2 + 0.04;
    parent.add(colliderObject);
    colliders.push({
      type: 'box', object: colliderObject,
      halfExtents: [0.12, initialColliderLength / 2, 0.16],
      resizeWithScale: true,
      arm: true,
    });
    let extension = 0;
    joints.push({
      name, label, pivot: hydraulic.slider, axis: 'y', min: -50, max: 100, unit: '%',
      getValue: () => extension,
      setValue(value) {
        extension = value;
        hydraulic.setExtension(value);
        const colliderLength = initialColliderLength + travel * ARM_SCALE * value / 100;
        colliderObject.position.y = -colliderLength / 2 + 0.04;
        colliderObject.scale.y = colliderLength / initialColliderLength;
      },
    });
    return hydraulic.end;
  }

  const headArmorMat = materials.headArmor ?? materials.trim;
  const headHoodMat = materials.headHood ?? materials.trim;
  const headDarkMat = materials.headDark ?? materials.dark;

  const neckYaw = addJoint(group, 'neck-yaw', '颈部左右', [0, 0.52, 0], 'y', -75, 75);
  // 云台圆形转盘底座
  const neckBase = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.13, 0.035, 24), headDarkMat);
  neckBase.position.y = 0.01;
  neckBase.castShadow = true;
  neckYaw.add(neckBase);
  const neckPitch = addJoint(neckYaw, 'neck-pitch', '颈部前后', [0, 0.03, 0], 'x', -18, 25, -6);
  // 短粗机械云台立柱与 U 形叉架
  addBox(neckPitch, [0.12, 0.09, 0.12], [0, 0.045, 0], headDarkMat, 0.25);
  for (const side of [-1, 1]) {
    addBox(neckPitch, [0.025, 0.09, 0.08], [side * 0.075, 0.08, 0], headHoodMat, 0.2);
  }
  const head = addJoint(neckPitch, 'head-pitch', '头部俯仰', [0, 0.115, 0], 'x', -20, 28, 6);
  const pitchAxle = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.21, 24), headDarkMat);
  pitchAxle.rotation.z = Math.PI / 2;
  pitchAxle.castShadow = true;
  head.add(pitchAxle);
  for (const side of [-1, 1]) {
    const gimbalCap = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.024, 20), headHoodMat);
    gimbalCap.rotation.z = Math.PI / 2;
    gimbalCap.position.set(side * 0.105, 0, 0);
    head.add(gimbalCap);
  }
  const headRoll = addJoint(head, 'head-roll', '头部侧倾', [0, 0, 0], 'z', -15, 15);
  headRoll.scale.setScalar(1.22 * 1.2);

  // 方案 B 侧视主体轮廓（Z-Y 平面，沿 X 挤压）：保留后脑勺右上角直角，仅保留底部微倒角
  function createConceptBBodyGeometry(width) {
    const shape = new THREE.Shape();
    shape.moveTo(-0.14, 0.01);  // 底部前缘
    shape.lineTo(0.14, 0.01);   // 底部平段
    shape.lineTo(0.24, 0.07);   // 后脑勺底部微斜坡
    shape.lineTo(0.24, 0.27);   // 后脑勺竖直直角到底（不削上角）
    shape.lineTo(-0.18, 0.27);  // 顶部平段到前额
    shape.lineTo(-0.22, 0.22);  // 前额微坡
    shape.lineTo(-0.22, 0.05);  // 正面竖直面
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: width,
      bevelEnabled: true,
      bevelThickness: 0.022,
      bevelSize: 0.018,
      bevelSegments: 1,
    });
    geo.translate(0, 0, -width / 2);
    geo.rotateY(-Math.PI / 2);
    return applyTriplanarUV(geo, 0.55);
  }

  // 图 3 样式的一体化倾斜遮光罩：顶面斜前伸，左右两侧为顺滑连接的三角/梯形护翼
  function createVisorHoodGeometry() {
    const xBack = 0.265;
    const xFront = 0.265;
    const zBack = -0.18;
    const zFrontTop = -0.34;
    const zFrontBot = -0.32;
    const yTopBack = 0.285;
    const yTopFront = 0.255;
    const yBotBack = 0.07;
    const thick = 0.024;

    const pos = [];
    function quad(a, b, c, d) {
      pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    }
    function tri(a, b, c) {
      pos.push(...a, ...b, ...c);
    }

    // 外顶面 + 内顶面 + 前檐厚度面
    const otL = [-xBack, yTopBack, zBack], otR = [xBack, yTopBack, zBack];
    const ofL = [-xFront, yTopFront, zFrontTop], ofR = [xFront, yTopFront, zFrontTop];
    const itL = [-xBack + thick, yTopBack - thick, zBack], itR = [xBack - thick, yTopBack - thick, zBack];
    const ifL = [-xFront + thick, yTopFront - thick, zFrontBot], ifR = [xFront - thick, yTopFront - thick, zFrontBot];

    quad(otL, otR, ofR, ofL);
    quad(ifL, ifR, itR, itL);
    quad(ofL, ofR, ifR, ifL);

    // 左右两侧三角斜翼（从顶部前檐斜向下连接回机身正面下沿）
    const obL = [-xBack, yBotBack, zBack], obR = [xBack, yBotBack, zBack];
    const ibL = [-xBack + thick, yBotBack + thick * 0.5, zBack], ibR = [xBack - thick, yBotBack + thick * 0.5, zBack];

    // 左侧外三角 & 内三角 & 前斜边厚度
    tri(otL, ofL, obL);
    tri(itL, ibL, ifL);
    quad(ofL, ifL, ibL, obL);

    // 右侧外三角 & 内三角 & 前斜边厚度
    tri(otR, obR, ofR);
    tri(itR, ifR, ibR);
    quad(ofR, obR, ibR, ifR);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    return applyTriplanarUV(geo, 0.5);
  }

  const headPod = new THREE.Mesh(
    createConceptBBodyGeometry(0.50),
    headArmorMat,
  );
  headPod.name = 'head-camera-pod';
  headPod.position.set(0, 0.02, 0);
  headPod.castShadow = true;
  headPod.receiveShadow = true;
  headRoll.add(headPod);

  // 图 3 一体化遮光帽檐罩
  const visorHood = new THREE.Mesh(createVisorHoodGeometry(), headHoodMat);
  visorHood.name = 'head-visor-hood';
  visorHood.castShadow = true;
  visorHood.receiveShadow = true;
  headRoll.add(visorHood);

  // 正面深陷暗色装甲镜头框
  addBox(headRoll, [0.47, 0.175, 0.045], [0, 0.145, -0.238], headDarkMat, 0.3);

  // 底部环抱式暗色腰带与云台托座
  addBox(headRoll, [0.56, 0.048, 0.14], [0, 0.042, 0.04], headDarkMat, 0.3);
  addBox(headRoll, [0.34, 0.032, 0.22], [0, 0.015, 0], headDarkMat, 0.25);

  // 图 5 样式：顶部 4 根圆筒线组成的矩形护架，四角向下弯曲插入车顶
  const rivetMat = materials.rivet ?? materials.dark;
  const headRivetGeo = createSocketRivetGeometry(0.01, 0.0048, 0.008, 16);
  const rx = 0.185;
  const rzF = -0.14;
  const rzB = 0.16;
  const ryTop = 0.338;
  const ryBase = 0.278;

  // 4 个角弯曲插入顶面的圆管弯头 + 转角封口球节 + 4 条水平圆筒边
  const cornerCoords = [
    [-rx, rzF], [rx, rzF], [rx, rzB], [-rx, rzB],
  ];
  const cornerSphereGeo = new THREE.SphereGeometry(0.0132, 12, 10);
  for (const [cx, cz] of cornerCoords) {
    const sz = Math.sign(cz);
    const legCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(cx, ryBase, cz + sz * 0.025),
      new THREE.Vector3(cx, ryTop - 0.012, cz + sz * 0.014),
      new THREE.Vector3(cx, ryTop, cz),
    ]);
    const leg = new THREE.Mesh(new THREE.TubeGeometry(legCurve, 12, 0.013, 10, false), headDarkMat);
    leg.castShadow = true;
    headRoll.add(leg);

    const cornerCap = new THREE.Mesh(cornerSphereGeo, headDarkMat);
    cornerCap.position.set(cx, ryTop, cz);
    cornerCap.castShadow = true;
    headRoll.add(cornerCap);
  }
  const barLenX = rx * 2;
  const barLenZ = rzB - rzF;
  const barGeoX = new THREE.CylinderGeometry(0.013, 0.013, barLenX, 12).rotateZ(Math.PI / 2);
  const barGeoZ = new THREE.CylinderGeometry(0.013, 0.013, barLenZ, 12).rotateX(Math.PI / 2);
  for (const bz of [rzF, rzB]) {
    const bar = new THREE.Mesh(barGeoX, headDarkMat);
    bar.position.set(0, ryTop, bz);
    bar.castShadow = true;
    headRoll.add(bar);
  }
  for (const bx of [-rx, rx]) {
    const bar = new THREE.Mesh(barGeoZ, headDarkMat);
    bar.position.set(bx, ryTop, (rzF + rzB) / 2);
    bar.castShadow = true;
    headRoll.add(bar);
  }

  for (const side of [-1, 1]) {
    // 侧面突出装甲块 + 尾部线缆接头 + 前侧散热鳍片组
    addBox(headRoll, [0.042, 0.13, 0.16], [side * 0.276, 0.145, 0.07], headArmorMat, 0.25);
    const plug = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.036, 16), headDarkMat);
    plug.rotation.z = Math.PI / 2;
    plug.position.set(side * 0.295, 0.155, 0.12);
    headRoll.add(plug);

    addBox(headRoll, [0.026, 0.115, 0.13], [side * 0.272, 0.14, -0.085], headDarkMat, 0.2);
    for (let fin = 0; fin < 5; fin += 1) {
      addBox(headRoll, [0.018, 0.095, 0.012], [side * 0.286, 0.14, -0.132 + fin * 0.023], headHoodMat, 0.1);
    }

    // 侧面铆钉
    for (const [ry, rz] of [[0.21, -0.16], [0.07, -0.16], [0.21, 0.20], [0.09, 0.20]]) {
      const r = new THREE.Mesh(headRivetGeo, rivetMat);
      r.position.set(side * 0.275, ry, rz);
      r.rotation.z = side < 0 ? Math.PI / 2 : -Math.PI / 2;
      headRoll.add(r);
    }
  }

  // 大尺寸紧密排列的双圆柱长焦镜头筒
  const outerBarrelGeo = new THREE.CylinderGeometry(0.084, 0.092, 0.09, 32);
  const midRingGeo = new THREE.CylinderGeometry(0.076, 0.08, 0.026, 28);
  const innerRimGeo = new THREE.CylinderGeometry(0.066, 0.07, 0.03, 28);
  const lensGlassGeo = new THREE.SphereGeometry(0.061, 32, 24);
  const pupilRingGeo = new THREE.TorusGeometry(0.034, 0.0055, 8, 24);
  for (const side of [-1, 1]) {
    const lx = side * 0.112;
    const ly = 0.145;

    const barrel = new THREE.Mesh(outerBarrelGeo, headDarkMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(lx, ly, -0.275);
    barrel.castShadow = true;
    barrel.receiveShadow = true;
    headRoll.add(barrel);

    const midRing = new THREE.Mesh(midRingGeo, headHoodMat);
    midRing.rotation.x = Math.PI / 2;
    midRing.position.set(lx, ly, -0.312);
    headRoll.add(midRing);

    const innerRim = new THREE.Mesh(innerRimGeo, headDarkMat);
    innerRim.rotation.x = Math.PI / 2;
    innerRim.position.set(lx, ly, -0.326);
    headRoll.add(innerRim);

    const glass = new THREE.Mesh(lensGlassGeo, materials.eye);
    glass.scale.set(1, 1, 0.36);
    glass.position.set(lx, ly, -0.322);
    headRoll.add(glass);

    const pupil = new THREE.Mesh(pupilRingGeo, headDarkMat);
    pupil.position.set(lx, ly, -0.314);
    headRoll.add(pupil);
  }

  // 两镜中间上方琥珀色状态指示灯
  const ledMaterial = new THREE.MeshStandardMaterial({
    color: 0xffaa33,
    emissive: 0xd97706,
    emissiveIntensity: 1.5,
    roughness: 0.25,
  });
  const statusLed = new THREE.Mesh(new THREE.SphereGeometry(0.011, 12, 8), ledMaterial);
  statusLed.position.set(0, 0.212, -0.256);
  headRoll.add(statusLed);

  for (const [side, prefix, label] of [[-1, 'left', '左'], [1, 'right', '右']]) {
    // 圆形肩座固定在身体侧面，肩关节在其外侧转动。
    const shoulderPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.025, 48), materials.dark);
    shoulderPlate.name = `${prefix}-shoulder-plate`;
    shoulderPlate.rotation.z = Math.PI / 2;
    shoulderPlate.position.set(side * 0.5125, 0.34, 0.08);
    shoulderPlate.castShadow = true;
    shoulderPlate.receiveShadow = true;
    group.add(shoulderPlate);
    const shoulderCenter = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.145, 0.005, 48), materials.trim);
    shoulderCenter.name = `${prefix}-shoulder-center`;
    shoulderCenter.rotation.z = Math.PI / 2;
    shoulderCenter.position.set(side * 0.5275, 0.34, 0.08);
    shoulderCenter.castShadow = true;
    shoulderCenter.receiveShadow = true;
    group.add(shoulderCenter);
    const shoulderBoltGeometry = createSocketRivetGeometry(0.016, 0.0078, 0.01, 20);
    for (const [y, z] of [[0.11, 0], [-0.11, 0], [0, 0.11], [0, -0.11]]) {
      const bolt = new THREE.Mesh(shoulderBoltGeometry, materials.rivet ?? materials.dark);
      bolt.rotation.z = side < 0 ? Math.PI / 2 : -Math.PI / 2;
      bolt.position.set(side * 0.534, 0.34 + y, 0.08 + z);
      bolt.castShadow = true;
      group.add(bolt);
    }
    const shoulder = addJoint(
      group, `${prefix}-shoulder-pitch`, `${label}肩前后`,
      [side * 0.62, 0.34, 0.08], 'x', 60, 180, 60,
    );
    const shoulderAxle = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.115, 32), materials.trim);
    shoulderAxle.name = `${prefix}-shoulder-axle`;
    shoulderAxle.rotation.z = Math.PI / 2;
    shoulderAxle.position.x = -side * 0.0425;
    shoulderAxle.castShadow = true;
    shoulderAxle.receiveShadow = true;
    shoulder.add(shoulderAxle);
    const shoulderSpread = addJoint(
      shoulder, `${prefix}-shoulder-spread`, `${label}肩侧抬`,
      [0, 0, 0], 'z', side < 0 ? -90 : -2, side < 0 ? 2 : 90, 0,
    );
    const armEnd = addTelescopicSegment(
      shoulderSpread, `${prefix}-arm-extension`, `${label}手臂伸缩`, 0.4, 0.16, 0.055, side,
    );
    arms.push({ side, shoulder, shoulderSpread, extension: joints.at(-1) });
    // 手腕连接处 3D 金属轴环
    addBox(armEnd, [0.135, 0.022, 0.18], [0, 0.011, 0], materials.dark, 0.2);
    const wrist = addJoint(
      armEnd, `${prefix}-wrist-pitch`, `${label}腕俯仰`, [0, 0, 0], 'x', -70, 70, 0,
    );
    const wristRoll = addJoint(
      wrist, `${prefix}-wrist-roll`, `${label}腕旋转`, [0, 0, 0], 'y', -180, 180, 90,
    );
    addBox(wristRoll, [0.16, 0.075, 0.11], [0, -0.0375, 0], materials.trim);
    const fingers = [];
    for (const fingerSide of [-1, 1]) {
      // 腕部旋转 90 度后，正侧夹爪位于上方。
      const fingerDepth = fingerSide > 0 ? 0.25 : 0.075;
      const tipDepth = fingerSide > 0 ? 0.25 : 0.065;
      const base = new THREE.Group();
      base.name = `${prefix}-finger-${fingerSide}-base`;
      base.position.set(fingerSide * 0.055, -0.07, 0);
      wristRoll.add(base);
      const knuckle = new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.027, fingerDepth + 0.025, 20), materials.dark);
      knuckle.rotation.x = Math.PI / 2;
      knuckle.castShadow = true;
      base.add(knuckle);
      addBox(base, [0.048, 0.12, fingerDepth], [0, -0.06, 0], materials.trim);
      const tip = new THREE.Group();
      tip.name = `${prefix}-finger-${fingerSide}-tip`;
      tip.position.y = -0.12;
      base.add(tip);
      const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, tipDepth + 0.02, 20), materials.dark);
      hinge.rotation.x = Math.PI / 2;
      hinge.castShadow = true;
      tip.add(hinge);
      addBox(tip, [0.04, 0.14, tipDepth], [0, -0.07, 0], materials.trim);
      addBox(tip, [0.008, 0.105, tipDepth - 0.015], [-fingerSide * 0.024, -0.075, 0], materials.dark);
      fingers.push({ side: fingerSide, base, tip });
    }
    let grip = 0;
    joints.push({
      name: `${prefix}-grip`, label: `${label}手抓握`, pivot: wristRoll, axis: 'z',
      min: 0, max: 100, unit: '%', getValue: () => grip,
      setValue(value) {
        grip = value;
        for (const finger of fingers) {
          finger.base.rotation.z = finger.side * THREE.MathUtils.degToRad(25 - value * 0.3);
          finger.tip.rotation.z = finger.side * THREE.MathUtils.degToRad(-12 - value * 0.18);
        }
      },
    });
    joints.at(-1).setValue(0);
  }

  let armAtMaxReach = false;

  return {
    group,
    joints,
    colliders,
    updateButtonPress(target, amount, deltaTime, limitExtension, hand, lookTarget = null) {
      if (lookTarget) {
        group.updateWorldMatrix(true, true);
        headTargetLocal.copy(lookTarget);
        group.worldToLocal(headTargetLocal);
        const dx = headTargetLocal.x;
        const dz = headTargetLocal.z;
        const dy = headTargetLocal.y - 0.665;
        const horiz = Math.max(Math.hypot(dx, dz), 0.001);
        const neckYawJoint = joints.find(joint => joint.name === 'neck-yaw');
        const headPitchJoint = joints.find(joint => joint.name === 'head-pitch');
        const baseYaw = neckYawJoint ? neckYawJoint.pivot.rotation.y : 0;
        const basePitch = headPitchJoint ? headPitchJoint.pivot.rotation.x : 0;
        const targetYaw = THREE.MathUtils.clamp(
          Math.atan2(-dx, -dz) - baseYaw,
          -HEAD_MAX_YAW - baseYaw,
          HEAD_MAX_YAW - baseYaw,
        );
        const targetPitch = THREE.MathUtils.clamp(
          Math.atan2(dy, horiz) - basePitch,
          HEAD_MIN_PITCH - basePitch,
          HEAD_MAX_PITCH - basePitch,
        );
        headLookYaw = THREE.MathUtils.damp(headLookYaw, targetYaw, HEAD_LOOK_SPEED, deltaTime);
        headLookPitch = THREE.MathUtils.damp(headLookPitch, targetPitch, HEAD_LOOK_SPEED, deltaTime);
      } else {
        headLookYaw = THREE.MathUtils.damp(headLookYaw, 0, HEAD_RETURN_SPEED, deltaTime);
        headLookPitch = THREE.MathUtils.damp(headLookPitch, 0, HEAD_RETURN_SPEED, deltaTime);
        if (Math.abs(headLookYaw) < 0.0005) headLookYaw = 0;
        if (Math.abs(headLookPitch) < 0.0005) headLookPitch = 0;
      }
      neckYaw.rotation.y += headLookYaw;
      head.rotation.x += headLookPitch;

      if (target && !pressingArm) {
        group.updateWorldMatrix(true, true);
        pressingArm = arms.find(arm => arm.side === (hand === 'right' ? 1 : -1));
        pressingArm.restExtension = pressingArm.extension.getValue();
      }
      pressAmount = THREE.MathUtils.damp(pressAmount, target ? amount : 0, BUTTON_ARM_SPEED, deltaTime);
      if (!pressingArm) {
        armAtMaxReach = false;
        return;
      }
      if (target) pressingArm.target = target.clone();
      const arm = pressingArm;
      group.updateWorldMatrix(true, true);
      buttonTarget.copy(arm.target);
      group.worldToLocal(buttonTarget);
      buttonTarget.sub(arm.shoulder.parent.position);
      const length = Math.max(buttonTarget.length(), 0.001);
      const pitch = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(Math.atan2(-buttonTarget.z, -buttonTarget.y)), 15, 180);
      const spread = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(buttonTarget.x / length, -1, 1))), arm.side < 0 ? -90 : -2, arm.side < 0 ? 2 : 90);
      const pitchJoint = joints.find(joint => joint.name === `${arm.side < 0 ? 'left' : 'right'}-shoulder-pitch`);
      const spreadJoint = joints.find(joint => joint.name === `${arm.side < 0 ? 'left' : 'right'}-shoulder-spread`);
      arm.shoulder.rotation.x += pressAmount * (THREE.MathUtils.degToRad(pitch) - pitchJoint.pivot.rotation.x);
      arm.shoulderSpread.rotation.z += pressAmount * (THREE.MathUtils.degToRad(spread) - spreadJoint.pivot.rotation.z);
      const extension = THREE.MathUtils.clamp((length - 1.05) / 0.32 * 100, -50, 100);
      const requestedExtension = THREE.MathUtils.lerp(arm.restExtension, extension, pressAmount);
      const appliedExtension = limitExtension(arm.extension, requestedExtension);
      arm.extension.setValue(appliedExtension);
      armAtMaxReach = Boolean(
        target
        && pressAmount >= 0.94
        && (appliedExtension >= 97.5 || (requestedExtension - appliedExtension) > 1.5 || Math.abs(appliedExtension - extension) < 0.8),
      );
      if (!target && pressAmount < 0.001) {
        pressingArm = null;
        pressAmount = 0;
        armAtMaxReach = false;
      }
    },
    get buttonPressActive() { return pressingArm !== null; },
    get buttonPressAtMaxReach() { return armAtMaxReach; },
    setGrip(hand, targetValue, deltaTime) {
      const joint = joints.find(item => item.name === `${hand}-grip`);
      if (!joint) return;
      const next = THREE.MathUtils.damp(joint.getValue(), targetValue, 12, deltaTime);
      joint.setValue(Math.abs(next - targetValue) < 0.2 ? targetValue : next);
    },
    updateMotion(time, strength, driveHeadYaw = 0, wakePose = null, bodyLowerFactor = 0) {
      const dt = lastMotionTime === null ? 0 : THREE.MathUtils.clamp(time - lastMotionTime, 0, 0.1);
      lastMotionTime = time;

      const isIdle = !wakePose && idleMotionSettings.enabled && !pressingArm && pressAmount < 0.01
        && Math.abs(headLookYaw) < 0.01 && Math.abs(headLookPitch) < 0.01
        && Math.abs(driveHeadYaw) < 0.01 && strength < 0.04;
      idleStrength = THREE.MathUtils.lerp(idleStrength, isIdle ? 1 : 0, idleMotionSettings.fadeSpeed);

      if (!isIdle) {
        activeGesture = null;
        idleCooldown = randomInterval();
      } else if (activeGesture) {
        activeGesture.elapsed += dt;
        if (activeGesture.elapsed >= activeGesture.duration) {
          activeGesture = null;
          idleCooldown = randomInterval();
        }
      } else {
        idleCooldown -= dt;
        if (idleCooldown <= 0) {
          activeGesture = pickNextGesture();
        }
      }

      // 头部采用间歇性“偏转 -> 停顿 -> 回正”；手部采用连续极细微的摆动与手腕微摇
      let headYaw = 0;
      let headRoll = 0;
      if (activeGesture && idleStrength > 0.001) {
        const p = THREE.MathUtils.clamp(activeGesture.elapsed / activeGesture.duration, 0, 1);
        let hold = 1;
        if (p < 0.2) {
          const t = p / 0.2;
          hold = t * t * (3 - 2 * t);
        } else if (p > 0.78) {
          const t = (1 - p) / 0.22;
          hold = t * t * (3 - 2 * t);
        }
        headYaw = activeGesture.dir * idleMotionSettings.headYawAmp * hold;
        headRoll = activeGesture.dir * idleMotionSettings.headRollAmp * hold;
      }

      const leftArm = idleMotionSettings.armSwayAmp * Math.sin(time * idleMotionSettings.armSwayFreq);
      const rightArm = idleMotionSettings.armSwayAmp * Math.sin(time * idleMotionSettings.armSwayFreq + Math.PI * 0.85);
      const leftWrist = idleMotionSettings.wristRollAmp * Math.sin(time * idleMotionSettings.wristRollFreq + 0.4);
      const rightWrist = idleMotionSettings.wristRollAmp * Math.sin(time * idleMotionSettings.wristRollFreq + 2.1);

      for (const { name, motion, axis, phase } of jointMotions) {
        let angle = strength * 0.008 * (
          Math.sin(time * 61 + phase) * 0.7
          + Math.sin(time * 89 + phase * 0.6) * 0.3
        );
        if (name === 'neck-yaw') {
          angle += driveHeadYaw;
        }
        if (wakePose) {
          const shiver = wakePose.shiver ?? 0;
          if (name === 'neck-yaw') angle += (wakePose.neckYaw ?? 0) + shiver * 0.6;
          else if (name === 'neck-pitch') angle += (wakePose.neckPitch ?? 0) + shiver * 0.5;
          else if (name === 'head-pitch') angle += (wakePose.headPitch ?? 0);
          else if (name === 'head-roll') angle += (wakePose.headRoll ?? 0) + shiver * 0.8;
          else if (name === 'left-shoulder-pitch') angle += (wakePose.armPitch ?? 0) + shiver * 0.4;
          else if (name === 'right-shoulder-pitch') angle += (wakePose.armPitch ?? 0) - shiver * 0.4;
        }
        if (bodyLowerFactor > 0.001 && !pressingArm && pressAmount < 0.01) {
          if (name === 'left-shoulder-pitch' || name === 'right-shoulder-pitch') angle += bodyLowerFactor * 0.32;
        }
        if (idleStrength > 0.001) {
          if (name === 'neck-yaw') angle += idleStrength * headYaw;
          else if (name === 'head-roll') angle += idleStrength * headRoll;
          else if (name === 'left-shoulder-pitch') angle += idleStrength * leftArm;
          else if (name === 'right-shoulder-pitch') angle += idleStrength * rightArm;
          else if (name === 'left-wrist-roll') angle += idleStrength * leftWrist;
          else if (name === 'right-wrist-roll') angle += idleStrength * rightWrist;
        }
        motion.rotation[axis] = angle;
      }
    },
    setJointAngle(name, degrees) {
      const joint = joints.find((item) => item.name === name);
      if (!joint || !Number.isFinite(degrees)) {
        return;
      }
      const value = THREE.MathUtils.clamp(degrees, joint.min, joint.max);
      if (joint.setValue) {
        joint.setValue(value);
      } else {
        joint.pivot.rotation[joint.axis] = THREE.MathUtils.degToRad(value);
      }
    },
  };
}

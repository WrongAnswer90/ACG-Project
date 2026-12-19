import * as THREE from 'three';
import { createRobotBody } from './createRobotBody.js';
import { createRobotJoints } from './createRobotJoints.js';
import { createTrack } from './createTrack.js';
import { createRobotPbrMaterial, createBoxGeometryWithWorldUV, applyTriplanarUV } from './createPbrMaterial.js';
import { getOilPuddleTexture } from '../systems/createOilTrackSystem.js';

const TRACK_SCALE = 0.28;
const TRACK_HALF_SPACING = 0.49;
const BODY_SCALE = 0.72;
const BODY_HEIGHT_OFFSET = 0.12;

export function createCorpseMaterials() {
  return {
    corpseHull: createRobotPbrMaterial('envCorpseRust'),
    rustHeavy: createRobotPbrMaterial('gearRust2'),
    rustDark: createRobotPbrMaterial('gearRust4'),
    rustMid: createRobotPbrMaterial('gearRust'),
    rustWall: createRobotPbrMaterial('envRustWall'),
    corrodedDark: createRobotPbrMaterial('headDark'),
    corrodedPipe: createRobotPbrMaterial('envPipeMetal'),
    deadEye: new THREE.MeshStandardMaterial({
      color: 0x0b0d0f,
      roughness: 0.78,
      metalness: 0.25,
    }),
    oilPuddle: new THREE.MeshStandardMaterial({
      color: 0x090807,
      alphaMap: getOilPuddleTexture(),
      roughness: 0.12,
      metalness: 0.22,
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  };
}

function corrodeTrack(trackGroup, mats) {
  let idx = 0;
  trackGroup.traverse((child) => {
    if (!child.isMesh) return;
    child.material = idx % 3 === 0 ? mats.rustHeavy : (idx % 3 === 1 ? mats.rustDark : mats.corrodedDark);
    child.castShadow = true;
    child.receiveShadow = true;
    idx += 1;
  });
}

function buildRobotCore(mats) {
  const bodyAssembly = createRobotBody({
    body: mats.corpseHull,
    back: mats.rustHeavy,
    topDeck: mats.rustMid,
    frontFrame: mats.rustDark,
    front: mats.corpseHull,
    trim: mats.rustDark,
    dark: mats.corrodedDark,
    rivet: mats.rustDark,
  });
  const body = bodyAssembly.group;
  body.scale.setScalar(BODY_SCALE);
  body.position.y = BODY_HEIGHT_OFFSET;

  const articulation = createRobotJoints({
    body: mats.corpseHull,
    arm: mats.corpseHull,
    trim: mats.rustDark,
    dark: mats.corrodedDark,
    rivet: mats.rustDark,
    eye: mats.deadEye,
    headArmor: mats.rustHeavy,
    headHood: mats.rustDark,
    headDark: mats.corrodedDark,
  });
  articulation.group.scale.setScalar(BODY_SCALE);
  articulation.group.position.y = BODY_HEIGHT_OFFSET;

  return { bodyAssembly, body, articulation };
}

function addOilPuddle(parent, oilPuddleSpecs, x, z, radius, mats, seed = 0) {
  const sx = 1.0 + Math.sin(seed) * 0.25;
  const sz = 0.85 + Math.cos(seed * 1.7) * 0.22;
  const puddleGeo = new THREE.PlaneGeometry(radius * 2, radius * 2);
  puddleGeo.rotateX(-Math.PI / 2);
  const puddle = new THREE.Mesh(puddleGeo, mats.oilPuddle);
  puddle.position.set(x, 0.004, z);
  puddle.rotation.y = seed * 0.9;
  puddle.scale.set(sx, 1, sz);
  puddle.receiveShadow = true;
  puddle.castShadow = false;
  puddle.renderOrder = 1;
  parent.add(puddle);
  oilPuddleSpecs.push({ x, z, rx: radius * sx * 0.68, rz: radius * sz * 0.68, strength: 1.0 });
}

function addDebrisShards(parent, mats, items) {
  for (const [x, y, z, w, h, d, rx, ry, rz, matKey] of items) {
    const mesh = new THREE.Mesh(
      createBoxGeometryWithWorldUV(w, h, d, 0.4),
      mats[matKey] ?? mats.rustHeavy,
    );
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
  }
}

/**
 * 构建严重锈蚀、扭曲破损的报废同类机器人残骸（复用主角几何结构以保持一眼辨识）。
 * 支持 4 种姿态变体：'collapsed' | 'slumped' | 'crushed' | 'overturned'
 */
export function createDerelictRobot(variant = 'collapsed', sharedMats = null) {
  const mats = sharedMats ?? createCorpseMaterials();
  const group = new THREE.Group();
  group.name = `derelict-robot-${variant}`;
  // 地面油洼与散落小碎屑留在 staticGroup 中，尸体被推走后油渍仍留在原地
  const staticGroup = new THREE.Group();
  staticGroup.name = `derelict-static-${variant}`;
  const oilPuddleSpecs = [];
  const occluderMeshes = [];

  const { bodyAssembly, body, articulation } = buildRobotCore(mats);
  const rig = new THREE.Group();
  rig.name = `${variant}-rig`;
  rig.add(body, articulation.group);
  group.add(rig);

  const leftTrack = createTrack();
  const rightTrack = createTrack();
  corrodeTrack(leftTrack.group, mats);
  corrodeTrack(rightTrack.group, mats);
  leftTrack.group.scale.setScalar(TRACK_SCALE);
  rightTrack.group.scale.setScalar(TRACK_SCALE);
  leftTrack.group.position.copy(leftTrack.mountPoint).multiplyScalar(-TRACK_SCALE);
  rightTrack.group.position.copy(rightTrack.mountPoint).multiplyScalar(-TRACK_SCALE);

  const setJoint = (name, deg) => articulation.setJointAngle(name, deg);
  const setHatch = (deg) => {
    const clamped = THREE.MathUtils.clamp(-Math.abs(deg), bodyAssembly.joint.min, bodyAssembly.joint.max);
    bodyAssembly.joint.pivot.rotation[bodyAssembly.joint.axis] = THREE.MathUtils.degToRad(clamped);
    bodyAssembly.syncHatch();
  };

  let colliderSize = [1.5, 1.0, 1.3];

  if (variant === 'collapsed') {
    // 侧翻倒地、右履带与右臂崩断脱落、前舱门弹开、颈部严重扭曲
    rig.position.set(0, 0.34, 0);
    rig.rotation.set(THREE.MathUtils.degToRad(14), 0, THREE.MathUtils.degToRad(38));

    leftTrack.group.position.set(-TRACK_HALF_SPACING, 0.24, 0.08);
    leftTrack.group.rotation.set(0.08, 0.14, 0.42);
    rig.add(leftTrack.group);

    // 脱落的右履带平躺在旁
    rightTrack.group.position.set(0.68, 0.14, 0.24);
    rightTrack.group.rotation.set(0.1, -0.82, Math.PI * 0.44);
    group.add(rightTrack.group);

    // 前舱门半弹开
    setHatch(42);

    // 颈部扭断歪斜，左臂反折
    setJoint('neck-yaw', 55);
    setJoint('neck-pitch', -18);
    setJoint('head-pitch', -20);
    setJoint('head-roll', 15);
    setJoint('left-shoulder-pitch', -55);
    setJoint('left-shoulder-spread', 28);
    setJoint('left-wrist-pitch', 18);

    // 隐藏主体右臂，替换为掉落在地的断臂残件
    const rightShoulder = articulation.group.getObjectByName('right-shoulder-pitch');
    if (rightShoulder) rightShoulder.visible = false;
    const severedArm = new THREE.Mesh(
      createBoxGeometryWithWorldUV(0.16, 0.14, 0.62, 0.35),
      mats.corpseHull,
    );
    severedArm.position.set(0.54, 0.07, -0.44);
    severedArm.rotation.set(0.05, 0.62, 0.18);
    severedArm.castShadow = true;
    severedArm.receiveShadow = true;
    group.add(severedArm);

    // 散落锈蚀碎板与弯管（留在地面静态组）
    addOilPuddle(staticGroup, oilPuddleSpecs, 0.18, 0.1, 0.92, mats, 1.1);
    addDebrisShards(staticGroup, mats, [
      [0.42, 0.03, -0.28, 0.32, 0.04, 0.24, 0, 0.5, 0.08, 'rustHeavy'],
      [-0.55, 0.03, 0.52, 0.26, 0.03, 0.18, 0.04, -0.4, 0.12, 'corpseHull'],
      [0.25, 0.05, 0.68, 0.12, 0.08, 0.42, 0.1, 0.9, 0.1, 'corrodedPipe'],
    ]);
    colliderSize = [1.65, 0.92, 1.35];
  } else if (variant === 'slumped') {
    // 瘫坐在墙边/柱旁、低头垂臂断电状态
    rig.position.set(0, 0.44, 0);
    rig.rotation.set(THREE.MathUtils.degToRad(-20), 0, THREE.MathUtils.degToRad(10));

    leftTrack.group.position.set(-TRACK_HALF_SPACING, 0.22, 0.1);
    rightTrack.group.position.set(TRACK_HALF_SPACING, 0.22, -0.06);
    leftTrack.group.rotation.set(-0.08, 0.16, 0.06);
    rightTrack.group.rotation.set(-0.06, -0.18, -0.08);
    group.add(leftTrack.group, rightTrack.group);

    setHatch(18);

    setJoint('neck-yaw', -24);
    setJoint('neck-pitch', 24);
    setJoint('head-pitch', 26);
    setJoint('head-roll', -12);
    setJoint('left-shoulder-pitch', 58);
    setJoint('right-shoulder-pitch', 58);
    setJoint('left-wrist-pitch', 25);
    setJoint('right-wrist-pitch', 22);

    addOilPuddle(staticGroup, oilPuddleSpecs, 0.05, -0.12, 0.85, mats, 2.7);
    addDebrisShards(staticGroup, mats, [
      [-0.45, 0.025, -0.58, 0.28, 0.04, 0.2, 0, 0.7, 0, 'rustDark'],
      [0.52, 0.025, 0.48, 0.2, 0.03, 0.15, 0, -0.8, 0.06, 'rustMid'],
    ]);
    colliderSize = [1.35, 1.15, 1.25];
  } else if (variant === 'crushed') {
    // 被倒塌的重型锈蚀工字钢梁斜压砸毁
    rig.position.set(0, 0.34, 0);
    rig.rotation.set(THREE.MathUtils.degToRad(16), 0, THREE.MathUtils.degToRad(-26));

    leftTrack.group.position.set(-TRACK_HALF_SPACING - 0.12, 0.2, 0.04);
    leftTrack.group.rotation.set(0.08, 0.22, THREE.MathUtils.degToRad(18));
    rightTrack.group.position.set(TRACK_HALF_SPACING + 0.1, 0.2, -0.06);
    rightTrack.group.rotation.set(-0.08, -0.26, THREE.MathUtils.degToRad(-18));
    group.add(leftTrack.group, rightTrack.group);

    setHatch(32);

    setJoint('neck-yaw', -62);
    setJoint('head-roll', 15);
    setJoint('head-pitch', 18);
    setJoint('left-shoulder-pitch', -72);
    setJoint('left-shoulder-spread', 16);
    setJoint('right-shoulder-pitch', 26);

    // 斜压在躯干上的弯曲/断裂重型锈蚀工字钢
    const beamGroup = new THREE.Group();
    const beamLen = 2.75;
    const web = new THREE.Mesh(createBoxGeometryWithWorldUV(beamLen, 0.22, 0.08, 1.2), mats.rustWall);
    const topFlange = new THREE.Mesh(createBoxGeometryWithWorldUV(beamLen, 0.05, 0.26, 1.2), mats.rustHeavy);
    topFlange.position.y = 0.11;
    const botFlange = topFlange.clone();
    botFlange.position.y = -0.11;
    for (const part of [web, topFlange, botFlange]) {
      part.castShadow = true;
      part.receiveShadow = true;
      beamGroup.add(part);
      occluderMeshes.push(part);
    }
    beamGroup.position.set(0.18, 0.56, 0.02);
    beamGroup.rotation.set(0.12, 0.42, -0.32);
    group.add(beamGroup);

    addOilPuddle(staticGroup, oilPuddleSpecs, -0.1, 0.08, 1.05, mats, 4.3);
    addDebrisShards(staticGroup, mats, [
      [-0.78, 0.04, -0.45, 0.34, 0.06, 0.26, 0.12, 0.4, -0.08, 'rustWall'],
      [0.85, 0.03, 0.42, 0.22, 0.04, 0.28, 0, -0.5, 0.1, 'rustDark'],
      [-0.35, 0.025, 0.72, 0.18, 0.03, 0.14, 0, 1.1, 0, 'corpseHull'],
    ]);
    colliderSize = [2.2, 1.0, 1.6];
  } else if (variant === 'powered-down') {
    // 完整无缺失但严重锈蚀、彻底断电的同类机器人（直立停靠在废弃充电站上）
    rig.position.set(0, 0.36, 0);
    rig.rotation.set(THREE.MathUtils.degToRad(-11), 0, THREE.MathUtils.degToRad(3));

    leftTrack.group.position.set(-TRACK_HALF_SPACING, 0.24, 0);
    rightTrack.group.position.set(TRACK_HALF_SPACING, 0.24, 0);
    leftTrack.group.rotation.set(0, 0, 0);
    rightTrack.group.rotation.set(0, 0, 0);
    group.add(leftTrack.group, rightTrack.group);

    setHatch(4);

    // 断电垂头、双臂无力下垂（绕 X 轴负角为低头朝 -Z）
    setJoint('neck-yaw', -8);
    setJoint('neck-pitch', -18);
    setJoint('head-pitch', -20);
    setJoint('head-roll', 6);
    setJoint('left-shoulder-pitch', 24);
    setJoint('right-shoulder-pitch', 26);
    setJoint('left-wrist-pitch', 14);
    setJoint('right-wrist-pitch', 16);

    addOilPuddle(staticGroup, oilPuddleSpecs, 0, 0.05, 0.65, mats, 3.2);
    colliderSize = [1.22, 1.18, 0.96];
  } else {
    // 'overturned' — 四脚朝天翻倒拆解残骸
    rig.position.set(0, 0.42, 0);
    rig.rotation.set(THREE.MathUtils.degToRad(-12), 0, THREE.MathUtils.degToRad(148));

    leftTrack.group.position.set(-TRACK_HALF_SPACING, 0.42, 0.08);
    leftTrack.group.rotation.set(0.28, 0.18, THREE.MathUtils.degToRad(138));
    rightTrack.group.position.set(TRACK_HALF_SPACING + 0.08, 0.34, -0.08);
    rightTrack.group.rotation.set(-0.22, -0.32, THREE.MathUtils.degToRad(165));
    group.add(leftTrack.group, rightTrack.group);

    setHatch(58);

    setJoint('neck-yaw', 38);
    setJoint('neck-pitch', -15);
    setJoint('head-roll', -14);
    setJoint('left-shoulder-pitch', -35);
    setJoint('left-shoulder-spread', 32);
    setJoint('right-shoulder-pitch', 44);
    setJoint('right-shoulder-spread', 24);

    // 歪斜断脱的头部偏移
    const neck = articulation.group.getObjectByName('neck-yaw');
    if (neck) {
      neck.position.x += 0.07;
      neck.position.z -= 0.06;
    }

    // 旁边散落的报废干瘪电池空壳与弯折电缆
    const deadBat = new THREE.Mesh(
      applyTriplanarUV(new THREE.BoxGeometry(0.14, 0.18, 0.09), 0.25),
      mats.rustDark,
    );
    deadBat.position.set(-0.78, 0.045, 0.56);
    deadBat.rotation.set(Math.PI / 2, 0.4, 0.8);
    deadBat.castShadow = true;
    staticGroup.add(deadBat);

    const cableCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.15, 0.18, -0.25),
      new THREE.Vector3(0.55, 0.06, -0.45),
      new THREE.Vector3(0.95, 0.02, -0.15),
    ]);
    const cable = new THREE.Mesh(
      applyTriplanarUV(new THREE.TubeGeometry(cableCurve, 12, 0.022, 6, false), 0.2),
      mats.corrodedDark,
    );
    cable.castShadow = true;
    staticGroup.add(cable);

    addOilPuddle(staticGroup, oilPuddleSpecs, 0.12, -0.05, 0.96, mats, 5.9);
    addDebrisShards(staticGroup, mats, [
      [0.65, 0.03, 0.52, 0.3, 0.04, 0.22, 0.06, 0.3, 0, 'rustHeavy'],
      [-0.62, 0.025, -0.58, 0.24, 0.03, 0.16, 0, -0.9, 0.08, 'corpseHull'],
    ]);
    colliderSize = [1.75, 0.95, 1.45];
  }

  // 收集主要实体网格作为相机遮挡物（严禁推入 Group）
  rig.traverse((child) => {
    if (child.isMesh && child.visible) {
      occluderMeshes.push(child);
    }
  });
  group.traverse((child) => {
    if (child.isMesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });

  return { group, staticGroup, occluderMeshes, colliderSize, oilPuddleSpecs };
}

import * as THREE from 'three';
import { createTrack } from './createTrack.js';
import { createRobotJoints } from './createRobotJoints.js';
import { createRobotBody } from './createRobotBody.js';
import { createRobotPbrMaterial } from './createPbrMaterial.js';

const TRACK_SCALE = 0.28;
const TRACK_HALF_SPACING = 0.49;
const PLAYER_HALF_HEIGHT = 0.5;
const BODY_SCALE = 0.72;
const BODY_HEIGHT_OFFSET = 0.12;
const bodyMotionSettings = {
  restLeanAngle: THREE.MathUtils.degToRad(-6), // 自然状态下的轻微前倾角度（-Z 为前）
  driveShiftZ: 0.045, // 行驶时车身前后平移幅度，米（前进后移 +Z，后退前移 -Z）
  shiftSpeed: 7.5, // 车身前后平移过渡速度
  reverseHeadYaw: THREE.MathUtils.degToRad(70), // 后退时头部向左转角度（约 70°）
  turnHeadYawMax: THREE.MathUtils.degToRad(14), // 转弯时头部微微偏转上限
  turnHeadYawScale: 0.14, // 转向角速度到头部偏转的系数
  driveHeadSpeed: 5.5, // 行驶扭头与停下摆正的旋转速度
  verticalVibration: 0.004, // 上下震动幅度，米
  pitchVibration: 0.0035, // 前后震动幅度，弧度
  rollVibration: 0.004, // 左右震动幅度，弧度
};

// 方块原型的局部 -Z 面表示车头方向。
export function createPlayer() {
  const sideMaterial = createRobotPbrMaterial('bodySide');
  const backMaterial = createRobotPbrMaterial('bodyBack');
  const topDeckMaterial = createRobotPbrMaterial('bodyTop');
  const frontFrameMaterial = createRobotPbrMaterial('bodyFrontFrame');
  const frontMaterial = createRobotPbrMaterial('frontHatch');
  const topMaterial = createRobotPbrMaterial('trimSteel');
  const armMaterial = createRobotPbrMaterial('armOchre');
  const darkMaterial = createRobotPbrMaterial('darkMetal');
  const rivetMaterial = createRobotPbrMaterial('rivetSocket');
  const headArmorMaterial = createRobotPbrMaterial('headArmor');
  const headHoodMaterial = createRobotPbrMaterial('headHood');
  const headDarkMaterial = createRobotPbrMaterial('headDark');
  const bodyAssembly = createRobotBody({
    body: sideMaterial,
    back: backMaterial,
    topDeck: topDeckMaterial,
    frontFrame: frontFrameMaterial,
    front: frontMaterial,
    trim: topMaterial,
    dark: darkMaterial,
    rivet: rivetMaterial,
  });
  const body = bodyAssembly.group;
  body.name = 'robot-body';
  body.scale.setScalar(BODY_SCALE);
  body.position.y = BODY_HEIGHT_OFFSET;

  const player = new THREE.Group();
  player.name = 'player';
  const bodyMotion = new THREE.Group();
  bodyMotion.name = 'body-motion';
  player.add(bodyMotion);
  bodyMotion.add(body);

  const eyeMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x05070a,
    emissive: 0x000000,
    roughness: 0.02,
    metalness: 0.1,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    reflectivity: 1.0,
    ior: 1.55,
    transparent: true,
    opacity: 0.68,
    envMapIntensity: 2.0,
  });
  const articulation = createRobotJoints({
    body: sideMaterial,
    arm: armMaterial,
    trim: topMaterial,
    dark: darkMaterial,
    rivet: rivetMaterial,
    eye: eyeMaterial,
    headArmor: headArmorMaterial,
    headHood: headHoodMaterial,
    headDark: headDarkMaterial,
  });
  articulation.group.scale.setScalar(BODY_SCALE);
  articulation.group.position.y = BODY_HEIGHT_OFFSET;
  bodyMotion.add(articulation.group);
  player.userData.joints = articulation.joints;
  articulation.joints.push(bodyAssembly.joint);
  player.userData.setJointAngle = (name, degrees) => {
    articulation.setJointAngle(name, degrees);
    bodyAssembly.syncHatch();
  };
  player.userData.colliders = [...bodyAssembly.colliders, ...articulation.colliders];
  player.userData.updateButtonPress = articulation.updateButtonPress;
  player.userData.isButtonPressActive = () => articulation.buttonPressActive;
  player.userData.isButtonPressAtMaxReach = () => articulation.buttonPressAtMaxReach;
  player.userData.setGrip = articulation.setGrip;

  const leftTrack = createTrack();
  const rightTrack = createTrack();
  player.userData.trackHalfSpacing = TRACK_HALF_SPACING;
  player.userData.setTrackOil = (leftOil, rightOil) => {
    leftTrack.setOilAmount(leftOil);
    rightTrack.setOilAmount(rightOil);
  };
  // 车身绕上轮轴心轻微俯仰，头和手随身体整体运动。
  bodyMotion.position.set(
    0,
    -PLAYER_HALF_HEIGHT - 0.015 * TRACK_SCALE + leftTrack.mountPoint.y * TRACK_SCALE,
    leftTrack.mountPoint.z * TRACK_SCALE,
  );
  body.position.sub(bodyMotion.position);
  articulation.group.position.sub(bodyMotion.position);
  const hingeGeometry = new THREE.CylinderGeometry(0.055, 0.055, 0.18, 16);
  for (const [track, side, name, label] of [
    [leftTrack, -1, 'left-track', '左履带摆动'],
    [rightTrack, 1, 'right-track', '右履带摆动'],
  ]) {
    const pivot = new THREE.Group();
    pivot.name = `${name}-pivot`;
    // 以靠近车身后下部的上轮轴心为支点，整组履带可独立摆动。
    pivot.position.set(
      side * BODY_SCALE / 2,
      -PLAYER_HALF_HEIGHT - 0.015 * TRACK_SCALE + track.mountPoint.y * TRACK_SCALE,
      track.mountPoint.z * TRACK_SCALE,
    );
    player.add(pivot);
    track.group.name = name;
    track.group.scale.setScalar(TRACK_SCALE);
    track.group.position.copy(track.mountPoint).multiplyScalar(-TRACK_SCALE);
    track.group.position.x = side * (TRACK_HALF_SPACING - BODY_SCALE / 2);
    pivot.add(track.group);
    player.userData.colliders.push({
      type: 'convexHull', object: track.group, vertices: track.colliderVertices,
    });

    // 粗壮的驱动桥轴套
    const hinge = new THREE.Mesh(hingeGeometry, darkMaterial);
    hinge.rotation.z = Math.PI / 2;
    hinge.position.x = side * 0.04;
    hinge.castShadow = true;
    hinge.receiveShadow = true;
    pivot.add(hinge);
    articulation.joints.push({ name: pivot.name, label, pivot, axis: 'x', min: -20, max: 20 });
  }

  const rotation = new THREE.Quaternion();
  const forward = new THREE.Vector3();
  const up = new THREE.Vector3();
  const previousVelocity = new THREE.Vector3();
  bodyMotion.rotation.x = bodyMotionSettings.restLeanAngle;
  let motionTime = 0;
  let movementStrength = 0;
  let vibrationStrength = 0;
  let targetShiftZ = 0;
  let bodyShiftZ = 0;
  let targetDriveHeadYaw = 0;
  let driveHeadYaw = 0;
  let bodyLowerOffset = 0;
  let bodyLowerFactor = 0;
  let impactRecoil = 0;
  let impactRecoilVel = 0;
  let wakePose = null;
  player.userData.setWakePose = (pose) => {
    wakePose = pose || null;
  };
  player.userData.triggerBodyImpact = (strength = 1, dirSign = 1) => {
    const s = THREE.MathUtils.clamp(strength, 0, 1) * dirSign;
    impactRecoilVel += -s * 1.4;
  };
  player.userData.setBodyLower = (active, deltaTime) => {
    const targetOffset = active ? -0.18 : 0;
    const targetFactor = active ? 1 : 0;
    bodyLowerOffset = THREE.MathUtils.damp(bodyLowerOffset, targetOffset, 6.5, deltaTime);
    bodyLowerFactor = THREE.MathUtils.damp(bodyLowerFactor, targetFactor, 6.5, deltaTime);
  };
  player.userData.isBodyLowered = () => bodyLowerOffset <= -0.172;
  player.userData.isBodyAtRestHeight = () => Math.abs(bodyLowerOffset) < 0.008;
  player.userData.updateTracks = (linearVelocity, angularVelocity, bodyRotation, deltaTime) => {
    rotation.copy(bodyRotation);
    forward.set(0, 0, -1).applyQuaternion(rotation);
    up.set(0, 1, 0).applyQuaternion(rotation);
    const forwardSpeed = forward.dot(linearVelocity);
    const turnSpeed = up.dot(angularVelocity);
    // 水平速度变化沿车头方向投影，触发盖板等车身部件惯性响应。
    const speedChange = (linearVelocity.x - previousVelocity.x) * forward.x
      + (linearVelocity.z - previousVelocity.z) * forward.z;
    bodyAssembly.applyMotionImpulse(speedChange);
    previousVelocity.copy(linearVelocity);

    // 前进时身体略微后移 (+Z)，后退时身体略微前移 (-Z)
    if (forwardSpeed > 0.15) {
      targetShiftZ = bodyMotionSettings.driveShiftZ * THREE.MathUtils.clamp(forwardSpeed / 2.5, 0.35, 1);
    } else if (forwardSpeed < -0.15) {
      targetShiftZ = -bodyMotionSettings.driveShiftZ * THREE.MathUtils.clamp(-forwardSpeed / 2.5, 0.35, 1);
    } else {
      targetShiftZ = 0;
    }

    // 左/右转弯时头部微微左/右偏转；停下时平滑摆正
    if (Math.abs(turnSpeed) > 0.08) {
      targetDriveHeadYaw = THREE.MathUtils.clamp(
        turnSpeed * bodyMotionSettings.turnHeadYawScale,
        -bodyMotionSettings.turnHeadYawMax,
        bodyMotionSettings.turnHeadYawMax,
      );
    } else {
      targetDriveHeadYaw = 0;
    }

    movementStrength = THREE.MathUtils.clamp(
      (Math.hypot(linearVelocity.x, linearVelocity.y, linearVelocity.z)
        + Math.hypot(angularVelocity.x, angularVelocity.y, angularVelocity.z) * TRACK_HALF_SPACING) / 2,
      0,
      1,
    );
    // 左右履带在转弯时具有不同线速度，原地转向时方向相反。
    const leftSpeed = forwardSpeed - turnSpeed * TRACK_HALF_SPACING;
    const rightSpeed = forwardSpeed + turnSpeed * TRACK_HALF_SPACING;
    leftTrack.update(leftSpeed * deltaTime / TRACK_SCALE);
    rightTrack.update(rightSpeed * deltaTime / TRACK_SCALE);
  };

  player.userData.updateMotion = (deltaTime) => {
    motionTime += deltaTime;
    vibrationStrength = THREE.MathUtils.damp(vibrationStrength, movementStrength, 10, deltaTime);
    bodyShiftZ = THREE.MathUtils.damp(bodyShiftZ, targetShiftZ, bodyMotionSettings.shiftSpeed, deltaTime);
    driveHeadYaw = THREE.MathUtils.damp(driveHeadYaw, targetDriveHeadYaw, bodyMotionSettings.driveHeadSpeed, deltaTime);
    // 撞墙时仅产生前后方向（俯仰 + 前后平移）的冲击顿挫回弹
    const impactFreq = 16;
    const impactStep = (impactRecoilVel + impactFreq * impactRecoil) * deltaTime;
    const impactDecay = Math.exp(-impactFreq * deltaTime);
    impactRecoil = THREE.MathUtils.clamp((impactRecoil + impactStep) * impactDecay, -0.22, 0.22);
    impactRecoilVel = (impactRecoilVel - impactFreq * impactStep) * impactDecay;

    const wakeLower = wakePose?.bodyLower ?? 0;
    const wakeBodyPitch = wakePose?.bodyPitch ?? 0;
    const wakeShiver = wakePose?.shiver ?? 0;

    bodyMotion.position.x = 0;
    bodyMotion.position.y = -PLAYER_HALF_HEIGHT - 0.015 * TRACK_SCALE
      + leftTrack.mountPoint.y * TRACK_SCALE
      + bodyLowerOffset
      + wakeLower
      + vibrationStrength * bodyMotionSettings.verticalVibration * Math.sin(motionTime * 67);
    bodyMotion.position.z = leftTrack.mountPoint.z * TRACK_SCALE + bodyShiftZ + impactRecoil * 0.24;
    bodyMotion.rotation.x = bodyMotionSettings.restLeanAngle * (1 - bodyLowerFactor)
      + wakeBodyPitch
      + vibrationStrength * bodyMotionSettings.pitchVibration * Math.sin(motionTime * 59)
      + impactRecoil * 0.85;
    bodyMotion.rotation.z = vibrationStrength * bodyMotionSettings.rollVibration * Math.sin(motionTime * 73 + 0.8)
      + wakeShiver * 0.45;
    articulation.updateMotion(motionTime, vibrationStrength, driveHeadYaw, wakePose, bodyLowerFactor);
    bodyAssembly.updateMotion(motionTime, vibrationStrength, deltaTime);
  };

  player.position.y = PLAYER_HALF_HEIGHT + 0.04;
  return player;
}

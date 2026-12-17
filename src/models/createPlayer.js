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
  accelerationLean: 1.2, // 启停时的前后俯仰强度
  maxLeanAngle: 0.12, // 惯性俯仰上限，弧度
  verticalVibration: 0.004, // 上下震动幅度，米
  pitchVibration: 0.0035, // 前后震动幅度，弧度
  rollVibration: 0.004, // 左右震动幅度，弧度
  recoveryFrequency: 10, // 回正速度，越大越快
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

  const leftTrack = createTrack();
  const rightTrack = createTrack();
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
  let bodyPitch = 0;
  let pitchVelocity = 0;
  player.userData.updateTracks = (linearVelocity, angularVelocity, bodyRotation, deltaTime) => {
    rotation.copy(bodyRotation);
    forward.set(0, 0, -1).applyQuaternion(rotation);
    up.set(0, 1, 0).applyQuaternion(rotation);
    const forwardSpeed = forward.dot(linearVelocity);
    const turnSpeed = up.dot(angularVelocity);
    // 水平速度变化沿车头方向投影，加速后仰、减速前倾。
    const speedChange = (linearVelocity.x - previousVelocity.x) * forward.x
      + (linearVelocity.z - previousVelocity.z) * forward.z;
    pitchVelocity -= THREE.MathUtils.clamp(speedChange, -4, 4) * bodyMotionSettings.accelerationLean;
    bodyAssembly.applyMotionImpulse(speedChange);
    previousVelocity.copy(linearVelocity);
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
    // 临界阻尼弹簧按渲染帧更新，速度突变产生的倾斜会自然回正。
    const frequency = bodyMotionSettings.recoveryFrequency;
    const step = (pitchVelocity + frequency * bodyPitch) * deltaTime;
    const decay = Math.exp(-frequency * deltaTime);
    bodyPitch = THREE.MathUtils.clamp(
      (bodyPitch + step) * decay,
      -bodyMotionSettings.maxLeanAngle,
      bodyMotionSettings.maxLeanAngle,
    );
    pitchVelocity = (pitchVelocity - frequency * step) * decay;
    bodyMotion.position.y = -PLAYER_HALF_HEIGHT - 0.015 * TRACK_SCALE
      + leftTrack.mountPoint.y * TRACK_SCALE
      + vibrationStrength * bodyMotionSettings.verticalVibration * Math.sin(motionTime * 67);
    bodyMotion.rotation.x = bodyMotionSettings.restLeanAngle
      + bodyPitch
      + vibrationStrength * bodyMotionSettings.pitchVibration * Math.sin(motionTime * 59);
    bodyMotion.rotation.z = vibrationStrength * bodyMotionSettings.rollVibration * Math.sin(motionTime * 73 + 0.8);
    articulation.updateMotion(motionTime, vibrationStrength);
    bodyAssembly.updateMotion(motionTime, vibrationStrength, deltaTime);
  };

  player.position.y = PLAYER_HALF_HEIGHT + 0.04;
  return player;
}

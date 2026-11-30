import * as THREE from 'three';
import { createHydraulicArm } from './createHydraulicArm.js';

const ARM_SCALE = 2;
// 按按钮时手臂伸出和收回的速度，越小越慢。
const BUTTON_ARM_SPEED = 5;

export function createRobotJoints(materials) {
  const group = new THREE.Group();
  group.name = 'robot-articulation';
  const joints = [];
  const jointMotions = [];
  const colliders = [];
  const arms = [];
  const buttonTarget = new THREE.Vector3();
  let pressingArm = null;
  let pressAmount = 0;

  function addBox(parent, size, position, material) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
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
    jointMotions.push({ motion, axis, phase: jointMotions.length * 1.7 });
    return motion;
  }

  function addHinge(parent, radius = 0.065) {
    const hinge = new THREE.Mesh(new THREE.SphereGeometry(radius, 12, 8), materials.dark);
    hinge.castShadow = true;
    hinge.receiveShadow = true;
    parent.add(hinge);
  }

  function addTelescopicSegment(parent, name, label, length, travel, radius) {
    const hydraulic = createHydraulicArm({ name, length, travel, radius, materials });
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
      name, label, pivot: hydraulic.slider, axis: 'y', min: 0, max: 100, unit: '%',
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

  const neckYaw = addJoint(group, 'neck-yaw', '颈部左右', [0, 0.53, 0], 'y', -100, 100);
  addHinge(neckYaw, 0.085);
  const neckPitch = addJoint(neckYaw, 'neck-pitch', '颈部前后', [0, 0.06, 0], 'x', -35, 40, -10);
  addBox(neckPitch, [0.12, 0.26, 0.14], [0, 0.13, 0], materials.body);
  const head = addJoint(neckPitch, 'head-pitch', '头部俯仰', [0, 0.29, 0], 'x', -45, 45, 10);
  addHinge(head);
  const headRoll = addJoint(head, 'head-roll', '头部侧倾', [0, 0, 0], 'z', -25, 25);
  addBox(headRoll, [0.64, 0.25, 0.27], [0, 0.09, -0.015], materials.trim);
  addBox(headRoll, [0.56, 0.17, 0.025], [0, 0.09, -0.16], materials.dark);
  for (const side of [-1, 1]) {
    addBox(headRoll, [0.12, 0.1, 0.018], [side * 0.16, 0.09, -0.18], materials.eye);
  }

  for (const [side, prefix, label] of [[-1, 'left', '左'], [1, 'right', '右']]) {
    // 圆形肩座固定在身体侧面，肩关节在其外侧转动。
    const shoulderPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.025, 48), materials.dark);
    shoulderPlate.name = `${prefix}-shoulder-plate`;
    shoulderPlate.rotation.z = Math.PI / 2;
    shoulderPlate.position.set(side * 0.5125, 0.28, 0.08);
    shoulderPlate.castShadow = true;
    shoulderPlate.receiveShadow = true;
    group.add(shoulderPlate);
    const shoulderCenter = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.145, 0.005, 48), materials.trim);
    shoulderCenter.name = `${prefix}-shoulder-center`;
    shoulderCenter.rotation.z = Math.PI / 2;
    shoulderCenter.position.set(side * 0.5275, 0.28, 0.08);
    shoulderCenter.castShadow = true;
    shoulderCenter.receiveShadow = true;
    group.add(shoulderCenter);
    for (const [y, z] of [[0.11, 0], [-0.11, 0], [0, 0.11], [0, -0.11]]) {
      const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.008, 16), materials.dark);
      bolt.rotation.z = Math.PI / 2;
      bolt.position.set(side * 0.534, 0.28 + y, 0.08 + z);
      bolt.castShadow = true;
      group.add(bolt);
    }
    const shoulder = addJoint(
      group, `${prefix}-shoulder-pitch`, `${label}肩前后`,
      [side * 0.62, 0.28, 0.08], 'x', 60, 180, 60,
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
      [0, 0, 0], 'z', side < 0 ? -90 : -2, side < 0 ? 2 : 90, side * 5,
    );
    const armEnd = addTelescopicSegment(
      shoulderSpread, `${prefix}-arm-extension`, `${label}手臂伸缩`, 0.4, 0.24, 0.066,
    );
    arms.push({ side, shoulder, shoulderSpread, extension: joints.at(-1) });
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

  return {
    group,
    joints,
    colliders,
    updateButtonPress(target, amount, deltaTime, limitExtension, hand) {
      if (target && !pressingArm) {
        group.updateWorldMatrix(true, true);
        pressingArm = arms.find(arm => arm.side === (hand === 'right' ? 1 : -1));
        pressingArm.restExtension = pressingArm.extension.getValue();
      }
      pressAmount = THREE.MathUtils.damp(pressAmount, target ? amount : 0, BUTTON_ARM_SPEED, deltaTime);
      if (!pressingArm) return;
      if (target) pressingArm.target = target.clone();
      const arm = pressingArm;
      group.updateWorldMatrix(true, true);
      buttonTarget.copy(arm.target);
      group.worldToLocal(buttonTarget);
      buttonTarget.sub(arm.shoulder.parent.position);
      const length = Math.max(buttonTarget.length(), 0.001);
      const pitch = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(Math.atan2(-buttonTarget.z, -buttonTarget.y)), 60, 180);
      const spread = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(buttonTarget.x / length, -1, 1))), arm.side < 0 ? -90 : -2, arm.side < 0 ? 2 : 90);
      const pitchJoint = joints.find(joint => joint.name === `${arm.side < 0 ? 'left' : 'right'}-shoulder-pitch`);
      const spreadJoint = joints.find(joint => joint.name === `${arm.side < 0 ? 'left' : 'right'}-shoulder-spread`);
      arm.shoulder.rotation.x += pressAmount * (THREE.MathUtils.degToRad(pitch) - pitchJoint.pivot.rotation.x);
      arm.shoulderSpread.rotation.z += pressAmount * (THREE.MathUtils.degToRad(spread) - spreadJoint.pivot.rotation.z);
      const extension = THREE.MathUtils.clamp((length - 1.05) / 0.48 * 100, 0, 100);
      const requestedExtension = THREE.MathUtils.lerp(arm.restExtension, extension, pressAmount);
      arm.extension.setValue(limitExtension(arm.extension, requestedExtension));
      if (!target && pressAmount < 0.001) {
        pressingArm = null;
        pressAmount = 0;
      }
    },
    get buttonPressActive() { return pressingArm !== null; },
    updateMotion(time, strength) {
      for (const { motion, axis, phase } of jointMotions) {
        motion.rotation[axis] = strength * 0.008 * (
          Math.sin(time * 61 + phase) * 0.7
          + Math.sin(time * 89 + phase * 0.6) * 0.3
        );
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

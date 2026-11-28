import * as THREE from 'three';
import { createHydraulicArm } from './createHydraulicArm.js';
import { createArmCableBundle } from './createArmCableBundle.js';

const ARM_SCALE = 2;

export function createRobotJoints(materials) {
  const group = new THREE.Group();
  group.name = 'robot-articulation';
  const joints = [];
  const jointMotions = [];
  const cableBundles = [];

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

  function addTelescopicSegment(parent, name, label, length, travel, radius, side) {
    const hydraulic = createHydraulicArm({ name, length, travel, radius, side, materials });
    hydraulic.group.scale.setScalar(ARM_SCALE);
    // 末端恢复单位缩放，使下一级关节和小臂各自按指定尺寸建模。
    hydraulic.end.scale.setScalar(1 / ARM_SCALE);
    parent.add(hydraulic.group);
    let extension = 0;
    joints.push({
      name, label, pivot: hydraulic.slider, axis: 'y', min: 0, max: 100, unit: '%',
      getValue: () => extension,
      setValue(value) {
        extension = value;
        hydraulic.setExtension(value);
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
    const shoulder = addJoint(
      group, `${prefix}-shoulder-pitch`, `${label}肩前后`,
      [side * 0.62, 0.28, 0.08], 'x', -100, 70, 10,
    );
    addHinge(shoulder, 0.085 * ARM_SCALE);
    const shoulderSpread = addJoint(
      shoulder, `${prefix}-shoulder-spread`, `${label}肩侧抬`,
      [0, 0, 0], 'z', side < 0 ? -105 : -25, side < 0 ? 25 : 105, side * 12,
    );
    const upperEnd = addTelescopicSegment(
      shoulderSpread, `${prefix}-upper-extension`, `${label}大臂伸缩`, 0.28, 0.18, 0.066, side,
    );
    const elbow = addJoint(
      upperEnd, `${prefix}-elbow`, `${label}肘弯曲`, [0, 0, 0], 'x', 0, 135, 65,
    );
    addHinge(elbow, 0.065 * ARM_SCALE);
    const lowerEnd = addTelescopicSegment(
      elbow, `${prefix}-lower-extension`, `${label}小臂伸缩`, 0.26, 0.16, 0.056, side,
    );
    const wrist = addJoint(
      lowerEnd, `${prefix}-wrist-pitch`, `${label}腕俯仰`, [0, 0, 0], 'x', -70, 70, -20,
    );
    addHinge(wrist, 0.05 * ARM_SCALE);
    const wristRoll = addJoint(
      wrist, `${prefix}-wrist-roll`, `${label}腕旋转`, [0, 0, 0], 'y', -180, 180,
    );
    wristRoll.scale.setScalar(ARM_SCALE);
    addBox(wristRoll, [0.19, 0.09, 0.1], [0, -0.05, 0], materials.trim);
    const fingers = [];
    for (const fingerSide of [-1, 1]) {
      const base = new THREE.Group();
      base.name = `${prefix}-finger-${fingerSide}-base`;
      base.position.set(fingerSide * 0.078, -0.09, 0);
      wristRoll.add(base);
      addHinge(base, 0.025);
      addBox(base, [0.035, 0.09, 0.08], [0, -0.045, 0], materials.trim);
      const tip = new THREE.Group();
      tip.name = `${prefix}-finger-${fingerSide}-tip`;
      tip.position.y = -0.09;
      base.add(tip);
      addHinge(tip, 0.022);
      addBox(tip, [0.03, 0.075, 0.075], [0, -0.0375, 0], materials.trim);
      addBox(tip, [0.008, 0.055, 0.06], [-fingerSide * 0.018, -0.038, 0], materials.dark);
      fingers.push({ side: fingerSide, base, tip });
    }
    let grip = 0;
    joints.push({
      name: `${prefix}-grip`, label: `${label}手抓握`, pivot: wristRoll, axis: 'z',
      min: 0, max: 100, unit: '%', getValue: () => grip,
      setValue(value) {
        grip = value;
        for (const finger of fingers) {
          finger.base.rotation.z = finger.side * THREE.MathUtils.degToRad(18 - value * 0.32);
          finger.tip.rotation.z = finger.side * THREE.MathUtils.degToRad(8 - value * 0.26);
        }
      },
    });
    joints.at(-1).setValue(0);

    // 固定线夹分布在两段套筒上，关节附近的导向点向外留出弯曲余量。
    addBox(shoulderSpread, [0.048, 0.055, 0.09], [side * 0.17, 0.015, 0], materials.dark);
    for (const [parent, x, y] of [
      [shoulderSpread, 0.151, -0.18],
      [upperEnd, 0.142, 0.11],
      [elbow, 0.137, -0.15],
      [lowerEnd, 0.126, 0.10],
    ]) {
      addBox(parent, [0.016, 0.026, 0.082], [side * (x + 0.007), y, 0], materials.trim);
      for (const z of [-0.038, 0.038]) {
        addBox(parent, [0.040, 0.026, 0.008], [side * (x - 0.005), y, z], materials.trim);
      }
    }
    cableBundles.push(createArmCableBundle(shoulderSpread, prefix, [
      { object: shoulderSpread, position: [side * 0.18, 0.015, 0] },
      { object: shoulderSpread, position: [side * 0.175, -0.07, 0] },
      { object: shoulderSpread, position: [side * 0.151, -0.18, 0] },
      { object: shoulderSpread, position: [side * 0.185, -0.29, 0] },
      { object: upperEnd, position: [side * 0.142, 0.11, 0] },
      { object: upperEnd, position: [side * 0.19, 0.025, 0] },
      { object: elbow, position: [side * 0.18, -0.055, 0] },
      { object: elbow, position: [side * 0.137, -0.15, 0] },
      { object: elbow, position: [side * 0.163, -0.27, 0] },
      { object: lowerEnd, position: [side * 0.126, 0.10, 0] },
      { object: lowerEnd, position: [side * 0.119, 0.065, 0] },
    ]));
  }

  function updateCables() {
    group.updateWorldMatrix(true, true);
    for (const bundle of cableBundles) {
      bundle.update();
    }
  }

  updateCables();

  return {
    group,
    joints,
    updateMotion(time, strength) {
      for (const { motion, axis, phase } of jointMotions) {
        motion.rotation[axis] = strength * 0.008 * (
          Math.sin(time * 61 + phase) * 0.7
          + Math.sin(time * 89 + phase * 0.6) * 0.3
        );
      }
      updateCables();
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
      updateCables();
    },
  };
}

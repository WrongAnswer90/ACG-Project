import * as THREE from 'three';

const settings = {
  driveForce: 450, // W/S 驱动力，需足以克服车重和接触摩擦
  maxSpeed: 3,    // 水平速度上限
  sprintMaxSpeed: 6,
  turnTorque: 300, // A/D 施加的 Y 轴转向扭矩
  maxTurnSpeed: 3, // A/D 控制的水平角速度上限，弧度/秒
  drivePointBelowCom: 0.1, // 驱动力作用点低于实际质心的距离
  lateralGripAcceleration: 25, // 接地时履带抵抗侧滑的最大加速度，m/s²
};

export function createPlayerController(physics) {
  const forward = new THREE.Vector3();
  const bodyRotation = new THREE.Quaternion();
  const drivePoint = new THREE.Vector3();
  const worldCenterOfMass = new THREE.Vector3();
  const localDrivePoint = new THREE.Vector3(0, -settings.drivePointBelowCom, 0);
  const lateralDirection = new THREE.Vector3();
  const lateralImpulse = new THREE.Vector3();
  let speedLimit = settings.maxSpeed;
  let speedMultiplier = 1;

  return {
    setSpeedMultiplier(multiplier) {
      speedMultiplier = multiplier;
    },
    get speedMultiplier() {
      return speedMultiplier;
    },
    get currentSprintMaxSpeed() {
      return settings.sprintMaxSpeed * speedMultiplier;
    },
    update(input, body, deltaTime) {
      speedLimit = (input.isPressed('ShiftLeft') || input.isPressed('ShiftRight')
        ? settings.sprintMaxSpeed : settings.maxSpeed) * speedMultiplier;
      const turn = Number(input.isPressed('KeyA')) - Number(input.isPressed('KeyD'));
      const throttle = Number(input.isPressed('KeyW')) - Number(input.isPressed('KeyS'));

      // Rapier 会保留用户施加的力和扭矩，每个物理步都先清除旧输入。
      body.resetForces(true);
      body.resetTorques(true);

      if (turn !== 0) {
        const angularVelocity = body.angvel();
        const targetSpeed = turn * settings.maxTurnSpeed;
        const requiredAcceleration = (targetSpeed - angularVelocity.y) / deltaTime;
        const turnInertia = body.principalInertia().y;
        const requiredTorque = requiredAcceleration * turnInertia;
        const limitedTorque = THREE.MathUtils.clamp(
          requiredTorque,
          -settings.turnTorque,
          settings.turnTorque,
        );
        body.addTorque({ x: 0, y: limitedTorque, z: 0 }, true);
      }

      if (throttle === 0) {
        return;
      }

      const rotation = body.rotation();
      bodyRotation.set(rotation.x, rotation.y, rotation.z, rotation.w);
      forward.set(0, 0, -1).applyQuaternion(bodyRotation);
      worldCenterOfMass.copy(body.worldCom());
      drivePoint.copy(localDrivePoint).applyQuaternion(bodyRotation).add(worldCenterOfMass);
      body.addForceAtPoint({
        x: forward.x * throttle * settings.driveForce * speedMultiplier,
        y: 0,
        z: forward.z * throttle * settings.driveForce * speedMultiplier,
      }, drivePoint, true);
    },

    limitLateralSlip(body, deltaTime) {
      const rotation = body.rotation();
      const upY = 1 - 2 * (rotation.x * rotation.x + rotation.z * rotation.z);
      if (upY < 0.5 || !physics.hasPlayerGroundContact()) {
        return;
      }

      bodyRotation.copy(rotation);
      forward.set(0, 0, -1).applyQuaternion(bodyRotation);
      // 仅修正水平侧向运动，保留沿车头的速度和竖直碰撞响应。
      lateralDirection.set(-forward.z, 0, forward.x).normalize();
      const lateralSpeed = lateralDirection.dot(body.linvel());
      const speedCorrection = THREE.MathUtils.clamp(
        -lateralSpeed,
        -settings.lateralGripAcceleration * deltaTime,
        settings.lateralGripAcceleration * deltaTime,
      );
      lateralImpulse.copy(lateralDirection).multiplyScalar(speedCorrection * body.mass());
      body.applyImpulse(lateralImpulse, true);
    },

    limitSpeed(body) {
      const velocity = body.linvel();
      const speed = Math.hypot(velocity.x, velocity.z);
      if (speed <= speedLimit) {
        return;
      }

      const scale = speedLimit / speed;
      body.setLinvel({
        x: velocity.x * scale,
        y: velocity.y,
        z: velocity.z * scale,
      }, true);
    },

    limitTurnSpeed(body) {
      const angularVelocity = body.angvel();
      const limitedY = THREE.MathUtils.clamp(
        angularVelocity.y,
        -settings.maxTurnSpeed,
        settings.maxTurnSpeed,
      );
      if (limitedY === angularVelocity.y) {
        return;
      }

      body.setAngvel({
        x: angularVelocity.x,
        y: limitedY,
        z: angularVelocity.z,
      }, true);
    },
  };
}

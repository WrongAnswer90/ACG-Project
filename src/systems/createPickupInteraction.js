import * as THREE from 'three';

const TURN_SPEED = 2.6;
const MOVE_SPEED = 2.4;
const CENTER_TOLERANCE = 0.04;

/**
 * Automates moving directly over a floor battery, lowering the body vertically
 * to the ground while keeping tracks stationary, collecting it, and lifting back up.
 */
export function createPickupInteraction(player, physics, { onCollect } = {}) {
  let action = null;
  const itemPosition = new THREE.Vector3();

  function stop() {
    if (!action) return;
    const velocity = physics.playerBody.linvel();
    const angular = physics.playerBody.angvel();
    physics.playerBody.setLinvel({ x: 0, y: velocity.y, z: 0 }, true);
    physics.playerBody.setAngvel({ x: angular.x, y: 0, z: angular.z }, true);
    action = null;
  }

  function start(pickup) {
    if (!pickup || pickup.collected) return;
    pickup.object.getWorldPosition(itemPosition);
    const position = physics.playerBody.translation();
    const targetYaw = Math.atan2(position.x - itemPosition.x, position.z - itemPosition.z);
    action = {
      pickup,
      targetYaw,
      phase: 'turn',
      restWorldPosition: itemPosition.clone(),
    };
  }

  function update(deltaTime) {
    if (!action) return;
    const body = physics.playerBody;
    const position = body.translation();
    const rotation = body.rotation();
    const yaw = Math.atan2(
      2 * (rotation.w * rotation.y + rotation.x * rotation.z),
      1 - 2 * (rotation.y * rotation.y + rotation.z * rotation.z),
    );
    const velocity = body.linvel();
    const angular = body.angvel();
    let turn = 0;
    let speedX = 0;
    let speedZ = 0;

    if (action.phase === 'turn') {
      const diff = Math.atan2(Math.sin(action.targetYaw - yaw), Math.cos(action.targetYaw - yaw));
      if (Math.abs(diff) <= TURN_SPEED * deltaTime) {
        action.phase = 'move';
      } else {
        turn = Math.sign(diff) * TURN_SPEED;
      }
    } else if (action.phase === 'move') {
      const dx = action.restWorldPosition.x - position.x;
      const dz = action.restWorldPosition.z - position.z;
      const distance = Math.hypot(dx, dz);
      if (distance <= CENTER_TOLERANCE) {
        action.phase = 'lower';
        action.pickup.disableCollider?.();
      } else {
        const forwardX = -Math.sin(yaw);
        const forwardZ = -Math.cos(yaw);
        const dirX = dx / distance;
        const dirZ = dz / distance;
        const speed = Math.min(MOVE_SPEED, distance / deltaTime);
        speedX = dirX * speed;
        speedZ = dirZ * speed;
        // 微调朝向以防侧偏
        const desiredYaw = Math.atan2(-dx, -dz);
        const diff = Math.atan2(Math.sin(desiredYaw - yaw), Math.cos(desiredYaw - yaw));
        turn = THREE.MathUtils.clamp(diff / Math.max(deltaTime, 0.001), -TURN_SPEED, TURN_SPEED);
        void forwardX;
        void forwardZ;
      }
    }

    body.setLinvel({ x: speedX, y: velocity.y, z: speedZ }, true);
    body.setAngvel({ x: angular.x, y: turn, z: angular.z }, true);
  }

  function finishIfDone() {
    if (!action) return;
    if (action.phase === 'lower' && player.userData.isBodyLowered()) {
      action.pickup.collected = true;
      action.pickup.object.removeFromParent();
      action.pickup.object.traverse((child) => {
        if (child.geometry) child.geometry.dispose();
      });
      action.pickup.removePhysics?.();
      onCollect?.(action.pickup);
      action.phase = 'lift';
    } else if (action.phase === 'lift' && player.userData.isBodyAtRestHeight()) {
      stop();
    }
  }

  return {
    start,
    update,
    stop,
    finishIfDone,
    get active() { return action !== null; },
    get canCancel() { return action !== null && (action.phase === 'turn' || action.phase === 'move'); },
    get lowering() { return action?.phase === 'lower'; },
    get looking() { return action !== null && action.phase !== 'lift'; },
    get targetPosition() { return action?.restWorldPosition ?? null; },
  };
}

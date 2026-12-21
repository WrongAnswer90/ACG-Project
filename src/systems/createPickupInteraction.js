import * as THREE from 'three';

const TURN_SPEED = 2.6;
const MOVE_SPEED = 2.4;
const CENTER_TOLERANCE = 0.04;

export function canDock(dock, position) {
  if (!dock) return false;
  const dx = Math.abs(position.x - dock.position.x);
  const dz = dock.position.z - position.z;
  return Math.abs(position.y - dock.position.y - 0.58) < 0.48
    && dz >= -0.25 && dx <= (dz < 1.2 ? 1.1 : 2.2) && Math.hypot(dx, dz) <= 3.8;
}

/**
 * Automates moving directly over a floor battery, lowering the body vertically
 * to the ground while keeping tracks stationary, collecting it, and lifting back up.
 */
export function createPickupInteraction(player, physics, { onCollect, onCharge } = {}) {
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

  function startDock(dock) {
    if (action || !canDock(dock, physics.playerBody.translation())) return;
    // Rapier retains the drive force and turn torque from the last manual step.
    physics.playerBody.resetForces(true);
    physics.playerBody.resetTorques(true);
    const pos = physics.playerBody.translation();
    const dockPos = dock.position.clone();
    const alignPos = dockPos.clone();
    alignPos.z -= 1.65;
    // Face outward (-Z, away from the dock spine) before backing (+Z) onto the berth.
    const alreadyOnRamp = Math.abs(pos.x - dockPos.x) <= 0.35 && pos.z >= dockPos.z - 1.1;
    const atDockCenter = Math.hypot(pos.x - dockPos.x, pos.z - dockPos.z) <= CENTER_TOLERANCE;
    if (atDockCenter) {
      action = {
        dock, phase: 'orient-out',
        restWorldPosition: dockPos,
        targetYaw: 0,
        align: false, elapsed: 0,
      };
    } else if (alreadyOnRamp) {
      action = {
        dock, phase: 'orient-out',
        restWorldPosition: dockPos,
        targetYaw: 0,
        align: true, elapsed: 0,
      };
    } else {
      const target = alignPos;
      const atAlign = Math.hypot(pos.x - target.x, pos.z - target.z) <= CENTER_TOLERANCE;
      action = {
        dock, phase: atAlign ? 'orient-out' : 'turn',
        restWorldPosition: atAlign ? dockPos : target,
        targetYaw: atAlign ? 0 : Math.atan2(pos.x - target.x, pos.z - target.z),
        align: true, elapsed: 0,
      };
    }
  }

  function update(deltaTime) {
    if (!action) return;
    if (action.dock && ['turn', 'move', 'orient-out', 'reverse-dock'].includes(action.phase)) {
      action.elapsed += deltaTime;
      if (action.elapsed > 10) return stop();
    }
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

    if (action.phase === 'turn' || action.phase === 'orient' || action.phase === 'orient-out') {
      const diff = Math.atan2(Math.sin(action.targetYaw - yaw), Math.cos(action.targetYaw - yaw));
      if (Math.abs(diff) <= TURN_SPEED * deltaTime) {
        if (action.phase === 'turn') action.phase = 'move';
        else if (action.phase === 'orient-out') {
          action.restWorldPosition.copy(action.dock.position);
          const dist = Math.hypot(action.restWorldPosition.x - position.x, action.restWorldPosition.z - position.z);
          action.phase = dist <= CENTER_TOLERANCE ? 'lower' : 'reverse-dock';
        } else {
          action.phase = 'lower';
        }
      } else {
        turn = Math.sign(diff) * TURN_SPEED;
      }
    } else if (action.phase === 'reverse-dock') {
      // Back up (+Z) onto the charging pad while keeping front facing outward (-Z, yaw = 0).
      const dx = action.dock.position.x - position.x;
      const dz = action.dock.position.z - position.z;
      const distance = Math.hypot(dx, dz);
      if (distance <= CENTER_TOLERANCE) {
        action.phase = 'lower';
      } else {
        const speed = Math.min(MOVE_SPEED * 0.72, distance / deltaTime);
        speedX = (dx / distance) * speed;
        speedZ = (dz / distance) * speed;
        const diff = Math.atan2(Math.sin(0 - yaw), Math.cos(0 - yaw));
        turn = THREE.MathUtils.clamp(diff / Math.max(deltaTime, 0.001), -TURN_SPEED, TURN_SPEED);
      }
    } else if (action.phase === 'move') {
      const dx = action.restWorldPosition.x - position.x;
      const dz = action.restWorldPosition.z - position.z;
      const distance = Math.hypot(dx, dz);
      if (distance <= CENTER_TOLERANCE) {
        if (action.dock) {
          action.restWorldPosition.copy(action.dock.position);
          action.targetYaw = 0;
          action.phase = 'orient-out';
        } else {
          action.phase = 'lower';
          action.pickup.disableCollider?.();
        }
      } else {
        const dirX = dx / distance;
        const dirZ = dz / distance;
        const speed = Math.min(MOVE_SPEED, distance / deltaTime);
        speedX = dirX * speed;
        speedZ = dirZ * speed;
        // 微调朝向以防侧偏
        const desiredYaw = Math.atan2(-dx, -dz);
        const diff = Math.atan2(Math.sin(desiredYaw - yaw), Math.cos(desiredYaw - yaw));
        turn = THREE.MathUtils.clamp(diff / Math.max(deltaTime, 0.001), -TURN_SPEED, TURN_SPEED);
      }
    }

    body.setLinvel({ x: speedX, y: velocity.y, z: speedZ }, true);
    body.setAngvel({ x: angular.x, y: turn, z: angular.z }, true);
  }

  function finishIfDone() {
    if (!action) return;
    if (action.phase === 'lower' && player.userData.isBodyLowered()) {
      if (action.dock) {
        action.phase = 'charge';
        onCharge?.();
        return;
      }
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
    startDock,
    charge(power, maxPower, dt) {
      if (action?.phase !== 'charge') return power;
      const next = Math.min(maxPower, power + 14 * dt);
      if (next === maxPower) action.phase = 'lift';
      return next;
    },
    releaseDock() {
      if (action?.dock) action.phase = 'lift';
    },
    get docking() { return Boolean(action?.dock); },
    get charging() { return action?.phase === 'charge'; },
    update,
    stop,
    finishIfDone,
    get active() { return action !== null; },
    get canCancel() { return action !== null && (action.phase === 'turn' || action.phase === 'move'); },
    get lowering() { return action?.phase === 'lower' || action?.phase === 'charge'; },
    get looking() { return action !== null && action.phase !== 'lift'; },
    get targetPosition() { return action?.restWorldPosition ?? null; },
  };
}

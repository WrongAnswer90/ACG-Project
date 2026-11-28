import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';

const INTERACTION_DISTANCE = 2.2;
const ANGULAR_SPEED = Math.PI;
const SWEEP_STEP = Math.PI / 90;

export function createDoorController(room, physics) {
  const position = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const doors = (room.doors ?? []).map((definition) => {
    definition.leaf.getWorldPosition(position);
    const body = physics.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(position.x, position.y, position.z),
    );
    const collider = physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(definition.thickness / 2, definition.height / 2, definition.width / 2)
        .setFriction(0.5),
      body,
    );
    return { ...definition, body, collider, angle: 0, targetAngle: 0, restingAngle: 0 };
  });

  function poseAt(door, angle) {
    rotation.setFromAxisAngle(up, angle);
    position.set(0, door.height / 2, door.width / 2)
      .applyQuaternion(rotation).add(door.pivot.position);
  }

  function blocked(door, from, to) {
    // 每段用略扩大的门板覆盖整个旋转区间，检查完整开关路径。
    const steps = Math.max(1, Math.ceil(Math.abs(to - from) / SWEEP_STEP));
    const increment = (to - from) / steps;
    const padding = Math.hypot(door.width, door.thickness / 2) * Math.abs(increment) / 2 + 0.005;
    const shape = new RAPIER.Cuboid(
      door.thickness / 2 + padding,
      door.height / 2 + 0.005,
      door.width / 2 + padding,
    );
    for (let index = 0; index < steps; index += 1) {
      poseAt(door, from + increment * (index + 0.5));
      if (physics.playerColliders.some(collider => collider.intersectsShape(shape, position, rotation))) {
        return true;
      }
    }
    return false;
  }

  function findAvailableDoor() {
    const playerPosition = physics.playerBody.translation();
    let nearest = null;
    let nearestDistance = INTERACTION_DISTANCE;
    for (const door of doors) {
      if (door.angle !== door.targetAngle) {
        continue;
      }
      const closest = door.collider.projectPoint(playerPosition, true).point;
      const distance = Math.hypot(closest.x - playerPosition.x, closest.z - playerPosition.z);
      const nextAngle = door.targetAngle === 0 ? door.openAngle : 0;
      if (Math.abs(playerPosition.y - 0.54) < 1.4
        && distance < nearestDistance && !blocked(door, door.angle, nextAngle)) {
        nearest = door;
        nearestDistance = distance;
      }
    }
    return nearest;
  }

  return {
    doors,
    getAvailableDoor: findAvailableDoor,
    interact() {
      const door = findAvailableDoor();
      if (!door) {
        return false;
      }
      door.restingAngle = door.angle;
      door.targetAngle = door.targetAngle === 0 ? door.openAngle : 0;
      return true;
    },
    update(deltaTime) {
      for (const door of doors) {
        const change = THREE.MathUtils.clamp(door.targetAngle - door.angle,
          -ANGULAR_SPEED * deltaTime, ANGULAR_SPEED * deltaTime);
        const next = door.angle + change;
        if (change !== 0 && blocked(door, door.angle, next)) {
          // 玩家走入运动中的门板路径时，退回原来的开关状态。
          door.targetAngle = door.restingAngle;
          door.body.setNextKinematicTranslation(door.body.translation());
          door.body.setNextKinematicRotation(door.body.rotation());
          continue;
        }
        door.angle = next;
        poseAt(door, door.angle);
        door.body.setNextKinematicTranslation(position);
        door.body.setNextKinematicRotation(rotation);
      }
    },
    syncVisuals() {
      for (const door of doors) {
        door.pivot.rotation.y = door.angle;
      }
      room.group.updateMatrixWorld(true);
    },
  };
}

import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';

const INTERACTION_DISTANCE = 3.4;
const FACING_THRESHOLD = Math.cos(THREE.MathUtils.degToRad(55));
const SLIDE_SPEED = 2.8;
const CLOSE_CLEARANCE = 0.82;
const RETREAT_SPEED = 0.45;
const DOOR_OPEN_TRAVEL = 0.12;
const CONTACT_CLEARANCE = 0.015;

export function createDoorController(room, physics) {
  const position = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const doorDirection = new THREE.Vector3();
  const playerForward = new THREE.Vector3();
  const faceNormal = new THREE.Vector3();
  const doorVelocity = new THREE.Vector3();
  const doors = (room.doors ?? []).map((definition) => {
    definition.pivot.updateWorldMatrix(true, false);
    definition.leaf.updateWorldMatrix(true, false);
    definition.leaf.getWorldPosition(position);
    const body = physics.world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(position.x, position.y, position.z),
    );
    const collider = physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(definition.thickness / 2, definition.height / 2, definition.width / 2)
        .setFriction(0.5),
      body,
    );
    return { ...definition, body, collider, slide: 0, targetSlide: 0, paused: false };
  });

  function playerDoorFacing(door, playerPosition) {
    door.pivot.localToWorld(position.set(0, 0, door.width / 2));
    doorDirection.set(position.x - playerPosition.x, 0, position.z - playerPosition.z);
    const distance = doorDirection.length();
    if (distance === 0) {
      return { distance, facing: -1 };
    }
    doorDirection.normalize();
    faceNormal.set(-door.side, 0, 0);
    if (faceNormal.dot(doorDirection) > 0) {
      faceNormal.negate();
    }
    doorDirection.copy(faceNormal).negate();
    playerForward.set(0, 0, -1).applyQuaternion(physics.playerBody.rotation());
    return { distance, facing: playerForward.dot(doorDirection) };
  }

  function findAvailableDoor() {
    const translation = physics.playerBody.translation();
    const playerPosition = new THREE.Vector3(translation.x, translation.y, translation.z);
    let nearest = null;
    let nearestDistance = INTERACTION_DISTANCE;
    for (const door of doors) {
      if (door.paused || door.slide !== door.targetSlide) {
        continue;
      }
      const { distance, facing } = playerDoorFacing(door, playerPosition);
      if (distance < nearestDistance && facing >= FACING_THRESHOLD) {
        nearest = door;
        nearestDistance = distance;
      }
    }
    return nearest;
  }

  function retreatIfClose(door) {
    const translation = physics.playerBody.translation();
    const playerPosition = new THREE.Vector3(translation.x, translation.y, translation.z);
    const { distance } = playerDoorFacing(door, playerPosition);
    if (distance >= CLOSE_CLEARANCE) {
      return;
    }
    playerForward.set(0, 0, -1).applyQuaternion(physics.playerBody.rotation());
    playerForward.y = 0;
    playerForward.normalize();
    const velocity = physics.playerBody.linvel();
    physics.playerBody.setLinvel({
      x: -playerForward.x * RETREAT_SPEED,
      y: velocity.y,
      z: -playerForward.z * RETREAT_SPEED,
    }, true);
  }

  function syncDoorBody(door) {
    door.leaf.position.z = door.width / 2 + door.slide * door.slideDirection;
    door.pivot.updateWorldMatrix(true, true);
    door.leaf.getWorldPosition(position);
    door.pivot.getWorldQuaternion(rotation);
    door.body.setNextKinematicTranslation(position);
    door.body.setNextKinematicRotation(rotation);
  }

  return {
    doors,
    getAvailableDoor: findAvailableDoor,
    interact(door = findAvailableDoor()) {
      if (!door || !doors.includes(door) || door.paused || door.slide !== door.targetSlide) {
        return false;
      }
      if (door.targetSlide === 0) {
        retreatIfClose(door);
        door.targetSlide = door.width - DOOR_OPEN_TRAVEL;
      } else {
        door.targetSlide = 0;
      }
      return true;
    },
    update(deltaTime) {
      if (deltaTime <= 0) {
        return;
      }
      for (const door of doors) {
        if (door.paused || door.slide !== door.targetSlide) {
          const touching = physics.playerColliders.some(collider =>
            door.collider.contactCollider(collider, CONTACT_CLEARANCE) !== null);
          if (touching) {
            door.paused = true;
            door.targetSlide = door.width - DOOR_OPEN_TRAVEL;
            syncDoorBody(door);
            continue;
          }
          door.paused = false;
        }
        const change = THREE.MathUtils.clamp(
          door.targetSlide - door.slide,
          -SLIDE_SPEED * deltaTime,
          SLIDE_SPEED * deltaTime,
        );
        let travelFraction = 1;
        if (change !== 0) {
          doorVelocity.set(0, 0, change * door.slideDirection / deltaTime)
            .applyQuaternion(door.body.rotation());
          // 扫过这一物理步的完整路径，避免门板越过较薄的机器人碰撞体。
          for (const collider of physics.playerColliders) {
            const hit = door.collider.castCollider(
              doorVelocity, collider, physics.playerBody.linvel(),
              CONTACT_CLEARANCE, deltaTime, true,
            );
            if (hit) {
              travelFraction = Math.min(travelFraction, hit.time_of_impact / deltaTime);
              door.paused = true;
              door.targetSlide = door.width - DOOR_OPEN_TRAVEL;
            }
          }
        }
        door.slide += change * THREE.MathUtils.clamp(travelFraction, 0, 1);
        syncDoorBody(door);
      }
    },
    syncVisuals() {
      room.group.updateMatrixWorld(true);
    },
  };
}

import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';

const INTERACTION_DISTANCE = 4.8;
const FACING_THRESHOLD = 0;
// 门滑动的最大速度，单位为米每秒。
const SLIDE_SPEED = 6;
const DOOR_OPEN_TRAVEL = 0.12;
const CONTACT_CLEARANCE = 0.015;

export function createDoorController(room, physics) {
  const position = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const doorDirection = new THREE.Vector3();
  const playerForward = new THREE.Vector3();
  const doorVelocity = new THREE.Vector3();
  const doorMap = new Map();
  const doors = (room.doors ?? []).map((definition) => {
    definition.pivot.updateWorldMatrix(true, false);
    if (definition.doubleLeaf) {
      const leafEntries = definition.leaves.map((leafDef) => {
        leafDef.mesh.updateWorldMatrix(true, false);
        leafDef.mesh.getWorldPosition(position);
        leafDef.mesh.getWorldQuaternion(rotation);
        const body = physics.world.createRigidBody(
          RAPIER.RigidBodyDesc.kinematicPositionBased()
            .setTranslation(position.x, position.y, position.z)
            .setRotation({ x: rotation.x, y: rotation.y, z: rotation.z, w: rotation.w }),
        );
        const collider = physics.world.createCollider(
          RAPIER.ColliderDesc.cuboid(definition.leafWidth / 2, definition.height / 2, definition.thickness / 2)
            .setFriction(0.5),
          body,
        );
        return { ...leafDef, body, collider };
      });
      const rec = {
        ...definition,
        leafEntries,
        body: leafEntries[0].body,
        collider: leafEntries[0].collider,
        colliders: leafEntries.map(entry => entry.collider),
        slide: 0,
        targetSlide: 0,
        paused: false,
        statusOverride: null,
        motionStart: 0,
        motionTime: 0,
      };
      doorMap.set(definition, rec);
      return rec;
    }
    if (definition.isKeypad) {
      const rec = {
        ...definition,
        body: null,
        collider: null,
        colliders: [],
        slide: 0,
        targetSlide: 0,
        paused: false,
        statusOverride: null,
        motionStart: 0,
        motionTime: 0,
      };
      doorMap.set(definition, rec);
      return rec;
    }
    if (definition.verticalLift) {
      definition.leaf.updateWorldMatrix(true, false);
      definition.leaf.getWorldPosition(position);
      definition.leaf.getWorldQuaternion(rotation);
      const body = physics.world.createRigidBody(
        RAPIER.RigidBodyDesc.kinematicPositionBased()
          .setTranslation(position.x, position.y, position.z)
          .setRotation({ x: rotation.x, y: rotation.y, z: rotation.z, w: rotation.w }),
      );
      const collider = physics.world.createCollider(
        RAPIER.ColliderDesc.cuboid(definition.width / 2, definition.thickness / 2, definition.depth / 2)
          .setFriction(0.8),
        body,
      );
      const rec = {
        ...definition,
        baseY: definition.leaf.position.y,
        body,
        collider,
        colliders: [collider],
        slide: 0,
        targetSlide: 0,
        paused: false,
        statusOverride: null,
        motionStart: 0,
        motionTime: 0,
      };
      doorMap.set(definition, rec);
      return rec;
    }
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
    const rec = {
      ...definition,
      body,
      collider,
      colliders: [collider],
      slide: 0,
      targetSlide: 0,
      paused: false,
      statusOverride: null,
      motionStart: 0,
      motionTime: 0,
    };
    doorMap.set(definition, rec);
    return rec;
  });

  function playerDoorFacing(door, playerPosition) {
    const face = door.singleFace ?? (
      (door.normalAxis === 'z'
        ? playerPosition.z >= door.pivot.position.z
        : playerPosition.x >= door.pivot.position.x) ? 1 : -1
    );
    const button = door.buttons.find(item => item.face === face);
    if (!button) return { distance: Infinity, facing: -1 };
    button.object.getWorldPosition(position);
    if (Math.abs(position.y - playerPosition.y) > 2.2) {
      return { distance: Infinity, facing: -1 };
    }
    doorDirection.set(position.x - playerPosition.x, 0, position.z - playerPosition.z);
    const distance = doorDirection.length();
    if (distance === 0) {
      return { distance, facing: -1 };
    }
    doorDirection.normalize();
    playerForward.set(0, 0, -1).applyQuaternion(physics.playerBody.rotation());
    return { distance, facing: playerForward.dot(doorDirection) };
  }

  function getLinkedDoors(door) {
    return door.linkGroup ? doors.filter((item) => item.linkGroup === door.linkGroup) : [door];
  }

  function getDoorRecord(doorOrDef) {
    return doorMap.get(doorOrDef) ?? doorOrDef;
  }

  function getMaxSlide(door) {
    return door.verticalLift
      ? door.liftHeight
      : (door.doubleLeaf
        ? (door.leafWidth - DOOR_OPEN_TRAVEL)
        : (door.width - DOOR_OPEN_TRAVEL));
  }

  function isGroupBusy(door) {
    if (door.isBusy?.()) return true;
    return getLinkedDoors(door).some((item) => item.paused || item.slide !== item.targetSlide || item.isBusy?.());
  }

  function findAvailableDoor(requireFacing = true) {
    const translation = physics.playerBody.translation();
    const playerPosition = new THREE.Vector3(translation.x, translation.y, translation.z);
    let nearest = null;
    let nearestDistance = INTERACTION_DISTANCE;
    for (const door of doors) {
      if (isGroupBusy(door)) {
        continue;
      }
      const { distance, facing } = playerDoorFacing(door, playerPosition);
      if (distance < nearestDistance && (!requireFacing || facing >= FACING_THRESHOLD)) {
        nearest = door;
        nearestDistance = distance;
      }
    }
    return nearest;
  }

  function updateDoorStatusLights(door) {
    if (!door.statusLights) return;
    const override = door.statusOverride;
    const moving = override ? override === 'moving' : (door.paused || door.slide !== door.targetSlide);
    const isOpen = override ? override === 'open' : (!moving && door.slide > 0.05);
    if (door.statusLights.closed) {
      door.statusLights.closed.emissiveIntensity = (!moving && !isOpen) ? 2.1 : 0.1;
    }
    if (door.statusLights.moving) {
      door.statusLights.moving.emissiveIntensity = moving ? 2.1 : 0.1;
    }
    if (door.statusLights.open) {
      door.statusLights.open.emissiveIntensity = isOpen ? 2.1 : 0.1;
    }
    if (door.statusLights.indicatorMat) {
      const hex = moving ? 0x22c8ff : (isOpen ? 0x1ee082 : 0xff8811);
      door.statusLights.indicatorMat.emissive.setHex(hex);
      door.statusLights.indicatorMat.color.setHex(hex);
      door.statusLights.indicatorMat.emissiveIntensity = 1.8;
    }
  }

  function syncDoorBody(door) {
    if (door.doubleLeaf) {
      for (const entry of door.leafEntries) {
        entry.mesh.position.x = entry.baseX + entry.side * door.slide;
      }
      if (door.wheel) {
        door.wheel.rotation.z = door.slide * 2.4;
      }
      door.pivot.updateWorldMatrix(true, true);
      for (const entry of door.leafEntries) {
        entry.mesh.getWorldPosition(position);
        entry.mesh.getWorldQuaternion(rotation);
        entry.body.setNextKinematicTranslation(position);
        entry.body.setNextKinematicRotation(rotation);
      }
      updateDoorStatusLights(door);
      return;
    }
    if (door.verticalLift) {
      door.leaf.position.y = door.baseY + door.slide;
      door.onSlide?.(door.slide, door.liftHeight);
      door.pivot.updateWorldMatrix(true, true);
      door.leaf.getWorldPosition(position);
      door.leaf.getWorldQuaternion(rotation);
      door.body.setNextKinematicTranslation(position);
      door.body.setNextKinematicRotation(rotation);
      updateDoorStatusLights(door);
      return;
    }
    door.leaf.position.z = door.width / 2 + door.slide * door.slideDirection;
    door.pivot.updateWorldMatrix(true, true);
    door.leaf.getWorldPosition(position);
    door.pivot.getWorldQuaternion(rotation);
    door.body.setNextKinematicTranslation(position);
    door.body.setNextKinematicRotation(rotation);
    updateDoorStatusLights(door);
  }

  const api = {
    doors,
    captureDoors() {
      return Object.fromEntries(doors.filter(d => !d.isKeypad).map(d => [d.pivot.name, {
        slide: d.slide, targetSlide: d.targetSlide, motionStart: d.motionStart,
        motionTime: d.motionTime, paused: d.paused,
      }]));
    },
    restoreDoors(states) {
      for (const door of doors) {
        if (door.isKeypad) continue;
        const { slide, targetSlide, motionStart, motionTime, paused } = states[door.pivot.name];
        Object.assign(door, { slide, targetSlide, motionStart, motionTime, paused });
        syncDoorBody(door);
        // Teleport colliders too, avoiding a swept motion through the restored level.
        for (const { body } of door.leafEntries ?? [door]) {
          body.setTranslation(body.nextTranslation(), true);
          body.setRotation(body.nextRotation(), true);
        }
      }
    },
    getAvailableDoor: findAvailableDoor,
    getNearbyDoor: () => findAvailableDoor(false),
    setDoorTarget(doorDef, shouldOpen) {
      const door = getDoorRecord(doorDef);
      if (!door || door.isKeypad) return false;
      const nextTarget = shouldOpen ? getMaxSlide(door) : 0;
      if (door.targetSlide !== nextTarget || (shouldOpen && door.paused)) {
        door.targetSlide = nextTarget;
        door.motionStart = door.slide;
        door.motionTime = 0;
        if (shouldOpen) door.paused = false;
        syncDoorBody(door);
      }
      return true;
    },
    setDoorImmediate(doorDef, shouldOpen) {
      const door = getDoorRecord(doorDef);
      if (!door || door.isKeypad) return false;
      const next = shouldOpen ? getMaxSlide(door) : 0;
      door.slide = next;
      door.targetSlide = next;
      door.paused = false;
      door.motionStart = next;
      door.motionTime = 0;
      syncDoorBody(door);
      return true;
    },
    getDoorState(doorDef) {
      const door = getDoorRecord(doorDef);
      if (!door) return { slide: 0, targetSlide: 0, maxSlide: 0, isClosed: true, isOpen: false, isMoving: false };
      const maxSlide = getMaxSlide(door);
      return {
        slide: door.slide,
        targetSlide: door.targetSlide,
        maxSlide,
        isClosed: door.slide <= 0.005 && door.targetSlide === 0 && !door.paused,
        isOpen: door.slide >= maxSlide - 0.005 && door.targetSlide === maxSlide && !door.paused,
        isMoving: door.paused || Math.abs(door.slide - door.targetSlide) > 0.005,
      };
    },
    setDoorStatusOverride(doorDef, mode) {
      const door = getDoorRecord(doorDef);
      if (!door) return;
      door.statusOverride = mode ?? null;
      updateDoorStatusLights(door);
    },
    interact(door = findAvailableDoor()) {
      if (!door || !doors.includes(door) || isGroupBusy(door)) {
        return false;
      }
      if (door.isKeypad) {
        door.onInteract?.();
        return true;
      }
      if (door.onCustomInteract) {
        door.onCustomInteract(api);
        return true;
      }
      const opening = door.targetSlide === 0;
      for (const targetDoor of getLinkedDoors(door)) {
        const maxSlide = getMaxSlide(targetDoor);
        targetDoor.targetSlide = opening ? maxSlide : 0;
        targetDoor.motionStart = targetDoor.slide;
        targetDoor.motionTime = 0;
      }
      return true;
    },
    update(deltaTime) {
      if (deltaTime <= 0) {
        return;
      }
      for (const door of doors) {
        if (door.isKeypad) {
          continue;
        }
        if (door.verticalLift) {
          if (door.slide === door.targetSlide) {
            continue;
          }
          const distance = Math.abs(door.targetSlide - door.motionStart);
          const speed = door.slideSpeed ?? 2.4;
          const duration = distance * 4 / speed;
          door.motionTime = Math.min(door.motionTime + deltaTime, duration);
          const progress = duration > 0 ? door.motionTime / duration : 1;
          const time = progress * 2;
          const eased = time <= 1 ? time ** 4 / 2 : 1 - (2 - time) ** 4 / 2;
          door.slide = progress === 1
            ? door.targetSlide
            : THREE.MathUtils.lerp(door.motionStart, door.targetSlide, eased);
          syncDoorBody(door);
          continue;
        }
        const maxSlide = getMaxSlide(door);
        if (door.paused || door.slide !== door.targetSlide) {
          const touching = door.colliders.some(doorCol =>
            physics.playerColliders.some(collider =>
              doorCol.contactCollider(collider, CONTACT_CLEARANCE) !== null));
          if (touching) {
            door.paused = true;
            door.targetSlide = maxSlide;
            syncDoorBody(door);
            continue;
          }
          if (door.paused) {
            door.motionStart = door.slide;
            door.motionTime = 0;
          }
          door.paused = false;
        }
        const distance = Math.abs(door.targetSlide - door.motionStart);
        // 三次速度曲线的平均速度是最大速度的四分之一。
        const speed = door.slideSpeed ?? SLIDE_SPEED;
        const duration = distance * 4 / speed;
        door.motionTime = Math.min(door.motionTime + deltaTime, duration);
        const progress = duration > 0 ? door.motionTime / duration : 1;
        // 对 v(t) = C * min(t, 2 - t)^3 积分，得到归一化位移。
        const time = progress * 2;
        const eased = time <= 1 ? time ** 4 / 2 : 1 - (2 - time) ** 4 / 2;
        const change = THREE.MathUtils.lerp(door.motionStart, door.targetSlide, eased) - door.slide;
        let travelFraction = 1;
        if (change !== 0) {
          if (door.doubleLeaf) {
            for (const entry of door.leafEntries) {
              doorVelocity.set(change * entry.side / deltaTime, 0, 0)
                .applyQuaternion(entry.body.rotation());
              for (const collider of physics.playerColliders) {
                const hit = entry.collider.castCollider(
                  doorVelocity, collider, physics.playerBody.linvel(),
                  CONTACT_CLEARANCE, deltaTime, true,
                );
                if (hit) {
                  travelFraction = Math.min(travelFraction, hit.time_of_impact / deltaTime);
                  door.paused = true;
                  door.targetSlide = maxSlide;
                }
              }
            }
          } else {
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
                door.targetSlide = maxSlide;
              }
            }
          }
        }
        door.slide += change * THREE.MathUtils.clamp(travelFraction, 0, 1);
        if (progress === 1 && !door.paused) {
          door.slide = door.targetSlide;
        }
        syncDoorBody(door);
      }
    },
    syncVisuals() {
      for (const door of doors) {
        if (door.isKeypad) continue;
        if (door.paused || door.slide !== door.targetSlide) {
          door.pivot.updateMatrixWorld(true);
        }
      }
    },
  };
  return api;
}

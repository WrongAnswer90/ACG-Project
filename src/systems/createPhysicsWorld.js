import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';

const PLAYER_MASS = 8;
const GRAVITY = 30;
const PLAYER_CENTER_OF_MASS = { x: 0, y: -0.4, z: 0 };
const PLAYER_INERTIA = { x: 4 / 3, y: 4 / 3, z: 4 / 3 };
const IDENTITY_ROTATION = { x: 0, y: 0, z: 0, w: 1 };
const CONTACT_TOLERANCE = 0.02;

export async function createPhysicsWorld(room, player, onProgress = null) {
  const yieldFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));
  onProgress?.(0.08);
  await RAPIER.init();
  onProgress?.(0.32);
  await yieldFrame();

  const world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
  world.timestep = 1 / 120;

  if (room.useDefaultFloor !== false) {
    const floorBody = world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.1, 0),
    );
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(30, 0.1, 30).setFriction(0),
      floorBody,
    );
  }

  const shapes = room.physicsShapes ?? [];
  for (let i = 0; i < shapes.length; i += 1) {
    const shape = shapes[i];
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(...shape.position),
    );

    if (shape.type === 'box') {
      const collider = RAPIER.ColliderDesc.cuboid(...shape.halfExtents)
        .setFriction(shape.shapeType === 'platform' ? 0.0 : 0.0);
      world.createCollider(collider, body);
    } else {
      const collider = RAPIER.ColliderDesc.convexHull(shape.vertices);
      if (collider) {
        collider.setFriction(shape.friction ?? 1.2);
        world.createCollider(collider, body);
      }
    }

    if ((i + 1) % 24 === 0 && i + 1 < shapes.length) {
      onProgress?.(0.32 + 0.52 * ((i + 1) / shapes.length));
      await yieldFrame();
    }
  }
  onProgress?.(0.90);
  await yieldFrame();

  const kinematicTmpPos = new THREE.Vector3();
  for (const entry of room.kinematicPlatforms ?? []) {
    if (!entry?.object || !entry?.size) continue;
    entry.object.updateWorldMatrix(true, false);
    entry.object.getWorldPosition(kinematicTmpPos);
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased()
        .setTranslation(kinematicTmpPos.x, kinematicTmpPos.y, kinematicTmpPos.z),
    );
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(entry.size[0] / 2, entry.size[1] / 2, entry.size[2] / 2)
        .setFriction(entry.friction ?? 0.9),
      body,
    );
    entry.body = body;
    entry.sync = (immediate = false) => {
      entry.object.updateWorldMatrix(true, false);
      entry.object.getWorldPosition(kinematicTmpPos);
      if (immediate) body.setTranslation(kinematicTmpPos, true);
      body.setNextKinematicTranslation(kinematicTmpPos);
    };
  }

  for (const barrier of room.breakableBarriers ?? []) {
    if (!barrier?.position || !barrier?.size) continue;
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(...barrier.position),
    );
    let collider = world.createCollider(
      RAPIER.ColliderDesc.cuboid(barrier.size[0] / 2, barrier.size[1] / 2, barrier.size[2] / 2)
        .setFriction(barrier.friction ?? 0.5),
      body,
    );
    barrier.setPosition = (x, y, z) => {
      if (collider) {
        body.setNextKinematicTranslation({ x, y, z });
      }
    };
    barrier.disable = () => {
      if (collider) {
        world.removeCollider(collider, true);
        collider = null;
      }
    };
  }

  const dynamicPickups = [];
  for (const pickup of room.pickups ?? []) {
    if (!pickup.halfExtents) continue;
    const pos = pickup.object.position;
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(pos.x, pos.y, pos.z)
        .setLinearDamping(2.5)
        .setAngularDamping(3.5)
        .setCcdEnabled(true),
    );
    let collider = world.createCollider(
      RAPIER.ColliderDesc.cuboid(...pickup.halfExtents)
        .setDensity(1.4)
        .setFriction(0.6)
        .setRestitution(0.2),
      body,
    );
    const entry = { pickup, body, removed: false };
    dynamicPickups.push(entry);
    pickup.disableCollider = () => {
      if (collider) {
        world.removeCollider(collider, true);
        collider = null;
      }
      if (!entry.removed) {
        body.setEnabled(false);
      }
    };
    pickup.removePhysics = () => {
      if (collider) {
        world.removeCollider(collider, true);
        collider = null;
      }
      if (!entry.removed) {
        entry.removed = true;
        world.removeRigidBody(body);
      }
    };
  }

  const dynamicProps = [];
  const propQuat = new THREE.Quaternion();
  const propOffset = new THREE.Vector3();
  for (const prop of room.dynamicProps ?? []) {
    if (!prop.halfExtents) continue;
    const pos = prop.object.position;
    const q = prop.object.quaternion;
    const centerOffsetY = prop.centerOffsetY ?? prop.halfExtents[1];
    const [hx, hy, hz] = prop.halfExtents;
    const volume = Math.max(1e-4, 8 * hx * hy * hz);
    const density = (prop.mass ?? 4.5) / volume;
    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(pos.x, pos.y + centerOffsetY, pos.z)
      .setRotation({ x: q.x, y: q.y, z: q.z, w: q.w })
      .setLinearDamping(prop.linearDamping ?? 2.6)
      .setAngularDamping(prop.angularDamping ?? 3.6)
      .setCcdEnabled(true);
    if (prop.lockTilt) {
      bodyDesc.enabledRotations(false, true, false);
    }
    const body = world.createRigidBody(bodyDesc);
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(hx, hy, hz)
        .setDensity(density)
        .setFriction(prop.friction ?? 0.45)
        .setRestitution(0.05),
      body,
    );
    dynamicProps.push({ prop, body, centerOffsetY });
  }

  const playerBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(player.position.x, player.position.y, player.position.z)
      .setLinearDamping(1.6)
      .setAngularDamping(4)
      .setCanSleep(false)
      .setCcdEnabled(true)
      .enabledRotations(true, true, true)
      .setAdditionalMassProperties(
        PLAYER_MASS,
        PLAYER_CENTER_OF_MASS,
        PLAYER_INERTIA,
        IDENTITY_ROTATION,
      ),
  );
  const inversePlayer = new THREE.Matrix4();
  const localTransform = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const vertex = new THREE.Vector3();
  player.updateWorldMatrix(true, false);
  inversePlayer.copy(player.matrixWorld).invert();
  const colliderBindings = player.userData.colliders.map((definition) => {
    definition.object.updateWorldMatrix(true, false);
    localTransform.multiplyMatrices(inversePlayer, definition.object.matrixWorld);
    localTransform.decompose(position, rotation, scale);
    let descriptor;
    if (definition.type === 'box') {
      descriptor = RAPIER.ColliderDesc.cuboid(
        definition.halfExtents[0] * scale.x,
        definition.halfExtents[1] * scale.y,
        definition.halfExtents[2] * scale.z,
      );
    } else {
      const vertices = new Float32Array(definition.vertices.length);
      for (let offset = 0; offset < vertices.length; offset += 3) {
        vertex.fromArray(definition.vertices, offset).multiply(scale).toArray(vertices, offset);
      }
      descriptor = RAPIER.ColliderDesc.convexHull(vertices);
    }
    descriptor.setTranslation(position.x, position.y, position.z)
      .setRotation(rotation)
      .setFriction(1.1)
      .setRestitution(0)
      .setDensity(0);
    return { definition, collider: world.createCollider(descriptor, playerBody), scale: scale.clone() };
  });
  const playerColliders = colliderBindings.map(({ collider }) => collider);

  function limitArmExtension(joint, requested) {
    const binding = colliderBindings.find(item => item.definition.object.name === `${joint.name}-collider`);
    if (!binding) return requested;
    const previous = joint.getValue();
    function blocked(value) {
      joint.setValue(value);
      binding.definition.object.updateWorldMatrix(true, false);
      binding.definition.object.matrixWorld.decompose(position, rotation, scale);
      const half = binding.definition.halfExtents;
      const shape = new RAPIER.Cuboid(half[0] * scale.x, half[1] * scale.y, half[2] * scale.z);
      let collision = false;
      world.forEachCollider(other => {
        if (collision || other.parent()?.handle === playerBody.handle || other.isSensor()) return;
        const contact = other.contactShape(shape, position, rotation, 0.02);
        if (contact && contact.distance < 0.02) collision = true;
      });
      return collision;
    }
    if (!blocked(requested)) {
      joint.setValue(previous);
      return requested;
    }
    let low = 0;
    let high = requested;
    if (!blocked(low)) {
      for (let i = 0; i < 12; i++) {
        const mid = (low + high) / 2;
        if (blocked(mid)) high = mid;
        else low = mid;
      }
    }
    joint.setValue(previous);
    return low;
  }

  function syncPlayerColliders() {
    player.updateWorldMatrix(true, false);
    inversePlayer.copy(player.matrixWorld).invert();
    for (const binding of colliderBindings) {
      const { definition, collider } = binding;
      definition.object.updateWorldMatrix(true, false);
      localTransform.multiplyMatrices(inversePlayer, definition.object.matrixWorld);
      localTransform.decompose(position, rotation, scale);
      collider.setTranslationWrtParent(position);
      collider.setRotationWrtParent(rotation);
      if (definition.resizeWithScale && scale.distanceToSquared(binding.scale) > 1e-12) {
        collider.setHalfExtents({
          x: definition.halfExtents[0] * scale.x,
          y: definition.halfExtents[1] * scale.y,
          z: definition.halfExtents[2] * scale.z,
        });
        binding.scale.copy(scale);
      }
    }
    for (const item of dynamicPickups) {
      if (item.removed || item.pickup.collected || !item.body.isEnabled()) continue;
      const t = item.body.translation();
      const r = item.body.rotation();
      item.pickup.object.position.set(t.x, t.y, t.z);
      item.pickup.object.quaternion.set(r.x, r.y, r.z, r.w);
    }
    for (const item of dynamicProps) {
      const t = item.body.translation();
      const r = item.body.rotation();
      propQuat.set(r.x, r.y, r.z, r.w);
      propOffset.set(0, item.centerOffsetY, 0).applyQuaternion(propQuat);
      item.prop.object.quaternion.copy(propQuat);
      item.prop.object.position.set(
        t.x - propOffset.x,
        t.y - propOffset.y,
        t.z - propOffset.z,
      );
    }
    world.propagateModifiedBodyPositionsToColliders();
  }

  return {
    world,
    playerBody,
    playerCollider: playerColliders[0],
    playerColliders,
    syncPlayerColliders,
    limitArmExtension,
    fixedTimeStep: 1 / 120,
    hasPlayerGroundContact() {
      return playerColliders.some((playerCollider) => {
        let supported = false;
        world.contactPairsWith(playerCollider, (otherCollider) => {
          world.contactPair(playerCollider, otherCollider, (manifold, flipped) => {
            const normal = manifold.normal();
            const supportNormalY = flipped ? normal.y : -normal.y;
            // 身体和两侧履带都能提供地面支撑，用于抓地与翻车检测。
            if (supportNormalY <= 0.5) {
              return;
            }
            for (let index = 0; index < manifold.numSolverContacts(); index += 1) {
              if (manifold.solverContactDist(index) <= CONTACT_TOLERANCE) {
                supported = true;
                break;
              }
            }
          });
        });
        return supported;
      });
    },
    dispose() {
      world.free();
    },
  };
}

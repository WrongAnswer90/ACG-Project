import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';

export function createColliderDebug(physics) {
  const group = new THREE.Group();
  group.name = 'collider-debug';
  group.visible = false;
  const colliders = [];
  const materials = new Map();

  physics.world.forEachCollider((collider) => {
    const dynamic = collider.parent()?.isDynamic() ?? false;
    if (!materials.has(dynamic)) {
      const color = dynamic ? 0x9dff00 : 0x00ffed;
      materials.set(dynamic, {
        surface: new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: dynamic ? 0.25 : 0.12,
          side: THREE.DoubleSide,
          forceSinglePass: true,
          depthTest: false,
          depthWrite: false,
          toneMapped: false,
          fog: false,
        }),
        edge: new THREE.LineBasicMaterial({
          color,
          transparent: true,
          opacity: 0.85,
          depthTest: false,
          depthWrite: false,
          toneMapped: false,
          fog: false,
        }),
      });
    }

    let geometry;
    if (collider.shapeType() === RAPIER.ShapeType.Cuboid) {
      const halfExtents = collider.halfExtents();
      geometry = new THREE.BoxGeometry(halfExtents.x * 2, halfExtents.y * 2, halfExtents.z * 2);
    } else {
      // 从物理引擎读取求解后的凸包表面，包含底部圆角的实际分段。
      geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(collider.vertices(), 3));
      geometry.setIndex(new THREE.BufferAttribute(collider.indices(), 1));
    }
    const material = materials.get(dynamic);
    const mesh = new THREE.Mesh(geometry, material.surface);
    mesh.name = `collider-${collider.handle}`;
    mesh.renderOrder = 1000;
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry), material.edge);
    edges.renderOrder = 1001;
    mesh.add(edges);
    group.add(mesh);
    colliders.push({ collider, handle: collider.handle, mesh, halfExtents: collider.shapeType() === RAPIER.ShapeType.Cuboid
      ? collider.halfExtents() : null });
  });

  function update() {
    if (!group.visible) {
      return;
    }
    for (const entry of colliders) {
      const { collider, handle, mesh, halfExtents } = entry;
      if (!physics.world.getCollider(handle) || !collider.isEnabled()) {
        mesh.visible = false;
        continue;
      }
      mesh.visible = true;
      mesh.position.copy(collider.translation());
      mesh.quaternion.copy(collider.rotation());
      if (halfExtents) {
        const current = collider.halfExtents();
        mesh.scale.set(current.x / halfExtents.x, current.y / halfExtents.y, current.z / halfExtents.z);
      }
    }
  }

  return { group, update };
}

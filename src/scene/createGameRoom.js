import * as THREE from 'three';

export function createGameRoom() {
  const bounds = { minX: -12, maxX: 12, minZ: -8, maxZ: 8 };
  const group = new THREE.Group();
  group.name = 'hall-and-four-rooms';
  const occluders = [];
  const physicsShapes = [];
  const doors = [];
  const height = 5;
  const thickness = 0.35;
  const doorWidth = 2.2;
  const doorHeight = 2.8;
  const wallMaterial = new THREE.MeshStandardMaterial({ color: 0x83909c, roughness: 0.85 });
  const doorMaterial = new THREE.MeshStandardMaterial({ color: 0x637e88, metalness: 0.45, roughness: 0.5 });
  const trimMaterial = new THREE.MeshStandardMaterial({ color: 0x303d48, metalness: 0.6, roughness: 0.45 });
  const handleMaterial = new THREE.MeshStandardMaterial({ color: 0xd9c38c, metalness: 0.7, roughness: 0.3 });

  function addBox(name, size, position, material = wallMaterial) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
    mesh.name = name;
    mesh.position.set(...position);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    occluders.push(mesh);
    physicsShapes.push({
      type: 'box', shapeType: 'wall', position,
      halfExtents: size.map(value => value / 2),
    });
    return mesh;
  }

  addBox('outer-west-wall', [thickness, height, 16 + thickness * 2], [-12 - thickness / 2, height / 2, 0]);
  addBox('outer-east-wall', [thickness, height, 16 + thickness * 2], [12 + thickness / 2, height / 2, 0]);
  addBox('outer-south-wall', [24, height, thickness], [0, height / 2, 8 + thickness / 2]);
  for (const side of [-1, 1]) {
    addBox(`outer-north-wall-${side}`, [10, height, thickness], [side * 7, height / 2, -8 - thickness / 2]);
    addBox(`side-room-divider-${side}`, [6, height, thickness], [side * 9, height / 2, 0]);

    // 侧墙在四个门洞处断开，门洞上方保留过梁。
    const intervals = [[-8, -5.1], [-2.9, 2.9], [5.1, 8]];
    for (const [index, [start, end]] of intervals.entries()) {
      addBox(`hall-partition-${side}-${index}`, [thickness, height, end - start],
        [side * 6, height / 2, (start + end) / 2]);
    }
    for (const z of [-4, 4]) {
      addBox(`door-lintel-${side}-${z}`, [thickness, height - doorHeight, doorWidth],
        [side * 6, doorHeight + (height - doorHeight) / 2, z]);
      const pivot = new THREE.Group();
      pivot.name = `door-pivot-${side}-${z}`;
      pivot.position.set(side * 6, 0, z - doorWidth / 2);
      group.add(pivot);
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(0.18, doorHeight, doorWidth), doorMaterial);
      leaf.name = `small-door-${side}-${z}`;
      leaf.position.set(0, doorHeight / 2, doorWidth / 2);
      leaf.castShadow = true;
      leaf.receiveShadow = true;
      pivot.add(leaf);
      occluders.push(leaf);
      for (const face of [-1, 1]) {
        const handle = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 0.28), handleMaterial);
        handle.position.set(face * 0.12, -0.2, doorWidth / 2 - 0.3);
        leaf.add(handle);
      }
      doors.push({
        pivot, leaf, width: doorWidth, height: doorHeight, thickness: 0.18,
        openAngle: side * Math.PI / 2,
      });
    }
  }

  addBox('access-gate-lintel', [4, 1.2, thickness], [0, 4.4, -8 - thickness / 2]);
  addBox('locked-access-gate', [4, 3.8, 0.3], [0, 1.9, -8 - thickness / 2], trimMaterial);
  const readerMaterial = new THREE.MeshStandardMaterial({
    color: 0x8c3434, emissive: 0xb52c2c, emissiveIntensity: 0.8, roughness: 0.4,
  });
  const reader = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.32, 0.1), readerMaterial);
  reader.name = 'locked-access-reader';
  reader.position.set(2.35, 1.1, -7.9);
  group.add(reader);
  group.updateMatrixWorld(true);
  return { group, bounds, occluders, physicsShapes, doors, spawn: new THREE.Vector3(0, 0.54, 5.5) };
}

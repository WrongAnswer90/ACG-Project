import * as THREE from 'three';

export function createRoom() {
  const bounds = { minX: -12, maxX: 12, minZ: -12, maxZ: 12 };
  const height = 8;
  const thickness = 0.5;
  const width = bounds.maxX - bounds.minX;
  const depth = bounds.maxZ - bounds.minZ;
  const group = new THREE.Group();
  group.name = 'room-and-obstacles';

  const wallMaterial = new THREE.MeshStandardMaterial({
    color: 0x83909c,
    roughness: 0.85,
  });
  const platformMaterial = new THREE.MeshStandardMaterial({
    color: 0xc7cdd1,
    roughness: 0.24,
    metalness: 0.88,
  });
  const rampMaterial = new THREE.MeshStandardMaterial({
    color: 0x9b7657,
    roughness: 0.9,
    side: THREE.DoubleSide,
  });

  const occluders = [];
  const physicsShapes = [];
  const walls = [];

  function addBox(name, size, position, material, shapeType = 'wall') {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(size.x, size.y, size.z),
      material,
    );
    mesh.name = name;
    mesh.position.copy(position);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    occluders.push(mesh);
    if (shapeType === 'wall') {
      walls.push({ mesh, roomId: 'test', attachments: [] });
    }
    physicsShapes.push({
      type: 'box',
      shapeType,
      position: [position.x, position.y, position.z],
      halfExtents: [size.x / 2, size.y / 2, size.z / 2],
    });
  }

  const wallDefinitions = [
    { name: 'west-wall', size: [thickness, height, depth + thickness * 2],
      x: bounds.minX - thickness / 2, z: 0 },
    { name: 'east-wall', size: [thickness, height, depth + thickness * 2],
      x: bounds.maxX + thickness / 2, z: 0 },
    { name: 'north-wall', size: [width + thickness * 2, height, thickness],
      x: 0, z: bounds.minZ - thickness / 2 },
    { name: 'south-wall', size: [width + thickness * 2, height, thickness],
      x: 0, z: bounds.maxZ + thickness / 2 },
  ];

  for (const definition of wallDefinitions) {
    const size = new THREE.Vector3(...definition.size);
    const position = new THREE.Vector3(definition.x, height / 2, definition.z);
    addBox(definition.name, size, position, wallMaterial);
  }

  // 低矮平台，高 0.45 米，方便测试机器人爬上和驶下。
  const platformSize = new THREE.Vector3(2.5, 0.45, 2.1);
  const platformPosition = new THREE.Vector3(2.4, platformSize.y / 2, -2.25);
  addBox('low-platform', platformSize, platformPosition, platformMaterial, 'platform');

  // 所有坡道沿用原先 0.45 / 2.7 的坡度。
  const rampWidth = 2.2;
  const rampLength = 2.7;
  const rampHeight = platformSize.y;

  function addRamp(name, x, z, baseHeight, rise, yaw = 0) {
    const length = rise * rampLength / rampHeight;
    const vertices = new Float32Array([
      -rampWidth / 2, baseHeight, length / 2,
      rampWidth / 2, baseHeight, length / 2,
      -rampWidth / 2, baseHeight + rise, -length / 2,
      rampWidth / 2, baseHeight + rise, -length / 2,
      -rampWidth / 2, 0, length / 2,
      rampWidth / 2, 0, length / 2,
      -rampWidth / 2, 0, -length / 2,
      rampWidth / 2, 0, -length / 2,
    ]);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
    geometry.setIndex([
      0, 1, 2, 1, 3, 2,
      0, 2, 4, 2, 6, 4,
      1, 5, 3, 3, 5, 7,
      2, 3, 6, 3, 7, 6,
      0, 4, 1, 1, 4, 5,
      4, 6, 5, 5, 6, 7,
    ]);
    // 同时旋转渲染与碰撞顶点，保证转向坡道的接触面一致。
    geometry.rotateY(yaw);
    // 每个三角面独立计算法线，避免侧面与顶面、底面之间的法线被平均。
    const flatGeometry = geometry.toNonIndexed();
    flatGeometry.computeVertexNormals();
    geometry.dispose();
    const ramp = new THREE.Mesh(flatGeometry, rampMaterial);
    ramp.name = name;
    ramp.position.set(x, 0, z);
    ramp.castShadow = true;
    ramp.receiveShadow = true;
    group.add(ramp);
    occluders.push(ramp);
    physicsShapes.push({
      type: 'convexHull',
      shapeType: 'ramp',
      position: [x, 0, z],
      vertices: geometry.getAttribute('position').array,
    });
  }

  addRamp('low-ramp', 2.4, 0.15, 0, rampHeight);
  // 平台串联折返坡道，从原来的低台逐级爬升，最后由长坡回到地面。
  addRamp('west-ramp', -0.2, -2.25, rampHeight, rampHeight, Math.PI / 2);
  addBox('middle-platform', new THREE.Vector3(2.1, 0.9, 2.5),
    new THREE.Vector3(-2.6, 0.45, -2.25), platformMaterial, 'platform');
  addRamp('south-ramp', -2.6, 0.35, 0.9, rampHeight, Math.PI);
  addBox('upper-platform', new THREE.Vector3(2.5, 1.35, 2.1),
    new THREE.Vector3(-2.6, 0.675, 2.75), platformMaterial, 'platform');
  addRamp('upper-south-ramp', -2.6, 5.15, 1.35, rampHeight, Math.PI);
  addBox('high-platform', new THREE.Vector3(2.5, 1.8, 2.1),
    new THREE.Vector3(-2.6, 0.9, 7.55), platformMaterial, 'platform');
  addRamp('return-ramp', 4.05, 7.55, 0, 1.8, Math.PI / 2);

  group.updateMatrixWorld(true);
  return { group, bounds, occluders, physicsShapes, walls, roomCenters: { test: [0, 0, 0] } };
}

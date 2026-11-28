import * as THREE from 'three';

const TRACK_WIDTH = 0.8;
const PLATE_THICKNESS = 0.09;

// 在侧视平面中逆时针排列三个滑轮，u 轴对应模型的 -Z 方向。
const wheels = [
  { center: new THREE.Vector2(-1.25, 0.54), radius: 0.4 },
  { center: new THREE.Vector2(1.25, 0.54), radius: 0.4 },
  { center: new THREE.Vector2(-0.5, 1.3), radius: 0.24 },
];

function createTrackPath() {
  // 不同轮径之间使用外公切线，让履带同时贴合大小轮。
  const edges = wheels.map((wheel, index) => {
    const next = wheels[(index + 1) % wheels.length];
    const radius = wheel.radius + PLATE_THICKNESS / 2;
    const nextRadius = next.radius + PLATE_THICKNESS / 2;
    const direction = next.center.clone().sub(wheel.center);
    const distance = direction.length();
    direction.divideScalar(distance);
    const radiusRatio = (radius - nextRadius) / distance;
    const normal = new THREE.Vector2(direction.y, -direction.x)
      .multiplyScalar(Math.sqrt(1 - radiusRatio * radiusRatio))
      .addScaledVector(direction, radiusRatio);
    const startPoint = wheel.center.clone().addScaledVector(normal, radius);
    const endPoint = next.center.clone().addScaledVector(normal, nextRadius);
    const tangent = endPoint.clone().sub(startPoint);
    const length = tangent.length();
    tangent.divideScalar(length);
    return { normal, startPoint, direction: tangent, length };
  });
  const segments = [];
  let length = 0;
  for (let index = 0; index < wheels.length; index += 1) {
    const { center, radius } = wheels[index];
    const pathRadius = radius + PLATE_THICKNESS / 2;
    const incoming = edges[(index + wheels.length - 1) % wheels.length].normal;
    const edge = edges[index];
    const startAngle = Math.atan2(incoming.y, incoming.x);
    const endAngle = Math.atan2(edge.normal.y, edge.normal.x);
    const sweep = THREE.MathUtils.euclideanModulo(endAngle - startAngle, Math.PI * 2);
    const arcLength = sweep * pathRadius;
    segments.push({ type: 'arc', center, pathRadius, startAngle, length: arcLength, start: length });
    length += arcLength;

    segments.push({
      type: 'line', startPoint: edge.startPoint, direction: edge.direction,
      length: edge.length, start: length,
    });
    length += edge.length;
  }

  return {
    length,
    sample(distance, position, tangent) {
      const wrapped = THREE.MathUtils.euclideanModulo(distance, length);
      const segment = segments.find((part) => wrapped < part.start + part.length) ?? segments.at(-1);
      const localDistance = wrapped - segment.start;
      if (segment.type === 'arc') {
        const angle = segment.startAngle + localDistance / segment.pathRadius;
        position.set(
          segment.center.x + Math.cos(angle) * segment.pathRadius,
          segment.center.y + Math.sin(angle) * segment.pathRadius,
        );
        tangent.set(-Math.sin(angle), Math.cos(angle));
      } else {
        position.copy(segment.startPoint).addScaledVector(segment.direction, localDistance);
        tangent.copy(segment.direction);
      }
    },
  };
}

function createPulley({ center, radius }, materials) {
  const pulley = new THREE.Group();
  pulley.position.set(0, center.y, -center.x);

  function addCylinder(radius, width, material, x = 0) {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, width, 48), material);
    mesh.rotation.z = Math.PI / 2;
    mesh.position.x = x;
    pulley.add(mesh);
  }

  addCylinder(radius, TRACK_WIDTH * 0.78, materials.rubber);
  for (const side of [-1, 1]) {
    const x = side * TRACK_WIDTH * 0.41;
    addCylinder(radius * 0.9, 0.035, materials.steel, x);
    addCylinder(radius * 0.68, 0.045, materials.inset, x + side * 0.025);
    addCylinder(radius * 0.25, 0.075, materials.hub, x + side * 0.05);
    for (let spokeIndex = 0; spokeIndex < 6; spokeIndex += 1) {
      const angle = spokeIndex * Math.PI / 3;
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.025, radius * 0.6, 0.045), materials.steel);
      spoke.position.set(x + side * 0.055, Math.cos(angle) * radius * 0.47, Math.sin(angle) * radius * 0.47);
      spoke.rotation.x = angle;
      pulley.add(spoke);
    }
  }
  return pulley;
}

export function createTrack() {
  const group = new THREE.Group();
  group.name = 'triangular-track-debug';
  const materials = {
    steel: new THREE.MeshStandardMaterial({ color: 0x75818a, metalness: 0.8, roughness: 0.38 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x222a30, roughness: 0.88 }),
    inset: new THREE.MeshStandardMaterial({ color: 0x303c43, metalness: 0.55, roughness: 0.6 }),
    hub: new THREE.MeshStandardMaterial({ color: 0xc1a05b, metalness: 0.7, roughness: 0.35 }),
  };
  const pulleys = wheels.map((wheel) => createPulley(wheel, materials));
  group.add(...pulleys);

  const path = createTrackPath();
  const plateCount = Math.ceil(path.length / 0.23);
  const pitch = path.length / plateCount;
  // 用三个轮缘的包络构造整条履带的连续凸包，覆盖履带片、胶条和销轴。
  const colliderVertices = [];
  for (const { center, radius } of wheels) {
    const outerRadius = Math.hypot(radius + PLATE_THICKNESS + 0.035, pitch * 0.275) + 0.003;
    for (let index = 0; index < 64; index += 1) {
      const angle = index * Math.PI * 2 / 64;
      for (const side of [-1, 1]) {
        colliderVertices.push(
          side * (TRACK_WIDTH + 0.06) / 2,
          center.y + Math.sin(angle) * outerRadius,
          -center.x - Math.cos(angle) * outerRadius,
        );
      }
    }
  }
  const plates = new THREE.InstancedMesh(
    new THREE.BoxGeometry(TRACK_WIDTH, PLATE_THICKNESS, pitch * 0.88),
    materials.steel,
    plateCount,
  );
  const grips = new THREE.InstancedMesh(
    new THREE.BoxGeometry(TRACK_WIDTH * 0.94, 0.035, pitch * 0.55),
    materials.rubber,
    plateCount,
  );
  const pins = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.023, 0.023, TRACK_WIDTH + 0.06, 10).rotateZ(Math.PI / 2),
    materials.hub,
    plateCount,
  );
  group.add(plates, grips, pins);
  for (const mesh of [plates, grips, pins]) {
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // 履带片会沿路径移动，避免使用初始实例位置的包围体裁剪。
    mesh.frustumCulled = false;
  }
  group.traverse((object) => {
    if (object.isMesh) {
      object.castShadow = true;
      object.receiveShadow = true;
    }
  });

  const position = new THREE.Vector2();
  const tangent = new THREE.Vector2();
  const widthAxis = new THREE.Vector3(1, 0, 0);
  const normalAxis = new THREE.Vector3();
  const tangentAxis = new THREE.Vector3();
  const transform = new THREE.Object3D();
  const basis = new THREE.Matrix4();
  let offset = 0;

  function updatePlates() {
    for (let index = 0; index < plateCount; index += 1) {
      path.sample(index * pitch + offset, position, tangent);
      normalAxis.set(0, -tangent.x, -tangent.y);
      tangentAxis.set(0, tangent.y, -tangent.x);
      basis.makeBasis(widthAxis, normalAxis, tangentAxis);
      transform.quaternion.setFromRotationMatrix(basis);
      transform.position.set(0, position.y, -position.x);
      transform.updateMatrix();
      plates.setMatrixAt(index, transform.matrix);

      transform.position.addScaledVector(normalAxis, PLATE_THICKNESS / 2 + 0.0175);
      transform.updateMatrix();
      grips.setMatrixAt(index, transform.matrix);

      transform.position.set(0, position.y, -position.x).addScaledVector(tangentAxis, pitch * 0.44);
      transform.updateMatrix();
      pins.setMatrixAt(index, transform.matrix);
    }
    plates.instanceMatrix.needsUpdate = true;
    grips.instanceMatrix.needsUpdate = true;
    pins.instanceMatrix.needsUpdate = true;
  }

  updatePlates();
  return {
    group,
    colliderVertices: new Float32Array(colliderVertices),
    mountPoint: new THREE.Vector3(0, wheels[2].center.y, -wheels[2].center.x),
    update(travelDistance) {
      offset = THREE.MathUtils.euclideanModulo(offset - travelDistance, path.length);
      for (const [index, pulley] of pulleys.entries()) {
        pulley.rotation.x = THREE.MathUtils.euclideanModulo(
          pulley.rotation.x - travelDistance / wheels[index].radius,
          Math.PI * 2,
        );
      }
      updatePlates();
    },
  };
}

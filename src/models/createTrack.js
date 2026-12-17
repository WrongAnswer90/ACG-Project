import * as THREE from 'three';
import { createRobotPbrMaterial, createBoxGeometryWithWorldUV } from './createPbrMaterial.js';

const TRACK_WIDTH = 0.8;
const PLATE_THICKNESS = 0.115;

// 履带专属动态模糊参数（仅作用于履带片运动，与全局画面动态模糊独立）
export const trackBlurSettings = {
  enabled: true,
  ghostSteps: 3,       // 拖影残影步数（越大越丝滑）
  stepSpread: 0.085,   // 残影沿履带方向的拖尾间距系数
  maxOpacity: 0.34,    // 高速运动时的最大残影不透明度 [0, 1]
  speedScale: 32,      // 速度灵敏度（越大越容易触发模糊）
};

// 行走时上方顶点齿轮及连杆的位移参数（前进整体后移+震动，后退整体前移+震动）
export const topWheelMotionSettings = {
  enabled: false,
  shiftZ: 0.12,        // 整体前后偏移量（前进向 +Z 后移，后退向 -Z 前移）
  shiftY: -0.04,       // 整体受力下沉偏移量
  vibY: 0.04,          // 上下震动幅度
  vibZ: 0.02,          // 前后震动幅度
  freq: 2.2,           // 震动频率倍率
};

// 在侧视平面中逆时针排列三个滑轮，u 轴对应模型的 -Z 方向。
const baseWheels = [
  { center: new THREE.Vector2(-1.25, 0.54), radius: 0.4 },
  { center: new THREE.Vector2(1.25, 0.54), radius: 0.4 },
  { center: new THREE.Vector2(-0.45, 1.82), radius: 0.25 },
];

function createTrackPath(trackWheels) {
  let segments = [];
  let length = 0;

  function rebuild() {
    // 不同轮径之间使用外公切线，让履带同时贴合大小轮。
    const edges = trackWheels.map((wheel, index) => {
      const next = trackWheels[(index + 1) % trackWheels.length];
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
      const edgeLength = tangent.length();
      tangent.divideScalar(edgeLength);
      return { normal, startPoint, direction: tangent, length: edgeLength };
    });
    segments = [];
    length = 0;
    for (let index = 0; index < trackWheels.length; index += 1) {
      const { center, radius } = trackWheels[index];
      const pathRadius = radius + PLATE_THICKNESS / 2;
      const incoming = edges[(index + trackWheels.length - 1) % trackWheels.length].normal;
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
  }

  rebuild();

  return {
    get length() { return length; },
    rebuild,
    sample(distance, position, tangent, { sag = 0.055, waveAmp = 0, wavePhase = 0 } = {}) {
      const wrapped = THREE.MathUtils.euclideanModulo(distance, length);
      const segIndex = segments.findIndex((part) => wrapped < part.start + part.length);
      const segment = segIndex >= 0 ? segments[segIndex] : segments.at(-1);
      const localDistance = wrapped - segment.start;
      if (segment.type === 'arc') {
        const angle = segment.startAngle + localDistance / segment.pathRadius;
        position.set(
          segment.center.x + Math.cos(angle) * segment.pathRadius,
          segment.center.y + Math.sin(angle) * segment.pathRadius,
        );
        tangent.set(-Math.sin(angle), Math.cos(angle));
      } else {
        const t = THREE.MathUtils.clamp(localDistance / Math.max(segment.length, 1e-4), 0, 1);
        position.copy(segment.startPoint).addScaledVector(segment.direction, localDistance);
        tangent.copy(segment.direction);
        // 直线段不再完全笔直：上方跨度自然重力微垂，行驶时叠加行波震动
        const spanEnv = Math.sin(Math.PI * t);
        const isUpperSpan = segment.startPoint.y > 0.7 || (segment.startPoint.y + segment.direction.y * segment.length) > 0.7;
        const staticSag = isUpperSpan ? -sag * spanEnv : 0.012 * Math.sin(Math.PI * 3 * t) * spanEnv;
        const dynamicWave = waveAmp * spanEnv * (
          0.7 * Math.sin(t * Math.PI * 3 - wavePhase + segIndex * 1.7)
          + 0.3 * Math.sin(t * Math.PI * 5 + wavePhase * 1.6)
        );
        const normalX = -tangent.y;
        const normalY = tangent.x;
        // 上方跨度法线朝外上，下方跨度法线朝下，用世界 Y 下垂 + 法向波动更自然
        position.y += staticSag;
        position.x += normalX * dynamicWave;
        position.y += normalY * dynamicWave;
      }
    },
  };
}

function createGearGeometry(outerRadius, rootRadius, teeth, width) {
  const shape = new THREE.Shape();
  const step = (Math.PI * 2) / teeth;
  for (let i = 0; i < teeth; i += 1) {
    const a0 = i * step;
    const a1 = a0 + step * 0.22;
    const a2 = a0 + step * 0.34;
    const a3 = a0 + step * 0.66;
    const a4 = a0 + step * 0.78;
    if (i === 0) {
      shape.moveTo(Math.cos(a0) * rootRadius, Math.sin(a0) * rootRadius);
    } else {
      shape.lineTo(Math.cos(a0) * rootRadius, Math.sin(a0) * rootRadius);
    }
    shape.lineTo(Math.cos(a1) * rootRadius, Math.sin(a1) * rootRadius);
    shape.lineTo(Math.cos(a2) * outerRadius, Math.sin(a2) * outerRadius);
    shape.lineTo(Math.cos(a3) * outerRadius, Math.sin(a3) * outerRadius);
    shape.lineTo(Math.cos(a4) * rootRadius, Math.sin(a4) * rootRadius);
  }
  shape.closePath();

  const hole = new THREE.Path();
  hole.absarc(0, 0, rootRadius * 0.38, 0, Math.PI * 2, true);
  shape.holes.push(hole);

  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: true,
    bevelThickness: width * 0.12,
    bevelSize: width * 0.1,
    bevelSegments: 1,
  });
  geometry.center();
  // 旋转使齿轮轴线沿 X 轴
  geometry.rotateY(Math.PI / 2);
  return geometry;
}

function createPulley({ center, radius }, materials, { isDrive = false } = {}) {
  const pulley = new THREE.Group();
  pulley.position.set(0, center.y, -center.x);

  function addCylinder(r, width, material, x = 0) {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, width, 40), material);
    mesh.rotation.z = Math.PI / 2;
    mesh.position.x = x;
    pulley.add(mesh);
  }

  addCylinder(radius, TRACK_WIDTH * 0.76, materials.rubber);
  const teeth = isDrive ? 12 : 16;
  const gearGeometry = createGearGeometry(radius * 0.96, radius * 0.82, teeth, 0.04);

  for (const side of [-1, 1]) {
    const x = side * TRACK_WIDTH * 0.41;
    // 两侧带齿链轮
    const sprocket = new THREE.Mesh(gearGeometry, isDrive ? materials.hub : materials.steel);
    sprocket.position.x = x;
    pulley.add(sprocket);

    addCylinder(radius * 0.66, 0.045, materials.inset, x + side * 0.024);
    addCylinder(radius * 0.26, 0.085, materials.hub, x + side * 0.05);
    for (let spokeIndex = 0; spokeIndex < 6; spokeIndex += 1) {
      const angle = spokeIndex * Math.PI / 3;
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.026, radius * 0.56, 0.045), materials.steel);
      spoke.position.set(x + side * 0.054, Math.cos(angle) * radius * 0.45, Math.sin(angle) * radius * 0.45);
      spoke.rotation.x = angle;
      pulley.add(spoke);
    }
  }
  return pulley;
}

function createBogieChassis(materials) {
  const chassis = new THREE.Group();
  chassis.name = 'track-bogie-chassis';

  function addStrut(a, b, thickness, width, x, material) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, thickness, len), material);
    mesh.position.set(x, (a.y + b.y) / 2, -(a.x + b.x) / 2);
    mesh.rotation.x = Math.atan2(dy, dx);
    chassis.add(mesh);
    return mesh;
  }

  const w0 = baseWheels[0].center; // (-1.25, 0.54)
  const w1 = baseWheels[1].center; // ( 1.25, 0.54)
  const w2 = baseWheels[2].center; // (-0.45, 1.65)
  const dynamicStruts = [];
  const topCaps = [];

  // 内外两侧三角悬挂主梁，将三个轮子与底盘牢牢连成一体
  for (const side of [-1, 1]) {
    const frameX = side * TRACK_WIDTH * 0.49;
    addStrut(w0, w1, 0.16, 0.055, frameX, materials.inset);
    const frontStrut = addStrut(w0, w2, 0.14, 0.055, frameX, materials.inset);
    const rearStrut = addStrut(w1, w2, 0.14, 0.055, frameX, materials.inset);
    dynamicStruts.push(
      { mesh: frontStrut, anchor: w0, frameX, baseLen: w0.distanceTo(w2) },
      { mesh: rearStrut, anchor: w1, frameX, baseLen: w1.distanceTo(w2) },
    );

    // 主梁外侧加强筋与轮轴端盖
    baseWheels.forEach(({ center, radius }, wheelIdx) => {
      const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(radius * 0.34, radius * 0.34, 0.07, 16),
        materials.steel,
      );
      cap.rotation.z = Math.PI / 2;
      cap.position.set(frameX + side * 0.015, center.y, -center.x);
      chassis.add(cap);
      if (wheelIdx === 2) {
        topCaps.push({ mesh: cap, x: frameX + side * 0.015 });
      }
    });
  }

  // 左右两侧底梁之间的横向连接轴（贯穿履带内部，避免底部轮子悬空）
  let topAxle = null;
  baseWheels.forEach(({ center }, wheelIdx) => {
    const axle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.11, TRACK_WIDTH * 1.02, 16),
      materials.steel,
    );
    axle.rotation.z = Math.PI / 2;
    axle.position.set(0, center.y, -center.x);
    chassis.add(axle);
    if (wheelIdx === 2) {
      topAxle = axle;
    }
  });

  // 底部中间两个小承重托轮，贴合下履带
  const rollers = [];
  for (const rx of [-0.42, 0.42]) {
    const roller = new THREE.Group();
    roller.position.set(0, 0.30, -rx);
    const drum = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.16, TRACK_WIDTH * 0.72, 20),
      materials.rubber,
    );
    drum.rotation.z = Math.PI / 2;
    roller.add(drum);
    const core = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.08, TRACK_WIDTH * 1.02, 14),
      materials.hub,
    );
    core.rotation.z = Math.PI / 2;
    roller.add(core);
    chassis.add(roller);
    rollers.push(roller);
  }

  // 齿轮传动组件：外侧啮合中间传动齿轮，跟随主动轮反向啮合旋转
  const transmissionGears = [];
  const meshCenter = new THREE.Vector2(0.18, 1.1);
  const gearRadius = 0.24;
  const gearMesh = new THREE.Mesh(
    createGearGeometry(gearRadius, gearRadius * 0.78, 12, 0.055),
    materials.hub,
  );
  // 外侧传动齿轮放在外侧骨架旁
  const outerGearGroup = new THREE.Group();
  outerGearGroup.position.set(0, meshCenter.y, -meshCenter.x);
  for (const side of [-1, 1]) {
    const g = gearMesh.clone();
    g.position.x = side * TRACK_WIDTH * 0.54;
    outerGearGroup.add(g);
    const pin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.06, 0.09, 12),
      materials.steel,
    );
    pin.rotation.z = Math.PI / 2;
    pin.position.x = side * TRACK_WIDTH * 0.54;
    outerGearGroup.add(pin);
  }
  chassis.add(outerGearGroup);
  transmissionGears.push({ group: outerGearGroup, radius: gearRadius });

  // 另一组小惰轮齿轮啮合在驱动轮与前轮之间
  const frontGearRadius = 0.17;
  const frontGearGroup = new THREE.Group();
  frontGearGroup.position.set(0, 1.08, 0.85);
  const frontGearGeo = createGearGeometry(frontGearRadius, frontGearRadius * 0.76, 10, 0.05);
  for (const side of [-1, 1]) {
    const fg = new THREE.Mesh(frontGearGeo, materials.steel);
    fg.position.x = side * TRACK_WIDTH * 0.54;
    frontGearGroup.add(fg);
  }
  chassis.add(frontGearGroup);
  transmissionGears.push({ group: frontGearGroup, radius: frontGearRadius });

  return {
    chassis,
    rollers,
    transmissionGears,
    updateTopLinkage(topCenter, dy, dz) {
      if (topAxle) {
        topAxle.position.set(0, topCenter.y, -topCenter.x);
      }
      for (const cap of topCaps) {
        cap.mesh.position.set(cap.x, topCenter.y, -topCenter.x);
      }
      for (const { mesh, anchor, frameX, baseLen } of dynamicStruts) {
        const dx = topCenter.x - anchor.x;
        const ddy = topCenter.y - anchor.y;
        const len = Math.hypot(dx, ddy);
        mesh.position.set(frameX, (anchor.y + topCenter.y) / 2, -(anchor.x + topCenter.x) / 2);
        mesh.rotation.x = Math.atan2(ddy, dx);
        mesh.scale.z = len / baseLen;
      }
      // 中间传动齿轮跟随连杆一起联动微移
      transmissionGears[0].group.position.set(0, 1.18 + dy * 0.5, -0.18 + dz * 0.5);
      transmissionGears[1].group.position.set(0, 1.16 + dy * 0.5, 0.85 + dz * 0.5);
    },
  };
}

function normalizePlanarUVs(geometry) {
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  const spanX = Math.max(max.x - min.x, 1e-4);
  const spanZ = Math.max(max.z - min.z, 1e-4);
  const pos = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  for (let i = 0; i < pos.count; i += 1) {
    uv.setXY(
      i,
      (pos.getX(i) - min.x) / spanX,
      (pos.getZ(i) - min.z) / spanZ,
    );
  }
  uv.needsUpdate = true;
  return geometry;
}

function createTrackShoeGeometry(width, thickness, pitch) {
  // 俯视轮廓（X-Y 平面，旋转后为 X-Z 平面）：中间凸出与两侧凸耳相互咬合的坦克履带片
  const halfX = width / 2;
  const lugX = width * 0.23; // 中间舌片半宽
  const halfZ = (pitch * 0.92) / 2;
  const tab = halfZ * 0.42;

  const shape = new THREE.Shape();
  // 顺时针/逆时针勾勒“前凹后凸、两侧前伸”的凹凸咬合履带片
  shape.moveTo(-halfX, -halfZ + tab);
  shape.lineTo(-lugX, -halfZ + tab);
  shape.lineTo(-lugX, -halfZ - tab * 0.7);
  shape.lineTo(lugX, -halfZ - tab * 0.7);
  shape.lineTo(lugX, -halfZ + tab);
  shape.lineTo(halfX, -halfZ + tab);
  shape.lineTo(halfX, halfZ + tab * 0.7);
  shape.lineTo(lugX + 0.015, halfZ + tab * 0.7);
  shape.lineTo(lugX + 0.015, halfZ - tab);
  shape.lineTo(-lugX - 0.015, halfZ - tab);
  shape.lineTo(-lugX - 0.015, halfZ + tab * 0.7);
  shape.lineTo(-halfX, halfZ + tab * 0.7);
  shape.closePath();

  // 左右两个真实镂空减重孔
  for (const sx of [-1, 1]) {
    const hole = new THREE.Path();
    const hx0 = sx < 0 ? -halfX * 0.74 : halfX * 0.18;
    const hx1 = sx < 0 ? -halfX * 0.18 : halfX * 0.74;
    const hz0 = -halfZ * 0.32;
    const hz1 = halfZ * 0.28;
    hole.moveTo(hx0, hz0);
    hole.lineTo(hx1, hz0);
    hole.lineTo(hx1, hz1);
    hole.lineTo(hx0, hz1);
    hole.closePath();
    shape.holes.push(hole);
  }

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.008,
    bevelSegments: 1,
  });
  geo.center();
  // 挤压深度原本沿 Z，绕 X 旋转 -90° 使其沿 Y（法线方向）
  geo.rotateX(-Math.PI / 2);
  return normalizePlanarUVs(geo);
}

export function createTrack() {
  const group = new THREE.Group();
  group.name = 'triangular-track-debug';
  const materials = {
    steel: new THREE.MeshStandardMaterial({ color: 0x3a342e, metalness: 0.32, roughness: 0.82 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x1c2126, roughness: 0.9 }),
    inset: new THREE.MeshStandardMaterial({ color: 0x221e1b, metalness: 0.28, roughness: 0.82 }),
    hub: new THREE.MeshStandardMaterial({ color: 0x6e5a38, metalness: 0.38, roughness: 0.72 }),
    shoe: createRobotPbrMaterial('trackShoe'),
    pad: createRobotPbrMaterial('trackPad'),
  };
  const wheels = baseWheels.map((wheel) => ({
    center: wheel.center.clone(),
    radius: wheel.radius,
  }));
  const pulleys = wheels.map((wheel, index) => createPulley(wheel, materials, { isDrive: index === 2 }));
  group.add(...pulleys);

  const { chassis, rollers, transmissionGears, updateTopLinkage } = createBogieChassis(materials);
  group.add(chassis);

  const path = createTrackPath(wheels);
  // 履带片沿路径宽度调整为 0.69 * 3/4 = 0.5175
  const plateCount = Math.ceil(path.length / 0.5175);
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
    createTrackShoeGeometry(TRACK_WIDTH, PLATE_THICKNESS, pitch),
    materials.shoe,
    plateCount,
  );
  // 履带专属运动残影（仅在履带高速转动时沿履带路径显示动态模糊）
  const blurMaterial = materials.shoe.clone();
  blurMaterial.transparent = true;
  blurMaterial.opacity = 0;
  blurMaterial.depthWrite = false;
  const blurPlates = new THREE.InstancedMesh(
    plates.geometry,
    blurMaterial,
    plateCount * trackBlurSettings.ghostSteps,
  );
  blurPlates.visible = false;
  // 内侧导向齿（嵌在双侧链轮中间）
  const guideHorns = new THREE.InstancedMesh(
    createBoxGeometryWithWorldUV(0.095, 0.065, pitch * 0.3, 0.3),
    materials.shoe,
    plateCount,
  );
  // 铰链销轴与两端六角锁紧端帽
  const pins = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.032, 0.032, TRACK_WIDTH + 0.09, 10).rotateZ(Math.PI / 2),
    materials.hub,
    plateCount,
  );
  const pinCapGeo = new THREE.CylinderGeometry(0.048, 0.048, 0.032, 6).rotateZ(Math.PI / 2);
  const pinCapsLeft = new THREE.InstancedMesh(pinCapGeo, materials.steel, plateCount);
  const pinCapsRight = new THREE.InstancedMesh(pinCapGeo, materials.steel, plateCount);

  group.add(plates, blurPlates, guideHorns, pins, pinCapsLeft, pinCapsRight);
  for (const mesh of [plates, blurPlates, guideHorns, pins, pinCapsLeft, pinCapsRight]) {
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

  const posA = new THREE.Vector2();
  const posB = new THREE.Vector2();
  const tanDummy = new THREE.Vector2();
  const widthAxis = new THREE.Vector3(1, 0, 0);
  const normalAxis = new THREE.Vector3();
  const tangentAxis = new THREE.Vector3();
  const transform = new THREE.Object3D();
  const basis = new THREE.Matrix4();
  let offset = 0;
  let wavePhase = 0;
  let flutterStrength = 0;
  let signedDriveStrength = 0;
  let lastTravelDirection = 1;

  function updatePlates() {
    const waveAmp = 0.04+flutterStrength * 0.1;
    const showBlur = trackBlurSettings.enabled && flutterStrength > 0.03;
    blurPlates.visible = showBlur;
    blurMaterial.opacity = showBlur ? flutterStrength * trackBlurSettings.maxOpacity : 0;

    for (let index = 0; index < plateCount; index += 1) {
      // 采样前后两个铰链销轴位置，用弦向量定方向，确保转弯处首尾严丝合缝咬合
      path.sample((index - 0.5) * pitch + offset, posA, tanDummy, {
        sag: 0.075,
        waveAmp,
        wavePhase,
      });
      path.sample((index + 0.5) * pitch + offset, posB, tanDummy, {
        sag: 0.075,
        waveAmp,
        wavePhase,
      });

      const midY = (posA.y + posB.y) * 0.5;
      const midZ = -(posA.x + posB.x) * 0.5;
      tangentAxis.set(0, posB.y - posA.y, -(posB.x - posA.x)).normalize();
      normalAxis.set(0, tangentAxis.z, -tangentAxis.y);
      basis.makeBasis(widthAxis, normalAxis, tangentAxis);
      transform.quaternion.setFromRotationMatrix(basis);

      transform.position.set(0, midY, midZ);
      transform.updateMatrix();
      plates.setMatrixAt(index, transform.matrix);

      // 内侧导向齿
      transform.position.set(0, midY, midZ)
        .addScaledVector(normalAxis, -PLATE_THICKNESS / 2 - 0.02);
      transform.updateMatrix();
      guideHorns.setMatrixAt(index, transform.matrix);

      // 铰链销轴与两侧六角端帽直接落在后铰链点 posB 上，正好穿过咬合舌片与凸耳
      const pinY = posB.y;
      const pinZ = -posB.x;
      transform.position.set(0, pinY, pinZ);
      transform.updateMatrix();
      pins.setMatrixAt(index, transform.matrix);
      transform.position.set(-(TRACK_WIDTH / 2 + 0.036), pinY, pinZ);
      transform.updateMatrix();
      pinCapsLeft.setMatrixAt(index, transform.matrix);
      transform.position.set(TRACK_WIDTH / 2 + 0.036, pinY, pinZ);
      transform.updateMatrix();
      pinCapsRight.setMatrixAt(index, transform.matrix);

      // 履带专属运动模糊拖影：沿运动反方向分布多步残影
      if (showBlur) {
        for (let step = 1; step <= trackBlurSettings.ghostSteps; step += 1) {
          const lag = lastTravelDirection * step * trackBlurSettings.stepSpread * pitch * flutterStrength;
          path.sample((index - 0.5) * pitch + offset + lag, posA, tanDummy, { sag: 0.055, waveAmp, wavePhase });
          path.sample((index + 0.5) * pitch + offset + lag, posB, tanDummy, { sag: 0.055, waveAmp, wavePhase });
          tangentAxis.set(0, posB.y - posA.y, -(posB.x - posA.x)).normalize();
          normalAxis.set(0, tangentAxis.z, -tangentAxis.y);
          basis.makeBasis(widthAxis, normalAxis, tangentAxis);
          transform.quaternion.setFromRotationMatrix(basis);
          transform.position.set(0, (posA.y + posB.y) * 0.5, -(posA.x + posB.x) * 0.5);
          transform.updateMatrix();
          blurPlates.setMatrixAt((step - 1) * plateCount + index, transform.matrix);
        }
      }
    }
    for (const mesh of [plates, guideHorns, pins, pinCapsLeft, pinCapsRight]) {
      mesh.instanceMatrix.needsUpdate = true;
    }
    if (showBlur) {
      blurPlates.instanceMatrix.needsUpdate = true;
    }
  }

  updatePlates();
  return {
    group,
    colliderVertices: new Float32Array(colliderVertices),
    mountPoint: new THREE.Vector3(0, wheels[2].center.y, -wheels[2].center.x),
    update(travelDistance) {
      offset = THREE.MathUtils.euclideanModulo(offset - travelDistance, path.length);
      if (Math.abs(travelDistance) > 1e-5) {
        lastTravelDirection = Math.sign(travelDistance);
      }
      const signedTarget = THREE.MathUtils.clamp(travelDistance * trackBlurSettings.speedScale, -1, 1);
      signedDriveStrength = THREE.MathUtils.lerp(signedDriveStrength, signedTarget, 0.14);
      const speedTarget = Math.abs(signedTarget);
      flutterStrength = THREE.MathUtils.lerp(flutterStrength, speedTarget, 0.18);
      wavePhase += Math.abs(travelDistance) * 18 + flutterStrength * 0.45;

      // 前进时顶部齿轮整体向 +Z 后移并震动，后退时向 -Z 前移并震动，同时联动下方连杆和传动齿轮
      if (topWheelMotionSettings.enabled) {
        const dz = signedDriveStrength * topWheelMotionSettings.shiftZ
          + flutterStrength * topWheelMotionSettings.vibZ * Math.cos(wavePhase * topWheelMotionSettings.freq * 0.7);
        const dy = Math.abs(signedDriveStrength) * topWheelMotionSettings.shiftY
          + flutterStrength * topWheelMotionSettings.vibY * Math.sin(wavePhase * topWheelMotionSettings.freq);
        wheels[2].center.set(baseWheels[2].center.x - dz, baseWheels[2].center.y + dy);
        pulleys[2].position.set(0, wheels[2].center.y, -wheels[2].center.x);
        updateTopLinkage(wheels[2].center, dy, dz);
        path.rebuild();
      }
      for (const [index, pulley] of pulleys.entries()) {
        pulley.rotation.x = THREE.MathUtils.euclideanModulo(
          pulley.rotation.x - travelDistance / wheels[index].radius,
          Math.PI * 2,
        );
      }
      for (const roller of rollers) {
        roller.rotation.x = THREE.MathUtils.euclideanModulo(
          roller.rotation.x - travelDistance / 0.16,
          Math.PI * 2,
        );
      }
      for (const gear of transmissionGears) {
        gear.group.rotation.x = THREE.MathUtils.euclideanModulo(
          gear.group.rotation.x + travelDistance / gear.radius,
          Math.PI * 2,
        );
      }
      updatePlates();
    },
  };
}

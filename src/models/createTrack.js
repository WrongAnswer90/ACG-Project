import * as THREE from 'three';
import { createRobotPbrMaterial, createBoxGeometryWithWorldUV, applyTriplanarUV, createSocketRivetGeometry } from './createPbrMaterial.js';
import { applyTrackOilShader } from '../systems/createOilTrackSystem.js';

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
  { center: new THREE.Vector2(-0.45, 1.82), radius: 0.4 },
];

// 统一齿轮模数，保证所有相互咬合的齿轮齿距、齿高完全一致
const GEAR_MODULE = 0.044;
// 齿轮和钢板整体内移，确保完全收在履带宽度 (TRACK_WIDTH = 0.8) 内部
const OUTER_GEAR_X = TRACK_WIDTH * 0.38;
const INNER_PLATE_X = TRACK_WIDTH * 0.27;

function gearRadii(teeth) {
  const pitchRadius = (teeth * GEAR_MODULE) / 2;
  return {
    pitchRadius,
    outerRadius: pitchRadius + 0.032,
    rootRadius: pitchRadius - 0.036,
  };
}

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
  // 旋转使齿轮轴线沿 X 轴，使用大于最大齿轮直径的 tileSize 避免平铺接缝
  geometry.rotateY(Math.PI / 2);
  return applyTriplanarUV(geometry, 1.3);
}

function createPulley({ center, radius }, materials, { isGear = false, teeth = 18, gearMaterial = materials.gear } = {}) {
  const pulley = new THREE.Group();
  pulley.position.set(0, center.y, -center.x);

  function addCylinder(r, width, material, x = 0) {
    const mesh = new THREE.Mesh(applyTriplanarUV(new THREE.CylinderGeometry(r, r, width, 40), 0.5), material);
    mesh.rotation.z = Math.PI / 2;
    mesh.position.x = x;
    pulley.add(mesh);
  }

  addCylinder(radius, TRACK_WIDTH * 0.72, materials.rubber);
  const { outerRadius, rootRadius } = gearRadii(teeth);
  for (const side of [-1, 1]) {
    const x = side * OUTER_GEAR_X;
    if (isGear) {
      // E / D 为同一外层平面的带齿齿轮，统一模数确保与 A 严格咬合
      const gearMesh = new THREE.Mesh(
        createGearGeometry(outerRadius, rootRadius, teeth, 0.058),
        gearMaterial,
      );
      gearMesh.position.x = x;
      pulley.add(gearMesh);
      addCylinder(rootRadius * 0.62, 0.064, materials.steel, x + side * 0.006);
      addCylinder(rootRadius * 0.28, 0.078, materials.inset, x + side * 0.012);
    } else {
      // F 为纯滑轮（无齿）
      addCylinder(radius * 0.92, 0.05, materials.steel, x);
      addCylinder(radius * 0.65, 0.06, materials.inset, x + side * 0.006);
      addCylinder(radius * 0.26, 0.075, materials.gear, x + side * 0.012);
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
    const mesh = new THREE.Mesh(createBoxGeometryWithWorldUV(width, thickness, len, 0.45), material);
    mesh.position.set(x, (a.y + b.y) / 2, -(a.x + b.x) / 2);
    mesh.rotation.x = Math.atan2(dy, dx);
    chassis.add(mesh);
    return mesh;
  }

  function addLayeredPlate(shapePoints, depth, x, material, bevel = 0.015, holes = []) {
    const shape = new THREE.Shape();
    shape.moveTo(shapePoints[0][0], shapePoints[0][1]);
    for (let i = 1; i < shapePoints.length; i += 1) {
      shape.lineTo(shapePoints[i][0], shapePoints[i][1]);
    }
    shape.closePath();
    for (const h of holes) {
      const holePath = new THREE.Path();
      holePath.absarc(h.u, h.v, h.r, 0, Math.PI * 2, true);
      shape.holes.push(holePath);
    }
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: bevel > 0,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: 1,
    });
    geo.translate(0, 0, -depth / 2);
    geo.rotateY(Math.PI / 2);
    applyTriplanarUV(geo, 0.65);
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.x = x;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    chassis.add(mesh);
    return mesh;
  }

  const w0 = baseWheels[0].center; // (-1.25, 0.54) 后方齿轮 E
  const w1 = baseWheels[1].center; // ( 1.25, 0.54) 前方滑轮 F
  const w2 = baseWheels[2].center; // (-0.45, 1.82) 顶部齿轮 D
  const dynamicStruts = [];
  const topCaps = [];

  // 内层核心箱体（收在最内侧，留出齿轮和滚轮空间）
  addLayeredPlate(
    [
      [-0.78, 0.48],
      [0.78, 0.48],
      [0.72, 0.90],
      [-0.08, 1.44],
      [-0.66, 1.32],
      [-0.80, 0.88],
    ],
    TRACK_WIDTH * 0.40,
    0,
    materials.inset,
    0.014,
  );

  // C 齿轮（双层：里面大齿轮嵌入斜钢板圆孔内，外面同心小齿轮位于 OUTER_GEAR_X 与 A 咬合）
  const holeC = { u: 0.30, v: 0.84, r: 0.34 };
  const rivetGeo = createSocketRivetGeometry(0.026, 0.012, 0.018, 14);

  // 构建带轮缘凹槽的完整斜坡钢板（给 E、D、F 精确留出转动空间，并在 C 处抠出圆形空心）
  function createCutoutSteelPlateShape() {
    const s = new THREE.Shape();
    const rWheel = 0.455;
    s.moveTo(-0.80, 0.32);
    s.lineTo(0.80, 0.32);
    // 沿 F 轮内侧弧切
    s.absarc(1.25, 0.54, rWheel, Math.PI * 1.12, Math.PI * 0.72, true);
    s.lineTo(-0.04, 1.56);
    // 沿 D 轮下缘弧切绕过 D
    s.absarc(-0.45, 1.82, rWheel, -0.58, -2.56, true);
    s.lineTo(-0.92, 0.88);
    // 沿 E 轮内侧弧切回底边起点
    s.absarc(-1.25, 0.54, rWheel, 0.78, -0.42, true);
    s.closePath();

    // 在钢板内部抠出 C 的圆形齿轮仓
    const holePath = new THREE.Path();
    holePath.absarc(holeC.u, holeC.v, holeC.r, 0, Math.PI * 2, true);
    s.holes.push(holePath);
    return s;
  }

  const plateGeo = new THREE.ExtrudeGeometry(createCutoutSteelPlateShape(), {
    depth: 0.05,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.012,
    bevelSegments: 1,
  });
  plateGeo.translate(0, 0, -0.025);
  plateGeo.rotateY(Math.PI / 2);
  applyTriplanarUV(plateGeo, 0.65);

  // 内层斜坡钢板（位于 INNER_PLATE_X，C 处完全被钢板包围并抠出圆形空心）
  for (const side of [-1, 1]) {
    const plateMesh = new THREE.Mesh(plateGeo, materials.steel);
    plateMesh.position.x = side * INNER_PLATE_X;
    plateMesh.castShadow = true;
    plateMesh.receiveShadow = true;
    chassis.add(plateMesh);

    // C 圆孔内壁圆柱套筒（用于容纳 C 的内侧大齿轮）
    const cHousing = new THREE.Mesh(
      applyTriplanarUV(new THREE.CylinderGeometry(holeC.r + 0.022, holeC.r + 0.022, 0.064, 32, 1, true), 0.4),
      materials.inset,
    );
    cHousing.rotation.z = Math.PI / 2;
    cHousing.position.set(side * INNER_PLATE_X, holeC.v, -holeC.u);
    chassis.add(cHousing);

    // 仅在没有齿轮的斜坡钢板空白区域加铆钉
    for (const [rz, ry] of [
      [-0.74, 0.62],
      [-0.64, 0.92],
      [-0.08, 1.32],
    ]) {
      const r = new THREE.Mesh(rivetGeo, materials.inset);
      r.position.set(side * (INNER_PLATE_X + 0.032), ry, rz);
      r.rotation.z = side < 0 ? Math.PI / 2 : -Math.PI / 2;
      chassis.add(r);
    }

    // 仅保留轮轴端盖
    baseWheels.forEach(({ center, radius }, wheelIdx) => {
      const cap = new THREE.Mesh(
        applyTriplanarUV(new THREE.CylinderGeometry(radius * 0.24, radius * 0.26, 0.06, 16), 0.3),
        materials.inset,
      );
      cap.rotation.z = Math.PI / 2;
      cap.position.set(side * (OUTER_GEAR_X + 0.02), center.y, -center.x);
      chassis.add(cap);
      if (wheelIdx === 2) {
        topCaps.push({ mesh: cap, x: side * (OUTER_GEAR_X + 0.02) });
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

  // 底部小滑轮已全部移除
  const rollers = [];

  // 图中 A、C 传动齿轮组（按齿数比严格匹配 E/D 转速：E/D=18齿用基准半径0.4，则A=24齿等效半径0.4*24/18，C=8齿等效半径0.4*8/18）
  const transmissionGears = [];
  const basePitchFactor = 0.4 / 18;
  const aPos = { u: -0.40, v: 0.90 };
  const cPos = { u: holeC.u, v: holeC.v };
  const angleAC = Math.atan2(cPos.v - aPos.v, cPos.u - aPos.u);
  const angleCA = angleAC + Math.PI;
  const stepA = (Math.PI * 2) / 24;
  const stepC = (Math.PI * 2) / 8;
  const phaseA = angleAC;
  const phaseC = angleCA - 0.5 * stepC;

  // A：外层中央大齿轮（24 齿）
  const aSpec = gearRadii(24);
  const gearAGroup = new THREE.Group();
  gearAGroup.position.set(0, aPos.v, -aPos.u);
  const gearAGeo = createGearGeometry(aSpec.outerRadius, aSpec.rootRadius, 24, 0.058);
  for (const side of [-1, 1]) {
    const aMesh = new THREE.Mesh(gearAGeo, materials.gear3);
    aMesh.position.x = side * OUTER_GEAR_X;
    gearAGroup.add(aMesh);
    const aHub = new THREE.Mesh(
      applyTriplanarUV(new THREE.CylinderGeometry(0.18, 0.20, 0.072, 20), 0.35),
      materials.steel,
    );
    aHub.rotation.z = Math.PI / 2;
    aHub.position.x = side * OUTER_GEAR_X;
    gearAGroup.add(aHub);
  }
  chassis.add(gearAGroup);
  transmissionGears.push({
    group: gearAGroup,
    radius: basePitchFactor * 24,
    dir: 1,
    phase: phaseA,
    baseY: aPos.v,
    baseZ: -aPos.u,
  });

  // C：双层齿轮（里面大齿轮嵌入钢板圆孔 INNER_PLATE_X，外面同心小齿轮 8 齿位于 OUTER_GEAR_X 与 A 严格咬合）
  const cSmallSpec = gearRadii(8);
  const cBigSpec = gearRadii(14);
  const gearCGroup = new THREE.Group();
  gearCGroup.position.set(0, holeC.v, -holeC.u);
  const gearCBigGeo = createGearGeometry(cBigSpec.outerRadius, cBigSpec.rootRadius, 14, 0.05);
  const gearCSmallGeo = createGearGeometry(cSmallSpec.outerRadius, cSmallSpec.rootRadius, 8, 0.058);
  for (const side of [-1, 1]) {
    const bigMesh = new THREE.Mesh(gearCBigGeo, materials.gear4);
    bigMesh.position.x = side * INNER_PLATE_X;
    gearCGroup.add(bigMesh);

    const disc = new THREE.Mesh(
      applyTriplanarUV(new THREE.CylinderGeometry(cBigSpec.rootRadius * 0.72, cBigSpec.rootRadius * 0.72, 0.045, 24), 0.35),
      materials.steel,
    );
    disc.rotation.z = Math.PI / 2;
    disc.position.x = side * ((INNER_PLATE_X + OUTER_GEAR_X) * 0.5);
    gearCGroup.add(disc);

    const smallMesh = new THREE.Mesh(gearCSmallGeo, materials.gear4);
    smallMesh.position.x = side * OUTER_GEAR_X;
    gearCGroup.add(smallMesh);

    const cCap = new THREE.Mesh(
      applyTriplanarUV(new THREE.CylinderGeometry(0.06, 0.065, 0.072, 14), 0.2),
      materials.inset,
    );
    cCap.rotation.z = Math.PI / 2;
    cCap.position.x = side * OUTER_GEAR_X;
    gearCGroup.add(cCap);
  }
  chassis.add(gearCGroup);
  transmissionGears.push({
    group: gearCGroup,
    radius: basePitchFactor * 8,
    dir: -1,
    phase: phaseC,
    baseY: holeC.v,
    baseZ: -holeC.u,
  });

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
      for (const gear of transmissionGears) {
        gear.group.position.set(0, gear.baseY + dy * 0.4, gear.baseZ + dz * 0.4);
      }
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
    steel: createRobotPbrMaterial('headArmor'),
    rubber: new THREE.MeshStandardMaterial({ color: 0x1c2126, roughness: 0.9 }),
    inset: createRobotPbrMaterial('headDark'),
    hub: createRobotPbrMaterial('headHood'),
    gear: createRobotPbrMaterial('gearRust'),
    gear2: createRobotPbrMaterial('gearRust2'),
    gear3: createRobotPbrMaterial('gearRust3'),
    gear4: createRobotPbrMaterial('gearRust4'),
    gearDark: createRobotPbrMaterial('gearRust4'),
    armorPlate: createRobotPbrMaterial('headArmor'),
    shoe: createRobotPbrMaterial('trackShoe'),
    pad: createRobotPbrMaterial('trackPad'),
  };
  // 履带专属油污浓度 uniform（0 = 干净，1 = 满油湿亮）
  const oilUniform = { value: 0 };
  applyTrackOilShader(materials.shoe, oilUniform, 1.0);
  applyTrackOilShader(materials.hub, oilUniform, 0.75);
  for (const key of ['rubber', 'steel', 'gear', 'gear2', 'gear3', 'gear4']) {
    applyTrackOilShader(materials[key], oilUniform, 0.55);
  }
  const wheels = baseWheels.map((wheel) => ({
    center: wheel.center.clone(),
    radius: wheel.radius,
  }));
  const pulleys = wheels.map((wheel, index) => createPulley(wheel, materials, {
    isGear: index === 0 || index === 2,
    teeth: 18,
    gearMaterial: index === 0 ? materials.gear : materials.gear2,
  }));
  const pulleyPhases = wheels.map((wheel, index) => {
    if (index === 1) return 0;
    const angleToA = Math.atan2(0.90 - wheel.center.y, -0.40 - wheel.center.x);
    const angleFromA = angleToA + Math.PI;
    const stepA = (Math.PI * 2) / 24;
    const step18 = (Math.PI * 2) / 18;
    const toothPhaseOnA = (angleFromA - Math.atan2(0.84 - 0.90, 0.30 - (-0.40))) / stepA;
    return angleToA + (toothPhaseOnA - 0.5) * step18;
  });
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
  applyTrackOilShader(blurMaterial, oilUniform, 1.0);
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
  let totalTravel = 0;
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
    setOilAmount(amount) {
      oilUniform.value = THREE.MathUtils.clamp(amount, 0, 1);
    },
    getOilAmount() {
      return oilUniform.value;
    },
    update(travelDistance) {
      offset = THREE.MathUtils.euclideanModulo(offset - travelDistance, path.length);
      totalTravel += travelDistance;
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
          pulleyPhases[index] - totalTravel / wheels[index].radius,
          Math.PI * 2,
        );
      }
      for (const roller of rollers) {
        roller.rotation.x = THREE.MathUtils.euclideanModulo(
          -totalTravel / 0.15,
          Math.PI * 2,
        );
      }
      for (const gear of transmissionGears) {
        gear.group.rotation.x = THREE.MathUtils.euclideanModulo(
          gear.phase + gear.dir * (totalTravel / gear.radius),
          Math.PI * 2,
        );
      }
      updatePlates();
    },
  };
}

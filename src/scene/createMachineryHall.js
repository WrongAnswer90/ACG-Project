import * as THREE from 'three';
import {
  createBoxGeometryWithWorldUV,
  applyTriplanarUV,
} from '../models/createPbrMaterial.js';

/**
 * 机械深渊大厅与铁水视觉效果可调参数（直接修改数值即可生效，非 F1 面板参数）
 */
export const MACHINERY_TUNING = {
  // —— 铁水液面浮沉 ——
  poolWaveAmp: 0.14,          // 高度场波浪顶点起伏振幅（原 0.055）
  poolHeaveAmp: 0.11,         // 低频整体翻涌浮沉振幅（原 0）
  poolHeaveSpeed: 1.35,       // 低频浮沉速度倍率
  // —— 铁水浮渣 ——
  slagAmount: 0.16,           // 浮渣占比，0=无浮渣，建议 0.08~0.35
  slagScale: 5.5,             // 浮渣纹理密度（越大渣块越细碎）
  slagDarkness: 0.82,         // 浮渣遮蔽压暗程度（0~1）
  // —— 铁水炽亮度与照明 ——
  moltenBrightness: 1.08,     // 液面/溜槽/瀑布统一亮度倍率（原 0.82，前回 1.55 过曝）
  moltenTempBoost: 0.04,      // 黑体色温偏移，越大越偏白黄炽亮（原 0，前回 0.14）
  moltenLightScale: 1.85,     // 铁水大锅点光源强度倍率（原 1.0，加强以把桥底照红）
  furnaceStripEmissive: 1.8,  // 底部炉排暖光条带自发光强度（原 1.5）
  // —— 大厅环境光 ——
  hallAmbientIntensity: 0.03, // 大厅全局环境光 AmbientLight（进入大厅后生效）
  hallHemiIntensity: 0.03,    // 大厅半球光 HemisphereLight（进入大厅后生效）
  bridgeLightIntensity: 24,   // 吊桥上方冷白照明点光源强度（原 58）
};

/**
 * 构建单个竖直旋转齿轮（2D 齿廓，默认法线沿 +Z，齿中心位于 i*step + 0.5*step，齿谷中心位于 i*step）。
 */
function createVerticalGearGeometry(teeth, moduleSize, thickness) {
  const rPitch = (teeth * moduleSize) / 2;
  const rOuter = rPitch + moduleSize * 0.85;
  const rRoot = Math.max(moduleSize * 1.1, rPitch - moduleSize * 1.05);
  const step = (Math.PI * 2) / teeth;

  const shape = new THREE.Shape();
  for (let i = 0; i < teeth; i += 1) {
    const a0 = i * step;
    const a1 = a0 + step * 0.22;
    const a2 = a0 + step * 0.34;
    const a3 = a0 + step * 0.66;
    const a4 = a0 + step * 0.78;
    if (i === 0) {
      shape.moveTo(Math.cos(a0) * rRoot, Math.sin(a0) * rRoot);
    } else {
      shape.lineTo(Math.cos(a0) * rRoot, Math.sin(a0) * rRoot);
    }
    shape.lineTo(Math.cos(a1) * rRoot, Math.sin(a1) * rRoot);
    shape.lineTo(Math.cos(a2) * rOuter, Math.sin(a2) * rOuter);
    shape.lineTo(Math.cos(a3) * rOuter, Math.sin(a3) * rOuter);
    shape.lineTo(Math.cos(a4) * rRoot, Math.sin(a4) * rRoot);
  }
  shape.closePath();

  // 辐条镂空减重窗（大齿轮留 5 孔，中等齿轮留 4 孔，小齿轮实心）
  if (rRoot > 0.85) {
    const spokeCount = rRoot > 1.75 ? 6 : 4;
    const innerR = rRoot * 0.36;
    const outerR = rRoot * 0.78;
    const arcSpan = (Math.PI * 2) / spokeCount;
    const margin = 0.16;
    for (let s = 0; s < spokeCount; s += 1) {
      const sa0 = s * arcSpan + margin;
      const sa1 = (s + 1) * arcSpan - margin;
      const hole = new THREE.Path();
      hole.absarc(0, 0, outerR, sa0, sa1, false);
      hole.absarc(0, 0, innerR, sa1, sa0, true);
      hole.closePath();
      shape.holes.push(hole);
    }
  }

  // 中心轴孔
  const hubHole = new THREE.Path();
  hubHole.absarc(0, 0, Math.max(0.14, rRoot * 0.17), 0, Math.PI * 2, true);
  shape.holes.push(hubHole);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: Math.min(0.04, thickness * 0.1),
    bevelSize: Math.min(0.03, moduleSize * 0.14),
    bevelSegments: 1,
  });
  geo.translate(0, 0, -thickness / 2);
  return applyTriplanarUV(geo, Math.max(1.2, rOuter * 1.1));
}

/**
 * 构建北侧巨型高空镂空吊桥与重型机械深渊大厅（Room 2）。
 * 坐标范围：x ∈ [-17, 17], z ∈ [-44.58, -13.58], y ∈ [-18, +14]。
 */
export function buildMachineryHall({
  group,
  occluders,
  physicsShapes,
  roomObjects,
  walls,
  roomId,
  materials,
  helpers,
  zOffset = 0,
  connectAirlock = false,
  lightsParent = hallGroup,
}) {
  const {
    wallMat,
    floorMat,
    grateMat,
    pipeMat,
    pipeRustMat,
    rustHeavyMat,
    rustDarkMat,
    darkSteelMat,
    trimSteelMat,
    ochreMat,
    redValveMat,
    amberStripMat,
    standbyBulbMat,
  } = materials;
  const { applyFloorWorldUV, addColliderBox } = helpers;

  const hallGroup = new THREE.Group();
  hallGroup.name = 'machinery-hall-room2';
  group.add(hallGroup);
  roomObjects.push({ object: hallGroup, roomId });

  const Z = (v) => v + zOffset;
  const MIN_X = -17.0;
  const MAX_X = 17.0;
  const HALL_W = MAX_X - MIN_X; // 34m
  const SOUTH_Z = Z(-13.58);
  const NORTH_Z = Z(-44.58);
  const HALL_D = SOUTH_Z - NORTH_Z; // 31m
  const CENTER_Z = (SOUTH_Z + NORTH_Z) / 2;
  const PIT_Y = -18.0;
  const CEIL_Y = 14.0;
  const HALL_H = CEIL_Y - PIT_Y; // 32m
  const CENTER_Y = (CEIL_Y + PIT_Y) / 2; // -2.0
  const WALL_T = 0.4;

  function addBox(name, size, pos, mat, tileSize = 2.6, {
    occlude = false,
    collide = false,
    castShadow = false,
    receiveShadow = true,
    isWall = false,
    parent = hallGroup,
  } = {}) {
    const mesh = new THREE.Mesh(
      createBoxGeometryWithWorldUV(size[0], size[1], size[2], tileSize),
      mat,
    );
    mesh.name = name;
    mesh.position.set(...pos);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    parent.add(mesh);
    if (occlude) occluders.push(mesh);
    if (collide) addColliderBox(pos, size);
    if (isWall) walls.push({ mesh, roomId });
    return mesh;
  }

  function addTubePipe(name, points, radius, mat, { flangeSpacing = 3.2, parent = hallGroup } = {}) {
    const curve = new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.08);
    const segs = Math.max(10, points.length * 8);
    const geo = applyTriplanarUV(new THREE.TubeGeometry(curve, segs, radius, 12, false), Math.max(0.8, radius * 6));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = name;
    mesh.receiveShadow = true;
    parent.add(mesh);

    const flangeGeo = applyTriplanarUV(
      new THREE.CylinderGeometry(radius * 1.38, radius * 1.38, Math.max(0.14, radius * 0.45), 14),
      0.6,
    );
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < points.length - 1; i += 1) {
      const a = points[i];
      const b = points[i + 1];
      const dir = new THREE.Vector3().subVectors(b, a);
      const len = dir.length();
      if (len < 0.8) continue;
      dir.normalize();
      const quat = new THREE.Quaternion().setFromUnitVectors(up, dir);
      const count = Math.max(1, Math.floor(len / flangeSpacing));
      for (let k = 0; k < count; k += 1) {
        const t = (k + 0.5) / count;
        const flange = new THREE.Mesh(flangeGeo, trimSteelMat);
        flange.position.lerpVectors(a, b, t);
        flange.quaternion.copy(quat);
        parent.add(flange);
      }
    }
    return mesh;
  }

  // ------------------------------------------------------------
  // 1. 巨型深渊大厅外壳与高空屋顶桁架
  // ------------------------------------------------------------
  const pitFloor = addBox('hall-pit-floor', [HALL_W, 0.4, HALL_D], [0, PIT_Y - 0.2, CENTER_Z], floorMat, 3.0);
  applyFloorWorldUV(pitFloor.geometry, 0, CENTER_Z, 3.0);

  // 底部工业炉排暖光条带（强化 18m 纵深高度感）
  const furnaceGlowMat = new THREE.MeshStandardMaterial({
    color: 0x3b1f0e,
    emissive: 0xff6a1a,
    emissiveIntensity: MACHINERY_TUNING.furnaceStripEmissive,
    roughness: 0.4,
  });
  for (const fx of [-8.8, 0, 8.8]) {
    addBox(`pit-glow-strip-${fx}`, [1.6, 0.08, 22.0], [fx, PIT_Y + 0.04, CENTER_Z], furnaceGlowMat, 2.0);
  }

  addBox('hall-ceiling', [HALL_W + WALL_T * 2, WALL_T, HALL_D + WALL_T * 2], [0, CEIL_Y + WALL_T / 2, CENTER_Z], darkSteelMat, 4.0, { isWall: true });
  addBox('hall-wall-north', [HALL_W + WALL_T * 2, HALL_H, WALL_T], [0, CENTER_Y, NORTH_Z - WALL_T / 2], wallMat, 4.2, { occlude: true, collide: true, isWall: true });
  addBox('hall-wall-west', [WALL_T, HALL_H, HALL_D], [MIN_X - WALL_T / 2, CENTER_Y, CENTER_Z], wallMat, 4.2, { occlude: true, collide: true, isWall: true });
  addBox('hall-wall-east', [WALL_T, HALL_H, HALL_D], [MAX_X + WALL_T / 2, CENTER_Y, CENTER_Z], wallMat, 4.2, { occlude: true, collide: true, isWall: true });

  // 南墙精确绕开门洞/气闸口袋，下沿压低 2cm 至 y = -0.02 避免与北气闸地板共面 Z-fighting
  const SOUTH_WALL_Z = SOUTH_Z + WALL_T / 2;
  addBox('hall-south-lower', [HALL_W + WALL_T * 2, 17.98, WALL_T], [0, -9.01, SOUTH_WALL_Z], wallMat, 4.2, { occlude: true, collide: connectAirlock, isWall: true });
  if (connectAirlock) {
    // B1 North Airlock outer pocket spans x ∈ [-4.4, 4.4], y ∈ [0, 4.4].
    addBox('hall-south-upper', [HALL_W + WALL_T * 2, CEIL_Y - 4.4, WALL_T], [0, 4.4 + (CEIL_Y - 4.4) / 2, SOUTH_WALL_Z], wallMat, 4.2, { occlude: true, collide: true, isWall: true });
    addBox('hall-south-west-wing', [12.8, 4.42, WALL_T], [-10.8, 2.19, SOUTH_WALL_Z], wallMat, 4.2, { occlude: true, collide: true, isWall: true });
    addBox('hall-south-east-wing', [12.8, 4.42, WALL_T], [10.8, 2.19, SOUTH_WALL_Z], wallMat, 4.2, { occlude: true, collide: true, isWall: true });
  } else {
    addBox('hall-south-upper', [HALL_W + WALL_T * 2, 6.6, WALL_T], [0, 10.7, SOUTH_WALL_Z], wallMat, 4.2, { occlude: true, isWall: true });
    addBox('hall-south-west-wing', [7.6, 7.4, WALL_T], [-13.2, 3.7, SOUTH_WALL_Z], wallMat, 4.2, { occlude: true, isWall: true });
    addBox('hall-south-east-wing', [7.6, 7.4, WALL_T], [13.2, 3.7, SOUTH_WALL_Z], wallMat, 4.2, { occlude: true, isWall: true });
  }

  // 四周巨型垂直 H 型钢壁柱（强化空间尺度感）
  for (const basePz of [-17.5, -23.5, -29.5, -35.5, -41.5]) {
    const pz = Z(basePz);
    for (const side of [-1, 1]) {
      addBox(`hall-pilaster-${side}-${pz}`, [0.85, HALL_H, 0.9], [side * 16.55, CENTER_Y, pz], rustDarkMat, 2.2);
      addBox(`hall-pilaster-cap-${side}-${pz}`, [0.22, HALL_H, 1.1], [side * 16.1, CENTER_Y, pz], darkSteelMat, 1.8);
    }
    // 顶部大型横跨钢桁架
    addBox(`roof-truss-bot-${pz}`, [HALL_W, 0.55, 0.55], [0, 12.1, pz], darkSteelMat, 2.8);
    addBox(`roof-truss-top-${pz}`, [HALL_W, 0.55, 0.55], [0, 13.55, pz], darkSteelMat, 2.8);
    for (let tx = -14; tx <= 14; tx += 4) {
      addBox(`roof-truss-web-${pz}-${tx}`, [0.28, 1.45, 0.28], [tx, 12.82, pz], rustHeavyMat, 1.2);
    }
  }
  for (const side of [-1, 1]) {
    addBox(`roof-girder-long-${side}`, [0.7, 0.95, HALL_D], [side * 3.8, 12.3, CENTER_Z], darkSteelMat, 2.8);
    addBox(`roof-girder-outer-${side}`, [0.7, 0.95, HALL_D], [side * 10.6, 12.3, CENTER_Z], rustDarkMat, 2.8);
  }

  // 北端终点装饰性巨型密封闸门（视觉终点锚点）
  addBox('far-bulkhead-frame', [6.2, 5.2, 0.7], [0, 2.6, NORTH_Z + 0.35], darkSteelMat, 2.0, { occlude: true });
  addBox('far-bulkhead-door', [4.8, 4.3, 0.3], [0, 2.15, NORTH_Z + 0.22], wallMat, 2.0, { occlude: true });
  addBox('far-bulkhead-stripe', [4.9, 0.22, 0.36], [0, 4.35, NORTH_Z + 0.38], ochreMat, 1.4);
  for (const sx of [-1.2, 1.2]) {
    addBox(`far-bulkhead-rib-${sx}`, [0.18, 4.1, 0.42], [sx, 2.05, NORTH_Z + 0.38], darkSteelMat, 1.2);
  }

  // ------------------------------------------------------------
  // 1B. 墙面高密度工业管束、水平钢肋与接线控制箱（东/西/北三面墙密铺细节）
  // ------------------------------------------------------------
  const wallPipeRows = [
    [-6.8, 0.24, pipeMat],
    [-5.8, 0.16, pipeRustMat],
    [-2.6, 0.26, pipeRustMat],
    [-1.7, 0.15, pipeMat],
    [2.2, 0.22, pipeMat],
    [3.0, 0.14, pipeRustMat],
    [6.2, 0.25, pipeRustMat],
    [7.1, 0.16, pipeMat],
    [9.5, 0.20, pipeMat],
  ];
  for (const side of [-1, 1]) {
    const pxBase = side * 16.32;
    for (const [py, pr, pMat] of wallPipeRows) {
      const px = pxBase - side * (pr + 0.08);
      addTubePipe(
        `hall-wall-hpipe-${side}-${py}`,
        [new THREE.Vector3(px, py, Z(-14.2)), new THREE.Vector3(px, py, Z(-29.0)), new THREE.Vector3(px, py, Z(-43.8))],
        pr,
        pMat,
        { flangeSpacing: 4.2 },
      );
    }
    // 水平加强钢梁带
    for (const by of [-4.2, 0.4, 4.8, 8.4]) {
      addBox(`hall-wall-stringer-${side}-${by}`, [0.34, 0.42, HALL_D - 0.8], [side * 16.62, by, CENTER_Z], darkSteelMat, 2.6);
    }
    // 垂直立管排架（覆盖每一跨墙面）
    const riserZs = [-15.5, -20.5, -26.5, -32.5, -38.5, -43.0].map(Z);
    riserZs.forEach((rz, idx) => {
      for (const [dz, rRad, rMat] of [[-0.45, 0.16, pipeMat], [0.0, 0.22, pipeRustMat], [0.48, 0.13, pipeMat]]) {
        const rx = pxBase - side * 0.42;
        addTubePipe(
          `hall-wall-riser-${side}-${idx}-${dz}`,
          [new THREE.Vector3(rx, -16.5, rz + dz), new THREE.Vector3(rx, -2.5, rz + dz), new THREE.Vector3(rx, 11.5, rz + dz)],
          rRad,
          rMat,
          { flangeSpacing: 5.5 },
        );
      }
      // 交替跨壁挂工业接线/压力控制箱
      if (idx % 2 === 0) {
        addBox(`hall-wall-jbox-${side}-${idx}`, [0.46, 1.8, 1.5], [side * 16.48, 1.4, rz + 1.8], rustDarkMat, 1.2);
        addBox(`hall-wall-jbox-door-${side}-${idx}`, [0.08, 1.45, 1.18], [side * 16.22, 1.4, rz + 1.8], darkSteelMat, 1.0);
        addBox(`hall-wall-jbox-band-${side}-${idx}`, [0.1, 0.14, 1.22], [side * 16.2, 2.02, rz + 1.8], ochreMat, 0.8);
      }
    });
  }
  // 北墙终点闸门两侧高密度垂直与水平管架
  for (const side of [-1, 1]) {
    for (const [rx, rRad, rMat] of [[4.8, 0.24, pipeRustMat], [5.8, 0.18, pipeMat], [8.2, 0.28, pipeMat], [9.4, 0.16, pipeRustMat], [12.0, 0.24, pipeRustMat], [13.4, 0.20, pipeMat], [14.8, 0.16, pipeRustMat]]) {
      addTubePipe(
        `north-wall-riser-${side}-${rx}`,
        [new THREE.Vector3(side * rx, -16.5, NORTH_Z + 0.58), new THREE.Vector3(side * rx, -2.0, NORTH_Z + 0.58), new THREE.Vector3(side * rx, 11.5, NORTH_Z + 0.58)],
        rRad,
        rMat,
        { flangeSpacing: 5.5 },
      );
    }
    for (const py of [-5.2, -1.8, 1.8, 5.2, 8.2]) {
      addTubePipe(
        `north-wall-hpipe-${side}-${py}`,
        [new THREE.Vector3(side * 4.4, py, NORTH_Z + 0.85), new THREE.Vector3(side * 15.2, py, NORTH_Z + 0.85)],
        0.18,
        py % 2 === 0 ? pipeMat : pipeRustMat,
        { flangeSpacing: 3.6 },
      );
      addBox(`north-wall-rib-${side}-${py}`, [10.8, 0.32, 0.3], [side * 9.8, py - 0.6, NORTH_Z + 0.3], darkSteelMat, 2.2);
    }
  }

  // ------------------------------------------------------------
  // 2. 梯形收窄入口平台 + 高空悬挂镂空铁板吊桥 + 护栏 + 悬索与支撑墩
  // ------------------------------------------------------------
  const LANDING_END_Z = Z(-18.58); // 入口过渡区长度 5.0m
  const LANDING_HALF_START = 4.5; // 覆盖门 2 与右侧按钮控制台 (x = +3.15)
  const BRIDGE_HALF_W = 1.05; // 吊桥净宽 2.1m（原 4.2m 窄一半）
  const BRIDGE_LEN = LANDING_END_Z - NORTH_Z; // 26.0m
  const BRIDGE_CENTER_Z = (LANDING_END_Z + NORTH_Z) / 2;

  // 梯形入口平台（实体花纹钢板，顶面 y = 0）
  // Shape 在 XY 平面，绕 X 转 -PI/2 后 (x, y, z) → (x, z, -y)
  const landShapeCorrect = new THREE.Shape();
  landShapeCorrect.moveTo(-LANDING_HALF_START, 0);
  landShapeCorrect.lineTo(LANDING_HALF_START, 0);
  landShapeCorrect.lineTo(BRIDGE_HALF_W, 5.0);
  landShapeCorrect.lineTo(-BRIDGE_HALF_W, 5.0);
  landShapeCorrect.closePath();

  const landingGeo = new THREE.ExtrudeGeometry(landShapeCorrect, {
    depth: 0.28,
    bevelEnabled: false,
  });
  landingGeo.rotateX(-Math.PI / 2);
  // rotateX(-PI/2) 将 depth (+Z) 转到 +Y，下沉到 [-0.28, 0]
  landingGeo.translate(0, -0.28, SOUTH_Z);
  applyFloorWorldUV(landingGeo, 0, 0, 2.25);
  const landingMesh = new THREE.Mesh(landingGeo, floorMat);
  landingMesh.name = 'hall-tapered-landing';
  landingMesh.receiveShadow = true;
  hallGroup.add(landingMesh);
  occluders.push(landingMesh);

  // 梯形平台下托斜梁
  addBox('landing-sub-beam', [9.0, 0.36, 0.55], [0, -0.46, SOUTH_Z - 0.3], darkSteelMat, 1.8);
  addBox('landing-end-beam', [BRIDGE_HALF_W * 2 + 0.3, 0.42, 0.5], [0, -0.46, LANDING_END_Z], darkSteelMat, 1.8);

  // 吊桥主体：镂空铁板桥面（可直接俯视下方旋转齿轮！）
  const bridgeGrateGeo = new THREE.PlaneGeometry(BRIDGE_HALF_W * 2 - 0.16, BRIDGE_LEN);
  const buv = bridgeGrateGeo.attributes.uv;
  for (let i = 0; i < buv.count; i += 1) {
    buv.setXY(i, buv.getX(i) * ((BRIDGE_HALF_W * 2 - 0.16) / 1.35), buv.getY(i) * (BRIDGE_LEN / 1.35));
  }
  buv.needsUpdate = true;
  const bridgeGrate = new THREE.Mesh(bridgeGrateGeo, grateMat);
  bridgeGrate.name = 'skybridge-grate-deck';
  bridgeGrate.rotation.x = -Math.PI / 2;
  bridgeGrate.position.set(0, 0.002, BRIDGE_CENTER_Z);
  bridgeGrate.receiveShadow = true;
  hallGroup.add(bridgeGrate);

  // 吊桥两侧工字主纵梁、安全踢脚挡边与横撑肋（全套重锈/深钢 PBR 贴图 + 错开尺寸消除 Z-fighting）
  const STRAIGHT_RAIL_LEN = BRIDGE_LEN - 0.08;
  const STRAIGHT_RAIL_CZ = BRIDGE_CENTER_Z - 0.04;
  for (const side of [-1, 1]) {
    addBox(`bridge-stringer-${side}`, [0.22, 0.44, BRIDGE_LEN], [side * (BRIDGE_HALF_W - 0.02), -0.22, BRIDGE_CENTER_Z], darkSteelMat, 2.0, { occlude: true });
    addBox(`bridge-curb-${side}`, [0.14, 0.18, STRAIGHT_RAIL_LEN], [side * (BRIDGE_HALF_W - 0.02), 0.09, STRAIGHT_RAIL_CZ], pipeRustMat, 0.9, { occlude: true });
    // 顶部扶手（宽 0.094，底部 y=1.038）与中横杆（宽 0.050，窄于立柱 0.072 杜绝共面闪面）
    addBox(`bridge-rail-top-${side}`, [0.094, 0.084, STRAIGHT_RAIL_LEN], [side * (BRIDGE_HALF_W + 0.02), 1.08, STRAIGHT_RAIL_CZ], rustDarkMat, 1.0);
    addBox(`bridge-rail-mid-${side}`, [0.050, 0.050, STRAIGHT_RAIL_LEN], [side * (BRIDGE_HALF_W + 0.02), 0.58, STRAIGHT_RAIL_CZ], rustHeavyMat, 0.9);
    // 梯形平台与直桥转角实心护套帽（无缝包住拐角接口）
    addBox(`bridge-corner-top-cap-${side}`, [0.106, 0.094, 0.106], [side * (BRIDGE_HALF_W + 0.02), 1.08, LANDING_END_Z], darkSteelMat, 0.8);
    addBox(`bridge-corner-curb-cap-${side}`, [0.156, 0.186, 0.156], [side * (BRIDGE_HALF_W + 0.02), 0.093, LANDING_END_Z], darkSteelMat, 0.8);
  }
  for (let rz = LANDING_END_Z; rz >= NORTH_Z + 0.1; rz -= 2.0) {
    for (const side of [-1, 1]) {
      // 立柱 y ∈ [0.180, 1.036]，严格坐落于踢脚挡边顶面且位于扶手底面下方 2mm
      addBox(`bridge-post-${side}-${rz}`, [0.072, 0.856, 0.072], [side * (BRIDGE_HALF_W + 0.02), 0.608, rz], darkSteelMat, 0.8);
    }
    if (rz < LANDING_END_Z - 0.2 && rz > NORTH_Z + 0.5) {
      addBox(`bridge-cross-beam-${rz}`, [BRIDGE_HALF_W * 2, 0.28, 0.22], [0, -0.24, rz], rustDarkMat, 1.6);
    }
  }

  // 梯形平台斜边护栏与踢脚挡板（严格贴合梯形斜边，两端收进 5cm 避开拐角立柱防止 Z-fighting）
  function addDiagonalRailSegment(name, x0, z0, x1, z1) {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    const railLen = Math.max(0.2, len - 0.10);
    const midX = (x0 + x1) / 2;
    const midZ = (z0 + z1) / 2;
    const yaw = Math.atan2(dx, dz);
    const segGroup = new THREE.Group();
    segGroup.name = name;
    segGroup.position.set(midX, 0, midZ);
    segGroup.rotation.y = yaw;

    const curb = new THREE.Mesh(createBoxGeometryWithWorldUV(0.14, 0.18, railLen, 0.9), pipeRustMat);
    curb.position.y = 0.09;
    const midRail = new THREE.Mesh(createBoxGeometryWithWorldUV(0.050, 0.050, railLen, 0.9), rustHeavyMat);
    midRail.position.y = 0.58;
    const topRail = new THREE.Mesh(createBoxGeometryWithWorldUV(0.094, 0.084, railLen, 1.0), rustDarkMat);
    topRail.position.y = 1.08;
    segGroup.add(curb, midRail, topRail);
    for (const frac of [0.04, 0.36, 0.68]) {
      const post = new THREE.Mesh(createBoxGeometryWithWorldUV(0.072, 0.856, 0.072, 0.8), darkSteelMat);
      post.position.set(0, 0.608, (frac - 0.5) * len);
      segGroup.add(post);
    }
    hallGroup.add(segGroup);

    // 精确斜向凸包碰撞墙，防止机器人从斜边掉入深渊
    const halfT = 0.12;
    const nx = dz / len;
    const nz = -dx / len;
    const verts = new Float32Array([
      x0 + nx * halfT, 0, z0 + nz * halfT,
      x0 - nx * halfT, 0, z0 - nz * halfT,
      x1 + nx * halfT, 0, z1 + nz * halfT,
      x1 - nx * halfT, 0, z1 - nz * halfT,
      x0 + nx * halfT, 1.3, z0 + nz * halfT,
      x0 - nx * halfT, 1.3, z0 - nz * halfT,
      x1 + nx * halfT, 1.3, z1 + nz * halfT,
      x1 - nx * halfT, 1.3, z1 - nz * halfT,
    ]);
    physicsShapes.push({
      type: 'convexHull',
      shapeType: 'wall',
      position: [0, 0, 0],
      vertices: verts,
    });
  }
  addDiagonalRailSegment('landing-rail-west', -LANDING_HALF_START, SOUTH_Z, -(BRIDGE_HALF_W + 0.02), LANDING_END_Z);
  addDiagonalRailSegment('landing-rail-east', LANDING_HALF_START, SOUTH_Z, BRIDGE_HALF_W + 0.02, LANDING_END_Z);

  // 吊桥与梯形平台的物理承重面（top = y = 0.0）与直边护栏碰撞盒
  addColliderBox([0, -0.15, (SOUTH_Z + LANDING_END_Z) / 2], [LANDING_HALF_START * 2, 0.3, 5.0], 'platform');
  addColliderBox([0, -0.15, BRIDGE_CENTER_Z], [BRIDGE_HALF_W * 2, 0.3, BRIDGE_LEN], 'platform');
  for (const side of [-1, 1]) {
    addColliderBox([side * (BRIDGE_HALF_W + 0.14), 0.65, BRIDGE_CENTER_Z], [0.22, 1.3, BRIDGE_LEN]);
  }
  addColliderBox([0, 0.65, NORTH_Z + 0.1], [BRIDGE_HALF_W * 2 + 0.4, 1.3, 0.2]);

  // 高空悬索拉杆 + 下方 18m 巨型支撑钢墩（强烈凸显吊桥高度）
  const cableMat = new THREE.MeshStandardMaterial({ color: 0x26292d, roughness: 0.55, metalness: 0.72 });
  for (const baseSz of [-21.0, -26.2, -31.4, -36.6, -41.8]) {
    const sz = Z(baseSz);
    for (const side of [-1, 1]) {
      // 悬挑牛腿
      addBox(`bridge-outrigger-${side}-${sz}`, [0.46, 0.28, 0.38], [side * (BRIDGE_HALF_W + 0.22), -0.16, sz], darkSteelMat, 1.0);
      // 垂直吊杆直连顶部屋架
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 12.4, 8), cableMat);
      rod.position.set(side * (BRIDGE_HALF_W + 0.36), 6.1, sz);
      hallGroup.add(rod);
      // 斜拉钢索
      const p0 = new THREE.Vector3(side * (BRIDGE_HALF_W + 0.36), -0.05, sz);
      const p1 = new THREE.Vector3(side * 3.8, 12.1, sz);
      const dir = new THREE.Vector3().subVectors(p1, p0);
      const cLen = dir.length();
      const diag = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, cLen, 7), cableMat);
      diag.position.copy(p0).addScaledVector(dir, 0.5);
      diag.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
      hallGroup.add(diag);
    }
  }

  for (const basePz of [-21.2, -31.6, -42.0]) {
    const pz = Z(basePz);
    for (const side of [-1, 1]) {
      const px = side * (BRIDGE_HALF_W + 0.05);
      addBox(`pier-col-${side}-${pz}`, [0.68, 17.8, 0.68], [px, -9.1, pz], rustDarkMat, 2.4);
      addBox(`pier-foot-${side}-${pz}`, [1.25, 0.85, 1.25], [px, -17.58, pz], darkSteelMat, 1.4);
    }
    // 两墩之间的横向水平系梁
    for (const by of [-4.5, -10.0, -15.2]) {
      addBox(`pier-tie-${pz}-${by}`, [BRIDGE_HALF_W * 2 + 0.1, 0.34, 0.36], [0, by, pz], darkSteelMat, 1.8);
    }
  }

  // ------------------------------------------------------------
  // 3. 多层堆叠、宽窄/双联变速竖直齿轮传动组 + 完整双侧轴承座与承重钢架 + 曲柄连杆
  // ------------------------------------------------------------
  const animatedGears = [];
  const animatedLinkages = [];
  const gearGeoCache = new Map();

  function getCachedGearGeo(teeth, moduleSize, thickness) {
    const key = `${teeth}_${moduleSize}_${thickness}`;
    if (gearGeoCache.has(key)) return gearGeoCache.get(key);
    const geo = createVerticalGearGeometry(teeth, moduleSize, thickness);
    gearGeoCache.set(key, geo);
    return geo;
  }

  // 下层重型钢格栅检修子平台与横梁（整体下沉至 y = -16.8~-17.4，凸显上方 10+ m 吊桥悬空高度）
  addBox('subdeck-west', [12.0, 0.45, HALL_D - 1.0], [-10.6, -16.8, CENTER_Z], darkSteelMat, 3.0);
  addBox('subdeck-east', [12.0, 0.45, HALL_D - 1.0], [10.6, -16.8, CENTER_Z], darkSteelMat, 3.0);
  addBox('subdeck-center-lower', [14.0, 0.5, HALL_D - 1.0], [0, -17.35, CENTER_Z], rustDarkMat, 3.2);
  for (let baseGz = -16.5; baseGz >= -42.5; baseGz -= 3.25) {
    const gz = Z(baseGz);
    addBox(`sub-beam-${gz}`, [HALL_W - 1.2, 0.55, 0.5], [0, -16.4, gz], darkSteelMat, 2.2);
  }
  // 下层纵贯承重钢梁，承接所有齿轮组的双侧轴承座
  for (const gx of [-6.0, 6.0]) {
    addBox(`chasm-bearer-girder-${gx}`, [0.72, 0.72, HALL_D - 2.0], [gx, -16.2, CENTER_Z], darkSteelMat, 2.4);
  }

  /**
   * 构建双联/宽窄混合、严格相位咬合且双侧装有轴承座与落地钢架的竖直齿轮传动组。
   * plane = 'YZ'（齿轮面朝 ±X，绕 X 轴转，(u, v) -> (x, v, -u)）
   * plane = 'XY'（齿轮面朝 ±Z，绕 Z 轴转，(u, v) -> (u, v, z)）
   */
  function createGearTrain({
    name,
    plane,
    fixedCoord,
    moduleSize,
    defaultThickness = 1.1,
    compoundShift = 1.35,
    baseSpeed = 0.28,
    nodes,
  }) {
    const trainGroup = new THREE.Group();
    trainGroup.name = name;
    hallGroup.add(trainGroup);

    const placed = [];
    for (const [idx, spec] of nodes.entries()) {
      const rPitch = (spec.teeth * moduleSize) / 2;
      const step = (Math.PI * 2) / spec.teeth;
      const thickness = spec.thickness ?? defaultThickness;
      const layerShift = spec.layerShift ?? 0;
      let u;
      let v;
      let omega;
      let phase;

      if (spec.parent === undefined) {
        u = spec.u;
        v = spec.v;
        omega = baseSpeed;
        phase = spec.phase ?? 0;
      } else {
        const p = placed[spec.parent];
        const useCompound = Boolean(spec.fromCompound && p.cTeeth);
        const parentTeeth = useCompound ? p.cTeeth : p.teeth;
        const parentStep = (Math.PI * 2) / parentTeeth;
        const alpha = THREE.MathUtils.degToRad(spec.angleDeg);
        const dist = ((parentTeeth + spec.teeth) * moduleSize) / 2;
        u = p.u + Math.cos(alpha) * dist;
        v = p.v + Math.sin(alpha) * dist;
        omega = -p.omega * (parentTeeth / spec.teeth);
        const alphaBack = alpha + Math.PI;
        const parentToothIdx = (alpha - p.phase) / parentStep;
        phase = alphaBack + (parentToothIdx - 0.5) * step;
      }

      placed.push({ u, v, teeth: spec.teeth, cTeeth: spec.compoundTeeth, step, omega, phase });

      const gearAssembly = new THREE.Group();
      gearAssembly.name = `${name}-g${idx}`;

      // 主齿轮（宽鼓轮或标准齿轮）
      const mainGeo = getCachedGearGeo(spec.teeth, moduleSize, thickness);
      const gearMat = spec.mat ?? (idx % 3 === 0 ? rustHeavyMat : (idx % 3 === 1 ? rustDarkMat : pipeRustMat));
      const mainMesh = new THREE.Mesh(mainGeo, gearMat);
      gearAssembly.add(mainMesh);

      // 加强轮毂与压紧螺栓圈
      const hub = new THREE.Mesh(
        applyTriplanarUV(new THREE.CylinderGeometry(Math.max(0.32, rPitch * 0.25), Math.max(0.35, rPitch * 0.27), thickness + 0.28, 16), 0.7),
        darkSteelMat,
      );
      hub.rotation.x = Math.PI / 2;
      gearAssembly.add(hub);

      let minLocalOff = -thickness / 2;
      let maxLocalOff = thickness / 2;

      // 可选：同轴双联变速小齿轮（与主齿轮同轴同速，驱动下一级不同齿数齿轮实现变速）
      if (spec.compoundTeeth) {
        const cThick = spec.compoundThickness ?? Math.max(0.48, thickness * 0.48);
        const cGeo = getCachedGearGeo(spec.compoundTeeth, moduleSize, cThick);
        const cMesh = new THREE.Mesh(cGeo, spec.compoundMat ?? darkSteelMat);
        cMesh.position.z = compoundShift;
        gearAssembly.add(cMesh);
        // 连接两级齿轮的粗轴套
        const sleeve = new THREE.Mesh(
          applyTriplanarUV(new THREE.CylinderGeometry(Math.max(0.28, rPitch * 0.16), Math.max(0.28, rPitch * 0.16), Math.abs(compoundShift) + cThick * 0.5, 14), 0.6),
          rustDarkMat,
        );
        sleeve.rotation.x = Math.PI / 2;
        sleeve.position.z = compoundShift * 0.5;
        gearAssembly.add(sleeve);
        minLocalOff = Math.min(minLocalOff, compoundShift - cThick / 2);
        maxLocalOff = Math.max(maxLocalOff, compoundShift + cThick / 2);
      }

      const spanStart = minLocalOff + layerShift - 0.52;
      const spanEnd = maxLocalOff + layerShift + 0.52;
      const axleEnd = spec.withCrank ? spanEnd + 0.30 : spanEnd;
      const axleLen = axleEnd - spanStart;
      const axleCenter = (spanStart + axleEnd) / 2;
      const axleR = Math.max(0.16, Math.min(0.34, rPitch * 0.11));

      const axle = new THREE.Mesh(
        applyTriplanarUV(new THREE.CylinderGeometry(axleR, axleR, axleLen, 14), 0.8),
        darkSteelMat,
      );
      axle.rotation.x = Math.PI / 2;

      // 齿轮总成坐标映射（YZ 平面旋转 Y=PI/2 后局部 Z → 世界 +X，局部 X → 世界 -Z）
      const mountNode = new THREE.Group();
      if (plane === 'YZ') {
        mountNode.position.set(fixedCoord, v, -u);
        mountNode.rotation.y = Math.PI / 2;
      } else {
        mountNode.position.set(u, v, fixedCoord);
      }
      gearAssembly.position.z = layerShift;
      gearAssembly.rotation.z = phase;
      axle.position.z = axleCenter;
      mountNode.add(gearAssembly, axle);

      // 双侧重型轴承枕座 + 直连深渊底部承重钢架（彻底杜绝齿轮浮空！）
      const legH = Math.max(1.0, v - (-17.6));
      for (const endOff of [spanStart + 0.14, spanEnd - 0.14]) {
        const block = new THREE.Mesh(
          createBoxGeometryWithWorldUV(axleR * 3.1, axleR * 3.1, 0.38, 0.9),
          darkSteelMat,
        );
        block.position.set(0, 0, endOff);
        const cap = new THREE.Mesh(
          createBoxGeometryWithWorldUV(axleR * 3.6, axleR * 1.1, 0.44, 0.9),
          rustDarkMat,
        );
        cap.position.set(0, -axleR * 1.55, endOff);
        const stanchion = new THREE.Mesh(
          createBoxGeometryWithWorldUV(0.36, legH, 0.36, 1.8),
          darkSteelMat,
        );
        stanchion.position.set(0, -legH / 2 - axleR * 1.4, endOff);
        mountNode.add(block, cap, stanchion);
      }

      trainGroup.add(mountNode);
      animatedGears.push({ mesh: gearAssembly, axis: 'z', omega, phase });

      // 可选：外伸至前轴承枕座前方的曲柄连杆滑块机构（杜绝与轴承座/齿轮穿模）
      if (spec.withCrank) {
        const crankFaceZ = spanEnd + 0.32;
        const crankR = Math.max(0.65, rPitch * 0.52);
        const rodLen = crankR * 2.45;
        const sliderDir = spec.crankDir ?? 1; // +1 向 +X 延伸，-1 向 -X 延伸
        const guideCenterX = sliderDir * rodLen;

        const crankArmMesh = new THREE.Mesh(
          createBoxGeometryWithWorldUV(crankR, 0.24, 0.16, 1.0),
          darkSteelMat,
        );
        crankArmMesh.position.z = crankFaceZ - 0.02;
        mountNode.add(crankArmMesh);

        const guideRail = new THREE.Mesh(
          createBoxGeometryWithWorldUV(crankR * 2.0 + 1.2, 0.58, 0.36, 1.2),
          darkSteelMat,
        );
        guideRail.position.set(guideCenterX, 0, crankFaceZ + 0.02);
        const guidePost = new THREE.Mesh(
          createBoxGeometryWithWorldUV(0.34, legH, 0.34, 1.8),
          rustDarkMat,
        );
        guidePost.position.set(guideCenterX, -legH / 2 - 0.29, crankFaceZ + 0.02);
        mountNode.add(guideRail, guidePost);

        const pin = new THREE.Mesh(
          applyTriplanarUV(new THREE.CylinderGeometry(0.14, 0.14, 0.36, 12), 0.5),
          ochreMat,
        );
        pin.rotation.x = Math.PI / 2;
        pin.position.z = crankFaceZ + 0.08;
        mountNode.add(pin);

        const slider = new THREE.Mesh(
          createBoxGeometryWithWorldUV(0.88, 0.46, 0.42, 0.8),
          ochreMat,
        );
        slider.position.set(guideCenterX, 0, crankFaceZ + 0.08);
        mountNode.add(slider);

        const rodMesh = new THREE.Mesh(
          createBoxGeometryWithWorldUV(rodLen, 0.22, 0.18, 1.2),
          rustHeavyMat,
        );
        rodMesh.position.z = crankFaceZ + 0.16;
        mountNode.add(rodMesh);

        animatedLinkages.push({
          crankArmMesh,
          pin,
          slider,
          rodMesh,
          crankR,
          rodLen,
          sliderDir,
          omega,
          phase,
          z: crankFaceZ + 0.10,
        });
      }
    }
    return trainGroup;
  }

  // (A) 桥正下方 3 组整体拉低的超宽/双联黑钢齿轮组（y ∈ [-16.0, -9.4]，与铁水大锅同一平面！）
  createGearTrain({
    name: 'deep-mill-1',
    plane: 'XY',
    fixedCoord: Z(-23.6),
    moduleSize: 0.20,
    defaultThickness: 2.3,
    baseSpeed: 0.34,
    nodes: [
      { u: -1.35, v: -11.8, teeth: 18, phase: 0.06, mat: rustHeavyMat },
      { parent: 0, angleDeg: -26, teeth: 14, thickness: 2.1, mat: darkSteelMat },
      { parent: 1, angleDeg: 28, teeth: 16, thickness: 1.6, mat: rustDarkMat },
      { parent: 0, angleDeg: -154, teeth: 14, thickness: 2.1, mat: pipeRustMat },
    ],
  });
  createGearTrain({
    name: 'deep-compound-mid',
    plane: 'XY',
    fixedCoord: Z(-28.8),
    moduleSize: 0.22,
    defaultThickness: 2.1,
    compoundShift: 1.45,
    baseSpeed: 0.22,
    nodes: [
      { u: 0.0, v: -12.0, teeth: 22, compoundTeeth: 11, compoundThickness: 0.85, mat: rustDarkMat, compoundMat: darkSteelMat },
      { parent: 0, fromCompound: true, layerShift: 1.45, angleDeg: -24, teeth: 16, thickness: 0.85, mat: rustHeavyMat },
      { parent: 0, fromCompound: true, layerShift: 1.45, angleDeg: -156, teeth: 16, thickness: 0.85, mat: pipeRustMat },
      { parent: 1, layerShift: 1.45, angleDeg: 24, teeth: 14, thickness: 0.65, mat: darkSteelMat },
      { parent: 2, layerShift: 1.45, angleDeg: 156, teeth: 14, thickness: 0.65, mat: rustDarkMat },
    ],
  });
  createGearTrain({
    name: 'deep-mill-2',
    plane: 'XY',
    fixedCoord: Z(-34.8),
    moduleSize: 0.20,
    defaultThickness: 2.3,
    baseSpeed: -0.30,
    nodes: [
      { u: 1.35, v: -11.8, teeth: 18, phase: 0.14, mat: rustHeavyMat },
      { parent: 0, angleDeg: -154, teeth: 14, thickness: 2.1, mat: pipeRustMat },
      { parent: 1, angleDeg: 152, teeth: 16, thickness: 1.6, mat: rustDarkMat },
      { parent: 0, angleDeg: -26, teeth: 14, thickness: 2.1, mat: darkSteelMat },
    ],
  });

  // (B) 两侧 2 组巨型深层竖直齿轮传动列（x = ±9.2，精确嵌在前后铁水大锅之间，与大锅同一平面！）
  createGearTrain({
    name: 'side-west-deep',
    plane: 'YZ',
    fixedCoord: -9.2,
    moduleSize: 0.22,
    defaultThickness: 1.45,
    compoundShift: -1.15,
    baseSpeed: 0.28,
    nodes: [
      { u: 29.2 - zOffset, v: -12.2, teeth: 22, compoundTeeth: 11, compoundThickness: 0.62, mat: rustHeavyMat, withCrank: true, crankDir: 1 },
      { parent: 0, fromCompound: true, layerShift: -1.15, angleDeg: -24, teeth: 16, thickness: 0.62, mat: pipeRustMat },
      { parent: 1, layerShift: -1.15, angleDeg: 26, teeth: 14, thickness: 0.56, mat: darkSteelMat },
      { parent: 0, fromCompound: true, layerShift: -1.15, angleDeg: -156, teeth: 16, thickness: 0.62, mat: rustDarkMat },
      { parent: 3, layerShift: -1.15, angleDeg: 154, teeth: 14, thickness: 0.56, mat: darkSteelMat },
    ],
  });
  createGearTrain({
    name: 'side-east-deep',
    plane: 'YZ',
    fixedCoord: 9.2,
    moduleSize: 0.22,
    defaultThickness: 1.45,
    compoundShift: 1.15,
    baseSpeed: -0.28,
    nodes: [
      { u: 29.2 - zOffset, v: -12.2, teeth: 22, compoundTeeth: 11, compoundThickness: 0.62, mat: rustHeavyMat, withCrank: true, crankDir: -1 },
      { parent: 0, fromCompound: true, layerShift: 1.15, angleDeg: -24, teeth: 16, thickness: 0.62, mat: pipeRustMat },
      { parent: 1, layerShift: 1.15, angleDeg: 26, teeth: 14, thickness: 0.56, mat: darkSteelMat },
      { parent: 0, fromCompound: true, layerShift: 1.15, angleDeg: -156, teeth: 16, thickness: 0.62, mat: rustDarkMat },
      { parent: 3, layerShift: 1.15, angleDeg: 154, teeth: 14, thickness: 0.56, mat: darkSteelMat },
    ],
  });

  // ------------------------------------------------------------
  // 4. 下层工业管网（原 4 台发动机已移除，全部空间留给深渊铁水大锅与同平面齿轮）
  // ------------------------------------------------------------

  // 横跨深渊的底层工业管网（压低至 y = -16.1 ~ -16.5，留出桥下 10m+ 开阔高差）
  for (const [idx, py, pz, r, mat] of [
    [0, -16.1, Z(-21.8), 0.38, pipeMat],
    [1, -16.4, Z(-26.5), 0.44, pipeRustMat],
    [2, -16.1, Z(-31.8), 0.38, pipeMat],
    [3, -16.3, Z(-36.8), 0.44, pipeRustMat],
  ]) {
    addTubePipe(
      `chasm-cross-pipe-${idx}`,
      [new THREE.Vector3(-16.5, py, pz), new THREE.Vector3(16.5, py, pz)],
      r,
      mat,
      { flangeSpacing: 4.5 },
    );
  }
  // 侧壁沿 Z 方向贯穿整座大厅的巨型母管
  for (const side of [-1, 1]) {
    for (const [py, r, mat] of [[4.8, 0.42, pipeMat], [2.2, 0.30, pipeRustMat], [-3.2, 0.46, pipeMat], [-7.6, 0.36, pipeRustMat]]) {
      addTubePipe(
        `wall-main-pipe-${side}-${py}`,
        [new THREE.Vector3(side * 15.8, py, SOUTH_Z - 0.5), new THREE.Vector3(side * 15.8, py, NORTH_Z + 0.5)],
        r,
        mat,
        { flangeSpacing: 4.8 },
      );
    }
  }

  // 红色手动闸阀装饰点缀
  for (const [vx, vy, vz] of [[-4.8, 0.5, Z(-14.1)], [4.8, 0.5, Z(-14.1)], [-15.3, 2.2, Z(-24.0)], [15.3, 2.2, Z(-32.0)]]) {
    const vWheel = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.04, 8, 18), redValveMat);
    vWheel.rotation.y = Math.PI / 2;
    vWheel.position.set(vx, vy, vz);
    hallGroup.add(vWheel);
  }

  // ------------------------------------------------------------
  // 4B. 炼钢赤红铁水系统：2D GPU 高度场流体模拟 + 黑体浮渣着色器 + 菲涅尔脉动瀑布 + GPU 抛物线火星
  // ------------------------------------------------------------
  const CAULDRON_OUTER_R = 2.55;
  const CAULDRON_POT_H = 3.0;
  const CAULDRON_POOL_RADIUS = CAULDRON_OUTER_R - 0.14; // 2.41
  const CAULDRON_IMPACT_OFFSET = 0.12;
  const CAULDRON_IMPACT_UV = new THREE.Vector2(
    0.5 + CAULDRON_IMPACT_OFFSET / (2 * CAULDRON_POOL_RADIUS),
    0.5,
  );
  const SIM_RES = 128;

  const moltenTimeUniform = { value: 0 };
  const fallbackHeightTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  fallbackHeightTex.needsUpdate = true;
  const moltenHeightTexUniform = { value: fallbackHeightTex };

  /**
   * 2D GPU Ping-Pong 高度场流体模拟器（4 座大锅共享同一套黏稠铁水波浪与边界反射模拟）。
   * 通道：r = 当前高度 h, g = 上一帧高度 hPrev, b = 搅动/沸腾能量 agitation, a = 1.0。
   */
  function createMoltenHeightfieldSim() {
    const rtOpts = {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      depthBuffer: false,
      stencilBuffer: false,
    };
    let readRT = new THREE.WebGLRenderTarget(SIM_RES, SIM_RES, rtOpts);
    let writeRT = new THREE.WebGLRenderTarget(SIM_RES, SIM_RES, rtOpts);

    const simScene = new THREE.Scene();
    const simCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const simMat = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      uniforms: {
        uPrevTex: { value: readRT.texture },
        uTime: { value: 0 },
        uTexel: { value: new THREE.Vector2(1 / SIM_RES, 1 / SIM_RES) },
        uImpactUv: { value: CAULDRON_IMPACT_UV.clone() },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec2 vUv;
        uniform sampler2D uPrevTex;
        uniform float uTime;
        uniform vec2 uTexel;
        uniform vec2 uImpactUv;

        float sampleWaveH(vec2 uv, float centerH) {
          if (length(uv - 0.5) > 0.485) return centerH;
          return texture2D(uPrevTex, uv).r;
        }

        void main() {
          float distFromCenter = length(vUv - 0.5);
          if (distFromCenter > 0.485) {
            gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
            return;
          }

          vec4 state = texture2D(uPrevTex, vUv);
          float hC = state.r;
          float hPrev = state.g;
          float ag = state.b;

          float hL = sampleWaveH(vUv - vec2(uTexel.x, 0.0), hC);
          float hR = sampleWaveH(vUv + vec2(uTexel.x, 0.0), hC);
          float hD = sampleWaveH(vUv - vec2(0.0, uTexel.y), hC);
          float hU = sampleWaveH(vUv + vec2(0.0, uTexel.y), hC);

          // 黏稠铁水波动方程（圆形锅壁 Neumann 反射边界）
          float lap = (hL + hR + hD + hU - 4.0 * hC);
          float hNext = (2.0 * hC - hPrev) + 0.155 * lap;
          hNext *= 0.955;

          // 瀑布落点柔和低频冲击源
          float dImp = length(vUv - uImpactUv);
          float impMask = exp(-dImp * dImp / 0.0022);
          float impPulse = 0.032 * sin(uTime * 5.2) + 0.018 * sin(uTime * 8.3 + 1.2) - 0.012;
          hNext += impMask * impPulse;

          // 锅内缓慢移动的两个热对流沸腾气泡，打破纯对称波纹
          vec2 b1 = vec2(0.5 + 0.21 * cos(uTime * 0.43), 0.5 + 0.21 * sin(uTime * 0.37));
          vec2 b2 = vec2(0.5 + 0.26 * cos(-uTime * 0.31 + 2.4), 0.5 + 0.24 * sin(-uTime * 0.49 + 1.1));
          float dB1 = length(vUv - b1);
          float dB2 = length(vUv - b2);
          hNext += exp(-dB1 * dB1 / 0.0045) * 0.032 * sin(uTime * 3.1);
          hNext += exp(-dB2 * dB2 / 0.0052) * 0.026 * cos(uTime * 2.6 + 0.8);

          // 搅动/翻涌能量，驱动浮渣裂纹撕裂与白热增温
          float agImp = exp(-dImp * dImp / 0.0055);
          ag = clamp(max(ag * 0.965 + abs(hNext - hC) * 1.4, agImp), 0.0, 1.0);
          hNext = clamp(hNext, -1.2, 1.2);

          gl_FragColor = vec4(hNext, hC, ag, 1.0);
        }
      `,
    });
    const simQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), simMat);
    simScene.add(simQuad);

    let initialized = false;
    let accum = 0;
    const savedClearColor = new THREE.Color();

    function step(renderer, timeSec, dt = 1 / 60) {
      if (!renderer) return;
      const prevRT = renderer.getRenderTarget();
      const prevAutoClear = renderer.autoClear;
      const prevShadowEnabled = renderer.shadowMap.enabled;
      const prevClearAlpha = renderer.getClearAlpha();
      renderer.getClearColor(savedClearColor);

      renderer.autoClear = false;
      renderer.shadowMap.enabled = false;

      if (!initialized) {
        renderer.setClearColor(0x000000, 1);
        renderer.setRenderTarget(readRT);
        renderer.clear();
        renderer.setRenderTarget(writeRT);
        renderer.clear();
        moltenHeightTexUniform.value = readRT.texture;
        initialized = true;
      }

      const clampedDt = Math.min(Math.max(dt || 0, 0), 0.05);
      accum += clampedDt;
      const fixedDt = 1 / 60;
      let steps = 0;
      while (accum >= fixedDt && steps < 2) {
        simMat.uniforms.uPrevTex.value = readRT.texture;
        simMat.uniforms.uTime.value = timeSec;
        renderer.setRenderTarget(writeRT);
        renderer.render(simScene, simCam);
        const tmp = readRT;
        readRT = writeRT;
        writeRT = tmp;
        moltenHeightTexUniform.value = readRT.texture;
        accum -= fixedDt;
        steps += 1;
      }
      if (steps === 2 && accum > fixedDt) accum = fixedDt;

      renderer.setRenderTarget(prevRT);
      renderer.setClearColor(savedClearColor, prevClearAlpha);
      renderer.autoClear = prevAutoClear;
      renderer.shadowMap.enabled = prevShadowEnabled;
    }

    return { step };
  }

  const heightfieldSim = createMoltenHeightfieldSim();

  // 共享 GLSL：纯液态铁水黑体辐射色阶 + 双层域扭曲流体湍流（无 Voronoi 裂纹、无暗渣）
  const MOLTEN_GLSL_COMMON = /* glsl */ `
    float mHash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }
    float mNoise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(mHash(i), mHash(i + vec2(1.0, 0.0)), f.x),
        mix(mHash(i + vec2(0.0, 1.0)), mHash(i + vec2(1.0, 1.0)), f.x),
        f.y
      );
    }
    float mFbm(vec2 p) {
      float v = 0.0;
      float a = 0.5;
      for (int i = 0; i < 4; i++) {
        v += a * mNoise(p);
        p = p * 2.07 + vec2(5.3, 1.7);
        a *= 0.5;
      }
      return v;
    }
    // 双阶段流体域扭曲（Domain-Warped FBM）：表现丝缕状、漩涡融合的高温液态铁水
    float mFluidWarp(vec2 p, float t) {
      vec2 q = vec2(
        mFbm(p + vec2(0.0, t * 0.22)),
        mFbm(p + vec2(5.2, 1.3) - vec2(t * 0.18, 0.0))
      );
      vec2 r = vec2(
        mFbm(p + 2.4 * q + vec2(1.7, 9.2) + vec2(t * 0.26, -t * 0.14)),
        mFbm(p + 2.4 * q + vec2(8.3, 2.8) + vec2(-t * 0.21, t * 0.19))
      );
      return clamp(mFbm(p + 2.1 * r), 0.0, 1.0);
    }
    // 纯液态炽热铁水黑体色阶：深赤红 → 滚烫赤橙 → 炽热橙黄 → 白黄核心（无黑渣）
    vec3 moltenBlackbody(float temp) {
      float t = clamp(temp, 0.0, 1.0);
      vec3 cDeepRed = vec3(0.50, 0.032, 0.003);
      vec3 cMoltenRed = vec3(1.28, 0.13, 0.008);
      vec3 cOrange = vec3(2.35, 0.48, 0.03);
      vec3 cCore = vec3(3.25, 1.25, 0.18);
      vec3 col = mix(cDeepRed, cMoltenRed, smoothstep(0.0, 0.35, t));
      col = mix(col, cOrange, smoothstep(0.35, 0.70, t));
      col = mix(col, cCore, smoothstep(0.70, 1.0, t));
      return col;
    }
  `;

  /**
   * 直接位于 XZ 水平面的高细分极坐标圆盘网格，UV 干净映射至 [0,1]^2 高度场（零接缝、零旋转错位）。
   */
  function createPolarDiscGeometry(radius, radialSegs = 28, angularSegs = 48) {
    const positions = [];
    const normals = [];
    const uvs = [];
    const indices = [];

    // 中心顶点
    positions.push(0, 0, 0);
    normals.push(0, 1, 0);
    uvs.push(0.5, 0.5);

    for (let rIdx = 1; rIdx <= radialSegs; rIdx += 1) {
      const r = (rIdx / radialSegs) * radius;
      for (let aIdx = 0; aIdx <= angularSegs; aIdx += 1) {
        const theta = (aIdx / angularSegs) * Math.PI * 2;
        const px = Math.cos(theta) * r;
        const pz = Math.sin(theta) * r;
        positions.push(px, 0, pz);
        normals.push(0, 1, 0);
        uvs.push(0.5 + px / (2 * radius), 0.5 + pz / (2 * radius));
      }
    }

    const ringStride = angularSegs + 1;
    // 最内圈扇形（绕序保证法线朝 +Y）
    for (let aIdx = 0; aIdx < angularSegs; aIdx += 1) {
      const i1 = 1 + aIdx;
      const i2 = 1 + aIdx + 1;
      indices.push(0, i2, i1);
    }
    // 外圈四边形带（绕序保证法线朝 +Y）
    for (let rIdx = 1; rIdx < radialSegs; rIdx += 1) {
      const rowA = 1 + (rIdx - 1) * ringStride;
      const rowB = 1 + rIdx * ringStride;
      for (let aIdx = 0; aIdx < angularSegs; aIdx += 1) {
        const i00 = rowA + aIdx;
        const i01 = rowA + aIdx + 1;
        const i10 = rowB + aIdx;
        const i11 = rowB + aIdx + 1;
        indices.push(i00, i01, i10);
        indices.push(i01, i11, i10);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    return geo;
  }

  // 锅内沸腾铁水池材质：采样 2D 高度场做 3D 顶点位移 + 低频浮沉 + 法线扰动 + 双相位径向漂移浮渣（零塑料高光）
  const moltenPoolMat = new THREE.ShaderMaterial({
    uniforms: {
      uHeightMap: moltenHeightTexUniform,
      uTime: moltenTimeUniform,
      uTexel: { value: new THREE.Vector2(1 / SIM_RES, 1 / SIM_RES) },
      uImpactUv: { value: CAULDRON_IMPACT_UV.clone() },
      uWaveAmp: { value: MACHINERY_TUNING.poolWaveAmp },
      uHeaveAmp: { value: MACHINERY_TUNING.poolHeaveAmp },
      uHeaveSpeed: { value: MACHINERY_TUNING.poolHeaveSpeed },
      uSlagAmount: { value: MACHINERY_TUNING.slagAmount },
      uSlagScale: { value: MACHINERY_TUNING.slagScale },
      uSlagDarkness: { value: MACHINERY_TUNING.slagDarkness },
      uBrightness: { value: MACHINERY_TUNING.moltenBrightness },
      uTempBoost: { value: MACHINERY_TUNING.moltenTempBoost },
    },
    vertexShader: /* glsl */ `
      uniform sampler2D uHeightMap;
      uniform float uTime;
      uniform vec2 uImpactUv;
      uniform float uWaveAmp;
      uniform float uHeaveAmp;
      uniform float uHeaveSpeed;
      varying vec2 vUv;
      varying vec3 vLocalPos;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        float h = texture2D(uHeightMap, uv).r;
        float edgeMask = smoothstep(0.495, 0.405, length(uv - 0.5));
        float dImp = length(uv - uImpactUv);
        // 瀑布落点轻柔凹坑与周围微隆波嵴
        float crater = -0.025 * exp(-dImp * dImp / 0.0032) + 0.022 * exp(-pow(dImp - 0.085, 2.0) / 0.0028);
        // 低频滚动浮沉波，叠合高度场波浪（边缘由 edgeMask 收敛至 0 防穿模）
        float tH = uTime * uHeaveSpeed;
        float heave = (
          sin(uv.x * 10.5 + tH * 1.1) * cos(uv.y * 9.0 - tH * 0.85) * 0.55 +
          sin((uv.x + uv.y) * 14.0 - tH * 1.45) * 0.30 +
          sin(dImp * 22.0 - tH * 2.15) * exp(-dImp * 2.2) * 0.45
        ) * uHeaveAmp;
        vec3 displaced = position;
        displaced.y += (h * uWaveAmp + heave + crater) * edgeMask;
        vLocalPos = displaced;
        vec4 worldPos = modelMatrix * vec4(displaced, 1.0);
        vWorldPos = worldPos.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform sampler2D uHeightMap;
      uniform float uTime;
      uniform vec2 uTexel;
      uniform vec2 uImpactUv;
      uniform float uSlagAmount;
      uniform float uSlagScale;
      uniform float uSlagDarkness;
      uniform float uBrightness;
      uniform float uTempBoost;
      varying vec2 vUv;
      varying vec3 vLocalPos;
      varying vec3 vWorldPos;
      ${MOLTEN_GLSL_COMMON}

      void main() {
        vec4 simC = texture2D(uHeightMap, vUv);
        float h = simC.r;
        float ag = simC.b;

        // 差分计算波浪起伏法线
        float hL = texture2D(uHeightMap, vUv - vec2(uTexel.x, 0.0)).r;
        float hR = texture2D(uHeightMap, vUv + vec2(uTexel.x, 0.0)).r;
        float hD = texture2D(uHeightMap, vUv - vec2(0.0, uTexel.y)).r;
        float hU = texture2D(uHeightMap, vUv + vec2(0.0, uTexel.y)).r;
        vec3 nWave = normalize(vec3((hL - hR) * 2.2, 1.0, (hD - hU) * 2.2));

        // 以瀑布落点为中心的双相位径向向外漂移（纯液态丝缕漩涡，无缝循环）
        vec2 rel = vUv - uImpactUv;
        float distImp = length(rel);
        vec2 dir = distImp > 0.001 ? rel / distImp : vec2(1.0, 0.0);

        float cycle = 10.0;
        float p0 = fract(uTime / cycle);
        float p1 = fract(uTime / cycle + 0.5);
        float blend = abs(2.0 * p0 - 1.0);

        vec2 baseCoord = vUv * 3.1;
        vec2 drift0 = -dir * p0 * 0.9;
        vec2 drift1 = -dir * p1 * 0.9;
        float f0 = mFluidWarp(baseCoord + drift0, uTime * 0.32);
        float f1 = mFluidWarp(baseCoord + drift1 + vec2(3.7, 2.1), uTime * 0.32 + 4.3);
        float fluid = mix(f0, f1, blend);

        float impactCore = exp(-distImp * distImp / 0.012);
        float temp = clamp(0.26 + uTempBoost + fluid * 0.44 + max(0.0, h) * 0.12 + ag * 0.08 + impactCore * 0.16, 0.0, 1.0);

        vec3 col = moltenBlackbody(temp) * uBrightness;
        // 增强波浪坡度明暗对比，确保 2D GPU 高度场波峰/波谷层次清晰
        float slopeShade = 0.72 + 0.34 * max(0.0, dot(nWave, normalize(vec3(0.32, 1.0, 0.25))));
        col *= slopeShade;

        // 少量漂浮暗色浮渣：随径向流动从落点向外散开，落点核心与锅壁极近缘保持熔融净面
        float slagEnable = smoothstep(0.0, 0.02, uSlagAmount);
        vec2 slagCoord0 = vUv * uSlagScale + drift0 * 1.15;
        vec2 slagCoord1 = vUv * uSlagScale + drift1 * 1.15 + vec2(4.3, 1.9);
        float s0 = mFbm(slagCoord0 + vec2(uTime * 0.06, -uTime * 0.04));
        float s1 = mFbm(slagCoord1 + vec2(-uTime * 0.05, uTime * 0.05));
        float slagNoise = mix(s0, s1, blend);
        float slagClear = smoothstep(0.09, 0.24, distImp) * smoothstep(0.495, 0.43, length(vUv - 0.5)) * slagEnable;
        float slagThresh = mix(0.76, 0.38, clamp(uSlagAmount, 0.0, 1.0));
        float slagMask = smoothstep(slagThresh, slagThresh + 0.09, slagNoise) * slagClear;
        float slagRim = smoothstep(slagThresh - 0.045, slagThresh + 0.015, slagNoise) * (1.0 - slagMask) * slagClear;
        vec3 slagColor = vec3(0.045, 0.014, 0.008) * (0.7 + 0.3 * mFbm(vUv * uSlagScale * 2.4));
        col += vec3(0.65, 0.12, 0.015) * slagRim * 0.35 * uBrightness;
        col = mix(col, slagColor, slagMask * clamp(uSlagDarkness, 0.0, 1.0));

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  // 一体化铁水溜槽 + 瀑布着色器：按世界弧长连续流动，宽度/颜色/动画 100% 无缝衔接
  const moltenStreamMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uTime: moltenTimeUniform,
      uBrightness: { value: MACHINERY_TUNING.moltenBrightness },
      uTempBoost: { value: MACHINERY_TUNING.moltenTempBoost },
    },
    vertexShader: /* glsl */ `
      attribute float aArc;
      attribute float aCross;
      attribute float aFallT;
      attribute float aTopMask;
      uniform float uTime;
      varying float vArc;
      varying float vCross;
      varying float vFallT;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      void main() {
        vArc = aArc;
        vCross = aCross;
        vFallT = aFallT;

        // 溜槽段仅让顶面极轻柔起伏（底面/侧面贴紧钢槽不穿模）
        float chuteWave = (
          sin(aArc * 2.6 - uTime * 3.2) * 0.007 +
          sin(aArc * 5.0 - uTime * 4.6 + aCross * 2.5) * 0.004
        ) * (1.0 - smoothstep(0.0, 0.08, aFallT)) * aTopMask;

        // 瀑布段缓和黏稠脉动，唇缘处振幅为 0 保证绝对无缝衔接
        float fallPulse = (
          sin(aFallT * 7.5 - uTime * 3.8) * 0.006 +
          sin(aFallT * 13.0 - uTime * 5.6) * 0.003
        ) * smoothstep(0.0, 0.28, aFallT);

        vec3 displaced = position + normal * (chuteWave + fallPulse);
        vec4 worldPos = modelMatrix * vec4(displaced, 1.0);
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uTime;
      uniform float uBrightness;
      uniform float uTempBoost;
      varying float vArc;
      varying float vCross;
      varying float vFallT;
      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      ${MOLTEN_GLSL_COMMON}
      void main() {
        vec2 flowCoord = vec2(vArc * 0.52 - uTime * 0.72, vCross * 1.15);
        float fluid = mFluidWarp(flowCoord, uTime * 0.28);

        // 仅在瀑布倾泻段平滑叠加轻微菲涅尔亮度，溜槽与瀑布色彩连续无断层
        float fallBlend = smoothstep(0.0, 0.35, vFallT);
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float ndotv = abs(dot(normalize(vWorldNormal), viewDir));
        float impactMatch = smoothstep(0.60, 1.0, vFallT) * 0.18;
        float temp = clamp(0.26 + uTempBoost + fluid * 0.44 + 0.12 * fallBlend * pow(ndotv, 0.75) + impactMatch, 0.0, 1.0);

        vec3 col = moltenBlackbody(temp) * uBrightness;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  /**
   * 构造从墙面出铁口 → 倾斜溜槽 → 抛物线瀑布 → 大锅液面的一体化实心闭合铁水网格。
   * 截面由圆角矩形（填满钢槽无空心）平滑过渡至椭圆形液柱，切线与弧长全局连续。
   */
  function createContinuousMoltenStreamGeometry(wallX, wallY, spoutX, spoutY, landX, landY, z, slopeAngle, dirSign, {
    chuteSegs = 26,
    fallSegs = 28,
    radialSegs = 20,
    chuteHalfW = 0.49,
    chuteHalfT = 0.13,
    chuteCenterOffset = 0.15,
    fallEndHalfW = 0.21,
    fallEndHalfT = 0.12,
  } = {}) {
    const nx = dirSign * Math.sin(slopeAngle);
    const ny = Math.cos(slopeAngle);

    const startX = wallX + nx * chuteCenterOffset;
    const startY = wallY + ny * chuteCenterOffset;
    const lipX = spoutX + nx * chuteCenterOffset;
    const lipY = spoutY + ny * chuteCenterOffset;

    // 采样整条中心线与截面参数
    const rings = [];
    const slopeTan = Math.tan(slopeAngle);
    const dxFall = landX - lipX;
    const dyFall = landY - lipY;
    const b = -slopeTan * Math.abs(dxFall); // 与溜槽严格 C1 相切
    const c = dyFall - b;

    let arcLen = 0;
    let prevCenter = null;

    const pushRing = (cx, cy, tx, ty, halfW, halfT, superExp, fallT, isChute) => {
      const center = new THREE.Vector3(cx, cy, z);
      if (prevCenter) {
        arcLen += center.distanceTo(prevCenter);
      }
      prevCenter = center;
      const tang = new THREE.Vector3(tx, ty, 0).normalize();
      const normXY = new THREE.Vector3(-tang.y * dirSign, tang.x * dirSign, 0).normalize();
      rings.push({ center, normXY, halfW, halfT, superExp, fallT, arcLen, isChute });
    };

    const chuteTx = dirSign * Math.cos(slopeAngle);
    const chuteTy = -Math.sin(slopeAngle);
    for (let i = 0; i <= chuteSegs; i += 1) {
      const u = i / chuteSegs;
      const cx = THREE.MathUtils.lerp(startX, lipX, u);
      const cy = THREE.MathUtils.lerp(startY, lipY, u);
      pushRing(cx, cy, chuteTx, chuteTy, chuteHalfW, chuteHalfT, 0.45, 0.0, true);
    }

    for (let i = 1; i <= fallSegs; i += 1) {
      const t = i / fallSegs;
      const cx = lipX + dxFall * t;
      const cy = lipY + b * t + c * t * t;
      const tx = dxFall;
      const ty = b + 2 * c * t;
      const halfW = THREE.MathUtils.lerp(chuteHalfW, fallEndHalfW, Math.pow(t, 0.65));
      const halfT = THREE.MathUtils.lerp(chuteHalfT, fallEndHalfT, t);
      const superExp = THREE.MathUtils.lerp(0.45, 1.0, THREE.MathUtils.smoothstep(t, 0.0, 0.35));
      pushRing(cx, cy, tx, ty, halfW, halfT, superExp, t, false);
    }

    const positions = [];
    const normals = [];
    const aArc = [];
    const aCross = [];
    const aFallT = [];
    const aTopMask = [];
    const indices = [];

    const signPow = (val, p) => Math.sign(val) * Math.pow(Math.abs(val), p);

    for (let i = 0; i < rings.length; i += 1) {
      const r = rings[i];
      for (let j = 0; j <= radialSegs; j += 1) {
        const a = (j / radialSegs) * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const uN = signPow(ca, r.superExp);
        const vZ = signPow(sa, r.superExp);
        const vx = r.center.x + r.normXY.x * uN * r.halfT;
        const vy = r.center.y + r.normXY.y * uN * r.halfT;
        const vz = r.center.z + vZ * r.halfW;
        positions.push(vx, vy, vz);

        const nLocalX = r.normXY.x * ca / Math.max(0.05, r.halfT);
        const nLocalY = r.normXY.y * ca / Math.max(0.05, r.halfT);
        const nLocalZ = sa / Math.max(0.05, r.halfW);
        const n = new THREE.Vector3(nLocalX, nLocalY, nLocalZ).normalize();
        normals.push(n.x, n.y, n.z);

        aArc.push(r.arcLen);
        aCross.push(vZ);
        aFallT.push(r.fallT);
        aTopMask.push(r.isChute ? THREE.MathUtils.smoothstep(ca, 0.25, 0.75) : 0.0);
      }
    }

    const row = radialSegs + 1;
    for (let i = 0; i < rings.length - 1; i += 1) {
      for (let j = 0; j < radialSegs; j += 1) {
        const p0 = i * row + j;
        const p1 = (i + 1) * row + j;
        const p2 = (i + 1) * row + (j + 1);
        const p3 = i * row + (j + 1);
        indices.push(p0, p1, p3);
        indices.push(p1, p2, p3);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('aArc', new THREE.Float32BufferAttribute(aArc, 1));
    geo.setAttribute('aCross', new THREE.Float32BufferAttribute(aCross, 1));
    geo.setAttribute('aFallT', new THREE.Float32BufferAttribute(aFallT, 1));
    geo.setAttribute('aTopMask', new THREE.Float32BufferAttribute(aTopMask, 1));
    geo.setIndex(indices);
    return geo;
  }

  const potShellMat = darkSteelMat.clone();
  potShellMat.side = THREE.DoubleSide;
  const moltenPoolGeo = createPolarDiscGeometry(CAULDRON_POOL_RADIUS, 28, 48);

  function addCauldronWithChute(name, x, z, sideSign) {
    // 巨型黑钢冶炼大锅（底脚落至 y = -18.0，锅沿 y = -12.6，与所有齿轮组处于同一深层平面！）
    const cGroup = new THREE.Group();
    cGroup.name = name;
    cGroup.position.set(x, -14.1, z);

    const outerR = CAULDRON_OUTER_R;
    const potH = CAULDRON_POT_H;
    const shell = new THREE.Mesh(
      applyTriplanarUV(new THREE.CylinderGeometry(outerR, outerR * 0.84, potH, 28, 1, true), 1.8),
      potShellMat,
    );
    cGroup.add(shell);

    const rim = new THREE.Mesh(
      applyTriplanarUV(new THREE.TorusGeometry(outerR, 0.19, 10, 32), 1.0),
      rustDarkMat,
    );
    rim.rotation.x = Math.PI / 2;
    rim.position.y = potH / 2;
    cGroup.add(rim);
    for (const ry of [-0.75, 0.25]) {
      const band = new THREE.Mesh(
        applyTriplanarUV(new THREE.TorusGeometry(outerR * (0.91 + ry * 0.05), 0.11, 8, 28), 0.9),
        rustHeavyMat,
      );
      band.rotation.x = Math.PI / 2;
      band.position.y = ry;
      cGroup.add(band);
    }

    for (let li = 0; li < 4; li += 1) {
      const a = (li * Math.PI) / 2 + Math.PI / 4;
      const leg = new THREE.Mesh(
        createBoxGeometryWithWorldUV(0.55, 2.7, 0.55, 1.4),
        rustDarkMat,
      );
      leg.position.set(Math.cos(a) * (outerR * 0.68), -2.55, Math.sin(a) * (outerR * 0.68));
      cGroup.add(leg);
    }

    // 锅内 2D 高度场驱动的 3D 翻涌铁水液面（西侧旋转 PI 使落点 UV 对齐 landX）
    const poolWorldY = -14.1 + potH / 2 - 0.22; // -12.82
    const pool = new THREE.Mesh(moltenPoolGeo, moltenPoolMat);
    pool.position.y = potH / 2 - 0.22;
    pool.rotation.y = sideSign < 0 ? Math.PI : 0;
    cGroup.add(pool);

    hallGroup.add(cGroup);

    // 从侧壁出铁口倾斜伸向大锅上方的敞口铁水溜槽（修正东侧旋转角，绝不倒扣！）
    const wallX = sideSign * 16.6;
    const spoutX = x + sideSign * 1.45;
    const wallY = -9.4;
    const spoutY = -11.35;
    const chuteLen = Math.hypot(wallX - spoutX, wallY - spoutY);
    const chuteMidX = (wallX + spoutX) / 2;
    const chuteMidY = (wallY + spoutY) / 2;
    const slopeAngle = Math.atan2(wallY - spoutY, Math.abs(wallX - spoutX)); // 恒为正角

    // 墙面装甲出铁口框：streamGeo 从墙内 wallX 起步直接穿透 tapPlaneX，彻底消灭接缝黑槽
    addBox(`${name}-tap-frame`, [0.65, 1.65, 1.65], [sideSign * 16.65, wallY + 0.2, z], rustDarkMat, 1.2);
    const tapPlaneX = sideSign * 16.26;
    const cosA = Math.cos(slopeAngle);
    const sinA = Math.sin(slopeAngle);
    const sSeam = Math.max(0, (Math.abs(wallX - tapPlaneX) - sinA * 0.28) / cosA);
    const ySeam = wallY - sSeam * sinA + cosA * 0.28;
    const tapH = 0.68;
    const tapGlowGeo = new THREE.PlaneGeometry(0.98, tapH, 8, 8);
    const tapUv = tapGlowGeo.attributes.uv;
    const tapCount = tapUv.count;
    const tapArc = new Float32Array(tapCount);
    const tapCross = new Float32Array(tapCount);
    const tapFallT = new Float32Array(tapCount);
    const tapTopMask = new Float32Array(tapCount);
    for (let i = 0; i < tapCount; i += 1) {
      const u = tapUv.getX(i);
      const v = tapUv.getY(i);
      tapArc[i] = sSeam - (v * tapH - 0.12); // 在 y = ySeam 处严格等于 sSeam，与实心铁水弧长无缝对齐
      tapCross[i] = (u * 2.0 - 1.0) * (sideSign > 0 ? 1.0 : -1.0); // 严格对齐世界 +Z
      tapFallT[i] = 0.0;
      tapTopMask[i] = 0.0; // 零顶点位移，绝不缩进墙框闪黑
    }
    tapGlowGeo.setAttribute('aArc', new THREE.BufferAttribute(tapArc, 1));
    tapGlowGeo.setAttribute('aCross', new THREE.BufferAttribute(tapCross, 1));
    tapGlowGeo.setAttribute('aFallT', new THREE.BufferAttribute(tapFallT, 1));
    tapGlowGeo.setAttribute('aTopMask', new THREE.BufferAttribute(tapTopMask, 1));
    const tapGlow = new THREE.Mesh(tapGlowGeo, moltenStreamMat);
    tapGlow.position.set(tapPlaneX, (ySeam - 0.12) + tapH * 0.5, z);
    tapGlow.rotation.y = sideSign > 0 ? -Math.PI / 2 : Math.PI / 2;
    hallGroup.add(tapGlow);

    const chute = new THREE.Group();
    chute.name = `${name}-chute`;
    chute.position.set(chuteMidX, chuteMidY, z);
    // 西侧 (sideSign=-1) 向右下斜转 -slopeAngle；东侧 (sideSign=+1) 向左下斜转 +slopeAngle（槽口始终朝上！）
    chute.rotation.z = sideSign * slopeAngle;

    const cBottom = new THREE.Mesh(createBoxGeometryWithWorldUV(chuteLen, 0.24, 1.18, 1.6), darkSteelMat);
    cBottom.position.y = -0.12;
    const cSideN = new THREE.Mesh(createBoxGeometryWithWorldUV(chuteLen, 0.62, 0.2, 1.4), rustDarkMat);
    cSideN.position.set(0, 0.22, -0.59);
    const cSideS = cSideN.clone();
    cSideS.position.z = 0.59;
    chute.add(cBottom, cSideN, cSideS);
    hallGroup.add(chute);

    // 溜槽下方落地钢支架
    const legMidY = chuteMidY - 0.24;
    const supportH = Math.max(1.0, legMidY - PIT_Y);
    addBox(`${name}-chute-leg`, [0.42, supportH, 0.92], [chuteMidX, PIT_Y + supportH / 2, z], darkSteelMat, 1.8);

    // 一体化实心铁水（从墙内 wallX 起步穿透 tapGlow → 溜槽 → 抛物线瀑布 → 深插大锅液面）
    const landX = x + sideSign * CAULDRON_IMPACT_OFFSET;
    const streamGeo = createContinuousMoltenStreamGeometry(
      wallX, wallY, spoutX, spoutY, landX, poolWorldY - 0.50, z, slopeAngle, -sideSign,
    );
    const streamMesh = new THREE.Mesh(streamGeo, moltenStreamMat);
    streamMesh.name = `${name}-molten-stream`;
    hallGroup.add(streamMesh);
  }

  // 4 座巨型炼钢铁水大锅与从侧壁清晰流入的倾斜溜槽
  addCauldronWithChute('cauldron-sw', -9.2, Z(-18.8), -1);
  addCauldronWithChute('cauldron-se', 9.2, Z(-18.8), 1);
  addCauldronWithChute('cauldron-nw', -9.2, Z(-39.8), -1);
  addCauldronWithChute('cauldron-ne', 9.2, Z(-39.8), 1);

  // ------------------------------------------------------------
  // 5. 顶部高空工业照明灯 + 炽热铁水强照明（零 Shadow Map 开销，严控南界防穿墙）
  // ------------------------------------------------------------
  const deckLampMat = new THREE.MeshStandardMaterial({
    color: 0xe6f2ff,
    emissive: 0xcfe6ff,
    emissiveIntensity: 1.8,
    roughness: 0.3,
  });
  for (const baseLz of [-17.5, -25.5, -33.5, -41.5]) {
    const lz = Z(baseLz);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.2, 8), darkSteelMat);
    rod.position.set(0, 12.1, lz);
    const housing = new THREE.Mesh(createBoxGeometryWithWorldUV(2.4, 0.24, 0.9, 1.2), darkSteelMat);
    housing.position.set(0, 10.95, lz);
    const panel = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.08, 0.65), deckLampMat);
    panel.position.set(0, 10.8, lz);
    hallGroup.add(rod, housing, panel);
  }

  // Use a lean set of PointLights in lightsParent so toggling Machinery Hall visibility never shifts
  // NUM_SPOT_LIGHTS or NUM_POINT_LIGHTS (preventing mid-game WebGL shader recompilation freezes).
  const bridgeLights = [];
  // 紧贴实际顶灯灯板正下方（取消半空悬浮的虚空灯位）
  for (const baseLz of [-25.5, -33.5]) {
    const bridgeLight = new THREE.PointLight(0xd8ecff, 0, 24, 1.6);
    bridgeLight.position.set(0, 10.55, Z(baseLz));
    lightsParent.add(bridgeLight);
    bridgeLights.push({ light: bridgeLight, base: MACHINERY_TUNING.bridgeLightIntensity });
  }

  // 4 座铁水大锅正上方一一对应强红橙照明（衰减放缓至 1.65，照亮吊桥底部与悬索）
  const moltenLights = [];
  for (const [lx, ly, lz, color, intensity, dist, isMolten] of [
    [-9.2, -10.8, Z(-18.8), 0xff3b0a, 360, 22.5, true],
    [9.2, -10.8, Z(-18.8), 0xff3b0a, 360, 22.5, true],
    [-9.2, -10.8, Z(-39.8), 0xff3b0a, 360, 25.0, true],
    [9.2, -10.8, Z(-39.8), 0xff3b0a, 360, 25.0, true],
  ]) {
    const pLight = new THREE.PointLight(color, 0, dist, 1.65);
    pLight.position.set(lx, ly, lz);
    lightsParent.add(pLight);
    if (isMolten) {
      moltenLights.push({ light: pLight, base: intensity * MACHINERY_TUNING.moltenLightScale, phase: lx * 0.7 + lz * 0.3 });
    }
  }

  function setLightsActive(active) {
    for (const bl of bridgeLights) {
      bl.light.intensity = active ? bl.base : 0;
    }
    if (!active) {
      for (const ml of moltenLights) {
        ml.light.intensity = 0;
      }
    }
  }

  function warmup(renderer) {
    if (renderer) {
      heightfieldSim.step(renderer, 0, 0);
    }
  }

  // 防止未使用警告
  void amberStripMat;
  void standbyBulbMat;

  function update(timeSec = 0, deltaTime = 1 / 60, renderer = null) {
    moltenTimeUniform.value = timeSec;
    heightfieldSim.step(renderer, timeSec, deltaTime);
    for (const ml of moltenLights) {
      ml.light.intensity = ml.base * (0.88 + 0.12 * Math.sin(timeSec * 3.4 + ml.phase));
    }
    for (const g of animatedGears) {
      g.mesh.rotation[g.axis] = g.phase + timeSec * g.omega;
    }
    for (const lk of animatedLinkages) {
      const ang = lk.phase + timeSec * lk.omega;
      const pinX = Math.cos(ang) * lk.crankR;
      const pinY = Math.sin(ang) * lk.crankR;
      if (lk.crankArmMesh) {
        lk.crankArmMesh.position.set(pinX * 0.5, pinY * 0.5, lk.z - 0.12);
        lk.crankArmMesh.rotation.z = ang;
      }
      lk.pin.position.set(pinX, pinY, lk.z);
      const disc = Math.max(0, lk.rodLen * lk.rodLen - pinY * pinY);
      const sliderX = pinX + lk.sliderDir * Math.sqrt(disc);
      lk.slider.position.set(sliderX, 0, lk.z);
      const dx = sliderX - pinX;
      const dy = -pinY;
      lk.rodMesh.position.set((pinX + sliderX) * 0.5, pinY * 0.5, lk.z + 0.06);
      lk.rodMesh.rotation.z = Math.atan2(dy, dx);
    }
  }

  update(0);

  return {
    hallGroup,
    update,
    setLightsActive,
    warmup,
    isOnLanding(x, z) {
      return Math.abs(x) <= 4.6 && z >= LANDING_END_Z && z <= SOUTH_Z;
    },
  };
}

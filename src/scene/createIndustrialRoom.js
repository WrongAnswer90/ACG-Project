import * as THREE from 'three';
import {
  createRobotPbrMaterial,
  createBoxGeometryWithWorldUV,
  createSocketRivetGeometry,
  applyTriplanarUV,
  applyWorldSpaceRust,
  sampleWorldSpaceOil,
} from '../models/createPbrMaterial.js';
import { createDerelictRobot, createCorpseMaterials } from '../models/createDerelictRobot.js';

export function createIndustrialRoom() {
  const ROOM_ID = 'bay';
  const HALF_W = 9;
  const HALF_D = 9;
  const HEIGHT = 7.4;
  const WALL_THICK = 0.4;
  const CATWALK_Y = 3.5;
  const TRENCH_DEPTH = 0.58;
  const bounds = { minX: -HALF_W, maxX: HALF_W, minZ: -25.0, maxZ: HALF_D };

  const group = new THREE.Group();
  group.name = 'industrial-maintenance-bay';

  const occluders = [];
  const physicsShapes = [];
  const doors = [];
  const walls = [];
  const roomObjects = [];
  const dynamicProps = [];
  const oilZones = [];

  // PBR 材质集合（使用随机世界空间 3D FBM 锈蚀着色器，杜绝贴图重复感）
  const rustSeed = Math.random() * 100;
  const wallMat = applyWorldSpaceRust(createRobotPbrMaterial('envSteelWall'), {
    mode: 'wall',
    seed: rustSeed,
    rustScale: 0.32,
    rustStrength: 0.92,
    grimeStrength: 0.58,
    dampHeight: 1.8,
  });
  const floorMat = applyWorldSpaceRust(createRobotPbrMaterial('envFloorPlate'), {
    mode: 'floor',
    seed: rustSeed + 23.7,
    rustScale: 0.4,
    rustStrength: 1.25,
    grimeStrength: 0.95,
  });
  const grateMat = createRobotPbrMaterial('envGrate');
  const pipeMat = createRobotPbrMaterial('envPipeMetal');
  const pipeRustMat = createRobotPbrMaterial('gearRust2');
  const rustHeavyMat = createRobotPbrMaterial('gearRust2');
  const rustDarkMat = createRobotPbrMaterial('gearRust4');
  const darkSteelMat = applyWorldSpaceRust(createRobotPbrMaterial('headDark'), {
    mode: 'metal',
    seed: rustSeed + 51.3,
    rustScale: 0.42,
    rustStrength: 0.55,
    grimeStrength: 0.35,
  });
  const trimSteelMat = createRobotPbrMaterial('trimSteel');
  const ochreMat = createRobotPbrMaterial('armOchre');
  const rivetMat = createRobotPbrMaterial('rivetSocket');
  const voltageFrontMat = createRobotPbrMaterial('envVoltageBox');
  const corpseMats = createCorpseMaterials();

  const trenchPitMat = new THREE.MeshStandardMaterial({
    color: 0x151311,
    roughness: 0.94,
    metalness: 0.2,
  });
  const redValveMat = new THREE.MeshStandardMaterial({
    color: 0x6b261e,
    roughness: 0.68,
    metalness: 0.35,
  });
  const amberStripMat = new THREE.MeshStandardMaterial({
    color: 0x99612d,
    emissive: 0xff7b1c,
    emissiveIntensity: 0.42,
    roughness: 0.45,
  });
  const amberBeaconMat = new THREE.MeshStandardMaterial({
    color: 0xd98a38,
    emissive: 0xff7d1a,
    emissiveIntensity: 1.0,
    roughness: 0.32,
  });
  const deadBeaconMat = new THREE.MeshStandardMaterial({
    color: 0x201e1c,
    roughness: 0.6,
    metalness: 0.3,
  });
  const dockStripMat = new THREE.MeshStandardMaterial({
    color: 0xc2803a,
    emissive: 0xff9224,
    emissiveIntensity: 1.4,
    roughness: 0.3,
  });
  const dyingBulbMat = new THREE.MeshStandardMaterial({
    color: 0x6e6252,
    emissive: 0xffe1b8,
    emissiveIntensity: 1.15,
    roughness: 0.35,
  });
  const standbyBulbMat = new THREE.MeshStandardMaterial({
    color: 0x6a7882,
    emissive: 0xd9e8f2,
    emissiveIntensity: 0.85,
    roughness: 0.35,
  });
  const deadBulbMat = new THREE.MeshStandardMaterial({
    color: 0x232220,
    roughness: 0.72,
    metalness: 0.2,
  });
  const dockBulbMat = new THREE.MeshStandardMaterial({
    color: 0xe8d0a8,
    emissive: 0xffc978,
    emissiveIntensity: 1.65,
    roughness: 0.25,
  });
  const gateViewportMat = new THREE.MeshStandardMaterial({
    color: 0x161210,
    emissive: 0x3b1f0d,
    emissiveIntensity: 0.32,
    roughness: 0.3,
    metalness: 0.75,
  });
  const flickeringCabinetBeacons = [];

  // 关键灯光与构造参数
  const ceilingLightIntensity = 150;
  const ceilingLightDistance = 22;
  const ceilingLightAngle = Math.PI / 2.6;
  const ceilingLightPenumbra = 0.55;
  const ceilingLightDecay = 1.85;

  function addColliderBox(position, size, shapeType = 'wall') {
    physicsShapes.push({
      type: 'box',
      shapeType,
      position,
      halfExtents: size.map((v) => v / 2),
    });
  }

  function addStructuralBox(name, size, position, material, tileSize = 2.0, {
    occlude = false,
    collide = false,
    castShadow = true,
    receiveShadow = true,
    isWall = false,
  } = {}) {
    const mesh = new THREE.Mesh(
      createBoxGeometryWithWorldUV(size[0], size[1], size[2], tileSize),
      material,
    );
    mesh.name = name;
    mesh.position.set(...position);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    group.add(mesh);
    if (occlude) occluders.push(mesh);
    if (isWall) {
      walls.push({ mesh, roomId: ROOM_ID, attachments: [] });
    } else {
      roomObjects.push({ object: mesh, roomId: ROOM_ID });
    }
    if (collide) addColliderBox(position, size);
    return mesh;
  }

  function addPipeRun(name, points, radius, material = pipeMat, {
    radialSegments = 14,
    tubularSegments = 20,
    addFlanges = true,
    flangeSpacing = 3.0,
    castShadow = true,
    occlude = false,
  } = {}) {
    const pipeGroup = new THREE.Group();
    pipeGroup.name = name;
    const curve = new THREE.CurvePath();
    for (let i = 0; i < points.length - 1; i++) {
      curve.add(new THREE.LineCurve3(points[i], points[i + 1]));
    }

    const totalLen = curve.getLength();
    const segCount = Math.max(tubularSegments, Math.ceil(totalLen * 2.5));
    const tubeGeo = applyTriplanarUV(
      new THREE.TubeGeometry(curve, segCount, radius, radialSegments, false),
      Math.max(0.45, radius * 6),
    );
    const tubeMesh = new THREE.Mesh(tubeGeo, material);
    tubeMesh.castShadow = castShadow;
    tubeMesh.receiveShadow = true;
    pipeGroup.add(tubeMesh);
    if (occlude) occluders.push(tubeMesh);

    if (addFlanges) {
      const flangeGeo = applyTriplanarUV(
        new THREE.CylinderGeometry(radius * 1.42, radius * 1.42, radius * 0.42, 14),
        0.35,
      );
      const up = new THREE.Vector3(0, 1, 0);
      for (let i = 0; i < points.length - 1; i++) {
        const a = points[i];
        const b = points[i + 1];
        const dir = new THREE.Vector3().subVectors(b, a);
        const len = dir.length();
        if (len < 0.2) continue;
        dir.normalize();
        const quat = new THREE.Quaternion().setFromUnitVectors(up, dir);
        const count = Math.max(1, Math.floor(len / flangeSpacing));
        for (let k = 0; k <= count; k++) {
          const t = count === 0 ? 0.5 : (k + 0.5) / (count + 1);
          const pos = new THREE.Vector3().lerpVectors(a, b, t);
          const flange = new THREE.Mesh(flangeGeo, trimSteelMat);
          flange.position.copy(pos);
          flange.quaternion.copy(quat);
          flange.castShadow = castShadow;
          flange.receiveShadow = true;
          pipeGroup.add(flange);
        }
      }
    }

    group.add(pipeGroup);
    roomObjects.push({ object: pipeGroup, roomId: ROOM_ID });
    return pipeGroup;
  }

  function addHandwheelValve(name, position, normalAxis = 'z', radius = 0.22, wheelMat = redValveMat) {
    const valve = new THREE.Group();
    valve.name = name;
    valve.position.set(...position);

    const stem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.025, 0.18, 10),
      trimSteelMat,
    );
    stem.rotation.x = Math.PI / 2;
    stem.position.z = 0.09;
    valve.add(stem);

    const wheel = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.024, 10, 20), wheelMat);
    wheel.position.z = 0.18;
    wheel.castShadow = true;
    valve.add(wheel);

    for (let i = 0; i < 4; i++) {
      const spoke = new THREE.Mesh(
        new THREE.CylinderGeometry(0.014, 0.014, radius * 1.9, 8),
        wheelMat,
      );
      spoke.position.z = 0.18;
      spoke.rotation.z = (i * Math.PI) / 4;
      valve.add(spoke);
    }

    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.045, 12), trimSteelMat);
    hub.rotation.x = Math.PI / 2;
    hub.position.z = 0.18;
    valve.add(hub);

    if (normalAxis === '+x') valve.rotation.y = Math.PI / 2;
    else if (normalAxis === '-x') valve.rotation.y = -Math.PI / 2;
    else if (normalAxis === '-z') valve.rotation.y = Math.PI;

    group.add(valve);
    roomObjects.push({ object: valve, roomId: ROOM_ID });
    return valve;
  }

  function addGratePanel(name, x, y, z, width, depth, tileSize = 1.6, {
    castShadow = false,
    receiveShadow = true,
    withFrame = true,
    occlude = false,
  } = {}) {
    const panelGroup = new THREE.Group();
    panelGroup.name = name;
    panelGroup.position.set(x, y, z);

    const geo = new THREE.PlaneGeometry(width, depth);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) * (width / tileSize), uv.getY(i) * (depth / tileSize));
    }
    uv.needsUpdate = true;

    const plane = new THREE.Mesh(geo, grateMat);
    plane.rotation.x = -Math.PI / 2;
    plane.castShadow = castShadow;
    plane.receiveShadow = receiveShadow;
    panelGroup.add(plane);
    if (occlude) occluders.push(plane);

    if (withFrame) {
      const frameT = 0.045;
      const frameH = 0.014;
      const barLongGeo = createBoxGeometryWithWorldUV(width, frameH, frameT, 0.6);
      const barSideGeo = createBoxGeometryWithWorldUV(frameT, frameH, Math.max(0.02, depth - frameT * 2), 0.6);
      for (const sz of [-1, 1]) {
        const bar = new THREE.Mesh(barLongGeo, darkSteelMat);
        bar.position.set(0, -frameH / 2 - 0.002, sz * (depth / 2 - frameT / 2));
        bar.receiveShadow = true;
        panelGroup.add(bar);
        if (occlude) occluders.push(bar);
      }
      for (const sx of [-1, 1]) {
        const bar = new THREE.Mesh(barSideGeo, darkSteelMat);
        bar.position.set(sx * (width / 2 - frameT / 2), -frameH / 2 - 0.002, 0);
        bar.receiveShadow = true;
        panelGroup.add(bar);
        if (occlude) occluders.push(bar);
      }
    }

    group.add(panelGroup);
    roomObjects.push({ object: panelGroup, roomId: ROOM_ID });
    return panelGroup;
  }

  function addVerticalGrateScreen(name, position, width, height, rotationY = 0) {
    const screen = new THREE.Group();
    screen.name = name;
    screen.position.set(...position);
    screen.rotation.y = rotationY;

    const geo = new THREE.PlaneGeometry(width, height);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) * (width / 1.15), uv.getY(i) * (height / 1.15));
    }
    uv.needsUpdate = true;
    const mesh = new THREE.Mesh(geo, grateMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    screen.add(mesh);
    occluders.push(mesh);

    const frameT = 0.055;
    const frameD = 0.05;
    const topBar = new THREE.Mesh(createBoxGeometryWithWorldUV(width + frameT, frameT, frameD, 0.8), darkSteelMat);
    topBar.position.y = height / 2;
    const botBar = topBar.clone();
    botBar.position.y = -height / 2;
    const leftBar = new THREE.Mesh(createBoxGeometryWithWorldUV(frameT, height, frameD, 0.8), darkSteelMat);
    leftBar.position.x = -width / 2;
    const rightBar = leftBar.clone();
    rightBar.position.x = width / 2;
    for (const b of [topBar, botBar, leftBar, rightBar]) {
      b.castShadow = true;
      b.receiveShadow = true;
      screen.add(b);
      occluders.push(b);
    }

    group.add(screen);
    roomObjects.push({ object: screen, roomId: ROOM_ID });
    return screen;
  }

  // ------------------------------------------------------------
  // 1. 地板钢板与真实凹陷管沟 + 镂空铁板盖板
  // ------------------------------------------------------------
  // 世界坐标地板 UV：保证所有拼接地板与气闸室地板的花纹钢板/法线无缝对齐
  function applyFloorWorldUV(geometry, cx, cz, tileSize = 2.25) {
    if (!geometry.attributes.normal) geometry.computeVertexNormals();
    const pos = geometry.attributes.position;
    const norm = geometry.attributes.normal;
    const uv = geometry.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      if (Math.abs(norm.getY(i)) > 0.5) {
        uv.setXY(i, (pos.getX(i) + cx) / tileSize, (pos.getZ(i) + cz) / tileSize);
      }
    }
    uv.needsUpdate = true;
    return geometry;
  }

  const slabThick = 0.06;
  const floorSlabs = [
    // [name, w, d, cx, cz] — 严格拼满 [-9,9]×[-9,9]，零重叠
    ['floor-west-outer', 4.2, 18.0, -6.9, 0.0],
    ['floor-east-outer', 4.2, 18.0, 6.9, 0.0],
    ['floor-north-edge', 9.6, 0.8, 0.0, -8.6],
    ['floor-south-edge', 9.6, 0.8, 0.0, 8.6],
    ['floor-center-north', 6.4, 6.2, 0.0, -5.1],
    ['floor-center-south', 6.4, 8.6, 0.0, 3.9],
  ];
  for (const [name, w, d, cx, cz] of floorSlabs) {
    const slabMesh = addStructuralBox(name, [w, slabThick, d], [cx, -slabThick / 2, cz], floorMat, 2.25, {
      occlude: true,
      castShadow: false,
      receiveShadow: true,
    });
    applyFloorWorldUV(slabMesh.geometry, cx, cz, 2.25);
  }

  // 凹陷管沟底板（覆盖整个管沟投影区，y = -TRENCH_DEPTH）
  const trenchPit = new THREE.Mesh(
    new THREE.BoxGeometry(10.0, 0.06, 17.0),
    trenchPitMat,
  );
  trenchPit.name = 'subfloor-trench-pit';
  trenchPit.position.set(0, -TRENCH_DEPTH - 0.03, 0);
  trenchPit.receiveShadow = true;
  group.add(trenchPit);

  // 管沟内壁衬板严格置于地板下缘 (-slabThick) 与沟底 (+0.002) 之间，避免与地面钢板及沟底产生 Z-fighting
  const trenchWallH = TRENCH_DEPTH - slabThick - 0.002;
  const trenchWallY = -slabThick - trenchWallH / 2;

  // 管沟内壁衬板 + 底部微弱琥珀色检修灯带
  for (const tx of [-4.0, 4.0]) {
    // 两侧垂直槽壁
    for (const side of [-1, 1]) {
      const wallX = tx + side * 0.78;
      if (side === -Math.sign(tx)) {
        // 面向中央的一侧在横向管沟处留出连通缺口
        addStructuralBox(`trench-wall-${tx}-${side}-n`, [0.04, trenchWallH, 6.2],
          [wallX, trenchWallY, -5.1], darkSteelMat, 1.5, { castShadow: false });
        addStructuralBox(`trench-wall-${tx}-${side}-s`, [0.04, trenchWallH, 8.6],
          [wallX, trenchWallY, 3.9], darkSteelMat, 1.5, { castShadow: false });
      } else {
        addStructuralBox(`trench-wall-${tx}-${side}`, [0.04, trenchWallH, 16.4],
          [wallX, trenchWallY, 0], darkSteelMat, 1.5, { castShadow: false });
      }
    }
    // 两端封头（缩进两侧槽壁内侧，消除转角重叠）
    for (const endZ of [-8.18, 8.18]) {
      addStructuralBox(`trench-end-${tx}-${endZ}`, [1.52, trenchWallH, 0.04],
        [tx, trenchWallY, endZ], darkSteelMat, 1.5, { castShadow: false });
    }

    // 管沟内 3 根平行法兰管道
    const trenchPipes = [
      { ox: -0.44, r: 0.135, mat: pipeMat },
      { ox: 0.02, r: 0.105, mat: pipeRustMat },
      { ox: 0.44, r: 0.082, mat: trimSteelMat },
    ];
    for (const [idx, p] of trenchPipes.entries()) {
      addPipeRun(
        `trench-pipe-${tx}-${idx}`,
        [
          new THREE.Vector3(tx + p.ox, -0.33, -8.1),
          new THREE.Vector3(tx + p.ox, -0.33, 8.1),
        ],
        p.r,
        p.mat,
        { flangeSpacing: 2.6, castShadow: false },
      );
    }
    // 管沟底部支撑枕木/托架（抬高 2mm 避免与沟底重合闪烁）
    for (let sz = -6.8; sz <= 6.8; sz += 2.72) {
      const saddle = new THREE.Mesh(
        createBoxGeometryWithWorldUV(1.52, 0.18, 0.12, 0.8),
        darkSteelMat,
      );
      saddle.position.set(tx, -TRENCH_DEPTH + 0.092, sz);
      group.add(saddle);
    }
    // 槽内低亮度琥珀色检修灯带
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.04, 15.2), amberStripMat);
    strip.position.set(tx + (tx < 0 ? -0.74 : 0.74), -0.16, 0);
    group.add(strip);

    // 齐平镂空铁板盖板（宽度缩进至 1.56，抬高至 0.004，避免与两侧地板钢板共面闪烁）
    const grateCount = 8;
    const grateStep = 16.4 / grateCount;
    for (let i = 0; i < grateCount; i++) {
      const gz = -8.2 + grateStep * (i + 0.5);
      addGratePanel(`floor-grate-${tx}-${i}`, tx, 0.004, gz, 1.56, grateStep - 0.03, 1.6, { occlude: true });
    }
  }

  // 横向联络管沟 (z = -1.2, x ∈ [-3.2, 3.2])
  for (const sideZ of [-1.98, -0.42]) {
    addStructuralBox(`cross-trench-wall-${sideZ}`, [6.4, trenchWallH, 0.04],
      [0, trenchWallY, sideZ], darkSteelMat, 1.5, { castShadow: false });
  }
  for (const [idx, oz] of [-0.32, 0.28].entries()) {
    addPipeRun(
      `cross-trench-pipe-${idx}`,
      [
        new THREE.Vector3(-3.35, -0.35, -1.2 + oz),
        new THREE.Vector3(3.35, -0.35, -1.2 + oz),
      ],
      idx === 0 ? 0.11 : 0.09,
      idx === 0 ? pipeMat : pipeRustMat,
      { flangeSpacing: 2.2, castShadow: false },
    );
  }
  const crossStrip = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.035, 0.03), amberStripMat);
  crossStrip.position.set(0, -0.18, -1.94);
  group.add(crossStrip);
  for (let i = 0; i < 4; i++) {
    const gx = -3.2 + 1.6 * (i + 0.5);
    addGratePanel(`cross-grate-${i}`, gx, 0.004, -1.2, 1.56, 1.56, 1.6, { occlude: true });
  }

  // ------------------------------------------------------------
  // 2. 四周钢板墙体、踢脚装甲板、铆钉、H型钢柱与屋顶桁架
  // ------------------------------------------------------------
  // 北墙拆分为前后夹层墙体，内部留出 0.38m 宽空心门槽 (z ∈ [-9.46, -9.08]) 供门板及凸出手轮自由滑动
  addStructuralBox('wall-north-west-front', [7.1, HEIGHT, 0.08],
    [-5.85, HEIGHT / 2, -9.04], wallMat, 3.4, { occlude: true, collide: true, isWall: true });
  addStructuralBox('wall-north-east-front', [7.1, HEIGHT, 0.08],
    [5.85, HEIGHT / 2, -9.04], wallMat, 3.4, { occlude: true, collide: true, isWall: true });
  addStructuralBox('wall-north-west-rear', [7.1, HEIGHT, 0.12],
    [-5.85, HEIGHT / 2, -9.52], wallMat, 3.4, { occlude: true, collide: true, isWall: true });
  addStructuralBox('wall-north-east-rear', [7.1, HEIGHT, 0.12],
    [5.85, HEIGHT / 2, -9.52], wallMat, 3.4, { occlude: true, collide: true, isWall: true });
  addStructuralBox('wall-north-lintel', [4.6, HEIGHT - 4.0, 0.58],
    [0, 5.7, -9.29], wallMat, 3.4, { occlude: true, collide: true, isWall: true });

  // 防爆门后方的双门气闸通道 (z ∈ [-13.00, -9.58]) + 第二间北侧扩展舱室 (z ∈ [-25.0, -13.58])
  const airlockFloor = addStructuralBox('airlock-floor', [5.8, 0.06, 4.58], [0, -0.03, -11.29], floorMat, 2.25, { occlude: true, castShadow: false });
  applyFloorWorldUV(airlockFloor.geometry, 0, -11.29, 2.25);
  // 双门凹槽钢制门槛压板，收口地板与门缝接缝
  addStructuralBox('airlock-threshold-sill-1', [4.64, 0.008, 0.58], [0, 0.003, -9.29], darkSteelMat, 1.4, { castShadow: false });
  addStructuralBox('airlock-threshold-sill-2', [4.64, 0.008, 0.58], [0, 0.003, -13.29], darkSteelMat, 1.4, { castShadow: false });
  addStructuralBox('airlock-ceiling', [5.8, 0.25, 3.42], [0, 4.325, -11.29], darkSteelMat, 2.4, { occlude: true });
  addStructuralBox('airlock-wall-west', [0.3, 4.2, 3.42], [-2.75, 2.1, -11.29], wallMat, 2.4, { occlude: true, collide: true, isWall: true });
  addStructuralBox('airlock-wall-east', [0.3, 4.2, 3.42], [2.75, 2.1, -11.29], wallMat, 2.4, { occlude: true, collide: true, isWall: true });
  // 两排冷白灯共用一盏带阴影的广角射灯，门板能挡住通道光。
  const airlockLens = new THREE.MeshStandardMaterial({
    color: 0x82919a, emissive: 0xdcefff, emissiveIntensity: 0, roughness: 0.38,
  });
  for (const z of [-10.54, -12.04]) {
    addStructuralBox(`airlock-lamp-housing-${z}`, [3.6, 0.16, 0.46],
      [0, 4.12, z], darkSteelMat, 1.2);
    addStructuralBox(`airlock-lamp-panel-${z}`, [3.36, 0.09, 0.32],
      [0, 3.995, z], airlockLens, 1.2, { castShadow: false });
  }
  const airlockWorkLight = new THREE.SpotLight(0xdcefff, 0, 8, Math.PI / 3, 0.5, 2);
  airlockWorkLight.name = 'airlock-work-light';
  airlockWorkLight.position.set(0, 3.9, -11.29);
  airlockWorkLight.target.position.set(0, 0, -11.29);
  airlockWorkLight.castShadow = true;
  airlockWorkLight.shadow.mapSize.set(1024, 1024);
  airlockWorkLight.shadow.camera.near = 0.2;
  airlockWorkLight.shadow.camera.far = 8;
  airlockWorkLight.shadow.normalBias = 0.012;
  group.add(airlockWorkLight, airlockWorkLight.target);

  // 北门 2 的对称空心门槽隔墙 (z ∈ [-13.58, -13.00]，门中心 z = -13.26)
  addStructuralBox('wall-room2-south-west-rear', [7.1, HEIGHT, 0.12],
    [-5.85, HEIGHT / 2, -13.06], wallMat, 3.4, { occlude: true, collide: true, isWall: true });
  addStructuralBox('wall-room2-south-east-rear', [7.1, HEIGHT, 0.12],
    [5.85, HEIGHT / 2, -13.06], wallMat, 3.4, { occlude: true, collide: true, isWall: true });
  addStructuralBox('wall-room2-south-west-front', [7.1, HEIGHT, 0.08],
    [-5.85, HEIGHT / 2, -13.54], wallMat, 3.4, { occlude: true, collide: true, isWall: true });
  addStructuralBox('wall-room2-south-east-front', [7.1, HEIGHT, 0.08],
    [5.85, HEIGHT / 2, -13.54], wallMat, 3.4, { occlude: true, collide: true, isWall: true });
  addStructuralBox('wall-room2-south-lintel', [4.6, HEIGHT - 4.0, 0.58],
    [0, 5.7, -13.29], wallMat, 3.4, { occlude: true, collide: true, isWall: true });

  // 北侧第二房间外壳 (x ∈ [-9, 9], z ∈ [-25.0, -13.58])
  const room2Floor = addStructuralBox('room2-floor', [18.0, 0.06, 11.42], [0, -0.03, -19.29], floorMat, 2.25, { occlude: true, castShadow: false });
  applyFloorWorldUV(room2Floor.geometry, 0, -19.29, 2.25);
  addStructuralBox('room2-ceiling', [18.8, WALL_THICK, 11.82], [0, HEIGHT + WALL_THICK / 2, -19.29], darkSteelMat, 3.2, { occlude: true, isWall: true });
  addStructuralBox('room2-wall-north', [18.8, HEIGHT, WALL_THICK], [0, HEIGHT / 2, -25.2], wallMat, 3.4, { occlude: true, collide: true, isWall: true });
  addStructuralBox('room2-wall-west', [WALL_THICK, HEIGHT, 11.42], [-9.2, HEIGHT / 2, -19.29], wallMat, 3.4, { occlude: true, collide: true, isWall: true });
  addStructuralBox('room2-wall-east', [WALL_THICK, HEIGHT, 11.42], [9.2, HEIGHT / 2, -19.29], wallMat, 3.4, { occlude: true, collide: true, isWall: true });
  addStructuralBox('wall-south', [HALF_W * 2 + WALL_THICK * 2, HEIGHT, WALL_THICK],
    [0, HEIGHT / 2, HALF_D + WALL_THICK / 2], wallMat, 3.4, { occlude: true, collide: true, isWall: true });
  addStructuralBox('wall-west', [WALL_THICK, HEIGHT, HALF_D * 2],
    [-HALF_W - WALL_THICK / 2, HEIGHT / 2, 0], wallMat, 3.4, { occlude: true, collide: true, isWall: true });
  addStructuralBox('wall-east', [WALL_THICK, HEIGHT, HALF_D * 2],
    [HALF_W + WALL_THICK / 2, HEIGHT / 2, 0], wallMat, 3.4, { occlude: true, collide: true, isWall: true });

  // 天花板（深色金属做旧钢板）
  addStructuralBox('ceiling-bay', [HALF_W * 2 + WALL_THICK * 2, WALL_THICK, HALF_D * 2 + WALL_THICK * 2],
    [0, HEIGHT + WALL_THICK / 2, 0], darkSteelMat, 3.2, { occlude: true, isWall: true });

  // 踢脚装甲护板与 3D 沉头铆钉
  const rivetGeo = createSocketRivetGeometry(0.022, 0.01, 0.016, 14);
  const rivetTransforms = [];
  const tempObj = new THREE.Object3D();

  function pushWallRivets(startX, startZ, endX, endZ, y, nx, nz, spacing = 0.9) {
    const len = Math.hypot(endX - startX, endZ - startZ);
    const count = Math.max(2, Math.floor(len / spacing));
    for (let i = 0; i <= count; i++) {
      const t = i / count;
      tempObj.position.set(
        THREE.MathUtils.lerp(startX, endX, t) + nx * 0.01,
        y,
        THREE.MathUtils.lerp(startZ, endZ, t) + nz * 0.01,
      );
      tempObj.quaternion.setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        new THREE.Vector3(nx, 0, nz),
      );
      tempObj.updateMatrix();
      rivetTransforms.push(tempObj.matrix.clone());
    }
  }

  // 东西墙踢脚板与黄色安全带（底边抬高 2mm 避免与地板钢板重合闪烁）
  for (const side of [-1, 1]) {
    const bx = side * (HALF_W - 0.045);
    addStructuralBox(`baseboard-side-${side}`, [0.09, 0.718, HALF_D * 2], [bx, 0.361, 0], darkSteelMat, 1.8);
    addStructuralBox(`baseboard-cap-${side}`, [0.11, 0.055, HALF_D * 2], [bx, 0.74, 0], trimSteelMat, 1.6);
    addStructuralBox(`hazard-stripe-side-${side}`, [0.02, 0.09, HALF_D * 2], [side * (HALF_W - 0.015), 0.9, 0], ochreMat, 2.0, { castShadow: false });
    pushWallRivets(side * (HALF_W - 0.09), -8.6, side * (HALF_W - 0.09), 8.6, 0.62, -side, 0, 1.0);
    pushWallRivets(side * (HALF_W - 0.09), -8.6, side * (HALF_W - 0.09), 8.6, 0.14, -side, 0, 1.0);
  }
  // 南墙踢脚板与安全带（收窄避免四角重叠）
  addStructuralBox('baseboard-south', [HALF_W * 2 - 0.22, 0.718, 0.09], [0, 0.361, HALF_D - 0.045], darkSteelMat, 1.8);
  addStructuralBox('baseboard-cap-south', [HALF_W * 2 - 0.22, 0.055, 0.11], [0, 0.74, HALF_D - 0.045], trimSteelMat, 1.6);
  addStructuralBox('hazard-stripe-south', [HALF_W * 2 - 0.22, 0.09, 0.02], [0, 0.9, HALF_D - 0.015], ochreMat, 2.0, { castShadow: false });
  pushWallRivets(-8.6, HALF_D - 0.09, 8.6, HALF_D - 0.09, 0.62, 0, -1, 1.0);
  pushWallRivets(-8.6, HALF_D - 0.09, 8.6, HALF_D - 0.09, 0.14, 0, -1, 1.0);

  // 北墙两侧踢脚板（中央留给防爆门，外端收窄避免四角重叠）
  for (const side of [-1, 1]) {
    addStructuralBox(`baseboard-north-${side}`, [6.08, 0.718, 0.09], [side * 5.84, 0.361, -HALF_D + 0.045], darkSteelMat, 1.8);
    addStructuralBox(`baseboard-cap-north-${side}`, [6.08, 0.055, 0.11], [side * 5.84, 0.74, -HALF_D + 0.045], trimSteelMat, 1.6);
    addStructuralBox(`hazard-stripe-north-${side}`, [6.08, 0.09, 0.02], [side * 5.84, 0.9, -HALF_D + 0.015], ochreMat, 2.0, { castShadow: false });
    pushWallRivets(side * 3.0, -HALF_D + 0.09, side * 8.6, -HALF_D + 0.09, 0.62, 0, 1, 0.9);
  }

  const rivetInst = new THREE.InstancedMesh(rivetGeo, rivetMat, rivetTransforms.length);
  rivetInst.name = 'baseboard-rivets';
  rivetTransforms.forEach((m, i) => rivetInst.setMatrixAt(i, m));
  rivetInst.instanceMatrix.needsUpdate = true;
  group.add(rivetInst);
  roomObjects.push({ object: rivetInst, roomId: ROOM_ID });

  // H 型钢柱（带物理碰撞体）
  function addHColumn(name, x, z, rotateY = 0) {
    const col = new THREE.Group();
    col.name = name;
    col.position.set(x, HEIGHT / 2, z);
    col.rotation.y = rotateY;

    const web = new THREE.Mesh(createBoxGeometryWithWorldUV(0.1, HEIGHT, 0.36, 1.6), darkSteelMat);
    const flangeFront = new THREE.Mesh(createBoxGeometryWithWorldUV(0.38, HEIGHT, 0.07, 1.4), trimSteelMat);
    flangeFront.position.z = 0.18;
    const flangeBack = flangeFront.clone();
    flangeBack.position.z = -0.18;
    const footPlate = new THREE.Mesh(createBoxGeometryWithWorldUV(0.44, 0.14, 0.44, 0.8), darkSteelMat);
    footPlate.position.y = -HEIGHT / 2 + 0.072;

    for (const part of [web, flangeFront, flangeBack, footPlate]) {
      part.castShadow = true;
      part.receiveShadow = true;
      col.add(part);
    }

    // 柱身黄色防撞涂装条
    const warnBand = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.28, 0.45), ochreMat);
    warnBand.position.y = -HEIGHT / 2 + 1.05;
    col.add(warnBand);

    group.add(col);
    occluders.push(web, flangeFront, flangeBack);
    roomObjects.push({ object: col, roomId: ROOM_ID });
    addColliderBox([x, HEIGHT / 2, z], [0.46, HEIGHT, 0.46]);
  }

  for (const side of [-1, 1]) {
    for (const cz of [-6.0, -2.0, 2.0, 6.0]) {
      addHColumn(`h-column-side-${side}-${cz}`, side * (HALF_W - 0.2), cz, Math.PI / 2);
    }
    for (const cx of [2.58, 6.1]) {
      addHColumn(`h-column-north-${side}-${cx}`, side * cx, -HALF_D + 0.2, 0);
      addHColumn(`h-column-south-${side}-${cx}`, side * cx, HALF_D - 0.2, 0);
    }
  }

  // 屋顶钢桁架（跨越 X 方向，增加空间压迫感与阴影层次）
  for (const tz of [-4.5, 0.0, 4.5]) {
    const truss = new THREE.Group();
    truss.name = `roof-truss-${tz}`;
    const upper = new THREE.Mesh(createBoxGeometryWithWorldUV(HALF_W * 2, 0.24, 0.22, 2.2), darkSteelMat);
    upper.position.set(0, HEIGHT - 0.25, tz);
    const lower = new THREE.Mesh(createBoxGeometryWithWorldUV(HALF_W * 2, 0.2, 0.2, 2.2), trimSteelMat);
    lower.position.set(0, HEIGHT - 1.05, tz);
    upper.castShadow = true;
    lower.castShadow = true;
    truss.add(upper, lower);
    occluders.push(upper, lower);

    const strutCount = 8;
    const stepX = (HALF_W * 2) / strutCount;
    for (let i = 0; i < strutCount; i++) {
      const x1 = -HALF_W + i * stepX;
      const xMid = x1 + stepX / 2;
      const vPost = new THREE.Mesh(createBoxGeometryWithWorldUV(0.08, 0.8, 0.08, 0.8), darkSteelMat);
      vPost.position.set(x1, HEIGHT - 0.65, tz);
      truss.add(vPost);

      const diagLen = Math.hypot(stepX, 0.8);
      const diag = new THREE.Mesh(createBoxGeometryWithWorldUV(diagLen, 0.07, 0.07, 1.0), trimSteelMat);
      diag.position.set(xMid, HEIGHT - 0.65, tz);
      diag.rotation.z = (i % 2 === 0 ? 1 : -1) * Math.atan2(0.8, stepX);
      truss.add(diag);
    }

    group.add(truss);
    roomObjects.push({ object: truss, roomId: ROOM_ID });
  }

  // ------------------------------------------------------------
  // 3. 高架镂空铁板检修平台 (y = 3.5, 东西北三面环绕，投射真实网格阴影)
  // ------------------------------------------------------------
  const cwWidth = 1.75;
  function buildCatwalkSection(name, x, z, width, depth, railSide) {
    const cw = new THREE.Group();
    cw.name = name;
    addGratePanel(`${name}-deck`, x, CATWALK_Y, z, width, depth, 1.25, {
      castShadow: true,
      receiveShadow: true,
      withFrame: false,
      occlude: true,
    });

    // 外缘槽钢梁
    const beamH = 0.22;
    const beamT = 0.1;
    if (railSide === '+x' || railSide === '-x') {
      const edgeX = x + (railSide === '+x' ? width / 2 : -width / 2);
      addStructuralBox(`${name}-beam`, [beamT, beamH, depth], [edgeX, CATWALK_Y - beamH / 2, z], darkSteelMat, 1.8, { occlude: true });
      // 护栏踢脚板、扶手与立柱
      addStructuralBox(`${name}-kick`, [0.04, 0.14, depth], [edgeX, CATWALK_Y + 0.08, z], darkSteelMat, 1.5, { occlude: true });
      addStructuralBox(`${name}-midrail`, [0.045, 0.045, depth], [edgeX, CATWALK_Y + 0.56, z], trimSteelMat, 1.6, { occlude: true });
      addStructuralBox(`${name}-toprail`, [0.06, 0.06, depth], [edgeX, CATWALK_Y + 1.04, z], ochreMat, 1.6, { occlude: true });
      for (let pz = z - depth / 2 + 0.15; pz <= z + depth / 2 - 0.1; pz += 2.05) {
        addStructuralBox(`${name}-post-${pz.toFixed(1)}`, [0.055, 1.05, 0.055], [edgeX, CATWALK_Y + 0.525, pz], darkSteelMat, 0.8, { occlude: true });
      }
      // 墙面斜撑支架
      for (let bz = z - depth / 2 + 1.2; bz <= z + depth / 2 - 0.8; bz += 2.8) {
        const bracket = new THREE.Mesh(createBoxGeometryWithWorldUV(1.85, 0.1, 0.1, 1.0), darkSteelMat);
        const wallX = railSide === '+x' ? -HALF_W + 0.08 : HALF_W - 0.08;
        bracket.position.set((wallX + edgeX) / 2, CATWALK_Y - 0.55, bz);
        bracket.rotation.z = (railSide === '+x' ? 1 : -1) * Math.atan2(0.95, width);
        bracket.castShadow = true;
        group.add(bracket);
        occluders.push(bracket);
        roomObjects.push({ object: bracket, roomId: ROOM_ID });
      }
    } else if (railSide === '+z') {
      const edgeZ = z + depth / 2;
      const railLen = width - 0.12;
      addStructuralBox(`${name}-beam`, [railLen, beamH, beamT], [x, CATWALK_Y - beamH / 2, edgeZ], darkSteelMat, 1.8, { occlude: true });
      addStructuralBox(`${name}-kick`, [railLen, 0.14, 0.04], [x, CATWALK_Y + 0.08, edgeZ], darkSteelMat, 1.5, { occlude: true });
      addStructuralBox(`${name}-midrail`, [railLen, 0.045, 0.045], [x, CATWALK_Y + 0.56, edgeZ], trimSteelMat, 1.6, { occlude: true });
      addStructuralBox(`${name}-toprail`, [railLen, 0.06, 0.06], [x, CATWALK_Y + 1.04, edgeZ], ochreMat, 1.6, { occlude: true });
      for (let px = x - railLen / 2 + 0.15; px <= x + railLen / 2 - 0.1; px += 2.15) {
        addStructuralBox(`${name}-post-${px.toFixed(1)}`, [0.055, 1.05, 0.055], [px, CATWALK_Y + 0.525, edgeZ], darkSteelMat, 0.8, { occlude: true });
      }
      for (let bx = x - width / 2 + 1.4; bx <= x + width / 2 - 1.0; bx += 2.9) {
        if (Math.abs(bx) < 2.65) continue;
        const bracket = new THREE.Mesh(createBoxGeometryWithWorldUV(0.1, 0.1, 1.85, 1.0), darkSteelMat);
        bracket.position.set(bx, CATWALK_Y - 0.55, (-HALF_D + 0.08 + edgeZ) / 2);
        bracket.rotation.x = -Math.atan2(0.95, depth);
        bracket.castShadow = true;
        group.add(bracket);
        occluders.push(bracket);
        roomObjects.push({ object: bracket, roomId: ROOM_ID });
      }
    }
    group.add(cw);
  }

  buildCatwalkSection('catwalk-west', -HALF_W + cwWidth / 2 + 0.05, 0, cwWidth, HALF_D * 2 - 0.1, '+x');
  buildCatwalkSection('catwalk-east', HALF_W - cwWidth / 2 - 0.05, 0, cwWidth, HALF_D * 2 - 0.1, '-x');
  buildCatwalkSection('catwalk-north', 0, -HALF_D + cwWidth / 2 + 0.05, (HALF_W - cwWidth - 0.05) * 2, cwWidth, '+z');

  // 四角人眼高度竖直镂空防护铁板（遮挡后方立管，透出金属层次）
  addVerticalGrateScreen('corner-screen-nw', [-7.25, 1.85, -7.85], 1.55, 2.2, Math.PI / 4);
  addVerticalGrateScreen('corner-screen-ne', [7.25, 1.85, -7.85], 1.55, 2.2, -Math.PI / 4);
  addVerticalGrateScreen('corner-screen-sw', [-7.4, 1.85, 7.65], 1.45, 2.1, -Math.PI / 4);
  addVerticalGrateScreen('corner-screen-se', [7.4, 1.85, 7.65], 1.45, 2.1, Math.PI / 4);

  // ------------------------------------------------------------
  // 4. 立体管道网络（高空主干、垂直立管、地面汇流墩与手轮阀门）
  // ------------------------------------------------------------
  for (const side of [-1, 1]) {
    const px = side * (HALF_W - 0.48);
    // 沿东西墙的高空三层主干管
    addPipeRun(`overhead-trunk-${side}-a`, [
      new THREE.Vector3(px, 5.1, -8.5),
      new THREE.Vector3(px, 5.1, 8.5),
    ], 0.17, pipeMat, { flangeSpacing: 3.1, occlude: true });
    addPipeRun(`overhead-trunk-${side}-b`, [
      new THREE.Vector3(px - side * 0.28, 5.58, -8.5),
      new THREE.Vector3(px - side * 0.28, 5.58, 8.5),
    ], 0.125, pipeRustMat, { flangeSpacing: 2.9, occlude: true });
    addPipeRun(`overhead-trunk-${side}-c`, [
      new THREE.Vector3(px - side * 0.5, 6.02, -8.5),
      new THREE.Vector3(px - side * 0.5, 6.02, 8.5),
    ], 0.095, trimSteelMat, { flangeSpacing: 3.4, occlude: true });

    // 墙面抱箍支架
    for (let kz = -7.0; kz <= 7.0; kz += 3.5) {
      addStructuralBox(`pipe-clamp-${side}-${kz}`, [0.72, 0.09, 0.12],
        [side * (HALF_W - 0.38), 5.32, kz], darkSteelMat, 0.9);
    }

    // 角落垂直立管与地面螺栓汇流块（带碰撞体）
    for (const sz of [-1, 1]) {
      const rz = sz * (HALF_D - 0.65);
      const rx = side * (HALF_W - 0.72);
      addPipeRun(`riser-${side}-${sz}-main`, [
        new THREE.Vector3(rx, 0.32, rz),
        new THREE.Vector3(rx, 5.1, rz),
      ], 0.16, pipeMat, { flangeSpacing: 1.9, occlude: true });
      addPipeRun(`riser-${side}-${sz}-sec`, [
        new THREE.Vector3(rx - side * 0.34, 0.32, rz - sz * 0.06),
        new THREE.Vector3(rx - side * 0.34, 5.58, rz - sz * 0.06),
      ], 0.11, pipeRustMat, { flangeSpacing: 1.7, occlude: true });

      // 汇流底座
      addStructuralBox(`manifold-${side}-${sz}`, [0.96, 0.42, 0.68],
        [rx - side * 0.16, 0.21, rz], darkSteelMat, 0.9, { occlude: true, collide: true });

      // 手轮阀门
      addHandwheelValve(
        `valve-${side}-${sz}`,
        [rx - side * 0.18, 1.38, rz - sz * 0.2],
        sz < 0 ? 'z' : '-z',
        0.2,
        sz < 0 ? redValveMat : ochreMat,
      );
    }
  }

  // 北墙高空横向联络管
  addPipeRun('overhead-north-a', [
    new THREE.Vector3(-8.4, 5.25, -8.42),
    new THREE.Vector3(8.4, 5.25, -8.42),
  ], 0.165, pipeMat, { flangeSpacing: 3.0, occlude: true });
  addPipeRun('overhead-north-b', [
    new THREE.Vector3(-8.4, 5.75, -8.25),
    new THREE.Vector3(8.4, 5.75, -8.25),
  ], 0.115, pipeRustMat, { flangeSpacing: 3.2, occlude: true });

  // 顶部桁架下横跨全场的输送管
  for (const cz of [-4.5, 4.5]) {
    addPipeRun(`cross-ceiling-pipe-${cz}`, [
      new THREE.Vector3(-8.4, 6.12, cz + 0.32),
      new THREE.Vector3(8.4, 6.12, cz + 0.32),
    ], 0.135, pipeMat, { flangeSpacing: 3.4, occlude: true });
  }

  // ------------------------------------------------------------
  // 5. 高压电压箱（修正正面 1:1 正方形贴图比例，消除仪表盘与闪电标拉伸）
  // ------------------------------------------------------------
  function createVoltageCabinet(name, {
    position,
    rotationY = 0,
    width = 1.24,
    height = 1.95,
    depth = 0.68,
    floorStanding = true,
    beaconMode = 'dead',
    ajarAngle = 0,
    collide = true,
  }) {
    const cab = new THREE.Group();
    cab.name = name;
    cab.position.set(...position);
    cab.rotation.y = rotationY;

    const plinthH = floorStanding ? 0.16 : 0;
    if (floorStanding) {
      const plinth = new THREE.Mesh(
        createBoxGeometryWithWorldUV(width + 0.08, plinthH, depth + 0.06, 0.8),
        rustDarkMat,
      );
      plinth.position.y = -height / 2 - plinthH / 2 + 0.002;
      plinth.castShadow = true;
      plinth.receiveShadow = true;
      cab.add(plinth);
      occluders.push(plinth);
    }

    // 柜体（四周与顶部采用重锈/暗色钢材）
    const body = new THREE.Mesh(
      createBoxGeometryWithWorldUV(width, height, depth, 1.1),
      floorStanding ? rustDarkMat : darkSteelMat,
    );
    body.castShadow = true;
    body.receiveShadow = true;
    cab.add(body);
    occluders.push(body);

    // 上部门板严格保持 1:1 正方形，确保 env_voltage_box.jpg 圆形表盘与三角形警示标零畸变
    const doorSize = width - (floorStanding ? 0.14 : 0.1);
    const doorCenterY = floorStanding ? (height / 2 - 0.08 - doorSize / 2) : 0;

    // 门板左铰链支点（支持虚掩/变形微开状态）
    const doorPivot = new THREE.Group();
    doorPivot.position.set(-doorSize / 2, doorCenterY, depth / 2 + 0.015);
    doorPivot.rotation.y = ajarAngle;
    cab.add(doorPivot);

    const frontDoor = new THREE.Mesh(
      new THREE.BoxGeometry(doorSize, doorSize, 0.036),
      voltageFrontMat,
    );
    frontDoor.position.set(doorSize / 2, 0, 0);
    frontDoor.castShadow = true;
    frontDoor.receiveShadow = true;
    doorPivot.add(frontDoor);

    // 门把手与黄色断路器拉杆随门板一起转动
    const latchBase = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.19, 0.03), rustHeavyMat);
    latchBase.position.set(doorSize * 0.87, -doorSize * 0.05, 0.028);
    const latchHandle = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.13, 0.04), darkSteelMat);
    latchHandle.position.set(doorSize * 0.87, -doorSize * 0.05, 0.054);
    doorPivot.add(latchBase, latchHandle);

    const breakerHub = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.11, 0.034), darkSteelMat);
    breakerHub.position.set(doorSize * 0.17, doorSize * 0.1, 0.03);
    const breakerLever = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.13, 0.026), ochreMat);
    breakerLever.position.set(doorSize * 0.17, doorSize * 0.13, 0.062);
    breakerLever.rotation.x = ajarAngle > 0.05 ? 0.45 : -0.35;
    doorPivot.add(breakerHub, breakerLever);

    // 落地柜下部独立检修面板（补齐剩余高度，不拉伸贴图）
    if (floorStanding) {
      const lowerH = Math.max(0.2, height - doorSize - 0.18);
      const lowerY = -height / 2 + 0.06 + lowerH / 2;
      const lowerPanel = new THREE.Mesh(
        createBoxGeometryWithWorldUV(doorSize, lowerH, 0.032, 0.9),
        darkSteelMat,
      );
      lowerPanel.position.set(0, lowerY, depth / 2 + 0.012);
      lowerPanel.castShadow = true;
      lowerPanel.receiveShadow = true;
      cab.add(lowerPanel);

      // 下部门板横向散热百叶
      for (let i = 0; i < 4; i++) {
        const vent = new THREE.Mesh(
          new THREE.BoxGeometry(doorSize * 0.72, 0.026, 0.024),
          rustHeavyMat,
        );
        vent.position.set(0, lowerY - lowerH * 0.25 + i * 0.075, depth / 2 + 0.032);
        vent.rotation.x = 0.28;
        cab.add(vent);
      }
      // 上下分区横梁
      const divider = new THREE.Mesh(
        createBoxGeometryWithWorldUV(width + 0.015, 0.036, 0.05, 0.7),
        rustHeavyMat,
      );
      divider.position.set(0, lowerY + lowerH / 2 + 0.022, depth / 2 + 0.016);
      cab.add(divider);
    }

    // 上下边框压条
    const frameThick = 0.04;
    const topTrim = new THREE.Mesh(createBoxGeometryWithWorldUV(width + 0.02, frameThick, 0.055, 0.7), rustHeavyMat);
    topTrim.position.set(0, height / 2 - frameThick / 2, depth / 2 + 0.01);
    const botTrim = topTrim.clone();
    botTrim.position.y = -height / 2 + frameThick / 2;
    cab.add(topTrim, botTrim);

    // 侧面百叶散热栅条
    const louverCount = Math.floor(height / 0.28);
    for (const sx of [-1, 1]) {
      for (let i = 0; i < Math.min(5, louverCount); i++) {
        const slat = new THREE.Mesh(
          new THREE.BoxGeometry(0.028, 0.022, depth * 0.56),
          rustHeavyMat,
        );
        slat.position.set(sx * (width / 2 + 0.008), -height * 0.28 + i * 0.07, 0);
        slat.rotation.z = sx * 0.35;
        cab.add(slat);
      }
    }

    // 顶部警示灯（部分损坏熄灭，部分微弱闪烁）
    for (const [idx, bx] of [[-0.22, 0], [0.02, 1]].map(([v, i]) => [i, v])) {
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.054, 0.038, 12), rustDarkMat);
      collar.position.set(bx, height / 2 + 0.019, depth * 0.2);
      const isLive = beaconMode === 'flicker' && idx === 0;
      const domeMat = isLive ? amberBeaconMat.clone() : deadBeaconMat;
      const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.04, 0.055, 12), domeMat);
      dome.position.set(bx, height / 2 + 0.06, depth * 0.2);
      cab.add(collar, dome);
      if (isLive) {
        flickeringCabinetBeacons.push({ mat: domeMat, phase: position[0] * 0.7 + position[2] * 0.4 });
      }
    }

    // 顶部弯曲金属电缆导管
    for (const cx of [-width * 0.28, width * 0.26]) {
      const conduitCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(cx, height / 2, -0.05),
        new THREE.Vector3(cx, height / 2 + 0.42, -0.08),
        new THREE.Vector3(cx, height / 2 + 0.65, -depth / 2 - 0.12),
      ]);
      const conduitGeo = applyTriplanarUV(new THREE.TubeGeometry(conduitCurve, 12, 0.032, 8, false), 0.25);
      const conduit = new THREE.Mesh(conduitGeo, pipeRustMat);
      conduit.castShadow = true;
      cab.add(conduit);
    }

    group.add(cab);
    roomObjects.push({ object: cab, roomId: ROOM_ID });

    if (collide) {
      const isRotated = Math.abs(Math.sin(rotationY)) > 0.5;
      const sx = isRotated ? depth : width;
      const sz = isRotated ? width : depth;
      addColliderBox(
        [position[0], position[1] - plinthH / 2, position[2]],
        [sx + 0.06, height + plinthH, sz + 0.06],
      );
    }
    return cab;
  }

  // 西墙落地高压配电柜（柜门虚掩 + 微弱闪烁黄灯）
  createVoltageCabinet('voltage-cabinet-west', {
    position: [-HALF_W + 0.44, 1.135, 0.0],
    rotationY: Math.PI / 2,
    width: 1.24,
    height: 1.95,
    depth: 0.68,
    floorStanding: true,
    beaconMode: 'flicker',
    ajarAngle: 0.18,
  });
  // 东墙落地高压配电柜（断电报废）
  createVoltageCabinet('voltage-cabinet-east', {
    position: [HALF_W - 0.44, 1.135, -4.0],
    rotationY: -Math.PI / 2,
    width: 1.24,
    height: 1.95,
    depth: 0.68,
    floorStanding: true,
    beaconMode: 'dead',
    ajarAngle: 0,
  });
  // 北墙防爆门两侧壁挂电压箱（正方形比例 0.94×0.98，左侧外移避开独立开门控制台）
  createVoltageCabinet('voltage-box-north-w', {
    position: [-4.55, 1.65, -HALF_D + 0.28],
    rotationY: 0,
    width: 0.94,
    height: 0.98,
    depth: 0.44,
    floorStanding: false,
    beaconMode: 'dead',
    collide: false,
  });
  createVoltageCabinet('voltage-box-north-e', {
    position: [3.9, 1.65, -HALF_D + 0.28],
    rotationY: 0,
    width: 0.94,
    height: 0.98,
    depth: 0.44,
    floorStanding: false,
    beaconMode: 'flicker',
    collide: false,
  });

  // ------------------------------------------------------------
  // 6. 可复用双扇气闸防爆门与独立工业按钮控制台构建器（两侧同 linkGroup 联动开闭）
  // ------------------------------------------------------------
  function buildLinkedAirlockGate({
    id,
    gateZ,
    wallFaceZ,
    facingSign = 1,
    linkGroup = 'bay-north-airlock',
    consoleOffsetX = -3.15,
  }) {
    const gateW = 4.6;
    const gateH = 4.0;
    const leafW = gateW / 2;
    const gateLocalZ = (gateZ - wallFaceZ) * facingSign;
    const consoleX = consoleOffsetX;
    const consoleZ = 0.48;

    const gateRoot = new THREE.Group();
    gateRoot.name = `${id}-root`;
    gateRoot.position.set(0, 0, wallFaceZ);
    if (facingSign === -1) gateRoot.rotation.y = Math.PI;

    const addLocalBox = (name, size, localPos, material, tileSize = 2.0, {
      occlude = false,
      collide = false,
      castShadow = true,
      receiveShadow = true,
    } = {}) => {
      const mesh = new THREE.Mesh(
        createBoxGeometryWithWorldUV(size[0], size[1], size[2], tileSize),
        material,
      );
      mesh.name = name;
      mesh.position.set(...localPos);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = receiveShadow;
      gateRoot.add(mesh);
      if (occlude) occluders.push(mesh);
      if (collide) {
        addColliderBox(
          [facingSign * localPos[0], localPos[1], wallFaceZ + facingSign * localPos[2]],
          size,
        );
      }
      return mesh;
    };

    const gateGroup = new THREE.Group();
    gateGroup.name = `${id}-frame`;

    // 外侧装饰门框左右竖梁（后缘抵紧门槽前壁消除缝隙）、固定液压作动筒与顶部厚重过梁
    for (const side of [-1, 1]) {
      addLocalBox(`${id}-jamb-${side}`, [0.42, gateH + 0.35, 0.36],
        [side * (gateW / 2 + 0.16), (gateH + 0.35) / 2 + 0.002, 0.10], darkSteelMat, 1.4, { occlude: true, collide: true });
      // 固定在门框外侧的垂直液压作动筒
      const hydBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 1.5, 14), darkSteelMat);
      hydBarrel.position.set(side * (gateW / 2 + 0.14), 2.75, 0.32);
      const hydRod = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 1.2, 12), trimSteelMat);
      hydRod.position.set(side * (gateW / 2 + 0.14), 1.45, 0.32);
      gateGroup.add(hydBarrel, hydRod);
      // 防撞黄黑警示墩（仅保留按钮对面一侧，避免遮挡 E 按钮控制台）
      if (side === 1) {
        addLocalBox(`${id}-bollard-${side}`, [0.22, 0.86, 0.22],
          [side * (gateW / 2 + 0.42), 0.43, 0.66], ochreMat, 0.8, { occlude: true, collide: true });
        const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.11, 12), amberBeaconMat);
        beacon.position.set(side * (gateW / 2 + 0.42), 0.92, 0.66);
        gateGroup.add(beacon);
      }
    }
    addLocalBox(`${id}-header`, [gateW + 0.78, 0.48, 0.34],
      [0, gateH + 0.24, 0.17], darkSteelMat, 1.6, { occlude: true });
    addLocalBox(`${id}-header-stripe`, [gateW + 0.3, 0.1, 0.03],
      [0, gateH + 0.06, 0.355], ochreMat, 1.8, { castShadow: false });

    // 双扇可开合防爆门板（由 createDoorController 驱动运动与碰撞）
    const gatePivot = new THREE.Group();
    gatePivot.name = `${id}-pivot`;
    gatePivot.position.set(0, 0, gateLocalZ);
    gateGroup.add(gatePivot);

    const gateLeaves = [];
    let gateWheel = null;
    for (const side of [-1, 1]) {
      const baseX = side * (leafW / 2);
      const leafGroup = new THREE.Group();
      leafGroup.name = `${id}-leaf-${side}`;
      leafGroup.position.set(baseX, gateH / 2, 0);

      // 沿门高拉伸横截面。左扇凸榫伸入右扇凹槽，前后面板的缝均被榫头遮住。
      const outer = side * leafW / 2;
      const edge = side * 0.004 - baseX;
      const step = edge + 0.06;
      const halfDepth = side < 0 ? 0.026 : 0.03;
      const profile = new THREE.Shape();
      profile.moveTo(outer, -0.07);
      profile.lineTo(edge, -0.07);
      profile.lineTo(edge, -halfDepth);
      profile.lineTo(step, -halfDepth);
      profile.lineTo(step, halfDepth);
      profile.lineTo(edge, halfDepth);
      profile.lineTo(edge, 0.07);
      profile.lineTo(outer, 0.07);
      profile.closePath();
      const panel = new THREE.ExtrudeGeometry(profile, { depth: gateH, bevelEnabled: false });
      panel.rotateX(-Math.PI / 2).translate(0, -gateH / 2, 0);
      const leaf = new THREE.Mesh(applyTriplanarUV(panel, 1.8), wallMat);
      leaf.castShadow = true;
      leaf.receiveShadow = true;
      leafGroup.add(leaf);
      occluders.push(leaf);

      // 水平加强筋（错开手轮 y=1.65 与观测窗 y=2.25，紧贴门板前表面 +0.07）
      for (const ry of [0.55, 1.12, 2.88, 3.55]) {
        const rib = new THREE.Mesh(
          createBoxGeometryWithWorldUV(leafW - 0.12, 0.16, 0.035, 1.2),
          darkSteelMat,
        );
        rib.position.set(0, ry - gateH / 2, 0.0875);
        rib.castShadow = true;
        leafGroup.add(rib);
      }

      // 观测装甲窗槽（平贴门面）
      const vpFrame = new THREE.Mesh(createBoxGeometryWithWorldUV(0.68, 0.32, 0.03, 0.6), trimSteelMat);
      vpFrame.position.set(0, 2.25 - gateH / 2, 0.085);
      const vpGlass = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.19, 0.014), gateViewportMat);
      vpGlass.position.set(0, 2.25 - gateH / 2, 0.101);
      leafGroup.add(vpFrame, vpGlass);

      // 闭锁手轮安装在法兰座 + 轴杆上，轮缘位于 local z = +0.155
      if (side === -1) {
        const wheelMountX = leafW / 2 - 0.34;
        const wheelMountY = 1.65 - gateH / 2;

        const flange = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 0.024, 16), darkSteelMat);
        flange.rotation.x = Math.PI / 2;
        flange.position.set(wheelMountX, wheelMountY, 0.082);
        leafGroup.add(flange);

        const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.07, 12), trimSteelMat);
        axle.rotation.x = Math.PI / 2;
        axle.position.set(wheelMountX, wheelMountY, 0.125);
        leafGroup.add(axle);

        gateWheel = new THREE.Group();
        gateWheel.position.set(wheelMountX, wheelMountY, 0.155);
        const gTorus = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.022, 12, 24), ochreMat);
        gateWheel.add(gTorus);
        const gHub = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.028, 12), trimSteelMat);
        gHub.rotation.x = Math.PI / 2;
        gateWheel.add(gHub);
        for (let i = 0; i < 4; i++) {
          const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.46, 8), trimSteelMat);
          spoke.rotation.z = (i * Math.PI) / 4;
          gateWheel.add(spoke);
        }
        leafGroup.add(gateWheel);
      }

      gatePivot.add(leafGroup);
      gateLeaves.push({ mesh: leafGroup, side, baseX });
    }
    gateRoot.add(gateGroup);

    // 独立重型工业开门按钮控制台 + 鹅颈小照明灯
    const consoleGroup = new THREE.Group();
    consoleGroup.name = `${id}-switch-console`;

    const cBase = new THREE.Mesh(createBoxGeometryWithWorldUV(0.46, 0.04, 0.36, 0.8), rustDarkMat);
    cBase.position.set(consoleX, 0.022, consoleZ);
    cBase.receiveShadow = true;
    consoleGroup.add(cBase);

    const cPedestal = new THREE.Mesh(createBoxGeometryWithWorldUV(0.22, 1.0, 0.16, 0.9), rustHeavyMat);
    cPedestal.position.set(consoleX, 0.54, consoleZ - 0.04);
    cPedestal.castShadow = true;
    cPedestal.receiveShadow = true;
    consoleGroup.add(cPedestal);
    occluders.push(cPedestal);

    for (const sx of [-0.14, 0.14]) {
      const leg = new THREE.Mesh(createBoxGeometryWithWorldUV(0.055, 1.02, 0.1, 0.6), darkSteelMat);
      leg.position.set(consoleX + sx, 0.53, consoleZ - 0.02);
      leg.castShadow = true;
      consoleGroup.add(leg);
      const pipeCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(consoleX + sx * 0.7, 1.08, consoleZ - 0.12),
        new THREE.Vector3(consoleX + sx * 0.7, 1.05, 0.18),
        new THREE.Vector3(consoleX + sx * 0.7, 0.92, -0.02),
      ]);
      const conduit = new THREE.Mesh(
        applyTriplanarUV(new THREE.TubeGeometry(pipeCurve, 10, 0.022, 8, false), 0.3),
        pipeRustMat,
      );
      conduit.castShadow = true;
      consoleGroup.add(conduit);
    }

    const cHousing = new THREE.Mesh(createBoxGeometryWithWorldUV(0.38, 0.44, 0.24, 0.7), darkSteelMat);
    cHousing.position.set(consoleX, 1.26, consoleZ);
    cHousing.castShadow = true;
    cHousing.receiveShadow = true;
    consoleGroup.add(cHousing);
    occluders.push(cHousing);

    const cVisor = new THREE.Mesh(createBoxGeometryWithWorldUV(0.42, 0.035, 0.3, 0.6), rustHeavyMat);
    cVisor.position.set(consoleX, 1.49, consoleZ + 0.05);
    cVisor.rotation.x = 0.18;
    cVisor.castShadow = true;
    consoleGroup.add(cVisor);

    for (const sx of [-0.2, 0.2]) {
      const cheek = new THREE.Mesh(createBoxGeometryWithWorldUV(0.028, 0.42, 0.22, 0.5), rustDarkMat);
      cheek.position.set(consoleX + sx, 1.26, consoleZ + 0.04);
      cheek.castShadow = true;
      consoleGroup.add(cheek);
    }

    const cHazard = new THREE.Mesh(createBoxGeometryWithWorldUV(0.36, 0.042, 0.022, 0.4), ochreMat);
    cHazard.position.set(consoleX, 1.075, consoleZ + 0.12);
    consoleGroup.add(cHazard);
    const cRivetGeo = createSocketRivetGeometry(0.013, 0.006, 0.012, 12);
    for (const [rx, ry] of [[-0.155, 1.44], [0.155, 1.44], [-0.155, 1.12], [0.155, 1.12]]) {
      const riv = new THREE.Mesh(cRivetGeo, rivetMat);
      riv.rotation.x = Math.PI / 2;
      riv.position.set(consoleX + rx, ry, consoleZ + 0.124);
      consoleGroup.add(riv);
    }

    const statusLights = {
      closed: new THREE.MeshStandardMaterial({ color: 0x451212, emissive: 0xff2b2b, emissiveIntensity: 2.1, roughness: 0.25 }),
      moving: new THREE.MeshStandardMaterial({ color: 0x4a3310, emissive: 0xffa629, emissiveIntensity: 0.1, roughness: 0.25 }),
      open: new THREE.MeshStandardMaterial({ color: 0x103d22, emissive: 0x35f07d, emissiveIntensity: 0.1, roughness: 0.25 }),
    };
    for (const [idx, key] of ['closed', 'moving', 'open'].entries()) {
      const ledFrame = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.036, 0.018), trimSteelMat);
      ledFrame.position.set(consoleX + (idx - 1) * 0.092, 1.41, consoleZ + 0.122);
      const ledLens = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.022, 0.014), statusLights[key]);
      ledLens.position.set(consoleX + (idx - 1) * 0.092, 1.41, consoleZ + 0.13);
      consoleGroup.add(ledFrame, ledLens);
    }

    const sideKnobBase = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.024, 12), trimSteelMat);
    sideKnobBase.rotation.z = Math.PI / 2;
    sideKnobBase.position.set(consoleX + 0.215, 1.24, consoleZ + 0.02);
    const sideKnobBar = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.018, 0.052), ochreMat);
    sideKnobBar.position.set(consoleX + 0.23, 1.24, consoleZ + 0.02);
    consoleGroup.add(sideKnobBase, sideKnobBar);

    const buttonGroup = new THREE.Group();
    buttonGroup.name = `${id}-button`;
    buttonGroup.position.set(consoleX, 1.25, consoleZ + 0.13);

    const bezelOuter = new THREE.Mesh(new THREE.CylinderGeometry(0.092, 0.102, 0.032, 24), rustHeavyMat);
    bezelOuter.rotation.x = Math.PI / 2;
    bezelOuter.position.z = 0.012;
    const bezelGuard = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.014, 10, 24), trimSteelMat);
    bezelGuard.position.z = 0.028;
    buttonGroup.add(bezelOuter, bezelGuard);

    const buttonCap = new THREE.Group();
    buttonCap.name = `${id}-button-cap`;
    buttonCap.position.set(0, 0, 0.038);

    const capNeck = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.056, 0.028, 20), darkSteelMat);
    capNeck.rotation.x = Math.PI / 2;
    capNeck.position.z = -0.008;
    const buttonHeadMat = new THREE.MeshStandardMaterial({
      color: 0xb82e24,
      emissive: 0x5c180f,
      emissiveIntensity: 0.75,
      roughness: 0.3,
      metalness: 0.25,
    });
    const capBody = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.064, 0.026, 24), buttonHeadMat);
    capBody.rotation.x = Math.PI / 2;
    capBody.position.z = 0.008;
    const capDome = new THREE.Mesh(new THREE.SphereGeometry(0.064, 22, 12), buttonHeadMat);
    capDome.scale.set(1, 1, 0.32);
    capDome.position.z = 0.018;
    const capRingMat = new THREE.MeshStandardMaterial({
      color: 0xffd28a,
      emissive: 0xff9a36,
      emissiveIntensity: 1.5,
      roughness: 0.25,
    });
    const capRing = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.006, 8, 20), capRingMat);
    capRing.position.z = 0.032;
    buttonCap.add(capNeck, capBody, capDome, capRing);
    buttonGroup.add(buttonCap);
    consoleGroup.add(buttonGroup);

    // 按钮旁专用鹅颈小照明灯（清晰照亮按钮）
    const lampArmCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(consoleX + 0.14, 1.48, consoleZ - 0.04),
      new THREE.Vector3(consoleX + 0.18, 1.72, consoleZ + 0.04),
      new THREE.Vector3(consoleX + 0.13, 1.76, consoleZ + 0.28),
    ]);
    const lampArm = new THREE.Mesh(
      applyTriplanarUV(new THREE.TubeGeometry(lampArmCurve, 12, 0.014, 8, false), 0.25),
      darkSteelMat,
    );
    lampArm.castShadow = true;
    consoleGroup.add(lampArm);

    const btnLampHead = new THREE.Group();
    btnLampHead.position.set(consoleX + 0.13, 1.74, consoleZ + 0.28);
    btnLampHead.lookAt(consoleX, 1.24, consoleZ + 0.18);
    const btnShadeMat = darkSteelMat.clone();
    btnShadeMat.side = THREE.DoubleSide;
    const btnShade = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.095, 0.11, 16, 1, true), btnShadeMat);
    btnShade.rotation.x = Math.PI / 2;
    const btnBulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.038, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xffebd0 }),
    );
    btnBulb.position.z = 0.025;
    const btnCage = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.006, 6, 16), trimSteelMat);
    btnCage.position.z = 0.055;
    btnLampHead.add(btnShade, btnBulb, btnCage);
    consoleGroup.add(btnLampHead);

    const buttonSpotLight = new THREE.SpotLight(0xffe6bd, 24, 5.2, Math.PI / 3.0, 0.68, 1.9);
    buttonSpotLight.position.set(consoleX + 0.13, 1.70, consoleZ + 0.28);
    buttonSpotLight.target.position.set(consoleX, 1.24, consoleZ + 0.18);
    buttonSpotLight.castShadow = true;
    buttonSpotLight.shadow.mapSize.set(512, 512);
    buttonSpotLight.shadow.camera.near = 0.15;
    buttonSpotLight.shadow.camera.far = 5.2;
    buttonSpotLight.shadow.bias = -0.0004;
    buttonSpotLight.shadow.normalBias = 0.02;
    gateRoot.add(buttonSpotLight, buttonSpotLight.target);

    const buttonFillLight = new THREE.PointLight(0xffdfad, 1.8, 1.6, 2.0);
    buttonFillLight.position.set(consoleX, 1.38, consoleZ + 0.3);
    gateRoot.add(buttonFillLight);

    addColliderBox(
      [facingSign * consoleX, 0.72, wallFaceZ + facingSign * (consoleZ - 0.1)],
      [0.38, 1.44, 0.26],
    );
    gateRoot.add(consoleGroup);
    group.add(gateRoot);
    roomObjects.push({ object: gateRoot, roomId: ROOM_ID });

    doors.push({
      pivot: gatePivot,
      leaf: gatePivot,
      doubleLeaf: true,
      leaves: gateLeaves,
      leafWidth: leafW,
      width: gateW,
      height: gateH,
      thickness: 0.18,
      normalAxis: 'z',
      singleFace: facingSign,
      linkGroup,
      wallHalfThickness: 0.54,
      slideSpeed: 1.5,
      wheel: gateWheel,
      statusLights,
      buttons: [
        {
          face: facingSign,
          object: buttonGroup,
          cap: buttonCap,
          hand: 'left',
          pressAxis: 'z',
          pressSign: 1,
        },
      ],
    });
  }

  // 房间 1 北门（朝 +Z）与房间 2 南门（朝 -Z）共用同一 linkGroup，按任一侧按钮两门同步开闭
  buildLinkedAirlockGate({
    id: 'north-blast-gate-1',
    gateZ: -9.32,
    wallFaceZ: -9.0,
    facingSign: 1,
    linkGroup: 'bay-north-airlock',
  });
  buildLinkedAirlockGate({
    id: 'north-blast-gate-2',
    gateZ: -13.26,
    wallFaceZ: -13.58,
    facingSign: -1,
    linkGroup: 'bay-north-airlock',
  });

  // ------------------------------------------------------------
  // 7. 废弃破损场景道具（悬垂断线、锈蚀油桶、翘起检修盖板）
  // ------------------------------------------------------------
  const cablePaths = [
    [new THREE.Vector3(-7.1, 3.45, -2.6), new THREE.Vector3(-6.4, 2.3, -2.3), new THREE.Vector3(-6.1, 1.45, -1.9)],
    [new THREE.Vector3(7.1, 3.45, 1.2), new THREE.Vector3(6.3, 2.1, 1.5), new THREE.Vector3(5.8, 0.95, 1.9)],
    [new THREE.Vector3(-2.4, 6.25, -4.5), new THREE.Vector3(-2.1, 4.7, -4.2), new THREE.Vector3(-1.9, 3.6, -4.4)],
    [new THREE.Vector3(2.8, 6.25, 0.0), new THREE.Vector3(3.1, 4.8, 0.3), new THREE.Vector3(3.3, 3.9, 0.1)],
  ];
  for (const [idx, pts] of cablePaths.entries()) {
    const cable = new THREE.Mesh(
      applyTriplanarUV(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 14, 0.026, 7, false), 0.3),
      idx % 2 === 0 ? darkSteelMat : rustDarkMat,
    );
    cable.castShadow = true;
    group.add(cable);
    roomObjects.push({ object: cable, roomId: ROOM_ID });
  }

  // 角落倾倒/锈蚀油桶
  const drumGeo = applyTriplanarUV(new THREE.CylinderGeometry(0.28, 0.28, 0.88, 16), 0.7);
  const drumConfigs = [
    [-7.6, 0.442, 6.2, 0, 0.4, 0, rustHeavyMat, true],
    [-7.0, 0.285, 6.9, Math.PI / 2, 0.35, 0.15, rustDarkMat, false],
    [7.4, 0.442, 6.5, 0, -0.5, 0, rustDarkMat, true],
    [7.6, 0.442, -6.7, 0, 0.2, 0, rustHeavyMat, true],
  ];
  for (const [idx, [dx, dy, dz, rx, ry, rz, mat, standing]] of drumConfigs.entries()) {
    const drum = new THREE.Mesh(drumGeo, mat);
    drum.name = `rust-drum-${idx}`;
    drum.position.set(dx, dy, dz);
    drum.rotation.set(rx, ry, rz);
    drum.castShadow = true;
    drum.receiveShadow = true;
    group.add(drum);
    occluders.push(drum);
    roomObjects.push({ object: drum, roomId: ROOM_ID });
    if (standing) addColliderBox([dx, dy, dz], [0.58, 0.88, 0.58]);
  }

  // ------------------------------------------------------------
  // 8. 主角充电桩（出生点 (0, 0.54, 4.8)，后柱严格位于 z = 6.2 避免卡住碰撞体）
  // ------------------------------------------------------------
  const dockGroup = new THREE.Group();
  dockGroup.name = 'charging-dock';

  // 齐平低矮感应充电底座（y = 0.004，机器人可直接驶离）
  const padFrame = new THREE.Mesh(
    createBoxGeometryWithWorldUV(1.9, 0.012, 2.0, 1.2),
    rustDarkMat,
  );
  padFrame.position.set(0, 0.004, 4.8);
  padFrame.receiveShadow = true;
  dockGroup.add(padFrame);

  const padInner = new THREE.Mesh(
    createBoxGeometryWithWorldUV(1.56, 0.01, 1.66, 1.0),
    darkSteelMat,
  );
  padInner.position.set(0, 0.008, 4.8);
  padInner.receiveShadow = true;
  dockGroup.add(padInner);

  for (const sx of [-0.62, 0.62]) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.008, 1.48), dockStripMat);
    strip.position.set(sx, 0.014, 4.8);
    dockGroup.add(strip);
    const hazard = new THREE.Mesh(
      createBoxGeometryWithWorldUV(0.08, 0.014, 1.92, 0.7),
      ochreMat,
    );
    hazard.position.set(Math.sign(sx) * 0.91, 0.009, 4.8);
    hazard.receiveShadow = true;
    dockGroup.add(hazard);
  }

  // 后方重型锈蚀充电桩立柱（z = 6.2，距出生点 z = 4.8 留有 > 0.6m 安全间距）
  const pylon = new THREE.Mesh(
    createBoxGeometryWithWorldUV(1.56, 2.4, 0.52, 1.2),
    rustHeavyMat,
  );
  pylon.position.set(0, 1.2, 6.2);
  pylon.castShadow = true;
  pylon.receiveShadow = true;
  dockGroup.add(pylon);
  occluders.push(pylon);
  addColliderBox([0, 1.2, 6.2], [1.6, 2.45, 0.55]);

  const pylonTrim = new THREE.Mesh(
    createBoxGeometryWithWorldUV(1.66, 0.22, 0.6, 1.0),
    darkSteelMat,
  );
  pylonTrim.position.set(0, 0.11, 6.2);
  dockGroup.add(pylonTrim);

  // 顶部悬臂遮棚
  const canopyArm = new THREE.Mesh(
    createBoxGeometryWithWorldUV(1.48, 0.24, 1.15, 1.1),
    rustDarkMat,
  );
  canopyArm.position.set(0, 2.42, 5.75);
  canopyArm.castShadow = true;
  dockGroup.add(canopyArm);
  occluders.push(canopyArm);

  // 正面竖向分段电量进度指示灯条
  const dockLedMeshes = [];
  for (let i = 0; i < 6; i++) {
    const ledMat = new THREE.MeshStandardMaterial({
      color: 0x3b2a18,
      emissive: 0xff9224,
      emissiveIntensity: i < 2 ? 1.1 : 0.1,
      roughness: 0.3,
    });
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.08, 0.03), ledMat);
    led.position.set(0, 1.15 + i * 0.15, 5.935);
    dockGroup.add(led);
    dockLedMeshes.push(ledMat);
  }

  // 垂落连接的粗黑充电脐带电缆
  for (const sx of [-0.52, 0.52]) {
    const umbCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx, 1.55, 5.94),
      new THREE.Vector3(sx * 1.15, 0.62, 5.65),
      new THREE.Vector3(sx * 1.05, 0.08, 5.55),
    ]);
    const umb = new THREE.Mesh(
      applyTriplanarUV(new THREE.TubeGeometry(umbCurve, 14, 0.038, 8, false), 0.28),
      darkSteelMat,
    );
    umb.castShadow = true;
    dockGroup.add(umb);
  }

  group.add(dockGroup);
  roomObjects.push({ object: dockGroup, roomId: ROOM_ID });

  // ------------------------------------------------------------
  // 8B. 两侧 2 座报废充电站（右侧站台停靠一具完整但严重锈蚀断电的同类机器人）
  // ------------------------------------------------------------
  const deadDockStripMat = new THREE.MeshStandardMaterial({
    color: 0x26201b,
    roughness: 0.85,
    metalness: 0.25,
  });
  const deadLedMat = new THREE.MeshStandardMaterial({
    color: 0x1e1b18,
    roughness: 0.72,
    metalness: 0.2,
  });

  function buildDeadChargingStation(name, x, z, { tiltZ = 0, canopyTilt = 0, hasDebris = false } = {}) {
    const deadDock = new THREE.Group();
    deadDock.name = name;

    const pad = new THREE.Mesh(createBoxGeometryWithWorldUV(1.74, 0.012, 1.96, 1.1), rustDarkMat);
    pad.position.set(x, 0.004, z);
    pad.receiveShadow = true;
    deadDock.add(pad);

    const inner = new THREE.Mesh(createBoxGeometryWithWorldUV(1.42, 0.01, 1.62, 1.0), darkSteelMat);
    inner.position.set(x, 0.008, z);
    inner.receiveShadow = true;
    deadDock.add(inner);

    for (const sx of [-0.54, 0.54]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.008, 1.44), deadDockStripMat);
      strip.position.set(x + sx, 0.014, z);
      deadDock.add(strip);
      if (!(hasDebris && sx > 0)) {
        const hazard = new THREE.Mesh(createBoxGeometryWithWorldUV(0.075, 0.014, 1.88, 0.7), rustHeavyMat);
        hazard.position.set(x + Math.sign(sx) * 0.83, 0.009, z);
        hazard.receiveShadow = true;
        deadDock.add(hazard);
      }
    }

    const pylonGroup = new THREE.Group();
    pylonGroup.position.set(x, 0, z + 1.4);
    pylonGroup.rotation.z = tiltZ;

    const dPylon = new THREE.Mesh(createBoxGeometryWithWorldUV(1.48, 2.38, 0.5, 1.2), rustDarkMat);
    dPylon.position.y = 1.19;
    dPylon.castShadow = true;
    dPylon.receiveShadow = true;
    pylonGroup.add(dPylon);
    occluders.push(dPylon);
    addColliderBox([x, 1.2, z + 1.4], [1.56, 2.45, 0.55]);

    const dTrim = new THREE.Mesh(createBoxGeometryWithWorldUV(1.58, 0.22, 0.58, 1.0), darkSteelMat);
    dTrim.position.y = 0.11;
    pylonGroup.add(dTrim);

    const dCanopy = new THREE.Mesh(createBoxGeometryWithWorldUV(1.4, 0.22, 1.08, 1.0), rustHeavyMat);
    dCanopy.position.set(0, 2.36, -0.44);
    dCanopy.rotation.z = canopyTilt;
    dCanopy.rotation.x = 0.06;
    dCanopy.castShadow = true;
    pylonGroup.add(dCanopy);
    occluders.push(dCanopy);

    for (let i = 0; i < 6; i++) {
      if (hasDebris && i === 3) continue;
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.075, 0.03), deadLedMat);
      led.position.set(0, 1.15 + i * 0.15, -0.255);
      pylonGroup.add(led);
    }

    // 断裂垂落的黑胶充电脐带电缆
    for (const sx of [-0.48, 0.48]) {
      const brokenCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(sx, 1.52, -0.26),
        new THREE.Vector3(sx * 1.18, 0.58, -0.52),
        new THREE.Vector3(sx * (sx < 0 ? 1.22 : 0.85), 0.04, -0.78),
      ]);
      const cable = new THREE.Mesh(
        applyTriplanarUV(new THREE.TubeGeometry(brokenCurve, 12, 0.036, 8, false), 0.28),
        darkSteelMat,
      );
      cable.castShadow = true;
      pylonGroup.add(cable);
    }

    deadDock.add(pylonGroup);

    if (hasDebris) {
      for (const [dx, dy, dz, w, h, d, ry] of [
        [-0.22, 0.03, -0.18, 0.34, 0.04, 0.26, 0.42],
        [0.34, 0.025, 0.28, 0.24, 0.03, 0.18, -0.75],
      ]) {
        const shard = new THREE.Mesh(createBoxGeometryWithWorldUV(w, h, d, 0.45), rustHeavyMat);
        shard.position.set(x + dx, dy, z + dz);
        shard.rotation.y = ry;
        shard.castShadow = true;
        shard.receiveShadow = true;
        deadDock.add(shard);
      }
    }

    group.add(deadDock);
    roomObjects.push({ object: deadDock, roomId: ROOM_ID });
  }

  // 左侧空置废充电站
  buildDeadChargingStation('dead-charging-dock-west', -2.2, 4.8, {
    tiltZ: 0.06,
    canopyTilt: -0.09,
    hasDebris: true,
  });
  function addFloorOilPuddle(x, z, radius, seed = 0, strength = 1.0) {
    const sx = 1.0 + Math.sin(seed) * 0.24;
    const sz = 0.84 + Math.cos(seed * 1.7) * 0.20;
    const geo = new THREE.PlaneGeometry(radius * 2, radius * 2);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, corpseMats.oilPuddle);
    mesh.name = `floor-oil-puddle-${seed}`;
    mesh.position.set(x, 0.004, z);
    mesh.rotation.y = seed * 0.9;
    mesh.scale.set(sx, 1, sz);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.renderOrder = 1;
    group.add(mesh);
    roomObjects.push({ object: mesh, roomId: ROOM_ID });
    oilZones.push({ x, z, rx: radius * sx * 0.68, rz: radius * sz * 0.68, strength });
  }

  // 主干道显眼泄露油洼（压过时履带迅速沾油并在干燥钢板上留下渐淡印迹）
  addFloorOilPuddle(-1.1, 2.35, 0.95, 1.3, 1.0);
  addFloorOilPuddle(-2.3, 3.6, 0.80, 2.8, 0.95);
  addFloorOilPuddle(1.45, -3.4, 1.05, 4.1, 1.0);

  function placeCorpse(variant, pos, rotY) {
    const corpse = createDerelictRobot(variant, corpseMats);
    corpse.group.position.set(...pos);
    corpse.group.rotation.y = rotY;
    group.add(corpse.group);
    roomObjects.push({ object: corpse.group, roomId: ROOM_ID });
    occluders.push(...corpse.occluderMeshes);

    if (corpse.staticGroup) {
      corpse.staticGroup.position.set(...pos);
      corpse.staticGroup.rotation.y = rotY;
      group.add(corpse.staticGroup);
      roomObjects.push({ object: corpse.staticGroup, roomId: ROOM_ID });
    }

    const cosY = Math.cos(rotY);
    const sinY = Math.sin(rotY);
    for (const p of corpse.oilPuddleSpecs ?? []) {
      const wx = pos[0] + p.x * cosY + p.z * sinY;
      const wz = pos[2] - p.x * sinY + p.z * cosY;
      oilZones.push({ x: wx, z: wz, rx: p.rx, rz: p.rz, strength: p.strength });
    }

    addColliderBox(
      [pos[0], corpse.colliderSize[1] / 2, pos[2]],
      corpse.colliderSize,
    );
  }

  // 右侧废充电站 + 一具完整但严重锈蚀、彻底没电的同类机器人（不可推动）
  buildDeadChargingStation('dead-charging-dock-east', 2.2, 4.8, {
    tiltZ: -0.035,
    canopyTilt: 0.06,
    hasDebris: false,
  });
  placeCorpse('powered-down', [2.2, 0, 4.8], 0.08);

  // ------------------------------------------------------------
  // 9. 4 具严重锈蚀、扭曲破损的同类报废机器人残骸（不可推动）
  // ------------------------------------------------------------
  const corpsePlacements = [
    { variant: 'collapsed', pos: [3.1, 0, 1.5], rotY: -2.2 },
    { variant: 'slumped', pos: [-6.8, 0, -1.6], rotY: 1.15 },
    { variant: 'crushed', pos: [-2.7, 0, -4.7], rotY: 0.65 },
    { variant: 'overturned', pos: [5.6, 0, -4.9], rotY: -0.8 },
  ];
  for (const cfg of corpsePlacements) {
    placeCorpse(cfg.variant, cfg.pos, cfg.rotY);
  }

  // ------------------------------------------------------------
  // 10. 昏暗、破损闪烁的应急照明系统
  // ------------------------------------------------------------
  let dyingSpot = null;
  function addCeilingLamp(x, z, lampMode = 'dead', tiltZ = 0) {
    const fixture = new THREE.Group();
    fixture.name = `industrial-lamp-${x}-${z}`;
    fixture.position.set(x, HEIGHT - 0.52, z);
    fixture.rotation.z = tiltZ;

    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.56, 8), rustDarkMat);
    rod.position.y = 0.28;
    const canopy = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.1, 12), rustDarkMat);
    canopy.position.y = 0.05;
    const shade = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.44, 0.24, 16, 1, true),
      rustHeavyMat,
    );
    shade.material = rustHeavyMat.clone();
    shade.material.side = THREE.DoubleSide;
    shade.position.y = -0.1;

    const bulbMat = lampMode === 'flicker'
      ? dyingBulbMat
      : (lampMode === 'standby' ? standbyBulbMat : (lampMode === 'dock' ? dockBulbMat : deadBulbMat));
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 14, 10), bulbMat);
    bulb.position.y = -0.16;

    const cageRing = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.012, 8, 18), rustDarkMat);
    cageRing.rotation.x = Math.PI / 2;
    cageRing.position.y = -0.24;

    fixture.add(rod, canopy, shade, bulb, cageRing);
    if (lampMode === 'dead') {
      const snappedWire = new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
          new THREE.Vector3(0.08, 0.48, 0),
          new THREE.Vector3(0.18, 0.12, 0.08),
          new THREE.Vector3(0.22, -0.36, 0.04),
        ]), 10, 0.012, 6, false),
        darkSteelMat,
      );
      fixture.add(snappedWire);
    }
    group.add(fixture);
    roomObjects.push({ object: fixture, roomId: ROOM_ID });

    if (lampMode === 'flicker') {
      const spot = new THREE.SpotLight(0xffe1b8, 42, 18, Math.PI / 2.5, 0.65, 2.0);
      spot.position.set(x, HEIGHT - 0.72, z);
      spot.target.position.set(x, 0, z);
      spot.castShadow = true;
      spot.shadow.mapSize.set(1024, 1024);
      spot.shadow.camera.near = 0.4;
      spot.shadow.camera.far = 18;
      spot.shadow.bias = -0.0002;
      spot.shadow.normalBias = 0.02;
      group.add(spot, spot.target);
      dyingSpot = spot;
    } else if (lampMode === 'standby') {
      const spot = new THREE.SpotLight(0xd9e8f2, 34, 17, Math.PI / 2.6, 0.68, 2.0);
      spot.position.set(x, HEIGHT - 0.72, z);
      spot.target.position.set(x, 0, z);
      spot.castShadow = true;
      spot.shadow.mapSize.set(1024, 1024);
      spot.shadow.camera.near = 0.4;
      spot.shadow.camera.far = 17;
      spot.shadow.bias = -0.0002;
      spot.shadow.normalBias = 0.02;
      group.add(spot, spot.target);
    }
  }

  addCeilingLamp(-3.8, -3.5, 'dead', 0.28);
  addCeilingLamp(3.8, 3.5, 'dead', -0.26);
  addCeilingLamp(3.8, -3.5, 'flicker', 0.06);
  addCeilingLamp(-3.8, 3.5, 'standby', -0.04);
  // 北侧第二房间基础照明
  addCeilingLamp(-3.2, -18.5, 'standby', 0);
  addCeilingLamp(3.2, -18.5, 'standby', 0);

  // 充电桩正上方暖色应急聚光灯（照亮苏醒的主角，四周保持昏暗）
  addCeilingLamp(0, 5.1, 'dock', 0);
  const dockSpot = new THREE.SpotLight(0xffd39a, 85, 14, Math.PI / 3.4, 0.7, 2.0);
  dockSpot.position.set(0, 6.2, 5.1);
  dockSpot.target.position.set(0, 0.4, 4.6);
  dockSpot.castShadow = true;
  dockSpot.shadow.mapSize.set(2048, 2048);
  dockSpot.shadow.camera.near = 0.4;
  dockSpot.shadow.camera.far = 14;
  dockSpot.shadow.bias = -0.0002;
  dockSpot.shadow.normalBias = 0.02;
  group.add(dockSpot, dockSpot.target);

  // 适度提亮的昏暗环境补光与局部警示点光
  const hemiLight = new THREE.HemisphereLight(0x4b6073, 0x332014, 0.5);
  group.add(hemiLight);

  const gateBeaconLight = new THREE.PointLight(0xff7d29, 5, 11, 2);
  gateBeaconLight.position.set(0, 3.2, -7.8);
  group.add(gateBeaconLight);

  const dockLight = new THREE.PointLight(0xffb454, 4.5, 6, 2);
  dockLight.position.set(0, 1.8, 5.3);
  group.add(dockLight);

  void ceilingLightIntensity;
  void ceilingLightDistance;
  void ceilingLightAngle;
  void ceilingLightPenumbra;
  void ceilingLightDecay;

  // ------------------------------------------------------------
  // 8. 4 块可拾取 12V 工业电池（与 createGameRoom.js 保持完全一致）
  // ------------------------------------------------------------
  const batteryBodyMat = createRobotPbrMaterial('batteryBody');
  const batteryTapeMat = createRobotPbrMaterial('batteryTape');
  const batteryTopMat = createRobotPbrMaterial('batteryTop');
  const batteryRimMat = createRobotPbrMaterial('headArmor');
  const batteryDarkMat = createRobotPbrMaterial('headDark');

  function createRoundedRectExtrude(width, depth, height, radius = 0.018) {
    const hw = width / 2 - radius;
    const hd = depth / 2 - radius;
    const shape = new THREE.Shape();
    shape.moveTo(-hw, -depth / 2);
    shape.lineTo(hw, -depth / 2);
    shape.quadraticCurveTo(width / 2, -depth / 2, width / 2, -hd);
    shape.lineTo(width / 2, hd);
    shape.quadraticCurveTo(width / 2, depth / 2, hw, depth / 2);
    shape.lineTo(-hw, depth / 2);
    shape.quadraticCurveTo(-width / 2, depth / 2, -width / 2, hd);
    shape.lineTo(-width / 2, -hd);
    shape.quadraticCurveTo(-width / 2, -depth / 2, -hw, -depth / 2);
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: height,
      bevelEnabled: false,
      curveSegments: 8,
    });
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, -height / 2, 0);
    return applyTriplanarUV(geo, 0.24);
  }

  const batW = 0.13;
  const batH = 0.175;
  const batD = 0.08;
  const shellGeo = createRoundedRectExtrude(batW, batD, batH, 0.012);
  const rimGeo = createRoundedRectExtrude(batW + 0.01, batD + 0.01, 0.011, 0.014);
  const tapeGeo = createRoundedRectExtrude(batW + 0.007, batD + 0.007, 0.054, 0.013);
  const topPlateGeo = createBoxGeometryWithWorldUV(batW - 0.012, 0.007, batD - 0.012, 0.12);
  const posPostGeo = applyTriplanarUV(new THREE.CylinderGeometry(0.01, 0.011, 0.02, 16), 0.08);
  const negBaseGeo = createBoxGeometryWithWorldUV(0.018, 0.006, 0.018, 0.06);
  const wireCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.034, batH / 2 + 0.006, 0),
    new THREE.Vector3(-0.037, batH / 2 + 0.022, 0.003),
    new THREE.Vector3(-0.045, batH / 2 + 0.036, 0.009),
  ]);
  const wireGeo = applyTriplanarUV(new THREE.TubeGeometry(wireCurve, 10, 0.004, 8, false), 0.06);
  const wireTipGeo = applyTriplanarUV(new THREE.CylinderGeometry(0.002, 0.0032, 0.012, 8), 0.04);

  function createBatteryPickup(id, x, z) {
    const pickupBattery = new THREE.Group();
    pickupBattery.name = id;
    pickupBattery.position.set(x, batH / 2 + 0.002, z);

    const batteryShell = new THREE.Mesh(shellGeo, batteryBodyMat);
    batteryShell.castShadow = true;
    batteryShell.receiveShadow = true;
    pickupBattery.add(batteryShell);

    for (const ry of [batH / 2 - 0.005, -batH / 2 + 0.003]) {
      const rim = new THREE.Mesh(rimGeo, batteryRimMat);
      rim.position.y = ry;
      rim.castShadow = true;
      rim.receiveShadow = true;
      pickupBattery.add(rim);
    }

    const tapeBand = new THREE.Mesh(tapeGeo, batteryTapeMat);
    tapeBand.position.y = -0.008;
    tapeBand.castShadow = true;
    tapeBand.receiveShadow = true;
    pickupBattery.add(tapeBand);

    const topPlate = new THREE.Mesh(topPlateGeo, batteryTopMat);
    topPlate.position.y = batH / 2 - 0.001;
    topPlate.receiveShadow = true;
    pickupBattery.add(topPlate);

    const posPost = new THREE.Mesh(posPostGeo, batteryBodyMat);
    posPost.position.set(0.034, batH / 2 + 0.01, 0);
    posPost.castShadow = true;
    pickupBattery.add(posPost);

    const negBase = new THREE.Mesh(negBaseGeo, batteryRimMat);
    negBase.position.set(-0.034, batH / 2 + 0.003, 0);
    pickupBattery.add(negBase);

    const wireMesh = new THREE.Mesh(wireGeo, batteryDarkMat);
    wireMesh.castShadow = true;
    pickupBattery.add(wireMesh);

    const wireTip = new THREE.Mesh(wireTipGeo, batteryRimMat);
    wireTip.position.set(-0.048, batH / 2 + 0.041, 0.011);
    wireTip.rotation.set(0.3, 0, 0.45);
    pickupBattery.add(wireTip);

    group.add(pickupBattery);
    roomObjects.push({ object: pickupBattery, roomId: ROOM_ID });
    return {
      id,
      object: pickupBattery,
      halfExtents: [batW / 2 + 0.002, batH / 2 + 0.002, batD / 2 + 0.002],
      collected: false,
    };
  }

  const pickups = [
    createBatteryPickup('bay-battery-near', -2.0, 1.3),
  ];

  // 动态灯光闪烁与充电桩状态驱动
  function update(timeSec = 0, _deltaTime = 0, state = {}) {
    // 跟随实际开度，防夹暂停或回弹时仍与门板同步。
    let opening = 0;
    for (const door of doors) {
      if (door.linkGroup !== 'bay-north-airlock') continue;
      const left = door.leaves[0];
      opening = Math.max(opening, left.baseX - left.mesh.position.x);
    }
    const brightness = THREE.MathUtils.smoothstep(opening, 0, 0.12);
    airlockLens.emissiveIntensity = 4 * brightness;
    airlockWorkLight.intensity = 140 * brightness;
    airlockWorkLight.shadow.autoUpdate = brightness > 0;

    // 破损吊灯间歇性抽搐闪烁
    const wave = Math.sin(timeSec * 21.7) * Math.sin(timeSec * 7.3 + 0.9);
    const dropout = Math.sin(timeSec * 1.9) > 0.68 && wave > 0.25 ? 0.14 : 1.0;
    const micro = 0.86 + 0.14 * Math.sin(timeSec * 37.0 + Math.sin(timeSec * 5.2) * 3.0);
    const flicker = Math.max(0.08, dropout * micro);
    if (dyingSpot) dyingSpot.intensity = 42 * flicker;
    dyingBulbMat.emissiveIntensity = 1.15 * flicker;

    // 防爆门警示灯缓慢呼吸
    const gatePulse = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(timeSec * 1.6));
    amberBeaconMat.emissiveIntensity = 0.5 + 0.95 * gatePulse;
    gateBeaconLight.intensity = 3.0 + 3.2 * gatePulse;

    // 电压箱故障闪烁灯
    for (const item of flickeringCabinetBeacons) {
      const b = Math.sin(timeSec * 9.3 + item.phase) > 0.55 ? 0.2 : 1.1;
      item.mat.emissiveIntensity = b;
    }

    // 充电桩指示灯：苏醒期间弱琥珀脉冲供电，结束后暗淡待机
    if (state.wakeUpActive) {
      const wp = THREE.MathUtils.clamp(state.wakeProgress ?? 0, 0, 1);
      const pulse = 0.72 + 0.28 * Math.sin(timeSec * 8.0);
      dockStripMat.emissiveIntensity = (1.1 + 0.9 * (1 - wp * 0.4)) * pulse;
      dockLight.intensity = (3.8 + 1.8 * Math.sin(timeSec * 5.0)) * (wp > 0.78 ? 0.55 : 1.0);
      dockSpot.intensity = wp > 0.8 ? 62 : 85;
      const litCount = Math.min(2, Math.floor(wp * 3));
      dockLedMeshes.forEach((mat, i) => {
        mat.emissiveIntensity = i < litCount ? 1.35 * pulse : 0.08;
      });
    } else {
      const ember = 0.22 + 0.1 * Math.sin(timeSec * 2.1);
      dockStripMat.emissiveIntensity = ember;
      dockLight.intensity = 1.8 + 0.6 * Math.sin(timeSec * 2.1);
      dockSpot.intensity = 58;
      dockLedMeshes.forEach((mat, i) => {
        mat.emissiveIntensity = i === 0 ? (0.4 + 0.2 * Math.sin(timeSec * 3.0)) : 0.04;
      });
    }
  }

  function isSolidFloor(x, z) {
    for (const [, w, d, cx, cz] of floorSlabs) {
      if (Math.abs(x - cx) <= w / 2 && Math.abs(z - cz) <= d / 2) {
        return true;
      }
    }
    // 北侧气闸通道与第二房间地板范围
    if (x >= -2.9 && x <= 2.9 && z >= -13.6 && z <= -9.0) {
      return true;
    }
    if (x >= -9.0 && x <= 9.0 && z >= -25.0 && z <= -13.58) {
      return true;
    }
    return false;
  }

  const floorRustOpts = {
    seed: rustSeed + 23.7,
    rustScale: 0.4,
    grimeStrength: 0.95,
  };

  function sampleGroundOil(x, z) {
    let oil = 0;
    for (const zone of oilZones) {
      const dx = (x - zone.x) / zone.rx;
      const dz = (z - zone.z) / zone.rz;
      const d2 = dx * dx + dz * dz;
      if (d2 < 1.0) {
        const d = Math.sqrt(d2);
        const t = 1 - Math.max(0, Math.min(1, (d - 0.35) / 0.65));
        const val = t * t * (3 - 2 * t) * zone.strength;
        if (val > oil) oil = val;
      }
    }
    if (isSolidFloor(x, z)) {
      const procOil = sampleWorldSpaceOil(x, z, floorRustOpts);
      const t = Math.max(0, Math.min(1, (procOil - 0.32) / (0.72 - 0.32)));
      const mapped = t * t * (3 - 2 * t) * 0.85;
      if (mapped > oil) oil = mapped;
    }
    return oil;
  }

  group.updateMatrixWorld(true);
  return {
    group,
    bounds,
    occluders,
    physicsShapes,
    doors,
    walls,
    roomObjects,
    pickups,
    dynamicProps,
    oilZones,
    isSolidFloor,
    sampleGroundOil,
    update,
    getRoomId() {
      return ROOM_ID;
    },
    spawn: new THREE.Vector3(0, 0.54, 4.8),
  };
}

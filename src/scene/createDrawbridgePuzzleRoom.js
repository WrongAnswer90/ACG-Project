import {
  B1_CABIN_Z, CABIN_W, CABIN_D, CABIN_H, F1_Y, F1_MIN_Z, F1_MAX_Z, F1_AIRLOCK_D, NORTH_CABIN_Z,
  B1_NORTH_AIRLOCK_START_Z, B1_NORTH_AIRLOCK_END_Z, MACHINERY_Z_OFFSET,
  isInF1Hall, isInF1Airlock, isInB1NorthAirlock, isInMachineryHall, isInCabin,
} from './f1Layout.js';
import { createF1Atrium } from './createF1Atrium.js';
import { buildMachineryHall } from './createMachineryHall.js';
import * as THREE from 'three';
import {
  createRobotPbrMaterial,
  createBoxGeometryWithWorldUV,
  applyTriplanarUV,
} from '../models/createPbrMaterial.js';
import airlockSwitchPanelUrl from '../assets/textures/airlock_switch_panel.jpg';
import airlockSwitchPadUrl from '../assets/textures/airlock_switch_pad.jpg';

/**
 * 构建北侧吊桥解谜房间（Room 2，替换暂存的机械深渊大厅）+ 出口双层气闸门 + 空占位房间 3。
 * 特性：
 *   - 顶部天花板与横梁全部纳入遮挡判定，杜绝镜头贴顶穿出黑屏；
 *   - 靠墙黑色垂直立柱与支架均配备真实碰撞盒；
 *   - 初始平台东侧为压力板液压升降平台（踩上上升，离开停滞 2 秒后缓慢下降）；
 *   - 前往右上角按钮的全段路径均采用镂空网格铁板，配严重锈蚀破损护栏（碰撞仍完整安全）；
 *   - 所有光源均配有实体工业灯具（零悬浮点光源）。
 */
export function buildDrawbridgePuzzleRoom({
  group,
  occluders,
  physicsShapes,
  roomObjects,
  walls,
  doors,
  kinematicPlatforms = [],
  breakableBarriers = [],
  roomId,
  materials,
  helpers,
}) {
  const {
    wallMat,
    floorMat,
    elevFloorMat = floorMat,
    grateMat,
    pipeMat,
    pipeRustMat,
    rustHeavyMat,
    rustDarkMat,
    darkSteelMat,
    ochreMat,
    rivetMat,
  } = materials;
  const {
    applyFloorWorldUV,
    addColliderBox,
    addHull,
    buildLinkedAirlockGate,
    createSocketRivetGeometry,
    buildExtrudedGrateGroup,
  } = helpers;

  const puzzleGroup = new THREE.Group();
  puzzleGroup.name = 'drawbridge-puzzle-room';
  group.add(puzzleGroup);
  roomObjects.push({ object: puzzleGroup, roomId });

  const elevRoomGroup = new THREE.Group();
  elevRoomGroup.name = 'elevator-room-group';
  group.add(elevRoomGroup);

  const f1AirlockGroup = new THREE.Group();
  f1AirlockGroup.name = 'f1-airlock-group';
  group.add(f1AirlockGroup);

  const f1Group = new THREE.Group();
  f1Group.name = 'f1-hall-group';
  group.add(f1Group);

  const b1NorthAirlockGroup = new THREE.Group();
  b1NorthAirlockGroup.name = 'b1-north-airlock-group';
  group.add(b1NorthAirlockGroup);

  // 所有聚光灯与 target 常驻可见，避免开关门切换 Rooms 时触发 NUM_SPOT_LIGHTS 变化与着色器重编译
  const puzzleLightsGroup = new THREE.Group();
  puzzleLightsGroup.name = 'puzzle-lights-group';
  group.add(puzzleLightsGroup);

  const hybridLights = [];
  const dynamicHideRoots = [];
  const dynamicObbSources = [];
  let elevTileVersion = 0;

  const MIN_X = -12.5;
  const MAX_X = 12.5;
  const ROOM_W = MAX_X - MIN_X; // 25.0m
  const SOUTH_Z = -13.58;
  const NORTH_Z = -33.58;
  const ROOM_D = SOUTH_Z - NORTH_Z; // 20.0m
  const CENTER_Z = (SOUTH_Z + NORTH_Z) / 2; // -23.58
  const PIT_Y = -1.8;
  const CEIL_Y = 8.8;
  const ROOM_H = CEIL_Y - PIT_Y; // 10.6m
  const CENTER_Y = (CEIL_Y + PIT_Y) / 2; // 3.5m
  const WALL_T = 0.4;

  // 确定性伪随机（用于生成自然锈蚀破损护栏）
  function hashSeed(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i += 1) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return () => {
      h += 0x6d2b79f5;
      let t = Math.imul(h ^ (h >>> 15), 1 | h);
      t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // 重度红棕色锈蚀程序化贴图材质（低饱和铁锈褐/棕红，柔和渐变无方块噪点）
  function createHeavyRedRustMaterials() {
    const size = 256;
    const colCanvas = document.createElement('canvas');
    colCanvas.width = size;
    colCanvas.height = size;
    const cCtx = colCanvas.getContext('2d');
    const bumpCanvas = document.createElement('canvas');
    bumpCanvas.width = size;
    bumpCanvas.height = size;
    const bCtx = bumpCanvas.getContext('2d');

    const rnd = hashSeed('red-brown-rust-v2');
    cCtx.fillStyle = '#3d2217';
    cCtx.fillRect(0, 0, size, size);
    bCtx.fillStyle = '#686868';
    bCtx.fillRect(0, 0, size, size);

    const rustTones = ['#3d2217', '#522d1c', '#663822', '#784327', '#2e1911', '#472719'];
    for (let i = 0; i < 520; i += 1) {
      const x = rnd() * size;
      const y = rnd() * size;
      const r = 6 + rnd() * 26;
      const g = cCtx.createRadialGradient(x, y, 0, x, y, r);
      const col = rustTones[Math.floor(rnd() * rustTones.length)];
      g.addColorStop(0, col);
      g.addColorStop(1, 'rgba(61,34,23,0)');
      cCtx.globalAlpha = 0.22 + rnd() * 0.38;
      cCtx.fillStyle = g;
      cCtx.beginPath();
      cCtx.arc(x, y, r, 0, Math.PI * 2);
      cCtx.fill();

      const shade = Math.floor(45 + rnd() * 175);
      bCtx.globalAlpha = 0.28;
      bCtx.fillStyle = `rgb(${shade},${shade},${shade})`;
      bCtx.beginPath();
      bCtx.arc(x, y, r * 0.55, 0, Math.PI * 2);
      bCtx.fill();
    }
    // 细腻圆形氧化麻点（杜绝方块锯齿）
    for (let i = 0; i < 1200; i += 1) {
      const x = rnd() * size;
      const y = rnd() * size;
      const rad = 0.6 + rnd() * 1.1;
      cCtx.globalAlpha = 0.25 + rnd() * 0.3;
      cCtx.fillStyle = rnd() > 0.45 ? '#6e3b21' : '#24130c';
      cCtx.beginPath();
      cCtx.arc(x, y, rad, 0, Math.PI * 2);
      cCtx.fill();
      bCtx.globalAlpha = 0.32;
      bCtx.fillStyle = rnd() > 0.5 ? '#c4c4c4' : '#2a2a2a';
      bCtx.beginPath();
      bCtx.arc(x, y, rad, 0, Math.PI * 2);
      bCtx.fill();
    }

    const colTex = new THREE.CanvasTexture(colCanvas);
    colTex.wrapS = THREE.RepeatWrapping;
    colTex.wrapT = THREE.RepeatWrapping;
    colTex.colorSpace = THREE.SRGBColorSpace;
    const bumpTex = new THREE.CanvasTexture(bumpCanvas);
    bumpTex.wrapS = THREE.RepeatWrapping;
    bumpTex.wrapT = THREE.RepeatWrapping;

    const heavyRedRustMat = new THREE.MeshStandardMaterial({
      map: colTex,
      bumpMap: bumpTex,
      bumpScale: 0.032,
      roughness: 0.94,
      metalness: 0.18,
    });
    const deepBrownRustMat = new THREE.MeshStandardMaterial({
      color: 0x825a47,
      map: colTex,
      bumpMap: bumpTex,
      bumpScale: 0.04,
      roughness: 0.96,
      metalness: 0.15,
    });
    const fractureInteriorMat = new THREE.MeshStandardMaterial({
      color: 0x22110b,
      bumpMap: bumpTex,
      bumpScale: 0.05,
      roughness: 0.98,
      metalness: 0.1,
      side: THREE.DoubleSide,
    });
    return { heavyRedRustMat, deepBrownRustMat, fractureInteriorMat };
  }

  const { heavyRedRustMat, deepBrownRustMat, fractureInteriorMat } = createHeavyRedRustMaterials();

  /**
   * 构造 12 边形空心锈蚀圆管（外壁采用 1:1 世界比例圆柱 UV，彻底消除拉伸条纹）。
   * 断口端生成斜切+阶梯锯齿撕裂管口与 9cm 深暗黑中空管腔（双材质组：[外壁, 断口与内腔]）。
   */
  function createBrokenPipeGeometry(outerR, len, breakStart, breakEnd, rand) {
    const radialSegs = 12;
    const innerR = outerR * 0.66;
    const boreDepth = Math.min(0.09, len * 0.42);
    const halfL = len * 0.5;
    const uvScale = 0.45;
    const circum = 2 * Math.PI * outerR;

    const positions = [];
    const normals = [];
    const uvs = [];
    const outerIndices = [];
    const innerIndices = [];

    const makeProfile = (isBroken, sign) => {
      const phi = rand() * Math.PI * 2;
      const phi2 = rand() * Math.PI * 2;
      const slant = isBroken ? (0.032 + rand() * 0.026) : 0;
      const notch = isBroken ? (0.008 + rand() * 0.012) : 0;
      const offsets = [];
      for (let j = 0; j < radialSegs; j += 1) {
        const a = (j / radialSegs) * Math.PI * 2;
        if (!isBroken) {
          offsets.push(0);
        } else {
          const micro = (rand() - 0.5) * 0.011;
          offsets.push(sign * (slant * Math.cos(a - phi) + notch * Math.sin(2 * a + phi2) + micro));
        }
      }
      offsets.push(offsets[0]); // 闭合接缝
      return offsets;
    };

    const offNeg = makeProfile(breakStart, -1);
    const offPos = makeProfile(breakEnd, 1);

    const addVertex = (x, y, z, nx, ny, nz, u, v) => {
      positions.push(x, y, z);
      normals.push(nx, ny, nz);
      uvs.push(u, v);
      return (positions.length / 3) - 1;
    };

    // 1. 外壁（材质组 0：1:1 等比例圆柱 UV，零拉丝）
    const startRow = [];
    const endRow = [];
    for (let j = 0; j <= radialSegs; j += 1) {
      const a = (j / radialSegs) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const u = (j / radialSegs) * (circum / uvScale);
      const z0 = -halfL + offNeg[j];
      const z1 = halfL + offPos[j];
      startRow.push(addVertex(ca * outerR, sa * outerR, z0, ca, sa, 0, u, z0 / uvScale));
      endRow.push(addVertex(ca * outerR, sa * outerR, z1, ca, sa, 0, u, z1 / uvScale));
    }
    for (let j = 0; j < radialSegs; j += 1) {
      const i00 = startRow[j];
      const i01 = startRow[j + 1];
      const i10 = endRow[j];
      const i11 = endRow[j + 1];
      outerIndices.push(i00, i01, i10, i01, i11, i10);
    }

    // 2. 断裂口厚壁环面 + 暗黑中空内腔（材质组 1）
    const buildEndFeature = (isPos, isBroken, offsets) => {
      const sign = isPos ? 1 : -1;
      const baseZ = sign * halfL;
      const rimOuter = [];
      const rimInner = [];
      const boreInner = [];
      for (let j = 0; j <= radialSegs; j += 1) {
        const a = (j / radialSegs) * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const u = (j / radialSegs) * (circum / uvScale);
        const zEdge = baseZ + offsets[j];
        rimOuter.push(addVertex(ca * outerR, sa * outerR, zEdge, 0, 0, sign, u, 0));
        if (isBroken) {
          const zRimIn = zEdge - sign * (0.004 + 0.004 * Math.abs(Math.sin(a * 3)));
          rimInner.push(addVertex(ca * innerR, sa * innerR, zRimIn, 0, 0, sign, u, 0.05));
          boreInner.push(addVertex(ca * innerR, sa * innerR, zEdge - sign * boreDepth, -ca, -sa, 0, u, 0.25));
        }
      }
      if (!isBroken) {
        const cIdx = addVertex(0, 0, baseZ, 0, 0, sign, 0, 0);
        for (let j = 0; j < radialSegs; j += 1) {
          if (isPos) {
            outerIndices.push(cIdx, rimOuter[j], rimOuter[j + 1]);
          } else {
            outerIndices.push(cIdx, rimOuter[j + 1], rimOuter[j]);
          }
        }
      } else {
        // 撕裂端环面 + 中空内壁
        const boreBack = [];
        for (let j = 0; j <= radialSegs; j += 1) {
          const a = (j / radialSegs) * Math.PI * 2;
          const ca = Math.cos(a);
          const sa = Math.sin(a);
          const zEdge = baseZ + offsets[j];
          boreBack.push(addVertex(ca * innerR, sa * innerR, zEdge, -ca, -sa, 0, j / radialSegs, 0));
        }
        for (let j = 0; j < radialSegs; j += 1) {
          if (isPos) {
            innerIndices.push(rimOuter[j], rimOuter[j + 1], rimInner[j]);
            innerIndices.push(rimOuter[j + 1], rimInner[j + 1], rimInner[j]);
            // 内腔朝内绕序
            innerIndices.push(boreBack[j], boreInner[j], boreBack[j + 1]);
            innerIndices.push(boreBack[j + 1], boreInner[j], boreInner[j + 1]);
          } else {
            innerIndices.push(rimOuter[j], rimInner[j], rimOuter[j + 1]);
            innerIndices.push(rimOuter[j + 1], rimInner[j], rimInner[j + 1]);
            innerIndices.push(boreBack[j], boreBack[j + 1], boreInner[j]);
            innerIndices.push(boreBack[j + 1], boreInner[j + 1], boreInner[j]);
          }
        }
      }
    };

    buildEndFeature(false, breakStart, offNeg);
    buildEndFeature(true, breakEnd, offPos);

    const indices = [...outerIndices, ...innerIndices];
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.addGroup(0, outerIndices.length, 0);
    if (innerIndices.length > 0) {
      geo.addGroup(outerIndices.length, innerIndices.length, 1);
    }
    return geo;
  }

  /**
   * 在两个已立柱端点 pA 与 pB 之间构建严丝合缝贴在柱面上的空心锈蚀圆管（零穿模 Z-fight、绝不浮空）。
   */
  function buildAnchoredRailSpan(parent, pA, pB, outerR, mat, rand) {
    const spanVec = new THREE.Vector3().subVectors(pB, pA);
    const fullLen = spanVec.length();
    const postHalf = 0.038;
    const clearLen = fullLen - postHalf * 2;
    if (clearLen < 0.08) return;
    const dir = spanVec.clone().normalize();
    const startFace = pA.clone().addScaledVector(dir, postHalf);
    const endFace = pB.clone().addScaledVector(dir, -postHalf);
    const roll = rand();
    const mats = [mat, fractureInteriorMat];

    const makeStub = (origin, stubDir, stubLen, breakStart, breakEnd, bendDrop) => {
      if (stubLen < 0.07) return;
      const geo = createBrokenPipeGeometry(outerR, stubLen, breakStart, breakEnd, rand);
      const mesh = new THREE.Mesh(geo, mats);
      const endPt = origin.clone().addScaledVector(stubDir, stubLen);
      endPt.y -= bendDrop;
      const actualDir = new THREE.Vector3().subVectors(endPt, origin).normalize();
      mesh.position.lerpVectors(origin, endPt, 0.5);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), actualDir);
      parent.add(mesh);
    };

    if (roll < 0.48) {
      makeStub(startFace, dir, clearLen, false, false, 0);
    } else if (roll < 0.85) {
      const lenA = clearLen * (0.26 + rand() * 0.14);
      const lenB = clearLen * (0.24 + rand() * 0.14);
      const bendA = rand() < 0.65 ? 0.03 + rand() * 0.07 : 0;
      const bendB = rand() < 0.65 ? 0.03 + rand() * 0.07 : 0;
      makeStub(startFace, dir, lenA, false, true, bendA);
      makeStub(endFace, dir.clone().negate(), lenB, false, true, bendB);
    } else {
      const fromA = rand() > 0.5;
      const stubLen = clearLen * (0.25 + rand() * 0.17);
      const bend = 0.02 + rand() * 0.07;
      if (fromA) {
        makeStub(startFace, dir, stubLen, false, true, bend);
      } else {
        makeStub(endFace, dir.clone().negate(), stubLen, false, true, bend);
      }
    }
  }

  function addBox(name, size, pos, mat, tileSize = 2.4, {
    occlude = false,
    collide = false,
    shapeType = 'wall',
    castShadow = false,
    receiveShadow = true,
    isWall = false,
    parent = puzzleGroup,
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
    if (collide) addColliderBox(pos, size, shapeType);
    if (isWall) walls.push({ mesh, roomId });
    return mesh;
  }

  function buildDrawbridgePuzzleRoomHeaderCheck() {}
  void buildDrawbridgePuzzleRoomHeaderCheck;

  /**
   * 构造具有真实薄钢板厚度与孔洞竖直内壁的 3D 镂空网格铁板（默认 2.2cm）。
   */
  function createThickGrateDeck(name, w, d, grateThick = 0.022) {
    const { group: g, topMesh } = buildExtrudedGrateGroup(w, d, 1.3, grateThick, {
      castShadow: false,
      receiveShadow: true,
    });
    g.name = name;
    g.position.y = 0.002;
    return { group: g, topMesh };
  }

  function addPlatformSlab(name, x0, x1, z0, z1, topY, thick = 0.24, {
    mat = floorMat,
    useGrate = false,
    occlude = true,
    tileSize = 2.4,
  } = {}) {
    const w = x1 - x0;
    const d = z1 - z0;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    if (useGrate) {
      const { group: grateDeck } = createThickGrateDeck(name, w - 0.14, d - 0.14, 0.022);
      grateDeck.position.set(cx, topY + 0.002, cz);
      puzzleGroup.add(grateDeck);
      addBox(`${name}-frame-n`, [w, thick, 0.22], [cx, topY - thick / 2, z0 + 0.11], rustDarkMat, 1.8, { occlude: true });
      addBox(`${name}-frame-s`, [w, thick, 0.22], [cx, topY - thick / 2, z1 - 0.11], rustDarkMat, 1.8, { occlude: true });
      addBox(`${name}-frame-w`, [0.22, thick, d], [x0 + 0.11, topY - thick / 2, cz], rustDarkMat, 1.8, { occlude: true });
      addBox(`${name}-frame-e`, [0.22, thick, d], [x1 - 0.11, topY - thick / 2, cz], rustDarkMat, 1.8, { occlude: true });
      const ribCount = Math.max(1, Math.floor(Math.max(w, d) / 2.2));
      for (let i = 1; i <= ribCount; i += 1) {
        const t = i / (ribCount + 1);
        if (w >= d) {
          addBox(`${name}-rib-${i}`, [0.12, thick * 0.75, d - 0.3], [THREE.MathUtils.lerp(x0, x1, t), topY - thick * 0.55, cz], darkSteelMat, 1.4, { occlude: true });
        } else {
          addBox(`${name}-rib-${i}`, [w - 0.3, thick * 0.75, 0.12], [cx, topY - thick * 0.55, THREE.MathUtils.lerp(z0, z1, t)], darkSteelMat, 1.4, { occlude: true });
        }
      }
      addColliderBox([cx, topY - thick / 2, cz], [w, thick, d], 'platform');
      return grateDeck;
    }
    const mesh = addBox(name, [w, thick, d], [cx, topY - thick / 2, cz], mat, tileSize, {
      occlude,
      collide: true,
      shapeType: 'platform',
    });
    if (mat === floorMat) {
      applyFloorWorldUV(mesh.geometry, cx, cz, tileSize);
    }
    return mesh;
  }

  /**
   * 构造严格对齐的斜坡可视网格（支持镂空网格铁板）与 8 顶点凸包碰撞体。
   */
  function addSlopedRamp(name, {
    axis,
    x0,
    x1,
    z0,
    z1,
    yStart,
    yEnd,
    thick = 0.24,
    useGrate = false,
  }) {
    let cornersTop;
    if (axis === 'x') {
      cornersTop = [
        [x0, yStart, z0],
        [x1, yEnd, z0],
        [x1, yEnd, z1],
        [x0, yStart, z1],
      ];
    } else {
      cornersTop = [
        [x0, yStart, z0],
        [x1, yStart, z0],
        [x1, yEnd, z1],
        [x0, yEnd, z1],
      ];
    }
    const verts = new Float32Array([
      ...cornersTop[0],
      ...cornersTop[1],
      ...cornersTop[2],
      ...cornersTop[3],
      cornersTop[0][0], cornersTop[0][1] - thick, cornersTop[0][2],
      cornersTop[1][0], cornersTop[1][1] - thick, cornersTop[1][2],
      cornersTop[2][0], cornersTop[2][1] - thick, cornersTop[2][2],
      cornersTop[3][0], cornersTop[3][1] - thick, cornersTop[3][2],
    ]);

    const run = Math.abs(axis === 'x' ? (x1 - x0) : (z1 - z0));
    const width = Math.abs(axis === 'x' ? (z1 - z0) : (x1 - x0));
    const rise = yEnd - yStart;
    const len = Math.hypot(run, rise);
    const slopeSign = Math.sign(axis === 'x' ? (x1 - x0) : (z1 - z0)) || 1;
    const angle = Math.atan2(rise, run) * slopeSign;
    const midX = (x0 + x1) / 2;
    const midZ = (z0 + z1) / 2;
    const midY = (yStart + yEnd) / 2;

    const rampGroup = new THREE.Group();
    rampGroup.name = name;
    rampGroup.position.set(midX, midY, midZ);
    if (axis === 'x') {
      rampGroup.rotation.z = angle;
    } else {
      rampGroup.rotation.x = -angle;
    }

    if (useGrate) {
      const planeW = axis === 'x' ? len : width - 0.14;
      const planeD = axis === 'x' ? width - 0.14 : len;
      const { group: thickDeck } = createThickGrateDeck(`${name}-grate`, planeW, planeD, 0.022);
      rampGroup.add(thickDeck);

      // 两侧锈蚀工字纵梁 + 底部横向支撑肋（加入 occlude 防相机穿帮）
      const ribCount = Math.max(2, Math.floor(len / 1.9));
      if (axis === 'x') {
        for (const s of [-1, 1]) {
          const str = new THREE.Mesh(createBoxGeometryWithWorldUV(len, thick, 0.18, 1.8), rustDarkMat);
          str.position.set(0, -thick / 2, s * (width / 2 - 0.09));
          rampGroup.add(str);
          occluders.push(str);
        }
        for (let i = 1; i <= ribCount; i += 1) {
          const rx = (i / (ribCount + 1) - 0.5) * len;
          const rib = new THREE.Mesh(createBoxGeometryWithWorldUV(0.12, thick * 0.72, width - 0.28, 1.2), darkSteelMat);
          rib.position.set(rx, -thick * 0.56, 0);
          rampGroup.add(rib);
          occluders.push(rib);
        }
      } else {
        for (const s of [-1, 1]) {
          const str = new THREE.Mesh(createBoxGeometryWithWorldUV(0.18, thick, len, 1.8), rustDarkMat);
          str.position.set(s * (width / 2 - 0.09), -thick / 2, 0);
          rampGroup.add(str);
          occluders.push(str);
        }
        for (let i = 1; i <= ribCount; i += 1) {
          const rz = (i / (ribCount + 1) - 0.5) * len;
          const rib = new THREE.Mesh(createBoxGeometryWithWorldUV(width - 0.28, thick * 0.72, 0.12, 1.2), darkSteelMat);
          rib.position.set(0, -thick * 0.56, rz);
          rampGroup.add(rib);
          occluders.push(rib);
        }
      }
    } else {
      const deckSize = axis === 'x' ? [len, thick, width] : [width, thick, len];
      const deckGeo = createBoxGeometryWithWorldUV(deckSize[0], deckSize[1], deckSize[2], 2.2);
      const deckMesh = new THREE.Mesh(deckGeo, floorMat);
      deckMesh.position.y = -thick / 2;
      deckMesh.receiveShadow = true;
      rampGroup.add(deckMesh);
      occluders.push(deckMesh);
    }

    const curbH = 0.13;
    if (axis === 'x') {
      for (const s of [-1, 1]) {
        const curb = new THREE.Mesh(createBoxGeometryWithWorldUV(len, curbH, 0.11, 1.4), rustHeavyMat);
        curb.position.set(0, curbH / 2, s * (width / 2 - 0.055));
        rampGroup.add(curb);
      }
    } else {
      for (const s of [-1, 1]) {
        const curb = new THREE.Mesh(createBoxGeometryWithWorldUV(0.11, curbH, len, 1.4), rustHeavyMat);
        curb.position.set(s * (width / 2 - 0.055), curbH / 2, 0);
        rampGroup.add(curb);
      }
    }
    puzzleGroup.add(rampGroup);

    physicsShapes.push({
      type: 'convexHull',
      shapeType: 'platform',
      position: [0, 0, 0],
      vertices: verts,
    });
  }

  /**
   * 贴墙斜撑钢牛腿支架（底部墙座附带碰撞盒）。
   */
  function addWallBracket(name, wallX, wallZ, dirX, dirZ, deckY, reach = 2.6, drop = 1.6) {
    const pWall = new THREE.Vector3(wallX, deckY - drop, wallZ);
    const pDeck = new THREE.Vector3(wallX + dirX * reach, deckY - 0.28, wallZ + dirZ * reach);
    const dir = new THREE.Vector3().subVectors(pDeck, pWall);
    const len = dir.length();
    if (len < 0.2) return;
    const strut = new THREE.Mesh(createBoxGeometryWithWorldUV(0.22, 0.22, len, 1.2), darkSteelMat);
    strut.name = name;
    strut.position.lerpVectors(pWall, pDeck, 0.5);
    strut.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.normalize());
    puzzleGroup.add(strut);

    const plateSize = [dirX !== 0 ? 0.18 : 0.46, 0.58, dirZ !== 0 ? 0.18 : 0.46];
    const platePos = [wallX + dirX * 0.09, deckY - drop, wallZ + dirZ * 0.09];
    const plate = new THREE.Mesh(
      createBoxGeometryWithWorldUV(plateSize[0], plateSize[1], plateSize[2], 0.8),
      rustDarkMat,
    );
    plate.position.set(...platePos);
    puzzleGroup.add(plate);
    addColliderBox(platePos, plateSize);
  }

  /**
   * 严重锈蚀且带局部弯折/断裂破损细节的工业护栏（物理防跌落碰撞体始终保持完整）。
   */
  function addGuardrail(name, x0, z0, x1, z1, y, { collide = true } = {}) {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    if (len < 0.2) return;
    const midX = (x0 + x1) / 2;
    const midZ = (z0 + z1) / 2;
    const yaw = Math.atan2(dx, dz);
    const rand = hashSeed(name);

    const railGroup = new THREE.Group();
    railGroup.name = name;
    railGroup.position.set(midX, y, midZ);
    railGroup.rotation.y = yaw;

    // 红棕色重锈踢脚挡边（等比例 world UV，无条纹拉伸）
    const curb = new THREE.Mesh(createBoxGeometryWithWorldUV(0.12, 0.15, len, 0.55), heavyRedRustMat);
    curb.position.y = 0.075;
    railGroup.add(curb);

    const segs = Math.max(1, Math.round(len / 1.9));

    // 所有立柱统一红棕重锈材质，底面严格贴齐踢脚挡边顶面 y=0.15（杜绝重叠 Z-fight）
    const postPositions = [];
    for (let i = 0; i <= segs; i += 1) {
      const pz = (i / segs - 0.5) * len;
      postPositions.push(pz);
      const post = new THREE.Mesh(
        createBoxGeometryWithWorldUV(0.086, 0.95, 0.086, 0.55),
        i % 2 === 0 ? heavyRedRustMat : deepBrownRustMat,
      );
      post.position.set(0, 0.15 + 0.475, pz);
      if (rand() < 0.36) {
        post.rotation.z = (rand() - 0.5) * 0.13;
        post.rotation.x = (rand() - 0.5) * 0.06;
      }
      railGroup.add(post);
    }

    // 空心圆管栏杆严格抵紧立柱表面，支持中间撕裂断成两截
    for (let s = 0; s < segs; s += 1) {
      const zA = postPositions[s];
      const zB = postPositions[s + 1];
      buildAnchoredRailSpan(
        railGroup,
        new THREE.Vector3(0, 1.02, zA),
        new THREE.Vector3(0, 1.02, zB),
        0.032,
        s % 2 === 0 ? heavyRedRustMat : deepBrownRustMat,
        rand,
      );
      buildAnchoredRailSpan(
        railGroup,
        new THREE.Vector3(0, 0.54, zA),
        new THREE.Vector3(0, 0.54, zB),
        0.024,
        s % 2 === 0 ? deepBrownRustMat : heavyRedRustMat,
        rand,
      );
    }
    puzzleGroup.add(railGroup);

    if (collide) {
      const halfT = 0.1;
      const nx = dz / len;
      const nz = -dx / len;
      const verts = new Float32Array([
        x0 + nx * halfT, y, z0 + nz * halfT,
        x0 - nx * halfT, y, z0 - nz * halfT,
        x1 + nx * halfT, y, z1 + nz * halfT,
        x1 - nx * halfT, y, z1 - nz * halfT,
        x0 + nx * halfT, y + 1.25, z0 + nz * halfT,
        x0 - nx * halfT, y + 1.25, z0 - nz * halfT,
        x1 + nx * halfT, y + 1.25, z1 + nz * halfT,
        x1 - nx * halfT, y + 1.25, z1 - nz * halfT,
      ]);
      physicsShapes.push({
        type: 'convexHull',
        shapeType: 'wall',
        position: [0, 0, 0],
        vertices: verts,
      });
    }
  }

  function addSlopedRail(name, x0, y0, z0, x1, y1, z1) {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dz = z1 - z0;
    const horizLen = Math.hypot(dx, dz);
    const rand = hashSeed(name);
    const segs = Math.max(2, Math.round(horizLen / 2.2));

    const postPts = [];
    for (let i = 0; i <= segs; i += 1) {
      const t = i / segs;
      const px = THREE.MathUtils.lerp(x0, x1, t);
      const py = THREE.MathUtils.lerp(y0, y1, t);
      const pz = THREE.MathUtils.lerp(z0, z1, t);
      postPts.push({ x: px, y: py, z: pz });
      const post = new THREE.Mesh(
        createBoxGeometryWithWorldUV(0.086, 0.98, 0.086, 0.55),
        i % 2 === 0 ? heavyRedRustMat : deepBrownRustMat,
      );
      post.position.set(px, py + 0.12 + 0.49, pz);
      if (rand() < 0.36) {
        post.rotation.z = (rand() - 0.5) * 0.13;
        post.rotation.x = (rand() - 0.5) * 0.06;
      }
      puzzleGroup.add(post);
    }

    for (let s = 0; s < segs; s += 1) {
      const a = postPts[s];
      const b = postPts[s + 1];
      buildAnchoredRailSpan(
        puzzleGroup,
        new THREE.Vector3(a.x, a.y + 1.02, a.z),
        new THREE.Vector3(b.x, b.y + 1.02, b.z),
        0.032,
        s % 2 === 0 ? heavyRedRustMat : deepBrownRustMat,
        rand,
      );
      buildAnchoredRailSpan(
        puzzleGroup,
        new THREE.Vector3(a.x, a.y + 0.54, a.z),
        new THREE.Vector3(b.x, b.y + 0.54, b.z),
        0.024,
        s % 2 === 0 ? deepBrownRustMat : heavyRedRustMat,
        rand,
      );
    }

    if (horizLen > 0.2) {
      const halfT = 0.09;
      const nx = (dz / horizLen) * halfT;
      const nz = (-dx / horizLen) * halfT;
      const verts = new Float32Array([
        x0 + nx, y0, z0 + nz,
        x0 - nx, y0, z0 - nz,
        x1 + nx, y1, z1 + nz,
        x1 - nx, y1, z1 - nz,
        x0 + nx, y0 + 1.25, z0 + nz,
        x0 - nx, y0 + 1.25, z0 - nz,
        x1 + nx, y1 + 1.25, z1 + nz,
        x1 - nx, y1 + 1.25, z1 - nz,
      ]);
      physicsShapes.push({
        type: 'convexHull',
        shapeType: 'wall',
        position: [0, 0, 0],
        vertices: verts,
      });
    }
  }

  /**
   * 实体工业吊灯（顶部法兰盘 + 吊杆 + 铁壳灯罩 + 发光灯管面板 + 向下聚光灯，绝无悬浮点光源）。
   */
  function addCeilingLampFixture(name, x, z, {
    color = 0xdcecff,
    intensity = 68,
    dist = 18,
    angle = Math.PI / 2.3,
    penumbra = 0.68,
    ceilY = CEIL_Y,
    targetY = 0,
    emissiveHex = color,
    emissiveIntensity = 1.9,
  } = {}) {
    const fixture = new THREE.Group();
    fixture.name = name;
    fixture.position.set(x, ceilY, z);

    // 嵌入式平齐顶灯面板（移除吊杆/灯座，杜绝相机扫过天花板产生白色突变）
    const bezel = new THREE.Mesh(
      createBoxGeometryWithWorldUV(1.84, 0.03, 0.66, 1.2),
      darkSteelMat,
    );
    bezel.position.y = 0.007;
    const panelMat = new THREE.MeshStandardMaterial({
      color: emissiveHex,
      emissive: emissiveHex,
      emissiveIntensity,
      roughness: 0.3,
    });
    const panel = new THREE.Mesh(new THREE.BoxGeometry(1.60, 0.02, 0.46), panelMat);
    panel.position.y = 0.001;
    const ribA = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.006, 0.022), darkSteelMat);
    ribA.position.set(0, -0.009, -0.11);
    const ribB = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.006, 0.022), darkSteelMat);
    ribB.position.set(0, -0.009, 0.11);
    fixture.add(bezel, panel, ribA, ribB);
    puzzleGroup.add(fixture);

    const spot = new THREE.SpotLight(color, intensity, dist, angle, penumbra, 2.0);
    spot.position.set(x, ceilY - 0.08, z);
    spot.target.position.set(x, targetY, z);
    puzzleLightsGroup.add(spot, spot.target);
    return { fixture, spot, panelMat };
  }

  function addWallPipe(name, a, b, radius, mat) {
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    if (len < 0.2) return;
    const mesh = new THREE.Mesh(
      applyTriplanarUV(new THREE.CylinderGeometry(radius, radius, len, 10), Math.max(0.6, radius * 5)),
      mat,
    );
    mesh.name = name;
    mesh.position.lerpVectors(a, b, 0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    puzzleGroup.add(mesh);
  }

  // ------------------------------------------------------------
  // 1. 解谜大厅外壳（坑底改用平铺锈蚀钢板 + 全墙体与顶板加入 occlude 防相机穿墙）
  // ------------------------------------------------------------
  addBox('puzzle-pit-floor', [ROOM_W, 0.4, ROOM_D], [0, PIT_Y - 0.2, CENTER_Z], wallMat, 3.2, {
    occlude: true,
    collide: true,
    shapeType: 'platform',
  });

  addBox('puzzle-ceiling', [ROOM_W + WALL_T * 2, WALL_T, ROOM_D + WALL_T * 2], [0, CEIL_Y + WALL_T / 2, CENTER_Z], darkSteelMat, 3.8, { occlude: true, isWall: true });
  // 西墙预留易碎铁锈栅栏通道口（z ∈ [-24.5, -20.5], y ∈ [-1.8, 0.0]，与旁边平台同高）
  addBox('puzzle-wall-west-s', [WALL_T, ROOM_H, 6.92], [MIN_X - WALL_T / 2, CENTER_Y, -17.04], wallMat, 3.6, { occlude: true, collide: true, isWall: true });
  addBox('puzzle-wall-west-n', [WALL_T, ROOM_H, 9.08], [MIN_X - WALL_T / 2, CENTER_Y, -29.04], wallMat, 3.6, { occlude: true, collide: true, isWall: true });
  addBox('puzzle-wall-west-top', [WALL_T, 8.8, 4.0], [MIN_X - WALL_T / 2, 4.4, -22.5], wallMat, 3.6, { occlude: true, collide: true, isWall: true });
  addBox('puzzle-wall-east', [WALL_T, ROOM_H, ROOM_D], [MAX_X + WALL_T / 2, CENTER_Y, CENTER_Z], wallMat, 3.6, { occlude: true, collide: true, isWall: true });

  // 左侧易碎铁锈栅栏后的检修暗道 (x ∈ [-18.5, -12.5], z ∈ [-24.5, -20.5], y ∈ [-1.8, 0.0])：纯黑无灯光隐藏通道
  const pitchBlackMat = new THREE.MeshStandardMaterial({
    color: 0x050608,
    roughness: 0.96,
    metalness: 0.08,
  });
  addBox('west-tunnel-floor', [6.0, 0.4, 4.0], [-15.5, PIT_Y - 0.2, -22.5], pitchBlackMat, 2.8, { occlude: true, collide: true, shapeType: 'platform' });
  addBox('west-tunnel-ceiling', [6.0, 0.4, 4.8], [-15.9, 0.2, -22.5], pitchBlackMat, 2.4, { occlude: true, isWall: true });
  addBox('west-tunnel-wall-n', [5.6, 1.8, 0.4], [-15.7, -0.9, -24.7], pitchBlackMat, 2.4, { occlude: true, collide: true, isWall: true });
  addBox('west-tunnel-wall-s', [5.6, 1.8, 0.4], [-15.7, -0.9, -20.3], pitchBlackMat, 2.4, { occlude: true, collide: true, isWall: true });
  addBox('west-tunnel-wall-end', [0.4, 1.8, 4.8], [-18.7, -0.9, -22.5], pitchBlackMat, 2.4, { occlude: true, collide: true, isWall: true });

  // 易碎铁锈栅栏网（方案 A：细密锈蚀网格 + 预设破损断杆缺口 + 高细分顶点塑性凹陷 + 第 3 次中缝撕裂并防穿墙）
  const FENCE_X = -12.56;
  const FENCE_H = 1.8;
  const FENCE_Z_MIN = -24.5;
  const FENCE_Z_MAX = -20.5;
  const FENCE_W = FENCE_Z_MAX - FENCE_Z_MIN;
  const HINGE_Z_N = FENCE_Z_MIN + 0.06; // -24.44
  const HINGE_Z_S = FENCE_Z_MAX - 0.06; // -20.56
  const FENCE_HALF_W = 1.92;
  const deformableFenceMeshes = [];
  const fenceRand = hashSeed('west-breakable-fence-v2');

  // 预设 1–2 节点级小缺口（与 ~14cm 网格间距匹配，避免整块消失）
  const FENCE_DAMAGE_PATCHES = [
    { y0: 0.42, y1: 0.62, z0: -23.02, z1: -22.78 },
    { y0: 1.15, y1: 1.36, z0: -21.82, z1: -21.58 },
    { y0: 0.78, y1: 0.98, z0: -23.85, z1: -23.64 },
    { y0: 0.28, y1: 0.46, z0: -21.24, z1: -21.04 },
    { y0: 1.28, y1: 1.48, z0: -22.64, z1: -22.42 },
  ];

  function subtractIntervals(start, end, cuts) {
    let segs = [[start, end]];
    for (let ci = 0; ci < cuts.length; ci += 1) {
      const [c0, c1] = cuts[ci];
      const next = [];
      for (let si = 0; si < segs.length; si += 1) {
        const [a, b] = segs[si];
        if (c1 <= a || c0 >= b) {
          next.push([a, b]);
        } else {
          if (c0 > a + 0.05) next.push([a, c0]);
          if (c1 < b - 0.05) next.push([c1, b]);
        }
      }
      segs = next;
    }
    return segs;
  }

  function registerDeformableFenceMesh(parent, geo, x, y, z, mat, side, hingeZ, {
    bendStart = false,
    bendEnd = false,
    axis = 'z',
  } = {}) {
    applyTriplanarUV(geo, 0.6);
    const posAttr = geo.attributes.position;
    const basePos = new Float32Array(posAttr.array.length);
    basePos.set(posAttr.array);

    // 断口端头轻微锈蚀预弯
    if (bendStart || bendEnd) {
      const bendDirX = fenceRand() < 0.72 ? -1 : 1;
      const bendAmtX = bendDirX * (0.018 + fenceRand() * 0.022);
      const bendAmtY = (fenceRand() - 0.5) * 0.025;
      const bendAmtZ = (fenceRand() - 0.5) * 0.025;
      const coordIdx = axis === 'z' ? 2 : 1;
      let minC = Infinity;
      let maxC = -Infinity;
      for (let vi = 0; vi < posAttr.count; vi += 1) {
        const c = basePos[vi * 3 + coordIdx];
        if (c < minC) minC = c;
        if (c > maxC) maxC = c;
      }
      const len = Math.max(0.05, maxC - minC);
      for (let vi = 0; vi < posAttr.count; vi += 1) {
        const u = (basePos[vi * 3 + coordIdx] - minC) / len;
        let w = 0;
        if (bendStart && u < 0.35) {
          const t = 1 - u / 0.35;
          w = t * t;
        }
        if (bendEnd && u > 0.65) {
          const t = (u - 0.65) / 0.35;
          w = Math.max(w, t * t);
        }
        if (w > 0) {
          basePos[vi * 3] += bendAmtX * w;
          if (axis === 'z') basePos[vi * 3 + 1] += bendAmtY * w;
          else basePos[vi * 3 + 2] += bendAmtZ * w;
        }
      }
      posAttr.array.set(basePos);
      posAttr.needsUpdate = true;
      geo.computeVertexNormals();
    }

    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    const restY = new Float32Array(posAttr.count);
    const restZ = new Float32Array(posAttr.count);
    for (let vi = 0; vi < posAttr.count; vi += 1) {
      restY[vi] = y + basePos[vi * 3 + 1];
      restZ[vi] = hingeZ + z + basePos[vi * 3 + 2];
    }
    deformableFenceMeshes.push({
      geo,
      basePos,
      restY,
      restZ,
      side,
      hingeZ,
      meshOffsetX: x,
      meshOffsetZ: z,
    });
    return mesh;
  }

  function addBrokenHorizontalRun(parent, fy, xOff, thickX, thickY, zStart, zEnd, gapRanges, mat, side, hingeZ) {
    const segs = subtractIntervals(zStart, zEnd, gapRanges);
    for (let i = 0; i < segs.length; i += 1) {
      const [a, b] = segs[i];
      const len = b - a;
      if (len < 0.08) continue;
      // 偶尔省略夹在两个破洞之间的短孤立碎段
      if (len < 0.24 && a > zStart + 0.02 && b < zEnd - 0.02 && fenceRand() < 0.55) continue;
      const segsZ = Math.max(3, Math.round(len * 8));
      const geo = new THREE.BoxGeometry(thickX, thickY, len, 1, 1, segsZ);
      const localZ = ((a + b) * 0.5) - hingeZ;
      registerDeformableFenceMesh(parent, geo, xOff, fy, localZ, mat, side, hingeZ, {
        bendStart: a > zStart + 0.02,
        bendEnd: b < zEnd - 0.02,
        axis: 'z',
      });
    }
  }

  function addBrokenVerticalRun(parent, worldZ, xOff, thickX, thickZ, yStart, yEnd, gapRanges, mat, side, hingeZ) {
    const segs = subtractIntervals(yStart, yEnd, gapRanges);
    for (let i = 0; i < segs.length; i += 1) {
      const [a, b] = segs[i];
      const len = b - a;
      if (len < 0.08) continue;
      if (len < 0.24 && a > yStart + 0.02 && b < yEnd - 0.02 && fenceRand() < 0.55) continue;
      const segsY = Math.max(3, Math.round(len * 8));
      const geo = new THREE.BoxGeometry(thickX, len, thickZ, 1, segsY, 1);
      const localZ = worldZ - hingeZ;
      registerDeformableFenceMesh(parent, geo, xOff, (a + b) * 0.5, localZ, mat, side, hingeZ, {
        bendStart: a > yStart + 0.02,
        bendEnd: b < yEnd - 0.02,
        axis: 'y',
      });
    }
  }

  function buildFenceHalf(side, hingeZ) {
    const g = new THREE.Group();
    g.name = `breakable-fence-half-${side}`;
    g.position.set(FENCE_X, PIT_Y, hingeZ);
    const zDir = side === 'n' ? 1 : -1;
    const wZ0 = side === 'n' ? hingeZ : hingeZ - FENCE_HALF_W;
    const wZ1 = side === 'n' ? hingeZ + FENCE_HALF_W : hingeZ;
    const wireZ0 = wZ0 + 0.02;
    const wireZ1 = wZ1 - 0.02;

    // 顶/底完整主框（4.4×4.8cm），中横梁在破洞处锈断缺口
    for (const fy of [0.05, 1.75]) {
      addBrokenHorizontalRun(g, fy, 0, 0.044, 0.048, wZ0, wZ1, [], heavyRedRustMat, side, hingeZ);
    }
    const midGaps = [];
    for (const p of FENCE_DAMAGE_PATCHES) {
      if (p.y0 <= 0.96 && p.y1 >= 0.84) {
        const mc = (p.z0 + p.z1) * 0.5;
        midGaps.push([mc - 0.07, mc + 0.07]);
      }
    }
    addBrokenHorizontalRun(g, 0.90, 0, 0.044, 0.048, wZ0, wZ1, midGaps, heavyRedRustMat, side, hingeZ);

    // 细密竖杆（每扇 14 根，间距约 14cm），仅局部缺损 1–2 个节点
    const vCount = 14;
    for (let zi = 0; zi < vCount; zi += 1) {
      const t = zi / (vCount - 1);
      const worldZ = side === 'n'
        ? hingeZ + 0.025 + t * (FENCE_HALF_W - 0.05)
        : hingeZ - 0.025 - t * (FENCE_HALF_W - 0.05);
      const vGaps = [];
      for (const p of FENCE_DAMAGE_PATCHES) {
        if (worldZ >= p.z0 && worldZ <= p.z1) {
          vGaps.push([p.y0, p.y1]);
        }
      }
      if (zi > 1 && zi < vCount - 2 && fenceRand() < 0.08) {
        const gy0 = 0.25 + fenceRand() * 1.1;
        vGaps.push([gy0, gy0 + 0.12 + fenceRand() * 0.06]);
      }
      addBrokenVerticalRun(
        g,
        worldZ,
        0.006,
        0.022,
        0.024,
        0.074,
        FENCE_H - 0.074,
        vGaps,
        zi % 2 === 0 ? heavyRedRustMat : deepBrownRustMat,
        side,
        hingeZ,
      );
    }

    // 细密横铁丝（11 道，间距约 14.4cm，避开中横梁），仅局部缺损 1–2 个节点
    for (let gy = 0.18; gy <= 1.62 + 1e-3; gy += 0.144) {
      if (Math.abs(gy - 0.90) < 0.05) continue;
      const hGaps = [];
      for (const p of FENCE_DAMAGE_PATCHES) {
        if (gy >= p.y0 && gy <= p.y1) {
          hGaps.push([p.z0, p.z1]);
        }
      }
      if (fenceRand() < 0.12) {
        const gz0 = wireZ0 + 0.25 + fenceRand() * (FENCE_HALF_W - 0.7);
        hGaps.push([gz0, gz0 + 0.12 + fenceRand() * 0.06]);
      }
      addBrokenHorizontalRun(
        g,
        gy,
        -0.010,
        0.015,
        0.017,
        wireZ0,
        wireZ1,
        hGaps,
        deepBrownRustMat,
        side,
        hingeZ,
      );
    }

    puzzleGroup.add(g);
    void zDir;
    return g;
  }
  const fenceHalfN = buildFenceHalf('n', HINGE_Z_N);
  const fenceHalfS = buildFenceHalf('s', HINGE_Z_S);
  dynamicHideRoots.push(fenceHalfN, fenceHalfS);
  dynamicObbSources.push(
    { object: fenceHalfN, label: 'fence-n' },
    { object: fenceHalfS, label: 'fence-s' },
  );

  // 分段运动学碰撞箱（8 段），随局部凹陷顶点位移实时同步内凹
  const FENCE_COLLIDER_SEGS = 8;
  const fenceSegW = FENCE_W / FENCE_COLLIDER_SEGS;
  const fenceColliderSegs = [];
  for (let si = 0; si < FENCE_COLLIDER_SEGS; si += 1) {
    const segZ = FENCE_Z_MIN + (si + 0.5) * fenceSegW;
    const barrier = {
      position: [FENCE_X, -0.9, segZ],
      size: [0.16, FENCE_H, fenceSegW],
      friction: 0.4,
    };
    breakableBarriers.push(barrier);
    fenceColliderSegs.push({ barrier, segZ });
  }

  let fenceHits = 0;
  let fenceCooldown = 0;
  let fencePrevInwardSpeed = 0;
  let fenceTargetAngle = 0;
  let fenceCurrentAngle = 0;
  let fenceTearProgress = 0;
  let fenceDirty = false;
  const fenceDents = [];

  function evalFenceDeformation(restY, restZ, side) {
    const uZ = THREE.MathUtils.clamp((restZ - FENCE_Z_MIN) / FENCE_W, 0, 1);
    const uY = THREE.MathUtils.clamp(restY / FENCE_H, 0, 1);
    const wallPin = Math.pow(Math.sin(Math.PI * uZ), 0.72);
    const yPin = 0.25 + 0.75 * Math.sin(Math.PI * uY);
    let push = 0;
    let sag = 0;

    for (let i = 0; i < fenceDents.length; i += 1) {
      const d = fenceDents[i];
      const dz = (restZ - d.hitZ) / d.radiusZ;
      const dy = (restY - d.hitY) / d.radiusY;
      const w = Math.exp(-(dz * dz + dy * dy)) * wallPin * yPin;
      const vib = d.vibAmp * Math.sin(d.vibPhase);
      push += w * (d.curDepth + vib);
    }

    sag -= push * 0.06 * Math.sin(Math.PI * uY);

    if (fenceTearProgress > 0) {
      const seamProx = Math.pow(Math.max(0, 1 - Math.abs(uZ - 0.5) * 2.4), 1.6);
      const jag = 0.72 + 0.35 * Math.sin(restY * 9.5 + (side === 'n' ? 0.6 : 2.1));
      push += fenceTearProgress * seamProx * 0.15 * jag;
      sag -= fenceTearProgress * seamProx * 0.05;
    }

    return { dx: -push, dy: sag };
  }

  function applyFenceDeformation() {
    const sinA = Math.sin(fenceCurrentAngle);
    const cosA = Math.cos(fenceCurrentAngle);
    for (let mi = 0; mi < deformableFenceMeshes.length; mi += 1) {
      const { geo, basePos, restY, restZ, side, hingeZ, meshOffsetX, meshOffsetZ } = deformableFenceMeshes[mi];
      const posAttr = geo.attributes.position;
      for (let vi = 0; vi < posAttr.count; vi += 1) {
        const { dx, dy } = evalFenceDeformation(restY[vi], restZ[vi], side);
        let xLocal = meshOffsetX + basePos[vi * 3] + dx;
        // 向内打开时按旋转后世界 Z 坐标贴墙钳制，杜绝卡进暗道左右混凝土墙体
        if (sinA > 0.05) {
          const zLocal = meshOffsetZ + basePos[vi * 3 + 2];
          if (side === 'n') {
            const worldZ = hingeZ + xLocal * sinA + zLocal * cosA;
            const minZ = FENCE_Z_MIN + 0.05;
            if (worldZ < minZ) {
              xLocal += (minZ - worldZ) / sinA;
            }
          } else {
            const worldZ = hingeZ - xLocal * sinA + zLocal * cosA;
            const maxZ = FENCE_Z_MAX - 0.05;
            if (worldZ > maxZ) {
              xLocal += (worldZ - maxZ) / sinA;
            }
          }
        }
        posAttr.setXYZ(
          vi,
          xLocal - meshOffsetX,
          basePos[vi * 3 + 1] + dy,
          basePos[vi * 3 + 2],
        );
      }
      posAttr.needsUpdate = true;
      geo.computeVertexNormals();
    }

    if (fenceHits < 3) {
      for (let si = 0; si < fenceColliderSegs.length; si += 1) {
        const { barrier, segZ } = fenceColliderSegs[si];
        const { dx } = evalFenceDeformation(0.65, segZ, segZ < -22.5 ? 'n' : 's');
        barrier.setPosition?.(FENCE_X + dx, -0.9, segZ);
      }
    }
  }

  const SOUTH_WALL_Z = SOUTH_Z + WALL_T / 2;
  // 拆分中央门槛下方墙体，顶面严格低于前后气闸地板底面，杜绝气闸 ↔ 房间 2 地面 Z-fighting
  addBox('puzzle-south-lower-center', [6.0, 1.70, WALL_T], [0, -0.95, SOUTH_WALL_Z], wallMat, 3.6, { occlude: true, collide: true, isWall: true });
  addBox('puzzle-south-lower-w', [9.9, 1.8, WALL_T], [-7.95, -0.9, SOUTH_WALL_Z], wallMat, 3.6, { occlude: true, collide: true, isWall: true });
  addBox('puzzle-south-lower-e', [9.9, 1.8, WALL_T], [7.95, -0.9, SOUTH_WALL_Z], wallMat, 3.6, { occlude: true, collide: true, isWall: true });
  addBox('puzzle-south-upper', [ROOM_W + WALL_T * 2, 1.4, WALL_T], [0, 8.1, SOUTH_WALL_Z], wallMat, 3.6, { occlude: true, isWall: true });
  addBox('puzzle-south-west-wing', [3.1, 7.4, WALL_T], [-10.95, 3.7, SOUTH_WALL_Z], wallMat, 3.6, { occlude: true, collide: true, isWall: true });
  addBox('puzzle-south-east-wing', [3.1, 7.4, WALL_T], [10.95, 3.7, SOUTH_WALL_Z], wallMat, 3.6, { occlude: true, collide: true, isWall: true });

  addBox('puzzle-north-lower-center', [6.0, 1.38, WALL_T], [0, -1.11, NORTH_Z - WALL_T / 2], wallMat, 3.6, { occlude: true, collide: true, isWall: true });
  addBox('puzzle-north-lower-w', [9.9, 1.8, WALL_T], [-7.95, -0.9, NORTH_Z - WALL_T / 2], wallMat, 3.6, { occlude: true, collide: true, isWall: true });
  addBox('puzzle-north-lower-e', [9.9, 1.8, WALL_T], [7.95, -0.9, NORTH_Z - WALL_T / 2], wallMat, 3.6, { occlude: true, collide: true, isWall: true });
  addBox('puzzle-north-upper', [ROOM_W + WALL_T * 2, 1.4, WALL_T], [0, 8.1, NORTH_Z - WALL_T / 2], wallMat, 3.6, { occlude: true, isWall: true });
  addBox('puzzle-north-west-wing', [3.1, 7.4, WALL_T], [-10.95, 3.7, NORTH_Z - WALL_T / 2], wallMat, 3.6, { occlude: true, collide: true, isWall: true });
  addBox('puzzle-north-east-wing', [3.1, 7.4, WALL_T], [10.95, 3.7, NORTH_Z - WALL_T / 2], wallMat, 3.6, { occlude: true, collide: true, isWall: true });

  // 靠墙黑色垂直钢柱（西侧 -23.5 避开易碎栅栏通道；-29.5 避开西侧小装甲门）+ 顶梁（occlude: true）
  for (const pz of [-17.5, -23.5, -29.5]) {
    for (const side of [-1, 1]) {
      if (side === -1 && pz === -23.5) {
        addBox(`puzzle-pilaster-${side}-${pz}`, [0.55, 8.8, 0.58], [side * 12.22, 4.4, pz], rustDarkMat, 2.2, { occlude: true, collide: true });
      } else if (side === -1 && pz === -29.5) {
        addBox(`puzzle-pilaster-${side}-${pz}`, [0.55, 6.1, 0.58], [side * 12.22, 5.75, pz], rustDarkMat, 2.2, { occlude: true, collide: true });
      } else {
        addBox(`puzzle-pilaster-${side}-${pz}`, [0.55, ROOM_H, 0.58], [side * 12.22, CENTER_Y, pz], rustDarkMat, 2.2, { occlude: true, collide: true });
      }
    }
    addBox(`puzzle-roof-beam-${pz}`, [ROOM_W, 0.45, 0.45], [0, CEIL_Y - 0.25, pz], darkSteelMat, 2.6, { occlude: true });
  }
  for (const side of [-1, 1]) {
    for (const [py, pr, pMat] of [[6.3, 0.16, pipeMat], [6.9, 0.12, pipeRustMat], [7.5, 0.18, pipeRustMat]]) {
      addWallPipe(
        `puzzle-wall-pipe-${side}-${py}`,
        new THREE.Vector3(side * 12.15, py, SOUTH_Z - 0.4),
        new THREE.Vector3(side * 12.15, py, NORTH_Z + 0.4),
        pr,
        pMat,
      );
    }
  }

  // ------------------------------------------------------------
  // 2. 初始平台（y = 0.0）+ 对面出口平台（y = 0.0）+ 双层 X 剪叉式工业升降平台
  // （已移除蓝色圈出的 2 根黑导轨柱与两侧平台下所有黑色挡板）
  // ------------------------------------------------------------
  addPlatformSlab('puzzle-start-platform', -5.2, 5.2, -19.58, -13.58, 0.0);
  addGuardrail('start-rail-n-w', -5.2, -19.52, -2.05, -19.52, 0.0);
  addGuardrail('start-rail-n-e', 2.05, -19.52, 5.2, -19.52, 0.0);
  addGuardrail('start-rail-w-north', -5.14, -19.58, -5.14, -16.78, 0.0);

  // 出口平台西侧扩展地板（向南扩张覆盖秘密通道上方：x ∈ [-12.5, -5.2], z ∈ [-33.58, -20.3], y = 0.0）
  addPlatformSlab('puzzle-west-extension', -12.5, -5.2, -33.58, -20.3, 0.0, 0.2, { occlude: true });
  addGuardrail('west-ext-rail-s', -12.5, -20.36, -5.2, -20.36, 0.0);
  addGuardrail('west-ext-rail-e', -5.26, -25.58, -5.26, -20.3, 0.0);

  // 西墙小装甲门（红色标注处：x = -12.46, z = -29.5）+ 密码盒（E 交互进入密码界面，暂不可打开）
  const smallDoorGroup = new THREE.Group();
  smallDoorGroup.name = 'west-locked-small-door';
  smallDoorGroup.position.set(-12.46, 0.0, -29.5);
  smallDoorGroup.rotation.y = Math.PI / 2;
  const sdFrameT = new THREE.Mesh(createBoxGeometryWithWorldUV(2.36, 0.22, 0.22, 1.2), darkSteelMat);
  sdFrameT.position.set(0, 2.61, 0.04);
  const sdLeaf = new THREE.Mesh(createBoxGeometryWithWorldUV(2.0, 2.5, 0.14, 1.4), rustDarkMat);
  sdLeaf.position.set(0, 1.25, 0.0);
  const sdLed = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.08, 0.04),
    new THREE.MeshStandardMaterial({ color: 0xff3b30, emissive: 0xff241a, emissiveIntensity: 1.6, roughness: 0.3 }),
  );
  sdLed.position.set(0, 2.28, 0.09);
  for (const sx of [-1.09, 1.09]) {
    const jamb = new THREE.Mesh(createBoxGeometryWithWorldUV(0.18, 2.5, 0.22, 1.2), darkSteelMat);
    jamb.position.set(sx, 1.25, 0.04);
    smallDoorGroup.add(jamb);
  }
  smallDoorGroup.add(sdFrameT, sdLeaf, sdLed);
  puzzleGroup.add(smallDoorGroup);

  // 门前密码盒控制台（面朝 +X 东侧）
  const kpGroup = new THREE.Group();
  kpGroup.name = 'west-keypad-console';
  const kpX = -12.12;
  const kpZ = -31.2;
  kpGroup.position.set(kpX, 0.0, kpZ);
  kpGroup.rotation.y = Math.PI / 2;
  const kpPedestal = new THREE.Mesh(createBoxGeometryWithWorldUV(0.24, 1.02, 0.18, 0.8), rustHeavyMat);
  kpPedestal.position.set(0, 0.51, -0.05);
  const kpBox = new THREE.Mesh(createBoxGeometryWithWorldUV(0.42, 0.48, 0.22, 0.7), darkSteelMat);
  kpBox.position.set(0, 1.25, 0.02);
  const kpScreen = new THREE.Mesh(
    new THREE.BoxGeometry(0.30, 0.12, 0.02),
    new THREE.MeshStandardMaterial({ color: 0x0b2530, emissive: 0x1888a8, emissiveIntensity: 0.9, roughness: 0.25 }),
  );
  kpScreen.position.set(0, 1.38, 0.135);
  kpGroup.add(kpPedestal, kpBox, kpScreen);
  // 3×4 实体数字按键
  for (let kr = 0; kr < 4; kr += 1) {
    for (let kc = 0; kc < 3; kc += 1) {
      const kBtn = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.042, 0.025), rustDarkMat);
      kBtn.position.set((kc - 1) * 0.082, 1.26 - kr * 0.058, 0.135);
      kpGroup.add(kBtn);
    }
  }
  const kpTriggerObj = new THREE.Group();
  kpTriggerObj.name = 'west-keypad-trigger';
  kpTriggerObj.position.set(0, 1.24, 0.155);
  const kpTriggerCap = new THREE.Mesh(
    new THREE.BoxGeometry(0.30, 0.26, 0.05),
    new THREE.MeshStandardMaterial({ color: 0x18424d, emissive: 0x22aacc, emissiveIntensity: 0.35, transparent: true, opacity: 0.28 }),
  );
  kpTriggerObj.add(kpTriggerCap);
  kpGroup.add(kpTriggerObj);
  puzzleGroup.add(kpGroup);
  // 碰撞体后撤至触发面后方，确保机械臂不会在触碰前被 limitArmExtension 挡停
  addColliderBox([kpX - 0.08, 0.72, kpZ], [0.16, 1.44, 0.40]);

  doors.push({
    pivot: kpGroup,
    leaf: kpTriggerCap,
    isKeypad: true,
    promptTag: 'CODE',
    normalAxis: 'x',
    singleFace: 1,
    onInteract() {
      helpers.onOpenKeypad?.();
    },
    buttons: [
      {
        face: 1,
        object: kpTriggerObj,
        cap: kpTriggerCap,
        hand: 'left',
        pressAxis: 'z',
        pressSign: 1,
      },
    ],
  });

  // 初始平台东侧压力板双层剪叉式升降平台（恢复原位：x ∈ [5.2, 8.4], z ∈ [-19.58, -15.58]）
  const ELEV_W = 3.2;
  const ELEV_D = 4.0;
  const ELEV_THICK = 0.16;
  const ELEV_CX = 6.8;
  const ELEV_CZ = -17.58;
  const ELEV_MIN_TOP_Y = PIT_Y + 0.24; // -1.56（前后配斜坡过渡唇板方便直接上车）
  const ELEV_MAX_TOP_Y = 0.0;
  let elevProgress = 0;
  let elevTopY = ELEV_MIN_TOP_Y;
  let elevHoldTimer = 0;

  const elevGroup = new THREE.Group();
  elevGroup.name = 'puzzle-recovery-elevator';
  elevGroup.position.set(ELEV_CX, ELEV_MIN_TOP_Y - ELEV_THICK / 2, ELEV_CZ);

  // 工业菱形花纹钢板台面（局部坐标锈蚀，升降时不滑动）+ 重锈边框与铆钉
  const elevDeckGeo = createBoxGeometryWithWorldUV(ELEV_W - 0.12, ELEV_THICK, ELEV_D - 0.12, 1.8);
  applyFloorWorldUV(elevDeckGeo, ELEV_CX, ELEV_CZ, 1.8);
  const elevDeck = new THREE.Mesh(elevDeckGeo, elevFloorMat);
  elevDeck.receiveShadow = true;
  elevGroup.add(elevDeck);
  for (const sx of [-1, 1]) {
    const rim = new THREE.Mesh(createBoxGeometryWithWorldUV(0.14, ELEV_THICK + 0.04, ELEV_D, 1.2), heavyRedRustMat);
    rim.position.set(sx * (ELEV_W / 2 - 0.07), 0.01, 0);
    const wornStrip = new THREE.Mesh(createBoxGeometryWithWorldUV(0.08, 0.02, ELEV_D - 0.2, 0.9), ochreMat);
    wornStrip.position.set(sx * (ELEV_W / 2 - 0.07), ELEV_THICK / 2 + 0.032, 0);
    elevGroup.add(rim, wornStrip);
  }
  for (const sz of [-1, 1]) {
    const rim = new THREE.Mesh(createBoxGeometryWithWorldUV(ELEV_W - 0.28, ELEV_THICK + 0.04, 0.14, 1.2), heavyRedRustMat);
    rim.position.set(0, 0.01, sz * (ELEV_D / 2 - 0.07));
    const wornStrip = new THREE.Mesh(createBoxGeometryWithWorldUV(ELEV_W - 0.32, 0.02, 0.08, 0.9), ochreMat);
    wornStrip.position.set(0, ELEV_THICK / 2 + 0.032, sz * (ELEV_D / 2 - 0.07));
    elevGroup.add(rim, wornStrip);
  }

  // 机械凸起压力板（无灯光）：静止时明显高出踏面，踩上后物理下陷齐平
  const PLATE_REST_Y = ELEV_THICK / 2 + 0.048;
  const PLATE_DOWN_Y = ELEV_THICK / 2 + 0.008;
  const plateMesh = new THREE.Group();
  const platePadGeo = createBoxGeometryWithWorldUV(1.76, 0.06, 2.16, 1.2);
  applyFloorWorldUV(platePadGeo, 0, 0, 1.2);
  const platePad = new THREE.Mesh(platePadGeo, elevFloorMat);
  const plateBorder = new THREE.Mesh(createBoxGeometryWithWorldUV(1.96, 0.036, 2.36, 1.0), heavyRedRustMat);
  plateBorder.position.y = -0.022;
  plateMesh.add(plateBorder, platePad);
  plateMesh.position.y = PLATE_REST_Y;
      elevGroup.add(plateMesh);
  puzzleGroup.add(elevGroup);
  dynamicHideRoots.push(elevGroup);
  dynamicObbSources.push({
    object: elevGroup,
    halfExtents: [ELEV_W / 2, ELEV_THICK / 2, ELEV_D / 2],
    label: 'scissor-lift-deck',
  });

  // 坑底南北两侧过渡斜坡唇板（恢复原位）
  addSlopedRamp('elev-entry-ramp-n', {
    axis: 'z',
    x0: ELEV_CX - ELEV_W / 2,
    x1: ELEV_CX + ELEV_W / 2,
    z0: -20.28,
    z1: -19.58,
    yStart: PIT_Y,
    yEnd: ELEV_MIN_TOP_Y,
    thick: 0.14,
  });
  addSlopedRamp('elev-entry-ramp-s', {
    axis: 'z',
    x0: ELEV_CX - ELEV_W / 2,
    x1: ELEV_CX + ELEV_W / 2,
    z0: -14.88,
    z1: -15.58,
    yStart: PIT_Y,
    yEnd: ELEV_MIN_TOP_Y,
    thick: 0.14,
  });

  // 升降平台下方双排两层 X 剪叉式机械升降机构 + 中央液压推杆（如示意图结构）
  const SCISSOR_BASE_Y = PIT_Y + 0.04; // -1.76
  const SCISSOR_ARM_LEN = 2.45;
  const SCISSOR_SIDE_XS = [ELEV_CX - 1.15, ELEV_CX + 1.15];
  const scissorTiers = [];
  const scissorCrossbars = [];
  const scissorPins = [];
  const scissorArmGeo = createBoxGeometryWithWorldUV(0.11, 0.11, SCISSOR_ARM_LEN, 1.0);
  const scissorPinGeo = applyTriplanarUV(new THREE.CylinderGeometry(0.065, 0.065, 0.28, 10), 0.3);
  const scissorTieGeo = createBoxGeometryWithWorldUV(2.38, 0.09, 0.09, 1.0);

  // 底部滑轨基座
  for (const sx of SCISSOR_SIDE_XS) {
    addBox(`scissor-base-rail-${sx}`, [0.18, 0.08, 3.1], [sx, PIT_Y + 0.04, ELEV_CZ], darkSteelMat, 1.2);
  }
  for (let tier = 0; tier < 2; tier += 1) {
    const tierEntry = { tier, arms: [] };
    for (const sx of SCISSOR_SIDE_XS) {
      const armA = new THREE.Mesh(scissorArmGeo, tier === 0 ? rustDarkMat : heavyRedRustMat);
      const armB = new THREE.Mesh(scissorArmGeo, tier === 0 ? heavyRedRustMat : rustDarkMat);
      const pin = new THREE.Mesh(scissorPinGeo, rustDarkMat);
      pin.rotation.z = Math.PI / 2;
      puzzleGroup.add(armA, armB, pin);
      tierEntry.arms.push({ sx, armA, armB, pin });
    }
    const tie = new THREE.Mesh(scissorTieGeo, rustDarkMat);
    puzzleGroup.add(tie);
    scissorCrossbars.push(tie);
    scissorTiers.push(tierEntry);
    scissorPins.push(tierEntry);
  }
  // 中心斜置液压推杆（随剪叉架伸展实时同步）
  const scissorPiston = new THREE.Mesh(
    applyTriplanarUV(new THREE.CylinderGeometry(0.085, 0.105, 1.0, 10), 0.5),
    heavyRedRustMat,
  );
  puzzleGroup.add(scissorPiston);
  dynamicHideRoots.push(scissorPiston, ...scissorCrossbars);
  for (const tierEntry of scissorTiers) {
    for (const entry of tierEntry.arms) {
      dynamicHideRoots.push(entry.armA, entry.armB, entry.pin);
    }
  }

  function syncScissorMechanism(topY) {
    const H = Math.max(0.06, (topY - ELEV_THICK) - SCISSOR_BASE_Y);
    const hTier = H / 2;
    const span = Math.sqrt(Math.max(0.04, SCISSOR_ARM_LEN * SCISSOR_ARM_LEN - hTier * hTier));
    const theta = Math.atan2(hTier, span);

    for (let tier = 0; tier < 2; tier += 1) {
      const yMid = SCISSOR_BASE_Y + hTier * (tier + 0.5);
      for (const { sx, armA, armB, pin } of scissorTiers[tier].arms) {
        armA.position.set(sx - 0.055, yMid, ELEV_CZ);
        armA.rotation.set(theta, 0, 0);
        armB.position.set(sx + 0.055, yMid, ELEV_CZ);
        armB.rotation.set(-theta, 0, 0);
        pin.position.set(sx, yMid, ELEV_CZ);
      }
      scissorCrossbars[tier].position.set(ELEV_CX, yMid, ELEV_CZ);
    }
    // 液压杆连接底轨北端至第一层交轴
    const pStart = new THREE.Vector3(ELEV_CX, SCISSOR_BASE_Y + 0.05, ELEV_CZ - span * 0.45);
    const pEnd = new THREE.Vector3(ELEV_CX, SCISSOR_BASE_Y + hTier * 0.5, ELEV_CZ);
    const d = new THREE.Vector3().subVectors(pEnd, pStart);
    const len = Math.max(0.15, d.length());
    scissorPiston.scale.y = len;
    scissorPiston.position.lerpVectors(pStart, pEnd, 0.5);
    scissorPiston.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  }
  void scissorPins;

  const elevKinematic = {
    object: elevGroup,
    size: [ELEV_W, ELEV_THICK, ELEV_D],
    friction: 0.95,
  };
  kinematicPlatforms.push(elevKinematic);

  // 对面出口平台：x ∈ [-5.2, +5.2], z ∈ [-33.58, -25.58], y = 0.0（已删除所有平台下方黑挡板）
  addPlatformSlab('puzzle-exit-platform', -5.2, 5.2, -33.58, -25.58, 0.0);
  addGuardrail('exit-rail-s-w', -5.2, -25.64, -2.05, -25.64, 0.0);
  addGuardrail('exit-rail-s-e', 2.05, -25.64, 5.2, -25.64, 0.0);
  addGuardrail('exit-rail-e', 5.14, -33.58, 5.14, -25.58, 0.0);

  // ------------------------------------------------------------
  // 3. 贴墙环绕网格铁板缓坡步道（全段 useGrate: true + 严重锈蚀破损护栏）
  // ------------------------------------------------------------
  addSlopedRamp('puzzle-ramp-1', {
    axis: 'x',
    x0: -5.2,
    x1: -9.3,
    z0: -16.78,
    z1: -13.58,
    yStart: 0.0,
    yEnd: 0.85,
    useGrate: true,
  });
  addSlopedRail('ramp1-rail-n', -5.2, 0.0, -16.72, -9.3, 0.85, -16.72);
  addWallBracket('ramp1-br-1', -7.2, -13.58, 0, -1, 0.42, 2.4, 1.3);

  addPlatformSlab('puzzle-landing-sw', -12.5, -9.3, -16.78, -13.58, 0.85, 0.24, { useGrate: true });
  addWallBracket('sw-br-1', -12.5, -15.2, 1, 0, 0.85, 2.6, 1.5);
  addWallBracket('sw-br-2', -10.8, -13.58, 0, -1, 0.85, 2.6, 1.5);

  addSlopedRamp('puzzle-ramp-2', {
    axis: 'z',
    x0: -12.5,
    x1: -9.3,
    z0: -16.78,
    z1: -30.38,
    yStart: 0.85,
    yEnd: 3.6,
    useGrate: true,
  });
  addSlopedRail('ramp2-rail-e', -9.36, 0.85, -16.78, -9.36, 3.6, -30.38);
  addWallBracket('ramp2-br-1', -12.5, -20.2, 1, 0, 1.54, 2.6, 1.6);
  addWallBracket('ramp2-br-3', -12.5, -27.0, 1, 0, 2.91, 2.6, 1.6);

  addPlatformSlab('puzzle-landing-nw', -12.5, -9.3, -33.58, -30.38, 3.6, 0.24, { useGrate: true });
  addWallBracket('nw-br-1', -12.5, -32.0, 1, 0, 3.6, 2.6, 1.7);
  addWallBracket('nw-br-2', -10.9, -33.58, 0, 1, 3.6, 2.6, 1.7);

  addSlopedRamp('puzzle-ramp-3', {
    axis: 'x',
    x0: -9.3,
    x1: -2.8,
    z0: -33.58,
    z1: -30.38,
    yStart: 3.6,
    yEnd: 4.8,
    useGrate: true,
  });
  addSlopedRail('ramp3-rail-s', -9.3, 3.6, -30.44, -2.8, 4.8, -30.44);
  addWallBracket('ramp3-br-1', -6.0, -33.58, 0, 1, 4.2, 2.6, 1.7);

  addPlatformSlab('puzzle-north-overpass', -2.8, 2.8, -33.58, -30.38, 4.8, 0.24, { useGrate: true });
  addGuardrail('overpass-rail-s', -2.8, -30.44, 2.8, -30.44, 4.8);
  addWallBracket('overpass-br-w', -2.4, -33.58, 0, 1, 4.8, 2.6, 0.28);
  addWallBracket('overpass-br-e', 2.4, -33.58, 0, 1, 4.8, 2.6, 0.28);

  addSlopedRamp('puzzle-ramp-4', {
    axis: 'x',
    x0: 2.8,
    x1: 9.3,
    z0: -33.58,
    z1: -30.38,
    yStart: 4.8,
    yEnd: 3.6,
    useGrate: true,
  });
  addSlopedRail('ramp4-rail-s', 2.8, 4.8, -30.44, 9.3, 3.6, -30.44);
  addWallBracket('ramp4-br-1', 6.0, -33.58, 0, 1, 4.2, 2.6, 1.7);

  addPlatformSlab('puzzle-button-platform', 9.3, 12.5, -33.58, -29.18, 3.6, 0.24, { useGrate: true });
  addGuardrail('btn-plat-rail-w', 9.36, -30.38, 9.36, -29.18, 3.6);
  addGuardrail('btn-plat-rail-s', 9.3, -29.24, 12.5, -29.24, 3.6);
  addWallBracket('btn-br-1', 12.5, -32.2, -1, 0, 3.6, 2.6, 1.7);
  addWallBracket('btn-br-2', 12.5, -30.0, -1, 0, 3.6, 2.6, 1.7);

  // ------------------------------------------------------------
  // 4. 铁链悬吊网格铁板吊桥 + 对角按钮控制台（配实体鹅颈壁灯）
  // ------------------------------------------------------------
  const BRIDGE_W = 4.0;
  const BRIDGE_D = 6.0;
  const BRIDGE_THICK = 0.28;
  const BRIDGE_Z = -22.58;
  const BRIDGE_LOW_TOP_Y = -1.52;
  const BRIDGE_HIGH_TOP_Y = 0.0;
  const BRIDGE_LIFT = BRIDGE_HIGH_TOP_Y - BRIDGE_LOW_TOP_Y;

  const bridgePivot = new THREE.Group();
  bridgePivot.name = 'puzzle-drawbridge-pivot';
  bridgePivot.position.set(0, 0, BRIDGE_Z);
  puzzleGroup.add(bridgePivot);

  const bridgeLeaf = new THREE.Group();
  bridgeLeaf.name = 'puzzle-drawbridge-leaf';
  bridgeLeaf.position.set(0, BRIDGE_LOW_TOP_Y - BRIDGE_THICK / 2, 0);

  const { group: dbThickGrate } = createThickGrateDeck('drawbridge-thick-grate', BRIDGE_W - 0.16, BRIDGE_D - 0.16, 0.024);
  dbThickGrate.position.y = BRIDGE_THICK / 2 + 0.002;
  bridgeLeaf.add(dbThickGrate);

  for (const sx of [-1, 1]) {
    const beam = new THREE.Mesh(createBoxGeometryWithWorldUV(0.22, BRIDGE_THICK, BRIDGE_D, 1.8), darkSteelMat);
    beam.position.set(sx * (BRIDGE_W / 2 - 0.11), 0, 0);
    const stripe = new THREE.Mesh(createBoxGeometryWithWorldUV(0.14, 0.12, BRIDGE_D - 0.2, 1.4), ochreMat);
    stripe.position.set(sx * (BRIDGE_W / 2 - 0.08), BRIDGE_THICK / 2 + 0.06, 0);
    bridgeLeaf.add(beam, stripe);
  }
  for (const sz of [-1, 1]) {
    const cross = new THREE.Mesh(createBoxGeometryWithWorldUV(BRIDGE_W, BRIDGE_THICK, 0.22, 1.8), rustDarkMat);
    cross.position.set(0, 0, sz * (BRIDGE_D / 2 - 0.11));
    bridgeLeaf.add(cross);
  }
  for (const rz of [-1.5, 0, 1.5]) {
    const rib = new THREE.Mesh(createBoxGeometryWithWorldUV(BRIDGE_W - 0.3, 0.18, 0.14, 1.4), darkSteelMat);
    rib.position.set(0, -0.04, rz);
    bridgeLeaf.add(rib);
  }
  bridgePivot.add(bridgeLeaf);
  dynamicHideRoots.push(bridgeLeaf);
  dynamicObbSources.push({
    object: bridgeLeaf,
    halfExtents: [BRIDGE_W / 2, BRIDGE_THICK / 2, BRIDGE_D / 2],
    label: 'drawbridge-leaf',
  });

  const chainLinkGeo = applyTriplanarUV(new THREE.TorusGeometry(0.11, 0.032, 8, 16), 0.3);
  const chainGroups = [];
  const winchDrums = [];
  const WINCH_Y = 7.8;
  for (const [cx, cz] of [[-1.85, -20.2], [1.85, -20.2], [-1.85, -25.0], [1.85, -25.0]]) {
    addBox(`winch-housing-${cx}-${cz}`, [0.75, 0.65, 0.75], [cx, WINCH_Y + 0.32, cz], rustDarkMat, 1.2, { occlude: true });
    const drum = new THREE.Mesh(
      applyTriplanarUV(new THREE.CylinderGeometry(0.24, 0.24, 0.52, 14), 0.6),
      darkSteelMat,
    );
    drum.rotation.z = Math.PI / 2;
    drum.position.set(cx, WINCH_Y - 0.05, cz);
    puzzleGroup.add(drum);
    winchDrums.push(drum);

    const chainGroup = new THREE.Group();
    chainGroup.position.set(cx, BRIDGE_LOW_TOP_Y + 0.08, cz);
    const chainLen = WINCH_Y - BRIDGE_LOW_TOP_Y + 0.2;
    const linkStep = 0.18;
    const linkCount = Math.ceil(chainLen / linkStep);
    for (let li = 0; li < linkCount; li += 1) {
      const link = new THREE.Mesh(chainLinkGeo, darkSteelMat);
      link.position.y = li * linkStep;
      if (li % 2 === 1) link.rotation.y = Math.PI / 2;
      chainGroup.add(link);
    }
    puzzleGroup.add(chainGroup);
    chainGroups.push({ group: chainGroup, baseY: BRIDGE_LOW_TOP_Y + 0.08 });
    dynamicHideRoots.push(chainGroup);
  }

  // 右上角吊桥控制按钮控制台（y = +3.6，面朝 +Z 南，UI 标签显示 BRIDGE）
  const consoleGroup = new THREE.Group();
  consoleGroup.name = 'drawbridge-switch-console';
  const bx = 10.9;
  const by = 3.6;
  const bz = -33.15;
  consoleGroup.position.set(bx, by, bz);

  const cBase = new THREE.Mesh(createBoxGeometryWithWorldUV(0.48, 0.04, 0.38, 0.8), rustDarkMat);
  cBase.position.y = 0.02;
  const cPedestal = new THREE.Mesh(createBoxGeometryWithWorldUV(0.24, 1.0, 0.18, 0.9), rustHeavyMat);
  cPedestal.position.set(0, 0.54, -0.04);
  const cHousing = new THREE.Mesh(createBoxGeometryWithWorldUV(0.4, 0.46, 0.26, 0.7), darkSteelMat);
  cHousing.position.set(0, 1.26, 0);
  const cVisor = new THREE.Mesh(createBoxGeometryWithWorldUV(0.44, 0.04, 0.32, 0.6), rustHeavyMat);
  cVisor.position.set(0, 1.5, 0.05);
  cVisor.rotation.x = 0.18;
  const cHazard = new THREE.Mesh(createBoxGeometryWithWorldUV(0.38, 0.045, 0.022, 0.4), ochreMat);
  cHazard.position.set(0, 1.06, 0.13);
  consoleGroup.add(cBase, cPedestal, cHousing, cVisor, cHazard);

  const cRivetGeo = createSocketRivetGeometry(0.013, 0.006, 0.012, 12);
  for (const [rx, ry] of [[-0.16, 1.44], [0.16, 1.44], [-0.16, 1.12], [0.16, 1.12]]) {
    const riv = new THREE.Mesh(cRivetGeo, rivetMat);
    riv.rotation.x = Math.PI / 2;
    riv.position.set(rx, ry, 0.132);
    consoleGroup.add(riv);
  }

  const dbStatusLights = {
    closed: new THREE.MeshStandardMaterial({ color: 0x451212, emissive: 0xff2b2b, emissiveIntensity: 2.1, roughness: 0.25 }),
    moving: new THREE.MeshStandardMaterial({ color: 0x4a3210, emissive: 0xffaa22, emissiveIntensity: 0.1, roughness: 0.25 }),
    open: new THREE.MeshStandardMaterial({ color: 0x0e3b22, emissive: 0x22e876, emissiveIntensity: 0.1, roughness: 0.25 }),
  };
  for (const [lx, lMat] of [[-0.11, dbStatusLights.closed], [0, dbStatusLights.moving], [0.11, dbStatusLights.open]]) {
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.032, 0.02), lMat);
    led.position.set(lx, 1.41, 0.13);
    consoleGroup.add(led);
  }

  const btnGroup = new THREE.Group();
  btnGroup.name = 'drawbridge-button-object';
  btnGroup.position.set(0, 1.24, 0.14);
  const btnBezel = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.035, 16), darkSteelMat);
  btnBezel.rotation.x = Math.PI / 2;
  const btnCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.056, 0.056, 0.05, 16),
    new THREE.MeshStandardMaterial({ color: 0xff8c22, emissive: 0xff6b10, emissiveIntensity: 1.1, roughness: 0.35 }),
  );
  btnCap.rotation.x = Math.PI / 2;
  btnCap.position.z = 0.028;
  btnGroup.add(btnBezel, btnCap);
  consoleGroup.add(btnGroup);

  puzzleGroup.add(consoleGroup);
  addColliderBox([bx, by + 0.72, bz - 0.04], [0.42, 1.44, 0.28]);

  let drawbridgeSlide = 0;
  let drawbridgeMoving = false;
  let drawbridgeIdleTimer = 0;

  doors.push({
    pivot: bridgePivot,
    leaf: bridgeLeaf,
    verticalLift: true,
    promptTag: 'BRIDGE',
    width: BRIDGE_W,
    depth: BRIDGE_D,
    thickness: BRIDGE_THICK,
    liftHeight: BRIDGE_LIFT,
    normalAxis: 'z',
    singleFace: 1,
    slideSpeed: 2.8,
    statusLights: dbStatusLights,
    onSlide(slide) {
      const moved = Math.abs(slide - drawbridgeSlide) > 1e-4;
      drawbridgeSlide = slide;
      if (slide <= 1e-4 || slide >= BRIDGE_LIFT - 1e-4) {
        drawbridgeMoving = false;
        drawbridgeIdleTimer = 0;
      } else if (moved) {
        drawbridgeMoving = true;
        drawbridgeIdleTimer = 0;
      }
      for (const cg of chainGroups) {
        cg.group.position.y = cg.baseY + slide;
      }
      for (const drum of winchDrums) {
        drum.rotation.x = slide * 3.8;
      }
    },
    buttons: [
      {
        face: 1,
        object: btnGroup,
        cap: btnCap,
        hand: 'left',
        pressAxis: 'z',
        pressSign: 1,
      },
    ],
  });

  // ------------------------------------------------------------
  // 5. 出口双层联动防爆门（z ∈ [-38.16, -33.58]）+ 空占位房间 3
  // ------------------------------------------------------------
  addBox('exit-pocket1-west-front', [7.1, 7.4, 0.08], [-5.85, 3.7, -33.62], wallMat, 3.4, { occlude: true, collide: true, isWall: true });
  addBox('exit-pocket1-east-front', [7.1, 7.4, 0.08], [5.85, 3.7, -33.62], wallMat, 3.4, { occlude: true, collide: true, isWall: true });
  addBox('exit-pocket1-west-rear', [7.1, 7.4, 0.12], [-5.85, 3.7, -34.10], wallMat, 3.4, { occlude: true, collide: true, isWall: true });
  addBox('exit-pocket1-east-rear', [7.1, 7.4, 0.12], [5.85, 3.7, -34.10], wallMat, 3.4, { occlude: true, collide: true, isWall: true });
  addBox('exit-pocket1-lintel', [4.6, 3.4, 0.58], [0, 5.7, -33.87], wallMat, 3.4, { occlude: true, collide: true, isWall: true });

  const exitAirlockFloor = addBox('exit-airlock-floor', [6.0, 0.4, 4.58], [0, -0.2, -35.87], floorMat, 2.4, { collide: true, shapeType: 'platform' });
  applyFloorWorldUV(exitAirlockFloor.geometry, 0, -35.87, 2.4);
  addBox('exit-airlock-ceiling', [6.4, 0.4, 3.42], [0, 4.6, -35.87], darkSteelMat, 2.4, { occlude: true, isWall: true });
  addBox('exit-airlock-wall-west', [0.4, 4.4, 3.42], [-3.2, 2.2, -35.87], wallMat, 2.4, { occlude: true, collide: true, isWall: true });
  addBox('exit-airlock-wall-east', [0.4, 4.4, 3.42], [3.2, 2.2, -35.87], wallMat, 2.4, { occlude: true, collide: true, isWall: true });

  addBox('exit-pocket2-west-rear', [6.0, 7.4, 0.12], [-5.0, 3.7, -37.64], wallMat, 3.4, { occlude: true, collide: true, isWall: true, castShadow: true });
  addBox('exit-pocket2-east-rear', [6.0, 7.4, 0.12], [5.0, 3.7, -37.64], wallMat, 3.4, { occlude: true, collide: true, isWall: true, castShadow: true });
  addBox('exit-pocket2-lintel', [4.0, 3.6, 0.58], [0, 5.6, -37.87], wallMat, 3.4, { occlude: true, collide: true, isWall: true, castShadow: true });
  // 出口门底部暗钢门槛封条（密封门底光缝）
  addBox('exit-gate1-threshold-sill', [4.64, 0.012, 0.56], [0, 0.004, -33.87], darkSteelMat, 1.4, { castShadow: false });

  let attachedDoorController = null;
  let b1OuterDoorDef = null;
  let b1ElevDoorDef = null;
  let floorAirlocks = null;
  let handleAirlockOuterInteract = () => {};
  let handleAirlockInnerInteract = () => {};
  let isFloorAirlockBusy = () => false;

  b1OuterDoorDef = buildLinkedAirlockGate({
    id: 'puzzle-exit-gate-1',
    gateZ: -33.90,
    wallFaceZ: -33.58,
    facingSign: 1,
    linkGroup: null,
    withButtonLamp: false,
    onCustomInteract: () => handleAirlockOuterInteract('B1'),
    isBusy: () => isFloorAirlockBusy('B1'),
  });

  // 出口气闸实体顶灯（带真实阴影贴图，射程严格限制在气闸舱内，杜绝穿透墙体漏入电梯）
  const exitAirlockLamp = addCeilingLampFixture('exit-airlock-lamp', 0, -35.87, {
    color: 0xdceeff,
    intensity: 0,
    dist: 5.4,
    angle: Math.PI / 3.4,
    hangLen: 0.22,
    ceilY: 4.4,
    targetY: 0,
    emissiveIntensity: 0,
  });
  exitAirlockLamp.spot.castShadow = false;
  exitAirlockLamp.spot.shadow.mapSize.set(512, 512);
  exitAirlockLamp.spot.shadow.camera.near = 0.25;
  exitAirlockLamp.spot.shadow.camera.far = 6.0;
  exitAirlockLamp.spot.shadow.bias = -0.0005;
  exitAirlockLamp.spot.shadow.autoUpdate = false;
  exitAirlockLamp.spot.shadow.needsUpdate = false;
  hybridLights.push({
    light: exitAirlockLamp.spot,
    near: 0.25,
    far: 6.0,
    bias: 0.0005,
    normalBias: 0.025,
    sourceRadius: 0.12,
    isDynamicLight: true,
    isExitAirlockLight: true,
    roomZone: 'airlock2',
    label: 'exit-airlock-lamp',
  });
  let prevExitAirlockOpening = -1;

  // ------------------------------------------------------------
  // 5B. 第三房间：低锈蚀工业电梯井道（B1 ↔ F1）+ 明亮洁净一楼大厅
  // ------------------------------------------------------------
  const ELEV3_CX = 0;
  const ELEV3_CZ = B1_CABIN_Z;
  const ELEV3_W = CABIN_W;
  const ELEV3_D = CABIN_D;
  const ELEV3_H = CABIN_H;
  const ELEV3_B1_Y = 0.0;
  const ELEV3_F1_Y = F1_Y;
  const ELEV3_DOOR_OPEN_DIST = 2.02;
  const ELEV3_DOOR_TIME = 0.65;
  const ELEV3_RIDE_DURATION = 6.5;

  // 低锈蚀拉丝钢材质（电梯轿厢专用）
  function makeCleanPanelTexture(baseHex, seamHex, noiseAmp = 6, grid = 4) {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d');
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 512, 512);
    const step = 512 / grid;
    ctx.strokeStyle = seamHex;
    ctx.lineWidth = 2;
    for (let i = 0; i <= grid; i += 1) {
      const p = i * step;
      ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, 512); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(512, p); ctx.stroke();
    }
    const img = ctx.getImageData(0, 0, 512, 512);
    const d = img.data;
    const rng = hashSeed(`clean-${baseHex}-${grid}`);
    for (let i = 0; i < d.length; i += 4) {
      const n = (rng() - 0.5) * noiseAmp;
      d[i] = Math.max(0, Math.min(255, d[i] + n));
      d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
      d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
    }
    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 4;
    return tex;
  }

  const elevWallTex = makeCleanPanelTexture('#909aa4', '#6d7782', 8, 2);
  const elevWallMat = new THREE.MeshStandardMaterial({
    map: elevWallTex,
    roughness: 0.44,
    metalness: 0.56,
  });
  const elevFloorTex = makeCleanPanelTexture('#4a525a', '#353c44', 10, 4);
  const elevFloorTileMat = new THREE.MeshStandardMaterial({
    map: elevFloorTex,
    roughness: 0.52,
    metalness: 0.55,
  });
  function makeBrushedSteelTexture(baseHex, streakHex) {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d');
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 512, 512);
    const rng = hashSeed(`brushed-${baseHex}-${streakHex}`);
    // 竖向拉丝细纹（模拟厚重电梯不锈钢大钢板）
    for (let x = 0; x < 512; x += 1) {
      const a = 0.04 + rng() * 0.14;
      ctx.fillStyle = rng() > 0.45 ? streakHex : '#b9c4cf';
      ctx.globalAlpha = a;
      ctx.fillRect(x, 0, 1 + (rng() > 0.78 ? 1 : 0), 512);
    }
    ctx.globalAlpha = 1.0;
    const img = ctx.getImageData(0, 0, 512, 512);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const n = (rng() - 0.5) * 4;
      d[i] = Math.max(0, Math.min(255, d[i] + n));
      d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
      d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
    }
    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 4;
    return tex;
  }

  const elevTrimMat = new THREE.MeshStandardMaterial({
    color: 0xc2ccd6,
    roughness: 0.28,
    metalness: 0.82,
  });
  const elevDoorSteelTex = makeBrushedSteelTexture('#9aa6b2', '#7f8b96');
  const elevDoorSteelMat = new THREE.MeshStandardMaterial({
    map: elevDoorSteelTex,
    roughness: 0.34,
    metalness: 0.78,
  });
  const elevDoorInterlockMat = new THREE.MeshStandardMaterial({
    color: 0x7e8994,
    roughness: 0.38,
    metalness: 0.82,
  });
  const elevDoorSlitDarkMat = new THREE.MeshStandardMaterial({
    color: 0x050608,
    roughness: 0.96,
    metalness: 0.05,
  });

  // 精细化气闸门控开关共享贴图材质（正交生成的拉丝钛金属面板 + 发光青蓝掌纹触控垫）
  const switchTexLoader = new THREE.TextureLoader();
  const airlockSwitchPanelTex = switchTexLoader.load(airlockSwitchPanelUrl);
  airlockSwitchPanelTex.colorSpace = THREE.SRGBColorSpace;
  airlockSwitchPanelTex.anisotropy = 4;
  const airlockSwitchPadTex = switchTexLoader.load(airlockSwitchPadUrl);
  airlockSwitchPadTex.colorSpace = THREE.SRGBColorSpace;
  airlockSwitchPadTex.anisotropy = 4;
  const airlockSwitchPanelMat = new THREE.MeshStandardMaterial({
    map: airlockSwitchPanelTex,
    bumpMap: airlockSwitchPanelTex,
    bumpScale: 0.008,
    roughness: 0.38,
    metalness: 0.68,
  });
  const airlockSwitchPadMat = new THREE.MeshStandardMaterial({
    map: airlockSwitchPadTex,
    emissiveMap: airlockSwitchPadTex,
    emissive: 0x7ce6ff,
    emissiveIntensity: 0.9,
    roughness: 0.24,
    metalness: 0.35,
  });

  function buildDetailedAirlockSwitch({ name, pos, rotY, parent }) {
    const swGroup = new THREE.Group();
    swGroup.name = name;
    swGroup.position.set(...pos);
    swGroup.rotation.y = rotY;

    // 墙面安装钢法兰 + 4 颗六角内螺栓
    const flange = new THREE.Mesh(createBoxGeometryWithWorldUV(0.48, 0.62, 0.024, 0.8), darkSteelMat);
    flange.position.set(0, 1.30, 0.012);
    swGroup.add(flange);
    const boltGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.016, 6);
    boltGeo.rotateX(Math.PI / 2);
    for (const bx of [-0.205, 0.205]) {
      for (const by of [1.025, 1.575]) {
        const bolt = new THREE.Mesh(boltGeo, elevTrimMat);
        bolt.position.set(bx, by, 0.026);
        swGroup.add(bolt);
      }
    }

    // 机加工主壳体 + 一体式遮沿 + 两侧防撞护栏
    const housing = new THREE.Mesh(createBoxGeometryWithWorldUV(0.42, 0.54, 0.068, 0.8), elevDoorInterlockMat);
    housing.position.set(0, 1.31, 0.056);
    housing.castShadow = true;
    housing.receiveShadow = true;
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.436, 0.028, 0.064), elevDoorInterlockMat);
    visor.position.set(0, 1.584, 0.088);
    swGroup.add(housing, visor);
    for (const sx of [-0.214, 0.214]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.52, 0.036), elevTrimMat);
      rail.position.set(sx, 1.30, 0.096);
      swGroup.add(rail);
    }

    // 1:1 精细拉丝金属前面板（保持贴图原始比例不拉伸）
    const faceplate = new THREE.Mesh(new THREE.BoxGeometry(0.40, 0.40, 0.008), airlockSwitchPanelMat);
    faceplate.position.set(0, 1.26, 0.092);
    swGroup.add(faceplate);

    // 顶部嵌入式 3 段式状态 LED 指示灯组（闭门琥珀 / 运行青蓝 / 开门翠绿）
    const ledFrame = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.056, 0.014), elevDoorSlitDarkMat);
    ledFrame.position.set(0, 1.51, 0.095);
    swGroup.add(ledFrame);
    const swLedMat = new THREE.MeshStandardMaterial({
      color: 0xff8811,
      emissive: 0xff8811,
      emissiveIntensity: 1.8,
      roughness: 0.25,
    });
    for (const lx of [-0.092, 0, 0.092]) {
      const seg = new THREE.Mesh(new THREE.BoxGeometry(0.080, 0.028, 0.014), swLedMat);
      seg.position.set(lx, 1.51, 0.098);
      swGroup.add(seg);
    }

    // 中央内凹金属按钮底座框架 + 暗腔
    const collar = new THREE.Mesh(new THREE.BoxGeometry(0.206, 0.206, 0.020), elevTrimMat);
    collar.position.set(0, 1.26, 0.098);
    const cavity = new THREE.Mesh(new THREE.BoxGeometry(0.184, 0.184, 0.010), elevDoorSlitDarkMat);
    cavity.position.set(0, 1.26, 0.105);
    swGroup.add(collar, cavity);

    // 可按压发光掌纹触控垫（精确对齐面板中心安装槽）
    const swObj = new THREE.Group();
    swObj.position.set(0, 1.26, 0.112);
    const padBody = new THREE.Mesh(new THREE.BoxGeometry(0.172, 0.172, 0.022), darkSteelMat);
    const swCap = new THREE.Mesh(new THREE.BoxGeometry(0.168, 0.168, 0.010), airlockSwitchPadMat);
    swCap.position.z = 0.012;
    swObj.add(padBody, swCap);
    swGroup.add(swObj);

    // 底部防爆金属线管接头 + 通地护管与墙卡
    const gland = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.06, 10), elevTrimMat);
    gland.position.set(0, 1.01, 0.05);
    const conduit = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.020, 0.99, 10), darkSteelMat);
    conduit.position.set(0, 0.495, 0.04);
    swGroup.add(gland, conduit);
    for (const cy of [0.28, 0.72]) {
      const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.028, 0.048), elevTrimMat);
      clamp.position.set(0, cy, 0.036);
      swGroup.add(clamp);
    }

    parent.add(swGroup);
    return { swGroup, swObj, swCap, swLedMat };
  }
  const elevGlassMat = new THREE.MeshStandardMaterial({
    color: 0x9ec6e0,
    roughness: 0.14,
    metalness: 0.18,
    transparent: true,
    opacity: 0.26,
  });
  const elevShaftWallMat = new THREE.MeshStandardMaterial({
    color: 0x262d35,
    roughness: 0.82,
    metalness: 0.35,
  });
  const elevLightPanelMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xeaf4ff,
    emissiveIntensity: 1.85,
    roughness: 0.22,
  });

  // 出口气闸电梯侧口袋（拉丝钢洁净面，严格统一门洞 x ∈ [-2.00, +2.00]，z ∈ [-38.16, -37.58]）
  addBox('exit-pocket2-west-front', [6.0, 7.4, 0.08], [-5.0, 3.7, -38.12], elevWallMat, 3.2, { occlude: true, collide: true, isWall: true, castShadow: true });
  addBox('exit-pocket2-east-front', [6.0, 7.4, 0.08], [5.0, 3.7, -38.12], elevWallMat, 3.2, { occlude: true, collide: true, isWall: true, castShadow: true });
  // 紧贴大厅门扇（z ∈ [-37.97, -37.81]，饰条 ±0.095 → [-37.985, -37.795]）两侧的门洞密封条，留出 5mm 净隙零闪烁
  for (const [tagX, sx] of [['w', -1.979], ['e', 1.979]]) {
    addBox(`exit-pocket2-seal-${tagX}-n`, [0.038, 3.856, 0.088], [sx, 1.93, -38.034], elevTrimMat, 1.0, { collide: false, occlude: false });
    addBox(`exit-pocket2-seal-${tagX}-s`, [0.038, 3.856, 0.088], [sx, 1.93, -37.746], elevTrimMat, 1.0, { collide: false, occlude: false });
  }
  // 气闸与电梯轿厢地板间的 5.6cm 过渡门槛（微低 2mm、两端各留 2mm 净隙杜绝共面 Z-fighting）
  addBox('exit-elev3-sill', [4.2, 0.36, 0.056], [0, -0.182, -38.19], darkSteelMat, 1.4, { collide: true, shapeType: 'platform' });

  // 靠近电梯一侧的现代拉丝钛钢双开装甲门（严格嵌合门洞口袋零侧缝、零边缘 Z-fighting）
  function buildElevatorLobbyGate() {
    const gateZ = -37.89;
    const leafW = 2.12;
    const leafH = 3.854;
    const leafT = 0.16;
    const pivot = new THREE.Group();
    pivot.name = 'puzzle-exit-gate-2-pivot';
    pivot.position.set(0, 0, gateZ);
    puzzleGroup.add(pivot);

    const doorArmorMat = new THREE.MeshStandardMaterial({
      color: 0x6c7784,
      roughness: 0.36,
      metalness: 0.72,
    });
    const rubberSealMat = new THREE.MeshStandardMaterial({
      color: 0x1b2026,
      roughness: 0.9,
      metalness: 0.12,
    });
    const lobbyGlassMat = new THREE.MeshStandardMaterial({
      color: 0xaad4ec,
      emissive: 0x1d4054,
      emissiveIntensity: 0.25,
      roughness: 0.14,
      metalness: 0.22,
      transparent: true,
      opacity: 0.52,
    });

    const leaves = [];
    for (const side of [-1, 1]) {
      const baseX = side * (leafW / 2 + 0.002);
      const leaf = new THREE.Mesh(
        createBoxGeometryWithWorldUV(leafW, leafH, leafT, 1.8),
        doorArmorMat,
      );
      leaf.name = `puzzle-exit-gate-2-leaf-${side < 0 ? 'l' : 'r'}`;
      leaf.position.set(baseX, leafH / 2 + 0.003, 0);
      leaf.castShadow = true;
      leaf.receiveShadow = true;

      // 凹凸拉丝装甲横饰条
      for (const py of [0.32, 3.48]) {
        const trim = new THREE.Mesh(new THREE.BoxGeometry(leafW - 0.18, 0.08, leafT + 0.03), elevTrimMat);
        trim.position.set(0, py - leafH / 2, 0);
        leaf.add(trim);
      }
      // 竖长磨砂玻璃观察窗 + 银色窗框
      const winX = side * -0.52;
      const winFrame = new THREE.Mesh(new THREE.BoxGeometry(0.36, 1.74, leafT + 0.025), elevTrimMat);
      winFrame.position.set(winX, 0.20, 0);
      const winGlass = new THREE.Mesh(new THREE.BoxGeometry(0.26, 1.62, leafT + 0.04), lobbyGlassMat);
      winGlass.position.set(winX, 0.20, 0);
      // 不锈钢竖向把手
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 1.1, 10), elevTrimMat);
      handle.position.set(side * -0.84, -0.35, 0.12);
      leaf.add(winFrame, winGlass, handle);
      // 中心橡胶密封条仅挂在左门扇，杜绝两扇门闭合时共面 Z-fighting
      if (side === -1) {
        const seal = new THREE.Mesh(new THREE.BoxGeometry(0.044, leafH - 0.006, leafT + 0.014), rubberSealMat);
        seal.position.set(leafW / 2 - 0.019, 0, 0);
        leaf.add(seal);
      }

      pivot.add(leaf);
      occluders.push(leaf);
      leaves.push({ mesh: leaf, baseX, side });
    }

    // 门头拉丝钢罩与三态 LED 状态灯带（严格位于气闸侧 z = -37.55，不接触电梯轿厢）
    const transom = new THREE.Mesh(createBoxGeometryWithWorldUV(4.42, 0.32, 0.24, 1.6), elevTrimMat);
    transom.position.set(0, 3.96, 0.34);
    pivot.add(transom);
    const closedLedMat = new THREE.MeshStandardMaterial({ color: 0xffaa33, emissive: 0xff8811, emissiveIntensity: 2.1, roughness: 0.25 });
    const movingLedMat = new THREE.MeshStandardMaterial({ color: 0x44ddff, emissive: 0x22c8ff, emissiveIntensity: 0.1, roughness: 0.25 });
    const openLedMat = new THREE.MeshStandardMaterial({ color: 0x44f59e, emissive: 0x1ee082, emissiveIntensity: 0.1, roughness: 0.25 });
    for (const [lx, mat] of [[-0.52, closedLedMat], [0, movingLedMat], [0.52, openLedMat]]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.06, 0.04), mat);
      strip.position.set(lx, 3.96, 0.48);
      pivot.add(strip);
    }

    // 气闸东侧墙面精细机加工壁挂式门控开关（面朝 -X）
    const { swObj, swCap, swLedMat } = buildDetailedAirlockSwitch({
      name: 'puzzle-exit-gate-2-switch',
      pos: [2.92, 0.0, -36.5],
      rotY: -Math.PI / 2,
      parent: puzzleGroup,
    });

    const doorDef = {
      pivot,
      leaf: leaves[0].mesh,
      leaves,
      doubleLeaf: true,
      leafWidth: leafW,
      height: leafH,
      thickness: leafT,
      normalAxis: 'x',
      singleFace: -1,
      linkGroup: null,
      promptTag: 'DOOR',
      slideSpeed: 4.8,
      statusLights: {
        closed: closedLedMat,
        moving: movingLedMat,
        open: openLedMat,
        indicatorMat: swLedMat,
      },
      onCustomInteract: () => handleAirlockInnerInteract('B1'),
      isBusy: () => isFloorAirlockBusy('B1'),
      buttons: [
        {
          face: -1,
          object: swObj,
          cap: swCap,
          hand: 'left',
          pressAxis: 'z',
          pressSign: 1,
        },
      ],
    };
    doors.push(doorDef);
    return doorDef;
  }
  b1ElevDoorDef = buildElevatorLobbyGate();

  // 垂直井道外壳（严格位于轿厢与气闸外侧，消除任何重叠面 Z-fighting）
  const SHAFT_MIN_Y = -0.4;
  const SHAFT_MAX_Y = 20.6;
  const SHAFT_H = SHAFT_MAX_Y - SHAFT_MIN_Y;
  const SHAFT_MID_Y = (SHAFT_MIN_Y + SHAFT_MAX_Y) * 0.5;
  addBox('elev3-shaft-west', [0.3, SHAFT_H, 8.04], [-4.95, SHAFT_MID_Y, ELEV3_CZ], elevShaftWallMat, 3.2, { occlude: true, parent: elevRoomGroup });
  addBox('elev3-shaft-east', [0.3, SHAFT_H, 8.04], [4.95, SHAFT_MID_Y, ELEV3_CZ], elevShaftWallMat, 3.2, { occlude: true, parent: elevRoomGroup });
  addBox('elev3-shaft-south-upper', [9.6, SHAFT_MAX_Y - 7.4, 0.3], [0, (SHAFT_MAX_Y + 7.4) * 0.5, -38.01], elevShaftWallMat, 3.2, { occlude: true, parent: elevRoomGroup });
  const northLowerTopY = ELEV3_F1_Y - 0.42;
  addBox('elev3-shaft-north-lower', [9.6, northLowerTopY - SHAFT_MIN_Y, 0.3], [0, (northLowerTopY + SHAFT_MIN_Y) * 0.5, -46.39], elevShaftWallMat, 3.2, { occlude: true, parent: elevRoomGroup });
  addBox('elev3-shaft-top', [10.2, 0.4, 8.6], [0, SHAFT_MAX_Y + 0.2, ELEV3_CZ], elevShaftWallMat, 3.2, { occlude: true, parent: elevRoomGroup });

  // 井道两侧竖向导轨 & 水平层标指示条
  for (const sx of [-4.72, 4.72]) {
    addBox(`elev3-rail-${sx}`, [0.14, SHAFT_H, 0.16], [sx, SHAFT_MID_Y, ELEV3_CZ - 1.2], elevTrimMat, 1.0, { parent: elevRoomGroup });
    addBox(`elev3-rail2-${sx}`, [0.14, SHAFT_H, 0.16], [sx, SHAFT_MID_Y, ELEV3_CZ + 1.2], elevTrimMat, 1.0, { parent: elevRoomGroup });
  }
  for (let my = 1.6; my < SHAFT_MAX_Y - 0.8; my += 2.2) {
    const markerMat = my >= 13.0
      ? new THREE.MeshStandardMaterial({ color: 0xe6f6ff, emissive: 0x7cd8ff, emissiveIntensity: 0.9, roughness: 0.3 })
      : elevTrimMat;
    addBox(`elev3-shaft-rib-w-${my.toFixed(1)}`, [0.12, 0.12, 7.6], [-4.74, my, ELEV3_CZ], markerMat, 1.2, { parent: elevRoomGroup });
    addBox(`elev3-shaft-rib-e-${my.toFixed(1)}`, [0.12, 0.12, 7.6], [4.74, my, ELEV3_CZ], markerMat, 1.2, { parent: elevRoomGroup });
  }

  // 移动电梯轿厢（严格覆盖 z ∈ [-46.18, -38.18]，与气闸/F1 留出 2cm 净隙）
  const northLiftGroup = new THREE.Group();
  northLiftGroup.name = 'north-elevator-room-group';
  group.add(northLiftGroup);
  let activeLift = 'A';
  function buildLiftCabin(lift, cz, parent, mirrored = false) {
    const elevCarGroup = new THREE.Group();
    elevCarGroup.name = mirrored ? 'lift-B-cabin' : 'room3-elevator-cabin';
    elevCarGroup.position.set(ELEV3_CX, mirrored ? F1_Y : ELEV3_B1_Y, cz);
    elevCarGroup.rotation.y = mirrored ? Math.PI : 0;
    parent.add(elevCarGroup);
    if (mirrored) dynamicHideRoots.push(elevCarGroup);

    const elev3Kinematics = [];
    function addCarPart(name, size, localPos, mat, { collide = true, occlude = true, tileSize = 2.0, friction = 0.85 } = {}) {
      const mesh = new THREE.Mesh(createBoxGeometryWithWorldUV(size[0], size[1], size[2], tileSize), mat);
      mesh.name = mirrored ? `lift-B-${name.replace(/^elev3-/, '')}` : name;
      mesh.position.set(...localPos);
      mesh.receiveShadow = true;
      elevCarGroup.add(mesh);
      if (occlude) occluders.push(mesh);
      if (collide) {
        const kEntry = { object: mesh, size, friction };
        kinematicPlatforms.push(kEntry);
        elev3Kinematics.push(kEntry);
      }
      return mesh;
    }

    // 轿厢地板 + 顶棚（与墙体严格齐平不外凸）+ 侧墙（z ∈ [-3.76, +3.76] 不与前后门墙相交）
    const SIDE_WALL_D = 7.52;
    addCarPart('elev3-car-floor', [ELEV3_W, 0.4, ELEV3_D], [0, -0.2, 0], elevFloorTileMat, { tileSize: 2.0, friction: 0.95 });
    addCarPart('elev3-car-ceiling', [ELEV3_W, 0.36, ELEV3_D], [0, ELEV3_H + 0.18, 0], elevWallMat, { tileSize: 2.4 });
    addCarPart('elev3-car-east-wall', [0.35, ELEV3_H, SIDE_WALL_D], [ELEV3_W / 2 - 0.175, ELEV3_H / 2, 0], elevWallMat, { tileSize: 2.4 });
    // 西墙预留窄长观察窗
    addCarPart('elev3-car-west-bot', [0.35, 1.35, SIDE_WALL_D], [-ELEV3_W / 2 + 0.175, 0.675, 0], elevWallMat, { tileSize: 2.4 });
    addCarPart('elev3-car-west-top', [0.35, 1.65, SIDE_WALL_D], [-ELEV3_W / 2 + 0.175, 3.775, 0], elevWallMat, { tileSize: 2.4 });
    addCarPart('elev3-car-west-s', [0.35, 1.6, 1.96], [-ELEV3_W / 2 + 0.175, 2.15, 2.78], elevWallMat, { tileSize: 2.0 });
    addCarPart('elev3-car-west-n', [0.35, 1.6, 1.96], [-ELEV3_W / 2 + 0.175, 2.15, -2.78], elevWallMat, { tileSize: 2.0 });
    addCarPart('elev3-car-west-glass', [0.06, 1.6, 3.6], [-ELEV3_W / 2 + 0.175, 2.15, 0], elevGlassMat, { collide: true, occlude: true });

    // 扶手与防撞护条
    addCarPart('elev3-handrail-w', [0.06, 0.06, 6.2], [-ELEV3_W / 2 + 0.44, 0.96, 0], elevTrimMat, { collide: false, occlude: false }).castShadow = true;
    addCarPart('elev3-handrail-e', [0.06, 0.06, 3.2], [ELEV3_W / 2 - 0.44, 0.96, 1.6], elevTrimMat, { collide: false, occlude: false }).castShadow = true;
    addCarPart('elev3-kick-w', [0.04, 0.22, SIDE_WALL_D - 0.1], [-ELEV3_W / 2 + 0.37, 0.11, 0], elevTrimMat, { collide: false, occlude: false });
    addCarPart('elev3-kick-e', [0.04, 0.22, SIDE_WALL_D - 0.1], [ELEV3_W / 2 - 0.37, 0.11, 0], elevTrimMat, { collide: false, occlude: false });

    // 南/北门墙（总厚 0.24，严格位于 local z ∈ [±3.76, ±4.00]，内部预留 9.6cm 中空门槽供四扇钢板门收入墙内）
    for (const [tag, zSign] of [['south', 1], ['north', -1]]) {
      const zIn = zSign * 3.796;   // |z| ∈ [3.760, 3.832] 内墙皮 (0.072)
      const zMid = zSign * 3.880;  // |z| ∈ [3.832, 3.928] 门槽中心 (0.096 空腔)
      const zOut = zSign * 3.964;  // |z| ∈ [3.928, 4.000] 外墙皮 (0.072)
      // 两侧夹心门墙（内皮 + 外皮）
      addCarPart(`elev3-${tag}-wing-w-in`, [2.2, ELEV3_H, 0.072], [-3.1, ELEV3_H / 2, zIn], elevWallMat, { tileSize: 2.0 }).castShadow = true;
      addCarPart(`elev3-${tag}-wing-w-out`, [2.2, ELEV3_H, 0.072], [-3.1, ELEV3_H / 2, zOut], elevWallMat, { tileSize: 2.0 }).castShadow = true;
      addCarPart(`elev3-${tag}-wing-e-in`, [2.2, ELEV3_H, 0.072], [3.1, ELEV3_H / 2, zIn], elevWallMat, { tileSize: 2.0 }).castShadow = true;
      addCarPart(`elev3-${tag}-wing-e-out`, [2.2, ELEV3_H, 0.072], [3.1, ELEV3_H / 2, zOut], elevWallMat, { tileSize: 2.0 }).castShadow = true;
      // 门槽外端封板（|x| ∈ [4.12, 4.20]）
      addCarPart(`elev3-${tag}-pocket-cap-w`, [0.08, ELEV3_H, 0.096], [-4.16, ELEV3_H / 2, zMid], elevWallMat, { collide: false, occlude: false });
      addCarPart(`elev3-${tag}-pocket-cap-e`, [0.08, ELEV3_H, 0.096], [4.16, ELEV3_H / 2, zMid], elevWallMat, { collide: false, occlude: false });
      // 上方门楣（上部实心 y ∈ [3.842, 4.600] + 下沿内外唇边 y ∈ [3.800, 3.842]，门顶 4cm 嵌入墙槽零漏缝）
      addCarPart(`elev3-${tag}-lintel`, [4.0, ELEV3_H - 3.842, 0.24], [0, 3.842 + (ELEV3_H - 3.842) / 2, zMid], elevWallMat, { tileSize: 2.0 }).castShadow = true;
      addCarPart(`elev3-${tag}-lintel-lip-in`, [4.0, 0.042, 0.072], [0, 3.821, zIn], elevWallMat, { collide: false, occlude: false, tileSize: 2.0 });
      addCarPart(`elev3-${tag}-lintel-lip-out`, [4.0, 0.042, 0.072], [0, 3.821, zOut], elevWallMat, { collide: false, occlude: false, tileSize: 2.0 });
      // 分体门框护套（留出 |z| ∈ [3.832, 3.928] 门槽供钢板门滑入墙内，各留 2mm 净隙杜绝侧面闪烁）
      addCarPart(`elev3-${tag}-jamb-w-in`, [0.058, 3.796, 0.068], [-1.969, 1.898, zSign * 3.796], elevTrimMat, { collide: false, occlude: false });
      addCarPart(`elev3-${tag}-jamb-w-out`, [0.058, 3.796, 0.068], [-1.969, 1.898, zSign * 3.964], elevTrimMat, { collide: false, occlude: false });
      addCarPart(`elev3-${tag}-jamb-e-in`, [0.058, 3.796, 0.068], [1.969, 1.898, zSign * 3.796], elevTrimMat, { collide: false, occlude: false });
      addCarPart(`elev3-${tag}-jamb-e-out`, [0.058, 3.796, 0.068], [1.969, 1.898, zSign * 3.964], elevTrimMat, { collide: false, occlude: false });
    }

    // 四块厚重大钢板电梯门：完全嵌入墙体中空门槽（|z| = 3.880，两侧各留 4mm 净隙防 Z-fighting）+ 中间真实凹凸咬合结构 + 两条空心黑色细缝
    function createElevatorSteelDoor(name, side, zSign) {
      const H = 3.836;
      const D = 0.088;
      const doorGroup = new THREE.Group();
      doorGroup.name = mirrored ? `lift-B-${name.replace(/^elev3-/, '')}` : name;
      doorGroup.position.set(side * 1.02, H / 2 + 0.002, zSign * 3.880);

      const addLeafPart = (partName, w, h, d, lx, ly, lz, mat, { shadow = false, occlude = false } = {}) => {
        const mesh = new THREE.Mesh(createBoxGeometryWithWorldUV(w, h, d, 2.2), mat);
        mesh.name = partName;
        mesh.position.set(lx, ly, lz);
        mesh.castShadow = shadow;
        mesh.receiveShadow = shadow;
        doorGroup.add(mesh);
        if (occlude) occluders.push(mesh);
        return mesh;
      };

      if (side === -1) {
        // 左门（group x = -1.02，中线 x = 0 位于 lx = +1.02）
        // 主钢板：x ∈ [-2.040, -0.034]
        addLeafPart(`${name}-plate`, 2.006, H, D, -0.017, 0, 0, elevDoorSteelMat, { shadow: true, occlude: true });
        // 空心黑缝 #1 内凹底壁：x ∈ [-0.034, -0.020]（宽 1.4cm，深 2.8cm，双面均可见真实暗缝且 100% 遮光）
        addLeafPart(`${name}-slit-1`, 0.014, H, 0.032, 0.993, 0, 0, elevDoorSlitDarkMat);
        // 中间凹凸咬合“凸”钢脊：x ∈ [-0.020, +0.020]（宽 4.0cm，厚 8.4cm）
        addLeafPart(`${name}-tongue-spine`, 0.040, H, 0.084, 1.020, 0, 0, elevDoorInterlockMat, { shadow: true, occlude: true });
        // 空心黑缝 #2 内凹颈部：x ∈ [+0.020, +0.034]（宽 1.4cm，深 2.8cm）
        addLeafPart(`${name}-slit-2`, 0.014, H, 0.032, 1.047, 0, 0, elevDoorSlitDarkMat);
        // 凸出咬合榫舌（关门插入右门凹槽，开门时可见完整机加工钢榫）：x ∈ [+0.034, +0.056]
        addLeafPart(`${name}-tongue-tenon`, 0.022, 3.80, 0.028, 1.065, 0, 0, elevDoorInterlockMat, { shadow: true });
      } else {
        // 右门（group x = +1.02，中线 x = 0 位于 lx = -1.02）
        // 主钢板：x ∈ [+0.064, +2.040]
        addLeafPart(`${name}-plate`, 1.976, H, D, 0.032, 0, 0, elevDoorSteelMat, { shadow: true, occlude: true });
        // “凹”槽前后钢翼：x ∈ [+0.034, +0.064]（内腔 z ∈ [-0.019, +0.019]，与左门榫舌留 5mm 净隙零穿模）
        addLeafPart(`${name}-groove-f`, 0.030, H, 0.025, -0.971, 0, 0.0315, elevDoorSteelMat, { shadow: true, occlude: true });
        addLeafPart(`${name}-groove-b`, 0.030, H, 0.025, -0.971, 0, -0.0315, elevDoorSteelMat, { shadow: true, occlude: true });
        // 凹槽暗色底挡：x ∈ [+0.058, +0.064]
        addLeafPart(`${name}-groove-back`, 0.006, 3.80, 0.036, -0.959, 0, 0, elevDoorSlitDarkMat);
      }

      elevCarGroup.add(doorGroup);
      const kEntry = { object: doorGroup, size: [2.04, H, D], friction: 0.85 };
      kinematicPlatforms.push(kEntry);
      elev3Kinematics.push(kEntry);
      dynamicHideRoots.push(doorGroup);
      dynamicObbSources.push({
        object: doorGroup,
        halfExtents: [1.02, H / 2, D / 2],
        label: name,
      });
      return doorGroup;
    }

    const elevSouthDoorL = createElevatorSteelDoor('elev3-door-s-l', -1, 1);
    const elevSouthDoorR = createElevatorSteelDoor('elev3-door-s-r', 1, 1);
    const elevNorthDoorL = createElevatorSteelDoor('elev3-door-n-l', -1, -1);
    const elevNorthDoorR = createElevatorSteelDoor('elev3-door-n-r', 1, -1);

    // 电梯内唯一嵌入式平齐顶灯（零凸出、零虚空光源）
    addCarPart('elev3-ceil-lamp-bezel', [3.4, 0.03, 1.4], [0, ELEV3_H + 0.007, 0], elevTrimMat, { collide: false, occlude: false });
    addCarPart('elev3-ceil-lamp-diffuser', [3.1, 0.02, 1.1], [0, ELEV3_H + 0.001, 0], elevLightPanelMat, { collide: false, occlude: false });
    const elevCarSpot = new THREE.SpotLight(0xf2f8ff, 92, 12.5, Math.PI / 2.2, 0.45, 1.35);
    elevCarSpot.position.set(ELEV3_CX, elevCarGroup.position.y + ELEV3_H - 0.12, cz);
    elevCarSpot.target.position.set(ELEV3_CX, elevCarGroup.position.y, cz);
    elevCarSpot.castShadow = false;
    elevCarSpot.shadow.mapSize.set(1024, 1024);
    elevCarSpot.shadow.camera.near = 0.4;
    elevCarSpot.shadow.camera.far = 12.5;
    elevCarSpot.shadow.bias = -0.0002;
    elevCarSpot.shadow.normalBias = 0.005;
    elevCarSpot.shadow.autoUpdate = false;
    elevCarSpot.shadow.needsUpdate = false;
    puzzleLightsGroup.add(elevCarSpot, elevCarSpot.target);
    if (mirrored) hybridLights.push({
      light: elevCarSpot, near: 0.35, far: 12.5, bias: 0.0004, normalBias: 0.02, sourceRadius: 0.18,
      movingGroup: elevCarGroup, isDynamicLight: true, roomZone: 'f1', label: 'lift-b-car-spot',
    });
    else hybridLights.push({
      light: elevCarSpot,
      near: 0.35,
      far: 12.5,
      bias: 0.0004,
      normalBias: 0.02,
      sourceRadius: 0.18,
      bakeIntensity: 92,
      movingGroup: elevCarGroup,
      isElevatorLight: true,
      roomZone: 'elevator',
      label: 'elev-car-spot',
    });

    // 轿厢内楼层选层控制台（东侧内墙，面朝 -X，碰撞体严格后撤以免阻挡手指触控）
    const elevConsoleGroup = new THREE.Group();
    elevConsoleGroup.name = 'elev3-floor-console';
    elevConsoleGroup.position.set(3.74, 0.0, -1.4);
    elevConsoleGroup.rotation.y = -Math.PI / 2;
    const ecPedestal = new THREE.Mesh(createBoxGeometryWithWorldUV(0.28, 1.0, 0.22, 0.8), elevWallMat);
    ecPedestal.position.set(0, 0.5, -0.06);
    ecPedestal.castShadow = true;
    const ecBox = new THREE.Mesh(createBoxGeometryWithWorldUV(0.42, 0.56, 0.22, 0.7), elevTrimMat);
    ecBox.position.set(0, 1.26, 0.02);
    ecBox.castShadow = true;
    const ecScreenMat = new THREE.MeshStandardMaterial({ color: 0x0b202b, emissive: 0x26b6d8, emissiveIntensity: 1.0, roughness: 0.25 });
    const ecScreen = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.14, 0.02), ecScreenMat);
    ecScreen.position.set(0, 1.43, 0.135);
    elevConsoleGroup.add(ecPedestal, ecBox, ecScreen);
    for (let bi = 0; bi < 5; bi += 1) {
      const fBtn = new THREE.Mesh(
        new THREE.BoxGeometry(0.22, 0.044, 0.026),
        new THREE.MeshStandardMaterial({
          color: bi >= 3 ? 0x2a667a : 0x5c3636,
          emissive: bi >= 3 ? 0x1d88a8 : 0x5c1a1a,
          emissiveIntensity: bi === 4 ? 1.1 : 0.35,
          roughness: 0.3,
        }),
      );
      fBtn.position.set(0, 1.31 - bi * 0.062, 0.135);
      elevConsoleGroup.add(fBtn);
    }
    const ecTriggerObj = new THREE.Group();
    ecTriggerObj.name = 'elev3-console-trigger';
    ecTriggerObj.position.set(0, 1.24, 0.16);
    const ecTriggerCap = new THREE.Mesh(
      new THREE.BoxGeometry(0.34, 0.30, 0.08),
      new THREE.MeshStandardMaterial({ color: 0x1c4a58, emissive: 0x35c8eb, emissiveIntensity: 0.4, transparent: true, opacity: 0.28 }),
    );
    ecTriggerObj.add(ecTriggerCap);
    elevConsoleGroup.add(ecTriggerObj);
    elevCarGroup.add(elevConsoleGroup);
    // 碰撞箱后撤至东墙侧 [3.72, 3.86]，触控盒前缘在 3.54（留足 18cm 净空避免手臂悬空卡停）
    const ecColliderObj = new THREE.Group();
    ecColliderObj.position.set(3.79, 0.72, -1.4);
    elevCarGroup.add(ecColliderObj);
    const ecKinematic = { object: ecColliderObj, size: [0.14, 1.44, 0.40], friction: 0.6 };
    kinematicPlatforms.push(ecKinematic);
    elev3Kinematics.push(ecKinematic);

    const elevConsoleDoor = {
      pivot: elevConsoleGroup,
      leaf: ecTriggerCap,
      isKeypad: true,
      promptTag: 'LIFT',
      normalAxis: 'x',
      singleFace: mirrored ? 1 : -1,
      onInteract() {
        activeLift = lift;
        helpers.onOpenElevator?.();
      },
      buttons: [
        {
          face: mirrored ? 1 : -1,
          object: ecTriggerObj,
          cap: ecTriggerCap,
          hand: 'left',
          pressAxis: 'z',
          pressSign: 1,
        },
      ],
    };
    doors.push(elevConsoleDoor);
    const display = document.createElement('canvas');
    display.width = 256;
    display.height = 112;
    const displayTexture = new THREE.CanvasTexture(display);
    displayTexture.colorSpace = THREE.SRGBColorSpace;
    ecScreenMat.color.setHex(0xffffff);
    ecScreenMat.map = displayTexture;
    ecScreenMat.emissive.setHex(0x68b5c7);
    ecScreenMat.emissiveMap = displayTexture;
    let lastLabel;
    function setDisplay(label) {
      if (label === lastLabel) return;
      lastLabel = label;
      const ctx = display.getContext('2d');
      ctx.fillStyle = '#091d27';
      ctx.fillRect(0, 0, 256, 112);
      ctx.fillStyle = '#a3e8ef';
      ctx.font = '20px monospace';
      ctx.fillText(`LIFT ${lift}  /  LEVEL`, 12, 29);
      ctx.font = 'bold 45px monospace';
      ctx.fillText(label, 12, 86);
      displayTexture.needsUpdate = true;
    }
    setDisplay(mirrored ? 'F1' : 'B1');
    return { elevCarGroup, elev3Kinematics, elevCarSpot, elevConsoleDoor,
      elevSouthDoorL, elevSouthDoorR, elevNorthDoorL, elevNorthDoorR, setDisplay };
  }
  const liftA = buildLiftCabin('A', ELEV3_CZ, elevRoomGroup);
  const liftB = buildLiftCabin('B', NORTH_CABIN_Z, northLiftGroup, true);
  const { elevCarGroup, elev3Kinematics, elevCarSpot, elevConsoleDoor,
    elevSouthDoorL, elevSouthDoorR, elevNorthDoorL, elevNorthDoorR } = liftA;

  // Enclose the viewing window and the north cabin's vertical travel.
  for (const sx of [-1, 1]) {
    addBox(`lift-b-shaft-wall-${sx}`, [0.36, 19.8, 8.8], [sx * 4.8, 8.7, NORTH_CABIN_Z], elevWallMat, 2.4,
      { collide: true, occlude: true, parent: northLiftGroup });
    addBox(`lift-b-shaft-rail-${sx}`, [0.15, 19.6, 0.16], [sx * 4.58, 8.6, NORTH_CABIN_Z], elevTrimMat, 1.0, { parent: northLiftGroup });
    for (let y = 1.25; y < 18; y += 2.1) {
      addBox(`lift-b-shaft-marker-${sx}-${y}`, [0.05, 0.12, 4.8], [sx * 4.56, y, NORTH_CABIN_Z], elevLightPanelMat, 2.4,
        { parent: northLiftGroup });
    }
  }
  // Split the north shaft rear wall vertically so B1 opens cleanly into the B1 north airlock (y ∈ [0, 4.4]).
  addBox('lift-b-shaft-wall-rear-upper', [9.2, 14.18, 0.36], [0, 11.51, NORTH_CABIN_Z - 4.33], elevWallMat, 2.4,
    { collide: true, occlude: true, parent: northLiftGroup });
  addBox('lift-b-shaft-wall-rear-lower', [9.2, 1.18, 0.36], [0, -0.61, NORTH_CABIN_Z - 4.33], elevWallMat, 2.4,
    { collide: true, occlude: true, parent: northLiftGroup });
  // Keep the full-width north shaft door aperture clear at both F1 and B1.
  for (const sx of [-1, 1]) {
    addBox(`lift-b-shaft-front-wing-${sx}`, [3.0, 15.2, 0.36],
      [sx * 3.1, 6.14, NORTH_CABIN_Z + 4.24], elevWallMat, 2.4,
      { collide: true, occlude: true, parent: northLiftGroup });
  }
  // The old y=14.02 placement intruded into the F1 doorway at floor level.
  // Keep the lintel above the full 3.854m door aperture instead.
  addBox('lift-b-shaft-front-lintel', [4.0, 0.55, 0.36], [0, 18.16, NORTH_CABIN_Z + 4.24],
    elevWallMat, 2.4, { collide: true, occlude: true, parent: northLiftGroup });
  addBox('lift-b-shaft-roof', [9.2, 0.32, 8.8], [0, 19, NORTH_CABIN_Z], elevWallMat, 2.4,
    { collide: true, occlude: true, parent: northLiftGroup });



  // ------------------------------------------------------------
  // 5C. F1 工业控制中庭。保留气闸、电梯接口和 14m 标高。
  // ------------------------------------------------------------
  // F1 uses a brighter, polymer-clad finish while leaving B1 materials untouched.
  function f1Pbr(preset, color, roughness, metalness) {
    const mat = createRobotPbrMaterial(preset);
    mat.color.setHex(color);
    mat.roughness = mat.roughnessMap && preset.startsWith('f1') ? 1.0 : roughness;
    mat.metalness = metalness;
    return mat;
  }
  const f1FloorMat = f1Pbr('f1CleanResin', 0xf6f8fa, 1, 0.01);
  const f1WallMat = f1Pbr('f1WhitePolymer', 0xffffff, 1, 0.02);
  const f1TrimMat = f1Pbr('trimSteel', 0x66747e, 0.64, 0.68);
  const f1FrameMat = f1Pbr('f1WhitePolymer', 0xe9eef2, 1, 0.02);
  const f1EquipmentMat = f1Pbr('f1LightEquipment', 0xf5f7fa, 1, 0.02);
  const f1AccentMat = f1Pbr('armOchre', 0xb99a63, 0.82, 0.35);
  const f1SkylightMat = new THREE.MeshStandardMaterial({
    color: 0xf4faff,
    emissive: 0xeaf6ff,
    emissiveIntensity: 3.4,
    roughness: 0.22,
    toneMapped: false,
  });
  const f1IndicatorMat = new THREE.MeshStandardMaterial({
    color: 0x31535a,
    emissive: 0x61b9c2,
    emissiveIntensity: 0.38,
    roughness: 0.65,
  });

  // 外侧红色圆按钮立柱控制台（供 F1 大厅外侧气闸门使用，与房间 1/2 外侧红按钮样式一致）
  function buildRedPedestalSwitch({ name, pos, rotY, parent, statusLights }) {
    const swGroup = new THREE.Group();
    swGroup.name = name;
    swGroup.position.set(...pos);
    swGroup.rotation.y = rotY;

    const basePlate = new THREE.Mesh(createBoxGeometryWithWorldUV(0.46, 0.08, 0.36, 0.8), darkSteelMat);
    basePlate.position.set(0, 0.04, 0);
    const column = new THREE.Mesh(createBoxGeometryWithWorldUV(0.24, 1.0, 0.22, 0.8), elevDoorInterlockMat);
    column.position.set(0, 0.56, 0);
    column.castShadow = true;
    column.receiveShadow = true;

    const housing = new THREE.Mesh(createBoxGeometryWithWorldUV(0.38, 0.44, 0.24, 0.7), darkSteelMat);
    housing.position.set(0, 1.26, 0);
    housing.castShadow = true;
    housing.receiveShadow = true;
    occluders.push(housing);

    const visor = new THREE.Mesh(createBoxGeometryWithWorldUV(0.42, 0.035, 0.3, 0.6), elevTrimMat);
    visor.position.set(0, 1.49, 0.05);
    visor.rotation.x = 0.18;
    swGroup.add(basePlate, column, housing, visor);

    for (const sx of [-0.2, 0.2]) {
      const cheek = new THREE.Mesh(createBoxGeometryWithWorldUV(0.028, 0.42, 0.22, 0.5), elevDoorInterlockMat);
      cheek.position.set(sx, 1.26, 0.04);
      swGroup.add(cheek);
    }

    const hazard = new THREE.Mesh(createBoxGeometryWithWorldUV(0.36, 0.042, 0.022, 0.4), ochreMat);
    hazard.position.set(0, 1.075, 0.12);
    swGroup.add(hazard);

    const rGeo = createSocketRivetGeometry(0.013, 0.006, 0.012, 12);
    for (const [rx, ry] of [[-0.155, 1.44], [0.155, 1.44], [-0.155, 1.12], [0.155, 1.12]]) {
      const riv = new THREE.Mesh(rGeo, rivetMat);
      riv.rotation.x = Math.PI / 2;
      riv.position.set(rx, ry, 0.124);
      swGroup.add(riv);
    }

    for (const [idx, key] of ['closed', 'moving', 'open'].entries()) {
      const ledFrame = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.036, 0.018), elevTrimMat);
      ledFrame.position.set((idx - 1) * 0.092, 1.41, 0.122);
      const ledLens = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.022, 0.014), statusLights[key]);
      ledLens.position.set((idx - 1) * 0.092, 1.41, 0.13);
      swGroup.add(ledFrame, ledLens);
    }

    const knobBase = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.024, 12), elevTrimMat);
    knobBase.rotation.z = Math.PI / 2;
    knobBase.position.set(0.215, 1.24, 0.02);
    const knobBar = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.018, 0.052), ochreMat);
    knobBar.position.set(0.23, 1.24, 0.02);
    swGroup.add(knobBase, knobBar);

    const swObj = new THREE.Group();
    swObj.name = `${name}-button`;
    swObj.position.set(0, 1.25, 0.13);
    const bezelOuter = new THREE.Mesh(new THREE.CylinderGeometry(0.092, 0.102, 0.032, 24), elevDoorInterlockMat);
    bezelOuter.rotation.x = Math.PI / 2;
    bezelOuter.position.z = 0.012;
    const bezelGuard = new THREE.Mesh(new THREE.TorusGeometry(0.088, 0.014, 10, 24), elevTrimMat);
    bezelGuard.position.z = 0.028;
    swObj.add(bezelOuter, bezelGuard);

    const swCap = new THREE.Group();
    swCap.name = `${name}-button-cap`;
    swCap.position.set(0, 0, 0.038);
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
    swCap.add(capNeck, capBody, capDome, capRing);
    swObj.add(swCap);
    swGroup.add(swObj);

    // 碰撞箱后撤至按钮面后方，防止机械臂触碰前被提前阻挡
    addColliderBox([pos[0], pos[1] + 0.72, pos[2] - 0.14 * Math.cos(rotY)], [0.38, 1.44, 0.24]);
    parent.add(swGroup);
    return { swGroup, swObj, swCap, swLedMat: null };
  }

  // 辅助构建洁净现代气闸双开门（F1 气闸两侧共用）
  function buildCleanAirlockDoor({
    name,
    gateZ,
    transomZ,
    transomY = 4.04,
    transomFacingZ = -1,
    switchPos,
    switchRotY,
    switchStyle = 'pad',
    normalAxis,
    singleFace,
    onCustomInteract,
    isBusy,
    baseY = F1_Y,
    doorParent = f1AirlockGroup,
    switchParent = f1Group,
    armorMat = f1EquipmentMat,
    trimMat = f1TrimMat,
  }) {
    const leafW = 2.12;
    const leafH = 3.854;
    const leafT = 0.16;
    const pivot = new THREE.Group();
    pivot.name = `${name}-pivot`;
    pivot.position.set(0, baseY, gateZ);
    doorParent.add(pivot);

    const doorArmorMat = armorMat;
    const rubberSealMat = new THREE.MeshStandardMaterial({
      color: 0x1b2026,
      roughness: 0.9,
      metalness: 0.12,
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0xcbd1d5,
      roughness: 0.34,
      metalness: 0.04,
      transparent: true,
      opacity: 0.2,
    });

    const leaves = [];
    for (const side of [-1, 1]) {
      const baseX = side * (leafW / 2 + 0.002);
      const leaf = new THREE.Mesh(
        createBoxGeometryWithWorldUV(leafW, leafH, leafT, 1.8),
        doorArmorMat,
      );
      leaf.name = `${name}-leaf-${side < 0 ? 'l' : 'r'}`;
      leaf.position.set(baseX, leafH / 2 + 0.003, 0);
      leaf.castShadow = true;
      leaf.receiveShadow = true;
      for (const py of [0.32, 3.48]) {
        const trim = new THREE.Mesh(new THREE.BoxGeometry(leafW - 0.18, 0.08, leafT + 0.024), trimMat);
        trim.position.set(0, py - leafH / 2, 0);
        leaf.add(trim);
      }
      const winX = side * -0.52;
      const winFrame = new THREE.Mesh(new THREE.BoxGeometry(0.36, 1.74, leafT + 0.036), trimMat);
      winFrame.position.set(winX, 0.20, 0);
      const winGlass = new THREE.Mesh(new THREE.BoxGeometry(0.26, 1.62, leafT + 0.044), glassMat);
      winGlass.position.set(winX, 0.20, 0);
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.1, 10), trimMat);
      handle.position.set(side * -0.84, -0.35, -0.104);
      leaf.add(winFrame, winGlass, handle);
      if (side === -1) {
        const seal = new THREE.Mesh(new THREE.BoxGeometry(0.044, leafH - 0.006, leafT + 0.014), rubberSealMat);
        seal.position.set(leafW / 2 - 0.019, 0, 0);
        leaf.add(seal);
      }
      pivot.add(leaf);
      occluders.push(leaf);
      leaves.push({ mesh: leaf, baseX, side });
      dynamicHideRoots.push(leaf);
      dynamicObbSources.push({
        object: leaf,
        halfExtents: [leafW / 2, leafH / 2, leafT / 2],
        label: leaf.name,
      });
    }

    const transomLocalZ = transomZ - gateZ;
    const transom = new THREE.Mesh(createBoxGeometryWithWorldUV(4.42, 0.28, 0.14, 1.6), trimMat);
    transom.position.set(0, transomY, transomLocalZ);
    pivot.add(transom);
    const closedLedMat = new THREE.MeshStandardMaterial({ color: 0xffaa33, emissive: 0xff8811, emissiveIntensity: 2.1, roughness: 0.25 });
    const movingLedMat = new THREE.MeshStandardMaterial({ color: 0x44ddff, emissive: 0x22c8ff, emissiveIntensity: 0.1, roughness: 0.25 });
    const openLedMat = new THREE.MeshStandardMaterial({ color: 0x44f59e, emissive: 0x1ee082, emissiveIntensity: 0.1, roughness: 0.25 });
    for (const [lx, mat] of [[-0.52, closedLedMat], [0, movingLedMat], [0.52, openLedMat]]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.06, 0.04), mat);
      strip.position.set(lx, transomY, transomLocalZ + transomFacingZ * 0.092);
      pivot.add(strip);
    }

    const { swObj, swCap, swLedMat } = switchStyle === 'red-pedestal'
      ? buildRedPedestalSwitch({
        name: `${name}-switch`,
        pos: switchPos,
        rotY: switchRotY,
        parent: switchParent,
        statusLights: {
          closed: closedLedMat,
          moving: movingLedMat,
          open: openLedMat,
        },
      })
      : buildDetailedAirlockSwitch({
        name: `${name}-switch`,
        pos: switchPos,
        rotY: switchRotY,
        parent: doorParent,
      });

    const doorDef = {
      pivot,
      leaf: leaves[0].mesh,
      leaves,
      doubleLeaf: true,
      leafWidth: leafW,
      height: leafH,
      thickness: leafT,
      normalAxis,
      singleFace,
      linkGroup: null,
      promptTag: 'DOOR',
      slideSpeed: 4.8,
      statusLights: {
        closed: closedLedMat,
        moving: movingLedMat,
        open: openLedMat,
        ...(swLedMat ? { indicatorMat: swLedMat } : {}),
      },
      onCustomInteract,
      isBusy,
      buttons: [
        {
          face: singleFace,
          object: swObj,
          cap: swCap,
          hand: 'left',
          pressAxis: 'z',
          pressSign: 1,
        },
      ],
    };
    doors.push(doorDef);
    return doorDef;
  }

  const f1Spots = [];
  function buildF1Airlock(floorId, north) {
    const mapZ = (z) => north ? F1_MIN_Z + F1_MAX_Z - z : z;
    const airlockBox = (name, size, [x, y, z], mat, tile, opts) =>
      addBox(north ? `${name}-north` : name, size, [x, y, mapZ(z)], mat, tile, opts);
    const addGate = (def) => buildCleanAirlockDoor({
      ...def,
      name: north ? `${def.name}-north` : def.name,
      gateZ: mapZ(def.gateZ),
      transomZ: mapZ(def.transomZ),
      transomFacingZ: north ? -def.transomFacingZ : def.transomFacingZ,
      switchPos: [def.switchPos[0], def.switchPos[1], mapZ(def.switchPos[2])],
      switchRotY: north && def.normalAxis === 'z' ? Math.PI - def.switchRotY : def.switchRotY,
      singleFace: north && def.normalAxis === 'z' ? -def.singleFace : def.singleFace,
    });
    // A 4mm flush sill bridges the 2cm visual seam without a raised collider.
    airlockBox('f1-elev3-sill', [4.2, 0.004, 0.04], [0, F1_Y - 0.001, -46.23], f1TrimMat, 1.4, { collide: true, shapeType: 'platform', parent: f1AirlockGroup });
    airlockBox('f1-airlock-floor', [6.0, 0.4, F1_AIRLOCK_D], [0, F1_Y - 0.2, -48.53], f1FloorMat, 2.4, { occlude: true, collide: true, shapeType: 'platform', parent: f1AirlockGroup });
    airlockBox('f1-airlock-ceiling', [6.4, 0.4, 3.416], [0, F1_Y + 4.6, -48.55], f1WallMat, 2.4, { occlude: true, isWall: true, parent: f1AirlockGroup });
    airlockBox('f1-airlock-wall-west', [0.4, 4.4, 3.416], [-3.2, F1_Y + 2.2, -48.55], f1WallMat, 2.4, { occlude: true, collide: true, isWall: true, parent: f1AirlockGroup });
    airlockBox('f1-airlock-wall-east', [0.4, 4.4, 3.416], [3.2, F1_Y + 2.2, -48.55], f1WallMat, 2.4, { occlude: true, collide: true, isWall: true, parent: f1AirlockGroup });

    // F1 电梯侧门洞口袋（z ≈ -46.55；密封条与门饰条 ±0.095 及墙皮 ±2.00 留足净隙零 Z-fighting）
    airlockBox('f1-pocket1-west-s', [3.4, 4.4, 0.08], [-3.7, F1_Y + 2.2, -46.32], f1WallMat, 2.4, { occlude: true, collide: true, isWall: true, parent: f1AirlockGroup });
    airlockBox('f1-pocket1-east-s', [3.4, 4.4, 0.08], [3.7, F1_Y + 2.2, -46.32], f1WallMat, 2.4, { occlude: true, collide: true, isWall: true, parent: f1AirlockGroup });
    airlockBox('f1-pocket1-west-n', [3.4, 4.4, 0.10], [-3.7, F1_Y + 2.2, -46.79], f1WallMat, 2.4, { occlude: true, collide: true, isWall: true, parent: f1AirlockGroup });
    airlockBox('f1-pocket1-east-n', [3.4, 4.4, 0.10], [3.7, F1_Y + 2.2, -46.79], f1WallMat, 2.4, { occlude: true, collide: true, isWall: true, parent: f1AirlockGroup });
    airlockBox('f1-pocket1-lintel', [4.0, 0.54, 0.56], [0, F1_Y + 4.13, -46.56], f1WallMat, 2.4, { occlude: true, collide: true, isWall: true, parent: f1AirlockGroup });
    for (const [tagX, sx] of [['w', -1.979], ['e', 1.979]]) {
      airlockBox(`f1-pocket1-seal-${tagX}-s`, [0.038, 3.854, 0.082], [sx, F1_Y + 1.93, -46.403], f1TrimMat, 1.0, { collide: true, occlude: false, parent: f1AirlockGroup });
      airlockBox(`f1-pocket1-seal-${tagX}-n`, [0.038, 3.854, 0.056], [sx, F1_Y + 1.93, -46.710], f1TrimMat, 1.0, { collide: true, occlude: false, parent: f1AirlockGroup });
    }

    // F1 大厅侧门洞口袋（z ≈ -50.54）
    airlockBox('f1-pocket2-west-s', [3.4, 4.4, 0.10], [-3.7, F1_Y + 2.2, -50.31], f1WallMat, 2.4, { occlude: true, collide: true, isWall: true, parent: f1AirlockGroup });
    airlockBox('f1-pocket2-east-s', [3.4, 4.4, 0.10], [3.7, F1_Y + 2.2, -50.31], f1WallMat, 2.4, { occlude: true, collide: true, isWall: true, parent: f1AirlockGroup });
    airlockBox('f1-pocket2-lintel', [4.0, 0.54, 0.10], [0, F1_Y + 4.13, -50.31], f1WallMat, 2.4, { occlude: true, collide: true, isWall: true, parent: f1AirlockGroup });
    for (const [tagX, sx] of [['w', -1.979], ['e', 1.979]]) {
      airlockBox(`f1-pocket2-seal-${tagX}-s`, [0.038, 3.854, 0.072], [sx, F1_Y + 1.93, -50.398], f1TrimMat, 1.0, { collide: true, occlude: false, parent: f1AirlockGroup });
      airlockBox(`f1-pocket2-seal-${tagX}-n`, [0.038, 3.854, 0.024], [sx, F1_Y + 1.93, -50.686], f1TrimMat, 1.0, { collide: true, occlude: false, parent: f1AirlockGroup });
    }

    const elevDoor = addGate({
      name: 'f1-airlock-gate-elev',
      gateZ: -46.55,
      transomZ: -46.914,
      transomY: 4.04,
      transomFacingZ: -1,
      switchPos: [2.92, F1_Y, -47.90],
      switchRotY: -Math.PI / 2,
      switchStyle: 'pad',
      normalAxis: 'x',
      singleFace: -1,
      onCustomInteract: () => { activeLift = north ? 'B' : 'A'; handleAirlockInnerInteract(floorId); },
      isBusy: () => isFloorAirlockBusy(floorId),
    });
    const outerDoor = addGate({
      name: 'f1-airlock-gate-hall',
      gateZ: -50.54,
      transomZ: -50.894,
      transomY: 4.14,
      transomFacingZ: -1,
      switchPos: [-2.85, F1_Y, -51.30],
      switchRotY: Math.PI,
      switchStyle: 'red-pedestal',
      normalAxis: 'z',
      singleFace: -1,
      onCustomInteract: () => { activeLift = north ? 'B' : 'A'; handleAirlockOuterInteract(floorId); },
      isBusy: () => isFloorAirlockBusy(floorId),
    });

    // Keep the existing six upper-floor light slots, with matched bake/runtime powers.
    airlockBox('f1-airlock-lamp-trim', [2.4, 0.03, 1.0], [0, F1_Y + 4.374, -48.55], f1TrimMat, 1.6, { parent: f1AirlockGroup });
    airlockBox('f1-airlock-lamp-diffuser', [2.2, 0.02, 0.8], [0, F1_Y + 4.348, -48.55], f1SkylightMat, 1.6, { parent: f1AirlockGroup });
    const f1AirlockSpot = new THREE.SpotLight(0xe3f0f6, 0, 8.5, Math.PI / 3.2, 0.65, 1.0);
    f1AirlockSpot.position.set(0, F1_Y + 4.28, mapZ(-48.55));
    f1AirlockSpot.target.position.set(0, F1_Y, mapZ(-48.55));
    puzzleLightsGroup.add(f1AirlockSpot, f1AirlockSpot.target);
    f1Spots.push({ light: f1AirlockSpot, intensity: 24 });
    hybridLights.push({
      light: f1AirlockSpot,
      near: 0.3,
      far: 8.5,
      bias: 0.0005,
      normalBias: 0.03,
      sourceRadius: 0.24,
      bakeIntensity: 24,
      roomZone: 'f1',
      label: `f1-airlock-spot-${floorId}`,
    });

    // Retain the 20mm floor reveal and separate the coplanar trims by 4mm.
    const skirtTop = 0.42, skirtBottom = 0.02;
    const ribBottom = skirtTop + 0.004, ribTop = 4.0;
    for (const sx of [-1, 1]) {
      airlockBox(`f1-airlock-skirt-${sx}`, [0.10, skirtTop - skirtBottom, 3.32], [sx * 2.94, F1_Y + (skirtTop + skirtBottom) / 2, -48.55], f1FrameMat, 1.2, { collide: true, parent: f1AirlockGroup });
      airlockBox(`f1-airlock-guide-${sx}`, [0.045, 0.012, 3.20], [sx * 1.60, F1_Y + 0.016, -48.55], f1AccentMat, 1.2, { parent: f1AirlockGroup });
      for (const z of [-47.55, -49.5]) {
        airlockBox(`f1-airlock-rib-${sx}-${z}`, [0.10, ribTop - ribBottom, 0.14], [sx * 2.94, F1_Y + (ribTop + ribBottom) / 2, z], f1TrimMat, 1.5, { collide: true, occlude: true, parent: f1AirlockGroup });
      }
      airlockBox(`f1-airlock-status-${sx}`, [0.025, 0.065, 1.6], [sx * 2.88, F1_Y + 2.7, -48.55], f1IndicatorMat, 1.0, { parent: f1AirlockGroup });
    }


    return { elevDoor, outerDoor, phase: 'idle' };
  }
  const southAirlock = buildF1Airlock('F1', false);
  const northAirlock = buildF1Airlock('F1North', true);
  const { elevDoor: f1ElevDoorDef, outerDoor: f1OuterDoorDef } = southAirlock;

  // B1 North Airlock (z ∈ [-96.00, -91.42], y = 0) connecting Lift B's north door to the Machinery Hall.
  const b1nCenterZ = (B1_NORTH_AIRLOCK_START_Z + B1_NORTH_AIRLOCK_END_Z) / 2; // -93.71
  const b1NorthFloor = addBox('b1-north-airlock-floor', [6.0, 0.4, F1_AIRLOCK_D], [0, -0.2, b1nCenterZ], floorMat, 2.4,
    { occlude: true, collide: true, shapeType: 'platform', parent: b1NorthAirlockGroup });
  applyFloorWorldUV(b1NorthFloor.geometry, 0, b1nCenterZ, 2.4);
  addBox('b1-north-elev-sill', [4.2, 0.004, 0.04], [0, 0.002, B1_NORTH_AIRLOCK_START_Z - 0.02], darkSteelMat, 1.4,
    { collide: true, shapeType: 'platform', parent: b1NorthAirlockGroup });
  addBox('b1-north-airlock-ceiling', [6.4, 0.4, 3.42], [0, 4.6, b1nCenterZ], darkSteelMat, 2.4,
    { occlude: true, isWall: true, parent: b1NorthAirlockGroup });
  addBox('b1-north-airlock-wall-west', [0.4, 4.4, 3.42], [-3.2, 2.2, b1nCenterZ], wallMat, 2.4,
    { occlude: true, collide: true, isWall: true, parent: b1NorthAirlockGroup });
  addBox('b1-north-airlock-wall-east', [0.4, 4.4, 3.42], [3.2, 2.2, b1nCenterZ], wallMat, 2.4,
    { occlude: true, collide: true, isWall: true, parent: b1NorthAirlockGroup });

  // Pocket 1 (Lift B B1 side, z ≈ -91.75)
  addBox('b1-north-pocket1-west-s', [2.6, 4.4, 0.08], [-3.3, 2.2, B1_NORTH_AIRLOCK_START_Z - 0.10], elevWallMat, 2.4,
    { occlude: true, collide: true, isWall: true, parent: b1NorthAirlockGroup });
  addBox('b1-north-pocket1-east-s', [2.6, 4.4, 0.08], [3.3, 2.2, B1_NORTH_AIRLOCK_START_Z - 0.10], elevWallMat, 2.4,
    { occlude: true, collide: true, isWall: true, parent: b1NorthAirlockGroup });
  addBox('b1-north-pocket1-west-n', [2.6, 4.4, 0.10], [-3.3, 2.2, B1_NORTH_AIRLOCK_START_Z - 0.57], wallMat, 2.4,
    { occlude: true, collide: true, isWall: true, parent: b1NorthAirlockGroup });
  addBox('b1-north-pocket1-east-n', [2.6, 4.4, 0.10], [3.3, 2.2, B1_NORTH_AIRLOCK_START_Z - 0.57], wallMat, 2.4,
    { occlude: true, collide: true, isWall: true, parent: b1NorthAirlockGroup });
  addBox('b1-north-pocket1-lintel', [4.0, 0.54, 0.56], [0, 4.13, B1_NORTH_AIRLOCK_START_Z - 0.33], wallMat, 2.4,
    { occlude: true, collide: true, isWall: true, parent: b1NorthAirlockGroup });
  for (const [tagX, sx] of [['w', -1.979], ['e', 1.979]]) {
    addBox(`b1-north-pocket1-seal-${tagX}-s`, [0.038, 3.854, 0.082], [sx, 1.93, B1_NORTH_AIRLOCK_START_Z - 0.18], elevTrimMat, 1.0,
      { collide: true, occlude: false, parent: b1NorthAirlockGroup });
    addBox(`b1-north-pocket1-seal-${tagX}-n`, [0.038, 3.854, 0.056], [sx, 1.93, B1_NORTH_AIRLOCK_START_Z - 0.49], elevTrimMat, 1.0,
      { collide: true, occlude: false, parent: b1NorthAirlockGroup });
  }

  // Pocket 2 (Machinery Hall side, z ≈ -95.70, outer edge flush at -96.00)
  addBox('b1-north-pocket2-west-s', [2.4, 4.4, 0.08], [-3.2, 2.2, B1_NORTH_AIRLOCK_END_Z + 0.54], wallMat, 2.4,
    { occlude: true, collide: true, isWall: true, parent: b1NorthAirlockGroup });
  addBox('b1-north-pocket2-east-s', [2.4, 4.4, 0.08], [3.2, 2.2, B1_NORTH_AIRLOCK_END_Z + 0.54], wallMat, 2.4,
    { occlude: true, collide: true, isWall: true, parent: b1NorthAirlockGroup });
  addBox('b1-north-pocket2-west-n', [2.4, 4.4, 0.10], [-3.2, 2.2, B1_NORTH_AIRLOCK_END_Z + 0.05], wallMat, 2.4,
    { occlude: true, collide: true, isWall: true, parent: b1NorthAirlockGroup });
  addBox('b1-north-pocket2-east-n', [2.4, 4.4, 0.10], [3.2, 2.2, B1_NORTH_AIRLOCK_END_Z + 0.05], wallMat, 2.4,
    { occlude: true, collide: true, isWall: true, parent: b1NorthAirlockGroup });
  addBox('b1-north-pocket2-lintel', [4.0, 0.54, 0.58], [0, 4.13, B1_NORTH_AIRLOCK_END_Z + 0.30], wallMat, 2.4,
    { occlude: true, collide: true, isWall: true, parent: b1NorthAirlockGroup });
  for (const [tagX, sx] of [['w', -1.979], ['e', 1.979]]) {
    addBox(`b1-north-pocket2-seal-${tagX}-s`, [0.038, 3.854, 0.082], [sx, 1.93, B1_NORTH_AIRLOCK_END_Z + 0.45], elevTrimMat, 1.0,
      { collide: true, occlude: false, parent: b1NorthAirlockGroup });
    addBox(`b1-north-pocket2-seal-${tagX}-n`, [0.038, 3.854, 0.056], [sx, 1.93, B1_NORTH_AIRLOCK_END_Z + 0.14], elevTrimMat, 1.0,
      { collide: true, occlude: false, parent: b1NorthAirlockGroup });
  }

  const machineryHall = buildMachineryHall({
    group,
    occluders,
    physicsShapes,
    roomObjects,
    walls,
    roomId: 'machinery',
    materials: {
      wallMat, floorMat, grateMat, pipeMat, pipeRustMat,
      rustHeavyMat, rustDarkMat, darkSteelMat,
      trimSteelMat: materials.trimSteelMat ?? elevTrimMat,
      ochreMat,
      redValveMat: materials.redValveMat ?? ochreMat,
      amberStripMat: materials.amberStripMat ?? ochreMat,
      standbyBulbMat: materials.standbyBulbMat ?? elevLightPanelMat,
    },
    helpers: { applyFloorWorldUV, addColliderBox },
    zOffset: MACHINERY_Z_OFFSET,
    connectAirlock: true,
    lightsParent: puzzleLightsGroup,
  });

  const b1NorthDoorArmorMat = new THREE.MeshStandardMaterial({
    color: 0x6c7784,
    roughness: 0.36,
    metalness: 0.72,
  });
  const b1NorthElevDoorDef = buildCleanAirlockDoor({
    name: 'b1-north-airlock-gate-elev',
    gateZ: B1_NORTH_AIRLOCK_START_Z - 0.33,
    transomZ: B1_NORTH_AIRLOCK_START_Z - 0.69,
    transomY: 4.04,
    transomFacingZ: -1,
    switchPos: [2.92, 0, b1nCenterZ + 0.62],
    switchRotY: -Math.PI / 2,
    switchStyle: 'pad',
    normalAxis: 'x',
    singleFace: -1,
    baseY: 0,
    doorParent: b1NorthAirlockGroup,
    switchParent: b1NorthAirlockGroup,
    armorMat: b1NorthDoorArmorMat,
    trimMat: elevTrimMat,
    onCustomInteract: () => { activeLift = 'B'; handleAirlockInnerInteract('B1North'); },
    isBusy: () => isFloorAirlockBusy('B1North'),
  });
  const b1NorthOuterDoorDef = buildCleanAirlockDoor({
    name: 'b1-north-airlock-gate-hall',
    gateZ: B1_NORTH_AIRLOCK_END_Z + 0.30,
    transomZ: B1_NORTH_AIRLOCK_END_Z - 0.06,
    transomY: 4.14,
    transomFacingZ: -1,
    switchPos: [-2.85, 0, B1_NORTH_AIRLOCK_END_Z - 0.45],
    switchRotY: Math.PI,
    switchStyle: 'red-pedestal',
    normalAxis: 'z',
    singleFace: -1,
    baseY: 0,
    doorParent: b1NorthAirlockGroup,
    switchParent: machineryHall.hallGroup,
    armorMat: b1NorthDoorArmorMat,
    trimMat: elevTrimMat,
    onCustomInteract: () => { activeLift = 'B'; handleAirlockOuterInteract('B1North'); },
    isBusy: () => isFloorAirlockBusy('B1North'),
  });

  const b1NorthAirlockLampMat = new THREE.MeshStandardMaterial({
    color: 0xdceeff, emissive: 0xdceeff, emissiveIntensity: 0, roughness: 0.3,
  });
  addBox('b1-north-airlock-lamp-bezel', [1.84, 0.03, 0.66], [0, 4.407, b1nCenterZ], darkSteelMat, 1.2,
    { parent: b1NorthAirlockGroup });
  addBox('b1-north-airlock-lamp-panel', [1.60, 0.02, 0.46], [0, 4.401, b1nCenterZ], b1NorthAirlockLampMat, 1.2,
    { parent: b1NorthAirlockGroup });
  const b1NorthAirlockSpot = new THREE.PointLight(0xdceeff, 0, 5.8, 2.0);
  b1NorthAirlockSpot.position.set(0, 4.1, b1nCenterZ);
  puzzleLightsGroup.add(b1NorthAirlockSpot);
  const b1NorthAirlock = { floor: 'B1', outerDoor: b1NorthOuterDoorDef, elevDoor: b1NorthElevDoorDef, phase: 'idle' };

  const atrium = createF1Atrium({
    parent: f1Group, addBox, addColliderBox, addHull, occluders, puzzleLightsGroup, hybridLights, f1Spots,
    materials: { floor: f1FloorMat, wall: f1WallMat, frame: f1FrameMat, trim: f1TrimMat,
      equipment: f1EquipmentMat, accent: f1AccentMat, diffuser: f1SkylightMat, indicator: f1IndicatorMat },
  });

  // 统一 B1 / F1 / B1North / F1North 气闸互锁 + 电梯轿厢状态机
  floorAirlocks = {
    B1: { floor: 'B1', outerDoor: b1OuterDoorDef, elevDoor: b1ElevDoorDef, phase: 'idle' },
    F1: southAirlock,
    F1North: northAirlock,
    B1North: b1NorthAirlock,
  };

  let northFloor = 'F1';
  let northTargetFloor = 'F1';
  let northPhase = 'idle'; // 'idle' | 'closing' | 'moving' | 'opening'
  let northTime = 0;
  let northStartY = F1_Y;
  let northTargetY = F1_Y;
  let northY = F1_Y;
  // Lift B is rotated 180° around Y:
  //   elevNorthDoorL/R (local -Z) is on world +Z (south / F1 side).
  //   elevSouthDoorL/R (local +Z) is on world -Z (north / B1 side).
  let northSouthAnim = 0;
  let northSouthTarget = 0;
  let northSouthOpen = 0;
  let northNorthAnim = 0;
  let northNorthTarget = 0;
  let northNorthOpen = 0;

  function syncNorthLift(immediate = false) {
    const {
      elevCarGroup: car, elevCarSpot: spot,
      elevNorthDoorL: f1Left, elevNorthDoorR: f1Right,
      elevSouthDoorL: b1Left, elevSouthDoorR: b1Right,
    } = liftB;
    car.position.y = northY;
    f1Left.position.x = -1.02 - northSouthOpen * ELEV3_DOOR_OPEN_DIST;
    f1Right.position.x = 1.02 + northSouthOpen * ELEV3_DOOR_OPEN_DIST;
    b1Left.position.x = -1.02 - northNorthOpen * ELEV3_DOOR_OPEN_DIST;
    b1Right.position.x = 1.02 + northNorthOpen * ELEV3_DOOR_OPEN_DIST;
    spot.position.set(0, northY + ELEV3_H - 0.12, NORTH_CABIN_Z);
    spot.target.position.set(0, northY, NORTH_CABIN_Z);
    car.updateMatrixWorld(true);
    for (const entry of liftB.elev3Kinematics) entry.sync?.(immediate);
    liftB.elevConsoleDoor.paused = northPhase !== 'idle';
  }

  function stepNorthLift(dt) {
    const step = dt / ELEV3_DOOR_TIME;
    if (northSouthAnim < northSouthTarget) northSouthAnim = Math.min(northSouthTarget, northSouthAnim + step);
    else if (northSouthAnim > northSouthTarget) northSouthAnim = Math.max(northSouthTarget, northSouthAnim - step);
    if (northNorthAnim < northNorthTarget) northNorthAnim = Math.min(northNorthTarget, northNorthAnim + step);
    else if (northNorthAnim > northNorthTarget) northNorthAnim = Math.max(northNorthTarget, northNorthAnim - step);
    northSouthOpen = easeDoor(northSouthAnim);
    northNorthOpen = easeDoor(northNorthAnim);

    if (northPhase === 'closing') {
      const curAl = floorAirlocks[northFloor === 'F1' ? 'F1North' : 'B1North'];
      if (northFloor === 'F1') northSouthTarget = 0;
      else northNorthTarget = 0;
      attachedDoorController?.setDoorTarget(curAl.elevDoor, false);
      const closed = attachedDoorController?.getDoorState(curAl.elevDoor).isClosed ?? true;
      const curAnim = northFloor === 'F1' ? northSouthAnim : northNorthAnim;
      if (curAnim <= 0.001 && closed) {
        northPhase = 'moving';
        northTime = 0;
      }
    } else if (northPhase === 'moving') {
      northTime += dt;
      const t = Math.min(1, northTime / ELEV3_RIDE_DURATION);
      const eased = THREE.MathUtils.smootherstep(t, 0, 1);
      northY = THREE.MathUtils.lerp(northStartY, northTargetY, eased);
      if (t >= 1) {
        northFloor = northTargetFloor;
        const dstAl = floorAirlocks[northFloor === 'F1' ? 'F1North' : 'B1North'];
        attachedDoorController?.setDoorTarget(dstAl.outerDoor, false);
        northPhase = 'opening';
        northTime = 0;
      }
    } else if (northPhase === 'opening') {
      const dstAl = floorAirlocks[northFloor === 'F1' ? 'F1North' : 'B1North'];
      const outerState = attachedDoorController?.getDoorState(dstAl.outerDoor);
      if (outerState && !outerState.isClosed) {
        attachedDoorController.setDoorTarget(dstAl.outerDoor, false);
        if (northFloor === 'F1') northSouthTarget = 0;
        else northNorthTarget = 0;
        attachedDoorController.setDoorTarget(dstAl.elevDoor, false);
      } else {
        if (northFloor === 'F1') northSouthTarget = 1;
        else northNorthTarget = 1;
        attachedDoorController?.setDoorTarget(dstAl.elevDoor, true);
        const lobbyOpen = attachedDoorController?.getDoorState(dstAl.elevDoor).isOpen ?? true;
        const curAnim = northFloor === 'F1' ? northSouthAnim : northNorthAnim;
        if (curAnim >= 0.999 && lobbyOpen) {
          northPhase = 'idle';
          northTime = 0;
        }
      }
    }
    liftB.setDisplay(northPhase === 'moving' ? `${northFloor} > ${northTargetFloor}` : northFloor);
    syncNorthLift(false);
    return null;
  }

  let elev3Floor = 'B1';
  let elev3TargetFloor = 'B1';
  let elev3Phase = 'idle'; // 'idle' | 'closing' | 'moving' | 'opening'
  let elev3PhaseTime = 0;
  let elev3StartY = ELEV3_B1_Y;
  let elev3TargetY = ELEV3_B1_Y;
  let elev3Y = ELEV3_B1_Y;
  let elev3SouthAnim = 0;
  let elev3NorthAnim = 0;
  let elev3SouthTarget = 0;
  let elev3NorthTarget = 0;
  let elev3SouthOpen = 0;
  let elev3NorthOpen = 0;

  function easeDoor(p) {
    return p * p * (3 - 2 * p);
  }

  function getCabinTarget(floorId) {
    if (floorId === 'F1North') return northSouthTarget;
    if (floorId === 'B1North') return northNorthTarget;
    return floorId === 'B1' ? elev3SouthTarget : elev3NorthTarget;
  }

  function setCabinTarget(floorId, val) {
    if (floorId === 'F1North') northSouthTarget = val;
    else if (floorId === 'B1North') northNorthTarget = val;
    else if (floorId === 'B1') elev3SouthTarget = val;
    else elev3NorthTarget = val;
  }

  function getCabinAnim(floorId) {
    if (floorId === 'F1North') return northSouthAnim;
    if (floorId === 'B1North') return northNorthAnim;
    return floorId === 'B1' ? elev3SouthAnim : elev3NorthAnim;
  }

  function isAnyDoorMoving(doorDef) {
    return attachedDoorController ? attachedDoorController.getDoorState(doorDef).isMoving : false;
  }

  isFloorAirlockBusy = (floorId) => {
    const al = floorAirlocks[floorId];
    if (!al) return false;
    const isNorth = floorId === 'F1North' || floorId === 'B1North';
    if (al.phase !== 'idle' || (isNorth ? northPhase !== 'idle' : elev3Phase !== 'idle')) return true;
    const ca = getCabinAnim(floorId);
    const ct = getCabinTarget(floorId);
    if (Math.abs(ca - ct) > 0.001) return true;
    return isAnyDoorMoving(al.outerDoor) || isAnyDoorMoving(al.elevDoor);
  };

  handleAirlockOuterInteract = (floorId) => {
    const al = floorAirlocks[floorId];
    if (!al || !attachedDoorController || isFloorAirlockBusy(floorId)) return;
    const outerState = attachedDoorController.getDoorState(al.outerDoor);
    const elevState = attachedDoorController.getDoorState(al.elevDoor);
    if (outerState.slide > 0.05) {
      attachedDoorController.setDoorTarget(al.outerDoor, false);
    } else if (elevState.slide > 0.05 || getCabinAnim(floorId) > 0.05) {
      attachedDoorController.setDoorTarget(al.elevDoor, false);
      setCabinTarget(floorId, 0);
      al.phase = 'open-outer';
    } else {
      attachedDoorController.setDoorTarget(al.outerDoor, true);
    }
  };

  handleAirlockInnerInteract = (floorId) => {
    const al = floorAirlocks[floorId];
    if (!al || !attachedDoorController || isFloorAirlockBusy(floorId)) return;
    const elevState = attachedDoorController.getDoorState(al.elevDoor);
    if (elevState.slide > 0.05 || getCabinAnim(floorId) > 0.05) {
      attachedDoorController.setDoorTarget(al.elevDoor, false);
      setCabinTarget(floorId, 0);
      al.phase = 'exit-airlock';
    } else {
      attachedDoorController.setDoorTarget(al.outerDoor, false);
      al.phase = 'enter-elevator';
    }
  };

  function applyElev3Transforms(immediate = false) {
    elevCarGroup.position.y = elev3Y;
    elevCarSpot.position.set(ELEV3_CX, elev3Y + ELEV3_H - 0.12, ELEV3_CZ);
    elevCarSpot.target.position.set(ELEV3_CX, elev3Y, ELEV3_CZ);
    elevSouthDoorL.position.x = -1.02 - elev3SouthOpen * ELEV3_DOOR_OPEN_DIST;
    elevSouthDoorR.position.x = 1.02 + elev3SouthOpen * ELEV3_DOOR_OPEN_DIST;
    elevNorthDoorL.position.x = -1.02 - elev3NorthOpen * ELEV3_DOOR_OPEN_DIST;
    elevNorthDoorR.position.x = 1.02 + elev3NorthOpen * ELEV3_DOOR_OPEN_DIST;
    elevCarGroup.updateMatrixWorld(true);
    for (let i = 0; i < elev3Kinematics.length; i += 1) {
      elev3Kinematics[i].sync?.(immediate);
    }
    elevConsoleDoor.paused = elev3Phase !== 'idle';
    liftA.setDisplay(elev3Phase === 'moving' ? `${elev3Floor} > ${elev3TargetFloor}` : elev3Floor);
  }

  function requestLiftBFloor(targetFloor) {
    if (northPhase !== 'idle') return false;
    if (targetFloor !== 'B1' && targetFloor !== 'F1') return false;
    if (targetFloor === northFloor) return false;
    northTargetFloor = targetFloor;
    northStartY = northY;
    northTargetY = targetFloor === 'F1' ? ELEV3_F1_Y : ELEV3_B1_Y;
    northPhase = 'closing';
    northTime = 0;
    const curAl = floorAirlocks[northFloor === 'F1' ? 'F1North' : 'B1North'];
    setCabinTarget(northFloor === 'F1' ? 'F1North' : 'B1North', 0);
    attachedDoorController?.setDoorTarget(curAl.elevDoor, false);
    return true;
  }

  function requestElevatorFloor(targetFloor) {
    if (activeLift === 'B') return requestLiftBFloor(targetFloor);
    return requestLiftAFloor(targetFloor);
  }

  function requestLiftAFloor(targetFloor) {
    if (elev3Phase !== 'idle') return false;
    if (targetFloor !== 'B1' && targetFloor !== 'F1') return false;
    if (targetFloor === elev3Floor) return false;
    elev3TargetFloor = targetFloor;
    elev3StartY = elev3Y;
    elev3TargetY = targetFloor === 'F1' ? ELEV3_F1_Y : ELEV3_B1_Y;
    elev3Phase = 'closing';
    elev3PhaseTime = 0;
    const curAl = floorAirlocks[elev3Floor];
    setCabinTarget(elev3Floor, 0);
    attachedDoorController?.setDoorTarget(curAl.elevDoor, false);
    return true;
  }

  function openCurrentElevatorDoor() {
    if (activeLift === 'B') {
      const floorId = northFloor === 'F1' ? 'F1North' : 'B1North';
      if (isFloorAirlockBusy(floorId)) return 'busy';
      const curAl = floorAirlocks[floorId];
      const inner = attachedDoorController?.getDoorState(curAl.elevDoor);
      if (inner?.isOpen && getCabinAnim(floorId) >= 0.999) return 'already-open';
      const outside = attachedDoorController?.getDoorState(curAl.outerDoor);
      attachedDoorController?.setDoorTarget(curAl.outerDoor, false);
      curAl.phase = 'idle';
      northPhase = 'opening';
      northTime = 0;
      return outside && !outside.isClosed ? 'closing-outer' : 'opening';
    }
    if (elev3Phase !== 'idle') return 'busy';
    const curAl = floorAirlocks[elev3Floor];
    if (!curAl) return false;
    const elevState = attachedDoorController?.getDoorState(curAl.elevDoor);
    if (elevState?.isOpen && getCabinAnim(elev3Floor) >= 0.999) {
      return 'already-open';
    }
    const outerState = attachedDoorController?.getDoorState(curAl.outerDoor);
    const outerWasOpen = Boolean(outerState && !outerState.isClosed);
    attachedDoorController?.setDoorTarget(curAl.outerDoor, false);
    curAl.phase = 'idle';
    elev3Phase = 'opening';
    elev3PhaseTime = 0;
    return outerWasOpen ? 'closing-outer' : 'opening';
  }

  function setElevatorFloorImmediate(floor, { openArrival = true, resetNorth = true } = {}) {
    if (floor !== 'B1' && floor !== 'F1') return false;
    elev3Floor = floor;
    elev3TargetFloor = floor;
    elev3Phase = 'idle';
    elev3PhaseTime = 0;
    elev3Y = floor === 'F1' ? ELEV3_F1_Y : ELEV3_B1_Y;
    elev3StartY = elev3Y;
    elev3TargetY = elev3Y;
    floorAirlocks.B1.phase = 'idle';
    floorAirlocks.F1.phase = 'idle';
    if (resetNorth) {
      activeLift = 'A';
      northFloor = 'F1';
      northTargetFloor = 'F1';
      northPhase = 'idle';
      northTime = 0;
      northSouthAnim = northSouthTarget = 0;
      northNorthAnim = northNorthTarget = 0;
      northSouthOpen = easeDoor(northSouthAnim);
      northNorthOpen = easeDoor(northNorthAnim);
      northY = F1_Y;
      northStartY = F1_Y;
      northTargetY = F1_Y;
      northAirlock.phase = 'idle';
      b1NorthAirlock.phase = 'idle';
      attachedDoorController?.setDoorImmediate(northAirlock.outerDoor, false);
      attachedDoorController?.setDoorImmediate(northAirlock.elevDoor, false);
      attachedDoorController?.setDoorImmediate(b1NorthAirlock.outerDoor, false);
      attachedDoorController?.setDoorImmediate(b1NorthAirlock.elevDoor, false);
      syncNorthLift(true);
    }
    if (floor === 'B1' && openArrival) {
      elev3SouthAnim = elev3SouthTarget = 1;
      elev3NorthAnim = elev3NorthTarget = 0;
      attachedDoorController?.setDoorImmediate(floorAirlocks.B1.outerDoor, false);
      attachedDoorController?.setDoorImmediate(floorAirlocks.B1.elevDoor, true);
      attachedDoorController?.setDoorImmediate(floorAirlocks.F1.elevDoor, false);
      attachedDoorController?.setDoorImmediate(floorAirlocks.F1.outerDoor, false);
    } else {
      elev3SouthAnim = elev3SouthTarget = 0;
      elev3NorthAnim = elev3NorthTarget = 0;
      attachedDoorController?.setDoorImmediate(floorAirlocks.B1.outerDoor, false);
      attachedDoorController?.setDoorImmediate(floorAirlocks.B1.elevDoor, false);
      attachedDoorController?.setDoorImmediate(floorAirlocks.F1.elevDoor, false);
      attachedDoorController?.setDoorImmediate(floorAirlocks.F1.outerDoor, false);
    }
    elev3SouthOpen = easeDoor(elev3SouthAnim);
    elev3NorthOpen = easeDoor(elev3NorthAnim);
    applyElev3Transforms(true);
    elevTileVersion += 1;
    if (elevCarSpot.castShadow) elevCarSpot.shadow.needsUpdate = true;
    return true;
  }

  function attachDoorController(dc) {
    attachedDoorController = dc;
    for (const al of Object.values(floorAirlocks)) {
      dc.setDoorImmediate(al.outerDoor, false);
      dc.setDoorImmediate(al.elevDoor, false);
    }
  }

  function stepCabinAnim(dt) {
    const step = dt / ELEV3_DOOR_TIME;
    if (elev3SouthAnim < elev3SouthTarget) elev3SouthAnim = Math.min(elev3SouthTarget, elev3SouthAnim + step);
    else if (elev3SouthAnim > elev3SouthTarget) elev3SouthAnim = Math.max(elev3SouthTarget, elev3SouthAnim - step);
    if (elev3NorthAnim < elev3NorthTarget) elev3NorthAnim = Math.min(elev3NorthTarget, elev3NorthAnim + step);
    else if (elev3NorthAnim > elev3NorthTarget) elev3NorthAnim = Math.max(elev3NorthTarget, elev3NorthAnim - step);
    elev3SouthOpen = easeDoor(elev3SouthAnim);
    elev3NorthOpen = easeDoor(elev3NorthAnim);
  }

  function updateAirlockStatusLights() {
    if (!attachedDoorController) return;
    for (const floorId of Object.keys(floorAirlocks)) {
      const al = floorAirlocks[floorId];
      const elevDoorState = attachedDoorController.getDoorState(al.elevDoor);
      const ca = getCabinAnim(floorId);
      const ct = getCabinTarget(floorId);
      const elevBusyHere = (floorId === 'F1North' || floorId === 'B1North')
        ? northPhase !== 'idle' && ((northFloor === 'F1' ? 'F1North' : 'B1North') === floorId || (northTargetFloor === 'F1' ? 'F1North' : 'B1North') === floorId)
        : elev3Phase !== 'idle' && (elev3Floor === floorId || elev3TargetFloor === floorId);
      if (al.phase !== 'idle' || elevBusyHere || Math.abs(ca - ct) > 0.001 || elevDoorState.isMoving) {
        attachedDoorController.setDoorStatusOverride(al.elevDoor, 'moving');
      } else if (elevDoorState.isOpen && ca >= 0.999) {
        attachedDoorController.setDoorStatusOverride(al.elevDoor, 'open');
      } else {
        attachedDoorController.setDoorStatusOverride(al.elevDoor, 'closed');
      }
    }
  }

  function stepPhysics(dt, playerPosition) {
    if (dt <= 0) return;

    stepCabinAnim(dt);
    stepNorthLift(dt);

    // 推进电梯主状态机
    if (elev3Phase === 'closing') {
      const curAl = floorAirlocks[elev3Floor];
      setCabinTarget(elev3Floor, 0);
      attachedDoorController?.setDoorTarget(curAl.elevDoor, false);
      const lobbyClosed = attachedDoorController ? attachedDoorController.getDoorState(curAl.elevDoor).isClosed : true;
      if (getCabinAnim(elev3Floor) <= 0.001 && lobbyClosed) {
        elev3Phase = 'moving';
        elev3PhaseTime = 0;
      }
    } else if (elev3Phase === 'moving') {
      elev3PhaseTime += dt;
      const t = Math.min(1, elev3PhaseTime / ELEV3_RIDE_DURATION);
      const smoother = t * t * t * (t * (t * 6 - 15) + 10);
      elev3Y = THREE.MathUtils.lerp(elev3StartY, elev3TargetY, smoother);
      if (t >= 1) {
        elev3Floor = elev3TargetFloor;
        elevTileVersion += 1;
        attachedDoorController?.setDoorTarget(floorAirlocks[elev3Floor].outerDoor, false);
        elev3Phase = 'opening';
        elev3PhaseTime = 0;
      }
    } else if (elev3Phase === 'opening') {
      const dstAl = floorAirlocks[elev3Floor];
      const outerState = attachedDoorController?.getDoorState(dstAl.outerDoor);
      if (outerState && !outerState.isClosed) {
        attachedDoorController.setDoorTarget(dstAl.outerDoor, false);
        setCabinTarget(elev3Floor, 0);
        attachedDoorController.setDoorTarget(dstAl.elevDoor, false);
      } else {
        setCabinTarget(elev3Floor, 1);
        attachedDoorController?.setDoorTarget(dstAl.elevDoor, true);
        const lobbyOpen = attachedDoorController ? attachedDoorController.getDoorState(dstAl.elevDoor).isOpen : true;
        if (getCabinAnim(elev3Floor) >= 0.999 && lobbyOpen) {
          elev3Phase = 'idle';
          elev3PhaseTime = 0;
        }
      }
    }

    // 推进 B1 / F1 独立气闸互锁状态机
    for (const floorId of Object.keys(floorAirlocks)) {
      const al = floorAirlocks[floorId];
      if (al.phase === 'idle' || !attachedDoorController) continue;
      const outerState = attachedDoorController.getDoorState(al.outerDoor);
      const elevState = attachedDoorController.getDoorState(al.elevDoor);
      if (al.phase === 'open-outer' || al.phase === 'exit-airlock') {
        attachedDoorController.setDoorTarget(al.elevDoor, false);
        setCabinTarget(floorId, 0);
        if (elevState.isClosed && getCabinAnim(floorId) <= 0.001) {
          attachedDoorController.setDoorTarget(al.outerDoor, true);
          al.phase = 'idle';
        }
      } else if (al.phase === 'enter-elevator') {
        attachedDoorController.setDoorTarget(al.outerDoor, false);
        if (!outerState.isClosed) continue;
        if (floorId === 'F1North' || floorId === 'B1North') {
          const wantFloor = floorId === 'F1North' ? 'F1' : 'B1';
          if (northFloor !== wantFloor) {
            if (northPhase === 'idle') requestLiftBFloor(wantFloor);
            continue;
          }
          if (northPhase !== 'idle') continue;
        } else {
          if (elev3Floor !== floorId) {
            if (elev3Phase === 'idle') requestLiftAFloor(floorId);
            continue;
          }
          if (elev3Phase !== 'idle') continue;
        }
        setCabinTarget(floorId, 1);
        attachedDoorController.setDoorTarget(al.elevDoor, true);
        if (elevState.isOpen && getCabinAnim(floorId) >= 0.999) {
          al.phase = 'idle';
        }
      }
    }

    updateAirlockStatusLights();
    applyElev3Transforms();
    return null;
  }

  applyElev3Transforms();
  syncNorthLift();

  // ------------------------------------------------------------
  // 6. 解谜大厅实体工业吊灯阵列（零悬浮点光源，整体亮度充沛）
  // ------------------------------------------------------------
  for (const [idx, [lx, lz, color, intensity, dist]] of [
    [0, -16.8, 0xdcecff, 68, 9.2],
    [0, -23.0, 0xe2f0ff, 80, 19],
    [-10.4, -22.5, 0xffdfba, 62, 18],
    [0, -30.0, 0xdcecff, 68, 9.2],
    [6.8, -17.5, 0xffe4c2, 54, 15],
    [-9.5, -29.5, 0xffdcb0, 48, 9.2],
    [10.4, -31.0, 0xffddb2, 54, 11.0],
  ].entries()) {
    const fixtureInfo = addCeilingLampFixture(`puzzle-lamp-${idx}`, lx, lz, {
      color,
      intensity,
      dist,
      angle: lz <= -29.0 ? Math.PI / 2.8 : Math.PI / 2.3,
      hangLen: 0.6,
      ceilY: CEIL_Y,
      targetY: 0,
    });
    hybridLights.push({
      light: fixtureInfo.spot,
      near: 0.35,
      far: Math.max(dist, 11.5),
      bias: 0.0005,
      normalBias: 0.03,
      sourceRadius: 0.16,
      roomZone: 'room2',
      label: `puzzle-lamp-${idx}`,
    });
  }

  const ELEV_HOLD_DELAY = 2.0; // 离开压力板后停滞 2 秒再下降
  const ELEV_UP_DURATION = 1.25;
  const ELEV_DOWN_DURATION = 3.2;

  function getLeafOpening(doorDef) {
    if (!doorDef?.leaves?.[0]) return 0;
    const left = doorDef.leaves[0];
    return Math.max(0, left.baseX - left.mesh.position.x);
  }

  function update(timeSec = 0, deltaTime = 0, playerPosition = null, playerLinvel = null, renderer = null) {
    const b1OuterOpen = getLeafOpening(b1OuterDoorDef);
    const b1ElevOpen = getLeafOpening(b1ElevDoorDef);
    const opening = Math.max(b1OuterOpen, b1ElevOpen);
    const playerInB1Airlock = Boolean(
      playerPosition
      && playerPosition.y < 4.0
      && playerPosition.z >= -38.16
      && playerPosition.z <= -33.58
      && Math.abs(playerPosition.x) <= 3.2,
    );
    const brightness = Math.max(
      THREE.MathUtils.smoothstep(opening, 0.05, 1.85),
      playerInB1Airlock ? 1.0 : 0.0,
    );
    exitAirlockLamp.spot.intensity = 42 * brightness;
    exitAirlockLamp.panelMat.emissiveIntensity = 1.8 * brightness;
    const exitDoorMoved = prevExitAirlockOpening < 0 || Math.abs(opening - prevExitAirlockOpening) > 1e-4;
    prevExitAirlockOpening = opening;
    if (exitAirlockLamp.spot.castShadow && (exitDoorMoved || (playerPosition && playerPosition.z >= -39.0 && playerPosition.z <= -32.5))) {
      exitAirlockLamp.spot.shadow.needsUpdate = true;
    }

    const b1NorthOpening = Math.max(getLeafOpening(b1NorthOuterDoorDef), getLeafOpening(b1NorthElevDoorDef));
    const playerInB1NorthAirlock = Boolean(playerPosition && isInB1NorthAirlock(playerPosition));
    const b1NorthBright = Math.max(
      THREE.MathUtils.smoothstep(b1NorthOpening, 0.05, 1.85),
      playerInB1NorthAirlock ? 1.0 : 0.0,
    );
    b1NorthAirlockSpot.intensity = 42 * b1NorthBright;
    b1NorthAirlockLampMat.emissiveIntensity = 1.8 * b1NorthBright;

    if (machineryHall.hallGroup.visible) {
      machineryHall.setLightsActive?.(true);
      machineryHall.update(timeSec, deltaTime, renderer);
    } else {
      machineryHall.setLightsActive?.(false);
    }

    atrium.updateScreens(timeSec);
    const inNorthCabin = Boolean(playerPosition && isInCabin(playerPosition, NORTH_CABIN_Z, 0.15)
      && playerPosition.y >= northY - 0.5 && playerPosition.y <= northY + ELEV3_H + 0.5);
    const inSouthCabin = Boolean(playerPosition && isInCabin(playerPosition, ELEV3_CZ, 0.15)
      && playerPosition.y >= elev3Y - 0.5 && playerPosition.y <= elev3Y + ELEV3_H + 0.5);
    liftB.elevCarSpot.intensity = (inNorthCabin || (playerPosition && Math.abs(playerPosition.z - NORTH_CABIN_Z) < 10.5))
      ? 92 : 0;

    // Gate F1 lights off when the player is inside a closed Lift A or Lift B cabin
    // so bright unshadowed atrium/airlock spotlights never leak specular reflections through closed doors.
    let f1LightFactor = THREE.MathUtils.smoothstep(playerPosition?.y ?? F1_Y, 5.5, 13.0);
    if (inNorthCabin) {
      const lobbyOpen = Math.min(1, getLeafOpening(northAirlock.elevDoor) / 1.8);
      f1LightFactor *= Math.min(northSouthOpen, lobbyOpen);
    } else if (inSouthCabin) {
      const lobbyOpen = Math.min(1, getLeafOpening(f1ElevDoorDef) / 1.8);
      f1LightFactor *= Math.min(elev3NorthOpen, lobbyOpen);
    }
    for (let i = 0; i < f1Spots.length; i += 1) {
      f1Spots[i].light.intensity = f1Spots[i].intensity * f1LightFactor;
    }
    btnCap.material.emissiveIntensity = 0.85 + 0.35 * Math.sin(timeSec * 3.0);
    if (elevCarSpot.castShadow && (elev3Phase !== 'idle' || (playerPosition && playerPosition.z < -35.0 && playerPosition.z > -48.5))) {
      elevCarSpot.shadow.needsUpdate = true;
    }

    // 易碎铁锈栅栏网撞击判定（方案 A：法向有符号冲量 + 动态表面距离 + 冷却，第 3 次撕裂弹开）
    if (deltaTime > 0) {
      if (fenceCooldown > 0) fenceCooldown = Math.max(0, fenceCooldown - deltaTime);
      const inwardSpeed = playerLinvel ? -(playerLinvel.x || 0) : 0; // +X→-X 向西撞入为正，向东后退为负
      let triggeredThisFrame = false;
      if (fenceHits < 3 && fenceCooldown <= 0 && playerPosition && playerLinvel) {
        const clampedZ = THREE.MathUtils.clamp(playerPosition.z, FENCE_Z_MIN + 0.35, FENCE_Z_MAX - 0.35);
        const surfaceX = FENCE_X + evalFenceDeformation(0.65, clampedZ, clampedZ < -22.5 ? 'n' : 's').dx;
        const nearFence = playerPosition.x <= surfaceX + 1.02 && playerPosition.x >= surfaceX - 0.35
          && playerPosition.z >= -24.5 && playerPosition.z <= -20.5
          && playerPosition.y < 0.0;
        const absVz = Math.abs(playerLinvel.z || 0);
        const directRam = inwardSpeed >= 3.8 && inwardSpeed >= absVz * 0.55;
        const reboundImpulse = fencePrevInwardSpeed >= 3.8 && (fencePrevInwardSpeed - inwardSpeed) >= 2.2;
        if (nearFence && (directRam || reboundImpulse)) {
          const impactSpeed = Math.max(inwardSpeed, fencePrevInwardSpeed);
          fenceHits += 1;
          fenceCooldown = 1.2;
          fencePrevInwardSpeed = 0;
          triggeredThisFrame = true;
          const hitY = THREE.MathUtils.clamp((playerPosition.y - PIT_Y) + 0.15, 0.25, FENCE_H - 0.25);
          const hitZ = clampedZ;
          if (fenceHits === 1) {
            fenceDents.push({
              hitY,
              hitZ,
              targetDepth: Math.min(0.24, 0.16 + impactSpeed * 0.008),
              curDepth: 0,
              radiusZ: 0.85,
              radiusY: 0.65,
              vibAmp: 0.04,
              vibPhase: 0,
            });
            fenceDirty = true;
          } else if (fenceHits === 2) {
            fenceDents.push({
              hitY,
              hitZ,
              targetDepth: Math.min(0.34, 0.22 + impactSpeed * 0.010),
              curDepth: 0,
              radiusZ: 0.95,
              radiusY: 0.72,
              vibAmp: 0.055,
              vibPhase: 0,
            });
            fenceDirty = true;
          } else {
            fenceTargetAngle = 1.18;
            for (const { barrier } of fenceColliderSegs) {
              barrier.disable?.();
            }
            fenceDirty = true;
          }
        }
      }
      fencePrevInwardSpeed = triggeredThisFrame ? 0 : Math.max(0, inwardSpeed);

      for (let i = 0; i < fenceDents.length; i += 1) {
        const d = fenceDents[i];
        const prevDepth = d.curDepth;
        d.curDepth = THREE.MathUtils.lerp(d.curDepth, d.targetDepth, Math.min(1, deltaTime * 14));
        if (Math.abs(d.curDepth - prevDepth) > 1e-4) fenceDirty = true;
        if (d.vibAmp > 0.002) {
          d.vibPhase += deltaTime * 36;
          d.vibAmp *= Math.exp(-deltaTime * 6.5);
          fenceDirty = true;
        } else if (d.vibAmp !== 0) {
          d.vibAmp = 0;
          fenceDirty = true;
        }
      }

      if (fenceHits >= 3 && fenceTearProgress < 0.999) {
        fenceTearProgress = THREE.MathUtils.lerp(fenceTearProgress, 1.0, Math.min(1, deltaTime * 8.0));
        fenceDirty = true;
      }

      const prevAngle = fenceCurrentAngle;
      fenceCurrentAngle = THREE.MathUtils.lerp(fenceCurrentAngle, fenceTargetAngle, Math.min(1, deltaTime * 6.5));
      if (Math.abs(fenceCurrentAngle - prevAngle) > 1e-4) fenceDirty = true;

      if (fenceDirty) {
        applyFenceDeformation();
        fenceDirty = false;
      }

      fenceHalfN.rotation.y = -fenceCurrentAngle;
      fenceHalfS.rotation.y = fenceCurrentAngle;
    }

    // 压力板升降平台状态机
    if (deltaTime > 0) {
      const onPlate = Boolean(playerPosition)
        && playerPosition.x >= ELEV_CX - 1.15 && playerPosition.x <= ELEV_CX + 1.15
        && playerPosition.z >= ELEV_CZ - 1.35 && playerPosition.z <= ELEV_CZ + 1.35
        && Math.abs(playerPosition.y - (elevTopY + 0.54)) < 1.35;

      if (onPlate) {
        elevHoldTimer = ELEV_HOLD_DELAY;
        elevProgress = Math.min(1, elevProgress + deltaTime / ELEV_UP_DURATION);
        plateMesh.position.y = THREE.MathUtils.lerp(plateMesh.position.y, PLATE_DOWN_Y, Math.min(1, deltaTime * 16));
      } else {
        plateMesh.position.y = THREE.MathUtils.lerp(plateMesh.position.y, PLATE_REST_Y, Math.min(1, deltaTime * 10));
        if (elevProgress > 0) {
          if (elevHoldTimer > 0) {
            elevHoldTimer = Math.max(0, elevHoldTimer - deltaTime);
          } else {
            elevProgress = Math.max(0, elevProgress - deltaTime / ELEV_DOWN_DURATION);
          }
        } else {
          elevHoldTimer = 0;
        }
      }

      const eased = elevProgress * elevProgress * (3 - 2 * elevProgress); // 导数 ∝ 6t(1-t)
      elevTopY = THREE.MathUtils.lerp(ELEV_MIN_TOP_Y, ELEV_MAX_TOP_Y, eased);
      elevGroup.position.y = elevTopY - ELEV_THICK / 2;
      syncScissorMechanism(elevTopY);
      elevKinematic.sync?.();
    } else {
      syncScissorMechanism(elevTopY);
    }

    if (drawbridgeMoving && deltaTime > 0) {
      drawbridgeIdleTimer += deltaTime;
      if (drawbridgeIdleTimer > 0.1) {
        drawbridgeMoving = false;
      }
    }
  }

  update(0, 0, null);

  return {
    puzzleGroup,
    elevRoomGroup,
    f1AirlockGroup,
    b1NorthAirlockGroup,
    northLiftGroup,
    machineryHallGroup: machineryHall.hallGroup,
    f1Group,
    puzzleLightsGroup,
    hybridLights,
    dynamicHideRoots,
    dynamicObbSources,
    attachDoorController,
    warmupGpu(renderer) {
      machineryHall.warmup?.(renderer);
    },
    dock: atrium.dock,
    capturePuzzle() {
      return {
        activeLift,
        liftA: {
          floor: elev3Floor, targetFloor: elev3TargetFloor, phase: elev3Phase, time: elev3PhaseTime,
          y: elev3Y, startY: elev3StartY, targetY: elev3TargetY,
          south: elev3SouthAnim, north: elev3NorthAnim,
          southTarget: elev3SouthTarget, northTarget: elev3NorthTarget,
        },
        liftB: {
          floor: northFloor, targetFloor: northTargetFloor, phase: northPhase, time: northTime,
          y: northY, startY: northStartY, targetY: northTargetY,
          south: northSouthAnim, north: northNorthAnim,
          southTarget: northSouthTarget, northTarget: northNorthTarget,
          door: northSouthAnim, target: northSouthTarget,
        },
        airlocks: Object.fromEntries(Object.entries(floorAirlocks).map(([id, al]) => [id, al.phase])),
        fence: { hits: fenceHits, dents: fenceDents.map(d => ({ ...d })) },
        platform: { progress: elevProgress, hold: elevHoldTimer },
      };
    },
    restorePuzzle({ activeLift: active, liftA: a, liftB: b, airlocks, fence, platform }) {
      activeLift = active;
      ({ floor: elev3Floor, targetFloor: elev3TargetFloor, phase: elev3Phase, time: elev3PhaseTime,
        y: elev3Y, startY: elev3StartY, targetY: elev3TargetY, south: elev3SouthAnim,
        north: elev3NorthAnim, southTarget: elev3SouthTarget, northTarget: elev3NorthTarget } = a);
      northFloor = b.floor ?? 'F1';
      northTargetFloor = b.targetFloor ?? northFloor;
      northPhase = b.phase === 'returning' ? 'idle' : b.phase;
      northTime = b.time;
      northY = b.y;
      northStartY = b.startY ?? northY;
      northTargetY = b.targetY ?? northY;
      northSouthAnim = b.south ?? b.door ?? 0;
      northSouthTarget = b.southTarget ?? b.target ?? northSouthAnim;
      northNorthAnim = b.north ?? 0;
      northNorthTarget = b.northTarget ?? northNorthAnim;
      northSouthOpen = easeDoor(northSouthAnim);
      northNorthOpen = easeDoor(northNorthAnim);
      for (const [id, al] of Object.entries(floorAirlocks)) al.phase = airlocks[id] ?? 'idle';
      stepCabinAnim(0);
      applyElev3Transforms(true);
      syncNorthLift(true);
      updateAirlockStatusLights();
      elevTileVersion++;
      fenceHits = fence.hits;
      fenceDents.splice(0, fenceDents.length, ...fence.dents.map(d => ({ ...d })));
      if (fenceHits === 3) {
        fenceTargetAngle = fenceCurrentAngle = 1.18;
        fenceTearProgress = 1;
        fenceHalfN.rotation.y = -fenceCurrentAngle;
        fenceHalfS.rotation.y = fenceCurrentAngle;
        for (const { barrier } of fenceColliderSegs) barrier.disable?.();
      }
      applyFenceDeformation();
      elevProgress = platform.progress;
      elevHoldTimer = platform.hold;
      elevTopY = THREE.MathUtils.lerp(ELEV_MIN_TOP_Y, ELEV_MAX_TOP_Y, easeDoor(elevProgress));
      elevGroup.position.y = elevTopY - ELEV_THICK / 2;
      syncScissorMechanism(elevTopY);
      elevKinematic.sync?.(true);
      drawbridgeMoving = false;
      drawbridgeIdleTimer = 0;
    },
    getPortalState: () => ({
      elevY: elev3Y,
      northY,
      northSouthOpen,
      northNorthOpen,
      northHallDoorOpen: getLeafOpening(northAirlock.outerDoor),
      northElevDoorOpen: getLeafOpening(northAirlock.elevDoor),
      b1NorthElevDoorOpen: getLeafOpening(b1NorthElevDoorDef),
      b1NorthHallDoorOpen: getLeafOpening(b1NorthOuterDoorDef),
      elevSouthOpen: elev3SouthOpen,
      elevNorthOpen: elev3NorthOpen,
      b1OuterDoorOpen: getLeafOpening(b1OuterDoorDef),
      b1ElevDoorOpen: getLeafOpening(b1ElevDoorDef),
      f1ElevDoorOpen: getLeafOpening(f1ElevDoorDef),
      f1HallDoorOpen: getLeafOpening(f1OuterDoorDef),
      exitAirlockOpening: Math.max(0, prevExitAirlockOpening),
      drawbridgeMoving,
      elevatorMoving: elev3Phase === 'moving' || northPhase === 'moving',
    }),
    getElevatorY: () => elev3Y,
    getLiftTransferFade: () => 0,
    getElevatorTileVersion: () => elevTileVersion,
    update,
    stepPhysics,
    requestElevatorFloor,
    openCurrentElevatorDoor,
    setElevatorFloorImmediate,
    getElevatorState() {
      return activeLift === 'B' ? { lift: 'B', floor: northFloor, busy: northPhase !== 'idle' }
        : { lift: 'A', floor: elev3Floor, busy: elev3Phase !== 'idle' };
    },
    isOnLanding(x, z) {
      const onStart = Math.abs(x) <= 5.2 && z >= -19.58 && z <= -13.58;
      const onWestExt = x >= -12.5 && x <= -5.2 && z >= -33.58 && z <= -20.3;
      const onExit = Math.abs(x) <= 5.2 && z >= -33.58 && z <= -25.58;
      const onExitAirlock = Math.abs(x) <= 3.0 && z >= -38.16 && z <= -33.58;
      const pos = { x, z };
      return onStart || onWestExt || onExit || onExitAirlock || isInCabin(pos, ELEV3_CZ)
        || isInF1Airlock(pos) || isInF1Hall(pos) || isInCabin(pos, NORTH_CABIN_Z)
        || isInB1NorthAirlock(pos) || (isInMachineryHall(pos) && machineryHall.isOnLanding(x, z));
    },
  };
}

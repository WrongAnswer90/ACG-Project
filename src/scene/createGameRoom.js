import * as THREE from 'three';
import {
  createRobotPbrMaterial,
  createBoxGeometryWithWorldUV,
  applyTriplanarUV,
} from '../models/createPbrMaterial.js';

export function createGameRoom() {
  const bounds = { minX: -12, maxX: 12, minZ: -8, maxZ: 8 };
  const group = new THREE.Group();
  group.name = 'hall-and-four-rooms';
  const occluders = [];
  const physicsShapes = [];
  const doors = [];
  const walls = [];
  const roomObjects = [];
  const height = 8;
  const thickness = 0.35;
  const doorWidth = 2.2;
  const doorHeight = 3.4;
  const wallMaterial = new THREE.MeshStandardMaterial({ color: 0x83909c, roughness: 0.85 });
  const doorMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xeef3f7,
    metalness: 0.78,
    roughness: 0.2,
    clearcoat: 0.65,
    clearcoatRoughness: 0.15,
  });
  const trimMaterial = new THREE.MeshStandardMaterial({ color: 0x303d48, metalness: 0.6, roughness: 0.45 });
  const buttonPlateMaterial = new THREE.MeshStandardMaterial({ color: 0xf5f5f2, roughness: 0.4 });
  const buttonMaterial = new THREE.MeshStandardMaterial({ color: 0xd32d30, metalness: 0.2, roughness: 0.35 });
  const buttonPlateGeometry = new THREE.BoxGeometry(0.055, 0.38, 0.36);
  const buttonGeometry = new THREE.CylinderGeometry(0.115, 0.115, 0.045, 32);
  // 顶灯的亮度、长度和照射范围可在此调整。
  const ceilingLightIntensity = 180;
  const ceilingLightLength = 3;
  const ceilingLightAngle = Math.PI / 3;
  const lightHousingMaterial = new THREE.MeshStandardMaterial({ color: 0x9da5ab, metalness: 0.5, roughness: 0.45 });
  const lightPanelMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff });

  function addBox(name, size, position, material = wallMaterial, roomId = 'hall') {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
    mesh.name = name;
    mesh.position.set(...position);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    occluders.push(mesh);
    walls.push({ mesh, roomId, attachments: [] });
    physicsShapes.push({
      type: 'box', shapeType: 'wall', position,
      halfExtents: size.map(value => value / 2),
    });
    return mesh;
  }

  function addPartition(name, size, position, firstRoom, secondRoom, axis) {
    const halfSize = [...size];
    halfSize[axis] /= 2;
    for (const [offset, roomId] of [[-1, firstRoom], [1, secondRoom]]) {
      const halfPosition = [...position];
      halfPosition[axis] += offset * size[axis] / 4;
      addBox(`${name}-${roomId}`, halfSize, halfPosition, wallMaterial, roomId);
    }
  }

  const roomId = (side, z) => `${side}-${z < 0 ? 'north' : 'south'}`;

  function addCeilingLight(x, z, owner) {
    const fixture = new THREE.Group();
    fixture.name = `ceiling-light-${owner}-${x}-${z}`;
    fixture.position.set(x, height - 0.06, z);
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, ceilingLightLength), lightHousingMaterial);
    fixture.add(housing);
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.025, ceilingLightLength - 0.1), lightPanelMaterial);
    panel.position.y = -0.073;
    fixture.add(panel);
    group.add(fixture);
    roomObjects.push({ object: fixture, roomId: owner });

    const light = new THREE.SpotLight(0xffffff, ceilingLightIntensity, 20, ceilingLightAngle, 0.5, 2);
    light.position.set(x, height - 0.2, z);
    light.target.position.set(x, 0, z);
    light.castShadow = true;
    light.shadow.mapSize.set(1024, 1024);
    light.shadow.camera.near = 0.2;
    light.shadow.camera.far = 20;
    light.shadow.bias = -0.0000;
    // 沿表面法线偏移阴影采样位置，减少物体表面的自阴影条纹。
    light.shadow.normalBias = 0.00;
    group.add(light, light.target);
  }

  // 每个房间单独封顶，以配合现有房间可见性和相机遮挡逻辑。
  addBox('ceiling-hall', [12, thickness, 16], [0, height + thickness / 2, 0]);
  for (const z of [-4, 4]) addCeilingLight(0, z, 'hall');

  for (const side of [-1, 1]) {
    for (const z of [-4, 4]) {
      const id = roomId(side, z);
      addBox(`ceiling-${id}`, [6, thickness, 8], [side * 9, height + thickness / 2, z], wallMaterial, id);
      addCeilingLight(side * 9, z, id);
      addBox(`outer-side-wall-${side}-${z}`, [thickness / 2, height, 8 + thickness / 2],
        [side * (12 + thickness / 4), height / 2, z + Math.sign(z) * thickness / 4], wallMaterial, roomId(side, z));
    }
    // 沿墙中心线拼接，隔墙两半及外墙分别归各自房间。
    const outerWallCenter = 12 + thickness / 2;
    const sideWallCenter = 6;
    const sideWallLength = outerWallCenter - sideWallCenter;
    const sideWallMiddle = (outerWallCenter + sideWallCenter) / 2;
    const outerSideLength = outerWallCenter - 6;
    const outerSideMiddle = (outerWallCenter + 6) / 2;
    addBox(`outer-north-wall-${side}`, [4, height, thickness / 2],
      [side * 4, height / 2, -8 - thickness / 4]);
    addBox(`outer-north-side-${side}`, [outerSideLength, height, thickness / 2],
      [side * outerSideMiddle, height / 2, -8 - thickness / 4], wallMaterial, roomId(side, -4));
    addBox(`outer-south-side-${side}`, [outerSideLength, height, thickness / 2],
      [side * outerSideMiddle, height / 2, 8 + thickness / 4], wallMaterial, roomId(side, 4));
    addPartition(`side-room-divider-${side}`, [sideWallLength, height, thickness], [side * sideWallMiddle, height / 2, 0],
      roomId(side, -4), roomId(side, 4), 2);

    // 侧墙在四个门洞处断开，门洞上方保留过梁。
    const outerWallZ = 8 + thickness / 2;
    const intervals = [[-outerWallZ, -5.1], [-2.9, 0], [0, 2.9], [5.1, outerWallZ]];
    for (const [index, [start, end]] of intervals.entries()) {
      const adjacent = roomId(side, (start + end) / 2);
      addPartition(`hall-partition-${side}-${index}`, [thickness, height, end - start],
        [side * 6, height / 2, (start + end) / 2], side < 0 ? adjacent : 'hall', side < 0 ? 'hall' : adjacent, 0);
    }
    for (const z of [-4, 4]) {
      const adjacent = roomId(side, z);
      addPartition(`door-lintel-${side}-${z}`, [thickness, height - doorHeight, doorWidth],
        [side * 6, doorHeight + (height - doorHeight) / 2, z], side < 0 ? adjacent : 'hall', side < 0 ? 'hall' : adjacent, 0);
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
      const buttons = [];
      for (const face of [-1, 1]) {
        const button = new THREE.Group();
        button.name = `door-button-${side}-${z}-${face}`;
        // 从门的这一面正对门看，按钮始终位于左侧，背面布置与之镜像。
        button.position.set(
          face * (thickness / 2 + 0.03),
          1.35,
          doorWidth / 2 + face * (doorWidth / 2 + 0.38),
        );
        const plate = new THREE.Mesh(buttonPlateGeometry, buttonPlateMaterial);
        plate.castShadow = true;
        plate.receiveShadow = true;
        button.add(plate);
        const cap = new THREE.Mesh(buttonGeometry, buttonMaterial);
        cap.rotation.z = Math.PI / 2;
        cap.position.x = face * 0.045;
        cap.castShadow = true;
        button.add(cap);
        pivot.add(button);
        buttons.push({ face, object: button, cap, hand: 'left' });
        const owner = face === -side ? 'hall' : adjacent;
        roomObjects.push({ object: button, roomId: owner });
      }
      doors.push({
        pivot, leaf, buttons, side, slideDirection: side, roomIds: ['hall', adjacent],
        width: doorWidth, height: doorHeight, thickness: 0.18,
      });
    }
  }

  addBox('outer-south-hall', [12, height, thickness / 2], [0, height / 2, 8 + thickness / 4]);
  addBox('access-gate-lintel', [4, height - 3.8, thickness / 2], [0, (height + 3.8) / 2, -8 - thickness / 4]);
  const accessGate = addBox('locked-access-gate', [4, 3.8, 0.3], [0, 1.9, -8 - thickness / 2], trimMaterial);
  walls.pop();
  const readerMaterial = new THREE.MeshStandardMaterial({
    color: 0x8c3434, emissive: 0xb52c2c, emissiveIntensity: 0.8, roughness: 0.4,
  });
  const reader = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.32, 0.1), readerMaterial);
  reader.name = 'locked-access-reader';
  reader.position.set(2.35, 1.1, -7.9);
  group.add(reader);
  roomObjects.push({ object: reader, roomId: 'hall' });

  // 场地中央可拾取的 12V 老式工业电池（仿图 2 造型，所有面带做旧 PBR 贴图，并带碰撞体积）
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
    roomObjects.push({ object: pickupBattery, roomId: 'hall' });
    return {
      id,
      object: pickupBattery,
      halfExtents: [batW / 2 + 0.002, batH / 2 + 0.002, batD / 2 + 0.002],
      collected: false,
    };
  }

  // 在大厅靠边四角分开放置 4 个电池
  const pickups = [
    createBatteryPickup('hall-battery-nw', -4.4, -5.8),
    createBatteryPickup('hall-battery-ne', 4.4, -5.8),
    createBatteryPickup('hall-battery-sw', -4.6, 5.4),
    createBatteryPickup('hall-battery-se', 4.6, 5.4),
  ];

  group.updateMatrixWorld(true);
  return {
    group, bounds, occluders, physicsShapes, doors, walls, roomObjects, accessGate, pickups,
    getRoomId(position) {
      return Math.abs(position.x) <= 6 ? 'hall' : roomId(Math.sign(position.x), position.z);
    },
    spawn: new THREE.Vector3(0, 0.54, 0),
  };
}

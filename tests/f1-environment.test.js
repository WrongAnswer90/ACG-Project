import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { createDoorController } from '../src/systems/createDoorController.js';
import { buildStaticLightmapAtlasUVAsync } from '../src/systems/createLightmapAtlasUV.js';
import { createBakedLightmapSystem } from '../src/systems/createBakedLightmapSystem.js';
import { LIGHTMAP_CACHE_VERSION, LIGHTMAP_ENCODING, isLightmapCacheCompatible } from '../src/systems/lightmapCache.js';
import {
  getShaderVariantKey,
  collectShaderVariantTargets,
  compileShaderTargetsInBatches,
} from '../src/systems/shaderWarmup.js';
import {
  F1_Y, F1_W, F1_D, F1_H, F1_MIN_Z, F1_MAX_Z, F1_MID_Z, F1_AMBIENT,
  F1_HEMISPHERE, NORTH_CABIN_Z, B1_CABIN_Z, CABIN_W, CABIN_D,
  isInF1Hall, isInF1Airlock, isInCabin, f1LightBlend,
} from '../src/scene/f1Layout.js';

registerHooks({
  load(url, context, nextLoad) {
    if (/\.(jpg|png)$/.test(url)) return { format: 'module', shortCircuit: true, source: `export default ${JSON.stringify(url)}` };
    return nextLoad(url, context);
  },
});
const noop = () => {};
const context = new Proxy({
  createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  createRadialGradient: () => ({ addColorStop: noop }),
  createLinearGradient: () => ({ addColorStop: noop }),
}, { get: (target, key) => target[key] ?? noop });
globalThis.document = { createElement: () => ({ getContext: () => context }), createElementNS: () => ({ addEventListener: noop, removeEventListener: noop }) };
const { createIndustrialRoom } = await import('../src/scene/createIndustrialRoom.js');
const room = createIndustrialRoom();
room.group.updateMatrixWorld(true);
const f1 = room.group.getObjectByName('f1-hall-group');
const airlock = room.group.getObjectByName('f1-airlock-group');
const northCabin = room.group.getObjectByName('lift-B-cabin');
const lightEntries = room.hybridShadowConfig.lights.filter((entry) => entry.roomZone === 'f1');

test('F1 geometry, two opposite lift vestibules and floor bounds match the layout', () => {
  assert.equal(F1_Y, 14);
  assert.equal(F1_W, 30);
  assert.equal(F1_D, 28);
  assert.equal(F1_H, 10.5);
  assert.equal(F1_MIN_Z, -78.82);
  assert.equal(F1_MAX_Z, -50.82);
  assert.equal(F1_MID_Z, -64.82);
  assert.ok(f1.getObjectByName('f1-floor'));
  assert.ok(f1.getObjectByName('f1-ceiling'));
  assert.ok(f1.getObjectByName('f1-wall-east-west'));
  assert.ok(room.bounds.minZ < NORTH_CABIN_Z - CABIN_D / 2);
  assert.ok(airlock.getObjectByName('f1-airlock-gate-hall-pivot'));
  assert.ok(airlock.getObjectByName('f1-airlock-gate-hall-north-pivot'));
  assert.ok(airlock.getObjectByName('f1-airlock-gate-elev-north-pivot'));
  assert.ok(northCabin);
  assert.ok(northCabin.getObjectByName('lift-B-car-floor'));
  assert.ok(northCabin.getObjectByName('lift-B-door-s-l'));
  assert.ok(northCabin.getObjectByName('lift-B-door-n-r'));
  assert.equal(northCabin.position.z, NORTH_CABIN_Z);
  assert.equal(room.group.getObjectByName('room3-elevator-cabin').position.z, B1_CABIN_Z);
  assert.equal(isInF1Hall({ x: 0, z: -64.82 }), true);
  assert.equal(isInF1Airlock({ x: 0, z: -81 }), true);
  assert.equal(isInF1Airlock({ x: 0, z: -86 }), false);
  assert.equal(isInCabin({ x: 0, z: NORTH_CABIN_Z }, NORTH_CABIN_Z), true);
  assert.ok(f1LightBlend({ x: 0, y: 14.72, z: -64.82 }) > 0.99);
  assert.equal(f1LightBlend({ x: 0, y: 0.72, z: B1_CABIN_Z }), 0);
});

test('F1 is bright, material maps cover the room and no steel tread floor is present', () => {
  assert.ok(lightEntries.length >= 7);
  assert.ok(lightEntries.length <= 24);
  room.update(0, 0, { playerPosition: new THREE.Vector3(0, 14.72, -64.82) });
  for (const entry of lightEntries) {
    if (entry.isDynamicLight) continue;
    assert.ok(entry.light.intensity > 20);
    assert.ok(entry.light.decay >= 0.8 && entry.light.decay <= 1.0);
  }
  let hemi;
  room.group.traverse((o) => { if (o.isHemisphereLight) hemi = o; });
  assert.ok(hemi.intensity >= 1.15 && hemi.intensity <= 1.35);
  assert.ok(F1_HEMISPHERE >= 1.15 && F1_HEMISPHERE <= 1.35);
  assert.ok(F1_AMBIENT >= 0.65 && F1_AMBIENT <= 0.85);
  assert.equal(room.group.getObjectByName('f1-floor').material.userData.pbrPreset, 'f1CleanResin');
  assert.equal(room.group.getObjectByName('f1-floor').material.metalness, 0.01);
  assert.equal(room.group.getObjectByName('f1-floor').material.roughness, 1.0, 'roughness map supplies the calibrated resin values');
  assert.equal(room.group.getObjectByName('f1-floating-dust'), undefined);
  assert.ok(room.group.getObjectByName('f1-wall-east-west'));
  assert.ok(room.group.getObjectByName('f1-level-sector-sign'));
  for (const mesh of [room.group.getObjectByName('f1-floor'), room.group.getObjectByName('f1-ceiling'),
    room.group.getObjectByName('f1-wall-east-west'), room.group.getObjectByName('f1-bay-cabinet'),
    room.group.getObjectByName('f1-rib-foot')]) {
    const mat = mesh.material;
    assert.ok(mat.map && mat.roughnessMap && mat.bumpMap, mesh.name);
    if (mesh.name !== 'f1-rib-foot') assert.equal(mat.metalness <= 0.03, true);
  }
  assert.ok(![...f1.children].some((o) => /grate|diamond|checker/i.test(o.name)));
});

test('North lift operates bidirectionally F1 <-> B1 without teleporting and opens the B1 north airlock into Machinery Hall', async () => {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -30, z: 0 });
  const northEntries = room.kinematicPlatforms.filter((e) => e.object.name.startsWith('lift-B-'));
  assert.ok(northEntries.length >= 10);
  for (const entry of room.kinematicPlatforms) {
    entry.object.updateWorldMatrix(true, false);
    const p = entry.object.getWorldPosition(new THREE.Vector3());
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(p.x, p.y, p.z));
    world.createCollider(RAPIER.ColliderDesc.cuboid(...entry.size.map((v) => v / 2)), body);
    entry.body = body;
    entry.sync = (immediate = false) => {
      entry.object.updateWorldMatrix(true, false);
      entry.object.getWorldPosition(p);
      if (immediate) body.setTranslation(p, true);
      body.setNextKinematicTranslation(p);
    };
  }
  const playerBody = {
    position: new THREE.Vector3(0, F1_Y + 0.72, NORTH_CABIN_Z),
    translation() { return this.position; },
    rotation() { return new THREE.Quaternion(); },
    linvel() { return { x: 0, y: 0, z: 0 }; },
  };
  const physics = { world, playerBody, playerColliders: [] };
  const controller = createDoorController(room, physics);
  room.attachDoorController(controller);
  const liftBConsole = room.doors.find((door) => door.isKeypad
    && door.pivot.parent?.name === 'lift-B-cabin');
  assert.ok(liftBConsole);
  liftBConsole.onInteract();
  assert.equal(room.getElevatorState().lift, 'B');
  assert.equal(room.getElevatorState().floor, 'F1');
  assert.equal(room.requestElevatorFloor('F2'), false);
  assert.equal(room.requestElevatorFloor('F3'), false);
  assert.equal(room.requestElevatorFloor('F4'), false);
  assert.equal(room.requestElevatorFloor('F1'), false);
  assert.equal(room.requestElevatorFloor('B1'), true);

  const dt = 1 / 60;
  for (let frame = 0; frame < 900 && (room.getElevatorState().busy || frame === 0); frame++) {
    playerBody.position.set(0, northCabin.position.y + 0.72, NORTH_CABIN_Z);
    controller.update(dt);
    const transfer = room.stepPhysics(dt, playerBody.translation());
    assert.equal(transfer, null, 'Lift B no longer teleports player to Lift A');
    assert.equal(room.getLiftTransferFade(), 0, 'transferFade is disabled');
    world.step();
    if (room.getElevatorState().floor === 'B1' && !room.getElevatorState().busy) break;
  }
  assert.equal(room.getElevatorState().floor, 'B1');
  assert.equal(room.getElevatorState().busy, false);
  assert.ok(Math.abs(northCabin.position.y - 0) < 0.01);
  assert.ok(Math.abs(playerBody.position.z - NORTH_CABIN_Z) < 0.01);
  const b1NorthElevGate = room.doors.find((door) => door.pivot.name === 'b1-north-airlock-gate-elev-pivot');
  const b1NorthHallGate = room.doors.find((door) => door.pivot.name === 'b1-north-airlock-gate-hall-pivot');
  assert.ok(b1NorthElevGate && b1NorthHallGate);
  assert.equal(controller.getDoorState(b1NorthElevGate).isOpen, true);
  assert.ok(room.group.getObjectByName('machinery-hall-room2'), 'Machinery Hall is connected');

  // Ride Lift B back up to F1 cleanly.
  assert.equal(room.requestElevatorFloor('F1'), true);
  for (let frame = 0; frame < 900 && (room.getElevatorState().busy || frame === 0); frame++) {
    playerBody.position.set(0, northCabin.position.y + 0.72, NORTH_CABIN_Z);
    controller.update(dt);
    room.stepPhysics(dt, playerBody.translation());
    world.step();
    if (room.getElevatorState().floor === 'F1' && !room.getElevatorState().busy) break;
  }
  assert.equal(room.getElevatorState().floor, 'F1');
  assert.equal(room.getElevatorState().busy, false);
  assert.ok(Math.abs(northCabin.position.y - F1_Y) < 0.01);
  assert.equal(controller.getDoorState(room.doors.find((d) => d.pivot.name === 'f1-airlock-gate-elev-north-pivot')).isOpen, true);
  world.free();
});

test('Rapier floor and central passage remain clear from both vestibules', async () => {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -30, z: 0 });
  const sourceByCollider = new Map();
  for (const shape of room.physicsShapes.filter((item) => item.position[1] > 13 && item.position[2] < -46)) {
    if (shape.type !== 'box') continue;
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(...shape.position));
    const collider = world.createCollider(RAPIER.ColliderDesc.cuboid(...shape.halfExtents), body);
    sourceByCollider.set(collider.handle, shape);
  }
  world.step();
  const chassis = new RAPIER.Cuboid(0.8, 0.65, 0.9);
  for (const [x, z] of [[0, -52], [0, -64], [0, -77], [-6.3, -60], [6.3, -60]]) {
    const hit = world.intersectionWithShape({ x, y: 14.72, z }, { x: 0, y: 0, z: 0, w: 1 }, chassis);
    assert.equal(hit, null, hit ? `blocked F1 route at ${x}, ${z} by ${JSON.stringify(sourceByCollider.get(hit.handle))}` : 'route clear');
    const floor = world.castRay(new RAPIER.Ray({ x, y: 14.05, z }, { x: 0, y: -1, z: 0 }), 0.1, true);
    assert.ok(floor && Math.abs(floor.timeOfImpact - 0.05) < 0.002, `floor gap at ${x}, ${z}`);
  }
  world.free();
});

test('UI removes door tutorial and standalone OPEN button while retaining level controls', async () => {
  const source = await (await import('node:fs/promises')).readFile(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /data-floor="OPEN"/);
  assert.doesNotMatch(source, /openTutorialModal\('door'\)/);
  assert.match(source, /data-floor="F1"/);
  assert.match(source, /data-floor="B1"/);
  assert.match(source, /TUTORIAL_CONTENT[\s\S]*?battery:[\s\S]*?'low-power':/);
});

test('lightmap version changes invalidate old F1 atlas caches', () => {
  assert.ok(LIGHTMAP_CACHE_VERSION >= 7);
  const atlas = { layoutHash: 'f1-new', chartCount: 20 };
  const meta = { ...atlas, cacheVersion: LIGHTMAP_CACHE_VERSION, encoding: LIGHTMAP_ENCODING, atlasSize: 2048, maxRange: 32 };
  assert.equal(isLightmapCacheCompatible(meta, atlas, 2048, 32), true);
  assert.equal(isLightmapCacheCompatible({ ...meta, cacheVersion: LIGHTMAP_CACHE_VERSION - 1 }, atlas, 2048, 32), false);
});

test('north F1 airlock to lift B has a flush threshold and a clear open-door passage', async () => {
  await RAPIER.init();
  const sill = room.group.getObjectByName('f1-elev3-sill-north');
  assert.ok(sill);
  sill.updateWorldMatrix(true, false);
  const sillBounds = new THREE.Box3().setFromObject(sill);
  assert.ok(Math.abs(sillBounds.max.y - F1_Y) <= 0.002, `north sill top ${sillBounds.max.y}`);
  assert.ok(sill.geometry.parameters.height <= 0.005, 'threshold geometry stays within 5mm');
  const shaftLintel = room.group.getObjectByName('lift-b-shaft-front-lintel');
  assert.ok(shaftLintel);
  assert.ok(shaftLintel.position.y - 0.275 > F1_Y + 3.854, 'shaft lintel clears the full north door aperture');

  const world = new RAPIER.World({ x: 0, y: -30, z: 0 });
  const sourceByCollider = new Map();
  for (const shape of room.physicsShapes) {
    if (shape.type !== 'box') continue;
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(...shape.position));
    const collider = world.createCollider(RAPIER.ColliderDesc.cuboid(...shape.halfExtents), body);
    sourceByCollider.set(collider.handle, shape);
  }
  for (const entry of room.kinematicPlatforms.filter((item) => item.object.name === 'lift-B-car-floor')) {
    entry.object.updateWorldMatrix(true, false);
    const position = entry.object.getWorldPosition(new THREE.Vector3());
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(position.x, position.y, position.z));
    world.createCollider(RAPIER.ColliderDesc.cuboid(...entry.size.map((value) => value / 2)), body);
  }
  // Represent the actual north airlock and B-cabin leaves at their fully
  // retracted positions. Their closed poses intentionally span the doorway.
  for (const door of room.doors.filter((item) => item.pivot.name.includes('north'))) {
    for (const leaf of door.leaves ?? []) {
      leaf.mesh.position.x = leaf.baseX + leaf.side * 2.02;
      leaf.mesh.updateWorldMatrix(true, false);
      const position = leaf.mesh.getWorldPosition(new THREE.Vector3());
      const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(position.x, position.y, position.z));
      world.createCollider(RAPIER.ColliderDesc.cuboid(door.leafWidth / 2, door.height / 2, door.thickness / 2), body);
    }
  }
  for (const entry of room.kinematicPlatforms.filter((item) => /^lift-B-door-n-[lr]$/.test(item.object.name))) {
    entry.object.position.x = entry.object.name.endsWith('-l') ? -3.04 : 3.04;
    entry.object.updateWorldMatrix(true, false);
    const position = entry.object.getWorldPosition(new THREE.Vector3());
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(position.x, position.y, position.z));
    world.createCollider(RAPIER.ColliderDesc.cuboid(...entry.size.map((value) => value / 2)), body);
  }
  world.step();
  const robotEnvelope = new RAPIER.Cuboid(0.8, 0.65, 0.9);
  // The complete north-side route from the vestibule, over the flush sill,
  // through the B-cabin aperture and into the cabin must have no static hit.
  for (const z of [-83.41, -83.2, -82.95, -82.55]) {
    const hit = world.intersectionWithShape({ x: 0, y: F1_Y + 0.72, z }, { x: 0, y: 0, z: 0, w: 1 }, robotEnvelope);
    assert.ok(!hit, hit ? `open north passage blocked at z=${z} by ${JSON.stringify(sourceByCollider.get(hit.handle))}` : `open north passage blocked at z=${z}`);
    const floor = world.castRay(new RAPIER.Ray({ x: 0, y: F1_Y + 0.05, z }, { x: 0, y: -1, z: 0 }), 0.1, true);
    assert.ok(floor && Math.abs(floor.timeOfImpact - 0.05) <= 0.002, `floor height mismatch at z=${z}`);
  }
  world.free();
});

test('F1 airlock dark trims clear their support surfaces and atrium props have no floating blue slabs', () => {
  for (const name of ['f1-airlock-skirt-1-north', 'f1-airlock-skirt--1-north']) {
    const skirt = room.group.getObjectByName(name);
    assert.ok(skirt, name);
    skirt.updateWorldMatrix(true, false);
    const bounds = new THREE.Box3().setFromObject(skirt);
    assert.ok(bounds.min.y >= F1_Y + 0.019, `${name} clears the floor by at least 19mm`);
  }
  for (const name of ['f1-airlock-guide-1-north', 'f1-airlock-guide--1-north']) {
    const guide = room.group.getObjectByName(name);
    assert.ok(guide, name);
    guide.updateWorldMatrix(true, false);
    const bounds = new THREE.Box3().setFromObject(guide);
    assert.ok(bounds.min.y >= F1_Y + 0.009, `${name} clears the floor by at least 9mm`);
  }
  for (const removed of ['f1-gantry-rounded-crossbeam', 'f1-gantry-cross-detail', 'f1-calibration-display-case', 'f1-gallery-window', 'f1-control-window-glass']) {
    assert.equal(room.group.getObjectByName(removed), undefined, `${removed} removed`);
  }
  const cabinets = [];
  f1.traverse((object) => { if (object.name === 'f1-service-cabinet') cabinets.push(object); });
  assert.equal(cabinets.length, 3);
  for (const cabinet of cabinets) {
    cabinet.updateWorldMatrix(true, false);
    const bounds = new THREE.Box3().setFromObject(cabinet);
    assert.ok(Math.abs(bounds.min.y - F1_Y) <= 0.002, `${cabinet.name} rests on the hall floor`);
  }
  let largeBlueGlass = false;
  f1.traverse((object) => {
    if (!object.isMesh || !object.material?.transparent || object.material.opacity > 0.25) return;
    object.geometry.computeBoundingBox();
    const size = object.geometry.boundingBox.getSize(new THREE.Vector3());
    if (size.x * size.y * size.z > 8 && object.material.color.b > object.material.color.r * 1.15) largeBlueGlass = true;
  });
  assert.equal(largeBlueGlass, false, 'no oversized blue glass panel remains in the atrium');
});

test('full atlas UV allocation accepts the enlarged two-lift room', async () => {
  const scene = new THREE.Scene();
  scene.add(room.group);
  const atlas = await buildStaticLightmapAtlasUVAsync({ scene, config: room.hybridShadowConfig });
  assert.ok(atlas.chartCount > 0);
  assert.notEqual(atlas.layoutHash, '17531a4c');
  for (const mesh of [room.group.getObjectByName('f1-floor'), room.group.getObjectByName('f1-wall-east-west')]) {
    const uv = mesh.geometry.getAttribute('uv1');
    assert.ok(uv && uv.array.every((v) => Number.isFinite(v) && v >= 0 && v <= 1), mesh.name);
  }
});

test('lightmap shader keeps room ambient lighting available for bright F1', async () => {
  const scene = new THREE.Scene();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  const player = new THREE.Group();
  scene.add(mesh, player);
  const system = createBakedLightmapSystem({ renderer: {}, scene, player, config: { lights: [] } });
  const stopBeforeGpu = new Error('CPU shader inspection complete');
  try {
    await assert.rejects(system.bakeStaticAtlasAsync(async () => { throw stopBeforeGpu; }), (err) => err === stopBeforeGpu);
    const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
    mesh.material.onBeforeCompile(shader, {});
    assert.doesNotMatch(shader.fragmentShader, /hUpperFloor/);
  } finally {
    system.dispose();
  }
});

function matching(root, re) {
  const found = [];
  root.traverse(object => { if (re.test(object.name)) found.push(object); });
  return found;
}

function bounds(mesh) {
  return new THREE.Box3().setFromObject(mesh, true);
}

test('every side rib clears its own skirt, and door jambs and seals clear floors and skirts', () => {
  const skirts = matching(airlock, /^f1-airlock-skirt-/);
  const ribs = matching(airlock, /^f1-airlock-rib-/);
  assert.equal(skirts.length, 4);
  assert.equal(ribs.length, 8);
  const overlap = (a, b, axis) => Math.min(a.max[axis], b.max[axis]) - Math.max(a.min[axis], b.min[axis]);
  for (const skirt of skirts) {
    const base = bounds(skirt);
    assert.ok(Math.abs(base.max.y - (F1_Y + 0.42)) < 1e-6);
    const above = ribs.filter(rib => ['x', 'z'].every(axis => overlap(base, bounds(rib), axis) > 0));
    assert.equal(above.length, 2, skirt.name);
    for (const rib of above) {
      const box = bounds(rib);
      assert.equal(base.intersectsBox(box), false, rib.name);
      assert.ok(overlap(base, box, 'y') <= -0.00399, rib.name);
      assert.ok(Math.abs(box.max.y - (F1_Y + 4)) < 1e-6);
    }
  }
  const jambs = matching(room.group, /^f1-(portal-jamb|pocket[12]-seal-)/);
  assert.equal(jambs.length, 20);
  for (const jamb of jambs) {
    const box = bounds(jamb);
    assert.ok(box.min.y > F1_Y + 0.002, jamb.name);
    for (const skirt of skirts) assert.ok(!box.intersectsBox(bounds(skirt)), jamb.name);
  }
});

test('all four atrium signs clear buttresses, gallery deck, stanchions and rail by half a metre', () => {
  const signs = matching(f1, /^f1-level-sign$/);
  const obstacles = matching(f1, /^f1-(portal-buttress|gallery-(deck|edge|reveal|rail|stanchion))$/);
  assert.equal(signs.length, 4);
  assert.equal(obstacles.length, 22);
  assert.equal(new Set(signs.map(s => [Math.sign(s.position.x), Math.sign(s.position.z - F1_MID_Z)].join())).size, 4);
  for (const sign of signs) {
    const buffer = bounds(sign).expandByScalar(0.5);
    for (const item of obstacles) assert.ok(!buffer.intersectsBox(bounds(item)), item.name);
    const eye = new THREE.Vector3(0, F1_Y + 1.1, F1_MID_Z);
    const face = bounds(sign);
    for (const x of [face.min.x, face.max.x]) for (const y of [face.min.y, face.max.y]) {
      const corner = new THREE.Vector3(x, y, sign.position.z);
      const ray = new THREE.Raycaster(eye, corner.clone().sub(eye).normalize(), 0, eye.distanceTo(corner) - 0.01);
      const blockers = ray.intersectObjects([...obstacles, f1.getObjectByName('f1-charging-dock')], true);
      assert.equal(blockers.length, 0, blockers[0]?.object.name);
    }
  }
  assert.equal(matching(f1, /floor-guardrail|guardrail-elbow|service-line/).length, 0);
  assert.equal(matching(f1, /^f1-bay-plinth$/).length, 8);
});

test('wall monitors have pitched glass, metal bezels and physical status lamps', () => {
  const screens = matching(f1, /^f1-(elevator-[AB]-sign|console-screen)$/);
  assert.equal(screens.length, 26);
  for (const screen of screens) {
    const normal = screen.getWorldDirection(new THREE.Vector3());
    assert.ok(Math.abs(normal.y + Math.sin(Math.PI / 18)) < 1e-6);
    assert.equal(screen.material.roughness, 0.12);
    assert.ok(screen.material.map.isCanvasTexture);
    assert.ok(screen.parent.getObjectByName('monitor-bezel'));
    assert.ok(screen.parent.getObjectByName('monitor-led'));
  }
});

const { createPlayer } = await import('../src/models/createPlayer.js');
const { createPhysicsWorld } = await import('../src/systems/createPhysicsWorld.js');
const { createPickupInteraction, canDock } = await import('../src/systems/createPickupInteraction.js');
const { captureCheckpoint, restoreCheckpoint, saveCheckpoint, readCheckpoint } = await import('../src/systems/checkpoint.js');

async function simulation() {
  const level = createIndustrialRoom();
  const player = createPlayer();
  player.position.copy(level.dock.position).add(new THREE.Vector3(-1.25, 0.54, -3));
  const physics = await createPhysicsWorld(level, player);
  const controller = createDoorController(level, physics);
  level.attachDoorController(controller);
  return { level, player, physics, controller };
}

test('Rapier robot docks, lowers, charges, releases and restores the F1 checkpoint in a fresh world', async t => {
  const dock = f1.getObjectByName('f1-charging-dock');
  assert.ok(dock);
  assert.equal(matching(dock, /^dock-fin$/).length, 15);
  assert.equal(matching(dock, /^dock-capacitor$/).length, 2);
  assert.equal(matching(dock, /^dock-charge-led$/).length, 24);
  assert.equal(matching(dock, /^dock-cantilever$/).length, 2);
  const oldRAF = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = cb => setImmediate(cb);
  t.after(() => { globalThis.requestAnimationFrame = oldRAF; });
  const { level, player, physics, controller } = await simulation();
  t.after(() => physics.dispose());
  level.setElevatorFloorImmediate('F1');
  const bridge = level.doors.find(d => d.verticalLift);
  controller.setDoorImmediate(bridge, true);
  controller.setDoorImmediate(level.doors.find(d => d.pivot.name === 'f1-airlock-gate-hall-pivot'), true);
  level.pickups[0].collected = true;
  level.pickups[0].removePhysics();
  const body = physics.playerBody;
  const { x, y, z } = level.dock.position;
  physics.world.step();
  const cast = (p, dir) => physics.world.castRay(new RAPIER.Ray(p, dir), 4, true)?.timeOfImpact;
  const floor = cast({ x, y: y + 1, z }, { x: 0, y: -1, z: 0 });
  assert.ok(Math.abs(floor - 0.92) < 0.002, 'deck is exactly 80 mm high');
  const ceiling = cast({ x, y: y + 1, z }, { x: 0, y: 1, z: 0 });
  assert.ok(ceiling > 1.7 && ceiling < 1.8, 'solid canopy above the open berth');
  const back = cast({ x, y: y + 1.3, z }, { x: 0, y: 0, z: 1 });
  assert.ok(back >= 1 && back < 1.05, 'solid spine behind the robot');
  let save, calls = 0;
  const interaction = createPickupInteraction(player, physics, {
    onCharge() {
      calls++;
      save = captureCheckpoint(level, controller, body, 37.5, 100, 1);
    },
  });
  assert.equal(canDock(level.dock, level.spawn), false);
  assert.equal(canDock(level.dock, body.translation()), true);
  const dt = physics.fixedTimeStep;
  function step() {
    interaction.update(dt);
    player.userData.setBodyLower(interaction.lowering, dt);
    player.userData.updateMotion(dt);
    physics.syncPlayerColliders();
    physics.world.step();
    player.position.copy(body.translation());
    player.quaternion.copy(body.rotation());
    interaction.finishIfDone();
  }
  body.addForce({ x: 0, y: 0, z: -650 }, true);
  body.addTorque({ x: 0, y: 300, z: 0 }, true);
  interaction.startDock(level.dock);
  for (let i = 0; i < 1100 && !interaction.charging; i++) step();
  assert.ok(interaction.charging, JSON.stringify(body.translation()));
  for (let i = 0; i < 60; i++) step();
  assert.equal(calls, 1);
  assert.ok(player.userData.isBodyLowered());
  // Robot backs (+Z) into dock while facing outward (-Z, yaw = 0 -> quat.w ~ ±1).
  assert.ok(Math.abs(body.rotation().w) > 0.99, `expected outward yaw=0, got quat=${JSON.stringify(body.rotation())}`);
  assert.ok(Math.abs(body.translation().y - F1_Y - 0.60) < 0.045);
  assert.ok(Math.hypot(body.translation().x - dock.position.x, body.translation().z - dock.position.z) < 0.06);
  assert.equal(interaction.charge(37.5, 100, 0.5), 44.5);
  interaction.releaseDock();
  assert.equal(interaction.charge(44.5, 100, 0.5), 44.5);
  for (let i = 0; i < 120 && interaction.active; i++) step();
  assert.ok(!interaction.active && player.userData.isBodyAtRestHeight());
  interaction.startDock(level.dock);
  for (let i = 0; i < 200 && !interaction.charging; i++) step();
  assert.equal(calls, 2);
  assert.equal(interaction.charge(99.9, 100, 0.05), 100);
  assert.equal(interaction.charging, false);
  for (let i = 0; i < 120 && interaction.active; i++) step();
  assert.ok(!interaction.active && player.userData.isBodyAtRestHeight());
  for (let i = 0; i < 150; i++) {
    body.setLinvel({ x: 0, y: body.linvel().y, z: -2 }, true);
    step();
  }
  assert.ok(body.translation().z < dock.position.z - 2);
  let raw = '';
  const storage = { getItem: () => raw, setItem: (_, value) => { raw = value; } };
  assert.equal(saveCheckpoint(save, storage), true, JSON.stringify(save));
  const restored = readCheckpoint(storage);
  assert.deepEqual(restored, save);
  assert.equal(saveCheckpoint(save, { setItem() { throw new Error('quota'); } }), false);
  for (const bad of [{ version: 0 }, { power: -1 }, { doors: {} }, { puzzle: {} },
    { collectedIds: ['invalid'] }, { rotation: {} }, { batteryCount: 3 }]) {
    raw = JSON.stringify({ ...save, ...bad });
    assert.equal(readCheckpoint(storage), null);
  }
  raw = '{';
  assert.equal(readCheckpoint(storage), null);

  const next = await simulation();
  t.after(() => next.physics.dispose());
  restoreCheckpoint(restored, next.level, next.controller, next.physics, next.player);
  assert.equal(next.level.pickups[0].object.parent, null);
  assert.equal(next.level.pickups[1].collected, false);
  assert.equal(next.level.getElevatorState().floor, 'F1');
  assert.ok(next.controller.getDoorState(next.level.doors.find(d => d.verticalLift)).isOpen);
  assert.deepEqual(next.controller.captureDoors(), save.doors);
  assert.deepEqual(next.level.capturePuzzle(), save.puzzle);
  assert.ok(next.player.position.distanceTo(save.position) < 1e-5);
  assert.ok(next.player.quaternion.angleTo(new THREE.Quaternion().copy(save.rotation)) < 0.001);
  next.physics.world.step();
  assert.ok(next.player.position.distanceTo(next.physics.playerBody.translation()) < 0.005);
});

const { createThirdPersonCamera } = await import('../src/camera/thirdPersonCamera.js');

test('Elevator ascent and descent keep third-person camera height continuous without jumping at y=10', () => {
  const testRoom = createIndustrialRoom();
  const doorCtrl = { doors: [] };
  const playerObj = new THREE.Object3D();
  const cabinA = testRoom.group.getObjectByName('room3-elevator-cabin');
  const cabinB = testRoom.group.getObjectByName('lift-B-cabin');
  assert.ok(cabinA && cabinB);

  let portalState = {
    elevY: 0,
    northY: F1_Y,
    northHallDoorOpen: 0,
    northElevDoorOpen: 0,
    elevSouthOpen: 0,
    elevNorthOpen: 0,
    b1OuterDoorOpen: 0,
    b1ElevDoorOpen: 0,
    f1ElevDoorOpen: 0,
    f1HallDoorOpen: 0,
    exitAirlockOpening: 0,
  };
  const camRoom = Object.create(testRoom);
  camRoom.getPortalState = () => portalState;

  // Lift A: B1 (y=0) -> F1 (y=14) -> B1 (y=0) in small continuous steps
  playerObj.position.set(0, 0.72, B1_CABIN_Z);
  const camCtrl = createThirdPersonCamera(playerObj, camRoom, doorCtrl, { introDuration: 0 });
  const dt = 1 / 60;
  const maxStepJump = 0.65;

  for (const [label, z, dir] of [
    ['Lift A up', B1_CABIN_Z, 1],
    ['Lift A down', B1_CABIN_Z, -1],
    ['Lift B down', NORTH_CABIN_Z, -1],
    ['Lift B up', NORTH_CABIN_Z, 1],
  ]) {
    const startY = dir > 0 ? 0 : F1_Y;
    portalState = { ...portalState, elevY: z === B1_CABIN_Z ? startY : 0, northY: z === NORTH_CABIN_Z ? startY : F1_Y };
    cabinA.position.y = portalState.elevY;
    cabinB.position.y = portalState.northY;
    playerObj.position.set(0, startY + 0.72, z);
    camCtrl.rebaseLift(0);
    camCtrl.updatePosition(0);
    // Re-sync camera position cleanly at start of sweep by running a few settling ticks.
    for (let k = 0; k < 40; k++) camCtrl.updatePosition(dt);

    let prevCamY = camCtrl.camera.position.y;
    const steps = 140; // 0.1m per step across y = 0..14 (passes right through y = 10.0)
    for (let i = 1; i <= steps; i++) {
      const floorY = dir > 0 ? (i / steps) * F1_Y : (1 - i / steps) * F1_Y;
      portalState = { ...portalState, elevY: z === B1_CABIN_Z ? floorY : 0, northY: z === NORTH_CABIN_Z ? floorY : F1_Y };
      cabinA.position.y = portalState.elevY;
      cabinB.position.y = portalState.northY;
      playerObj.position.set(0, floorY + 0.72, z);
      camCtrl.updatePosition(dt);
      const curCamY = camCtrl.camera.position.y;
      const dy = Math.abs(curCamY - prevCamY);
      assert.ok(Number.isFinite(curCamY), `${label} camera Y non-finite at floorY=${floorY.toFixed(2)}`);
      assert.ok(
        dy < maxStepJump,
        `${label} camera Y jumped by ${dy.toFixed(3)}m at floorY=${floorY.toFixed(2)} (prev=${prevCamY.toFixed(3)}, cur=${curCamY.toFixed(3)})`,
      );
      // Camera should never get violently pushed far above the cabin ceiling or sunk below the floor.
      assert.ok(curCamY >= floorY + 0.2, `${label} camera sunk below floor at floorY=${floorY.toFixed(2)}`);
      assert.ok(curCamY <= floorY + 4.8, `${label} camera blasted above ceiling at floorY=${floorY.toFixed(2)}`);
      prevCamY = curCamY;
    }
  }

  // Lift B -> Lift A rebase handoff at y=0 preserves camera Y and shifts Z cleanly.
  portalState = { ...portalState, elevY: 0, northY: 0 };
  cabinA.position.y = 0;
  cabinB.position.y = 0;
  playerObj.position.set(0, 0.72, NORTH_CABIN_Z);
  for (let k = 0; k < 20; k++) camCtrl.updatePosition(dt);
  const preHandoffY = camCtrl.camera.position.y;
  const preHandoffZ = camCtrl.camera.position.z;
  const zOffset = B1_CABIN_Z - NORTH_CABIN_Z;
  playerObj.position.z += zOffset;
  camCtrl.rebaseLift(zOffset);
  camCtrl.updatePosition(dt);
  assert.ok(Math.abs(camCtrl.camera.position.y - preHandoffY) < 0.05, 'rebaseLift keeps camera Y stable');
  assert.ok(Math.abs((camCtrl.camera.position.z - preHandoffZ) - zOffset) < 0.1, 'rebaseLift shifts camera Z by zOffset');
});

test('B1 north airlock to Machinery Hall has clear passage and flush floor at y=0', async () => {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -30, z: 0 });
  const sourceByCollider = new Map();
  for (const shape of room.physicsShapes) {
    if (shape.type !== 'box') continue;
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(...shape.position));
    const collider = world.createCollider(RAPIER.ColliderDesc.cuboid(...shape.halfExtents), body);
    sourceByCollider.set(collider.handle, shape);
  }
  world.step();
  const chassis = new RAPIER.Cuboid(0.8, 0.65, 0.9);
  // Check clear passage from Lift B north threshold through B1 north airlock onto Machinery Hall landing & bridge.
  for (const z of [-92.5, -94.0, -95.7, -96.8, -99.0, -104.0, -112.0]) {
    const hit = world.intersectionWithShape({ x: 0, y: 0.72, z }, { x: 0, y: 0, z: 0, w: 1 }, chassis);
    assert.equal(hit, null, hit ? `blocked at z=${z} by ${JSON.stringify(sourceByCollider.get(hit.handle))}` : 'clear');
    const floor = world.castRay(new RAPIER.Ray({ x: 0, y: 0.05, z }, { x: 0, y: -1, z: 0 }), 0.1, true);
    assert.ok(floor && Math.abs(floor.timeOfImpact - 0.05) <= 0.005, `floor gap at z=${z}`);
  }
  world.free();
});

test('Closed Elevator A/B cabins block F1 light leakage (ambient blend & F1 spots)', () => {
  const closedState = {
    elevY: F1_Y, northY: F1_Y,
    northSouthOpen: 0, northElevDoorOpen: 0,
    elevNorthOpen: 0, f1ElevDoorOpen: 0,
  };
  assert.equal(f1LightBlend({ x: 0, y: F1_Y + 0.72, z: NORTH_CABIN_Z }, closedState), 0);
  assert.equal(f1LightBlend({ x: 0, y: F1_Y + 0.72, z: B1_CABIN_Z }, closedState), 0);
  const openNorthState = { ...closedState, northSouthOpen: 1, northElevDoorOpen: 1.9 };
  assert.ok(f1LightBlend({ x: 0, y: F1_Y + 0.72, z: NORTH_CABIN_Z }, openNorthState) > 0.99);

  // Room lights drop to 0 inside closed Lift B cabin at F1 height (use fresh room so doorController isn't bound to freed world).
  const lightRoom = createIndustrialRoom();
  const lightRoomEntries = lightRoom.hybridShadowConfig.lights.filter((entry) => entry.roomZone === 'f1');
  lightRoom.setElevatorFloorImmediate('F1');
  lightRoom.update(0, 0, { playerPosition: new THREE.Vector3(0, F1_Y + 0.72, NORTH_CABIN_Z) });
  for (const entry of lightRoomEntries) {
    if (entry.isDynamicLight) continue;
    assert.equal(entry.light.intensity, 0, `${entry.label} should be blocked inside closed Lift B cabin`);
  }
});

test('All F1 console screens and portal/gallery signs use distinct canvas textures', () => {
  const consoleScreens = matching(f1, /^f1-console-screen$/);
  const portalSigns = matching(f1, /^f1-level-sign$/);
  const gallerySigns = matching(f1, /^f1-level-sector-sign$/);
  const elevSigns = matching(f1, /^f1-elevator-[AB]-sign$/);
  assert.equal(consoleScreens.length, 24);
  assert.equal(portalSigns.length, 4);
  assert.equal(gallerySigns.length, 4);
  assert.equal(elevSigns.length, 2);
  assert.equal(new Set(consoleScreens.map((m) => m.material.map.uuid)).size, 24, 'all 24 console screens unique');
  assert.equal(new Set(portalSigns.map((m) => m.material.map.uuid)).size, 4, 'all 4 portal signs unique');
  assert.equal(new Set(gallerySigns.map((m) => m.material.map.uuid)).size, 4, 'all 4 gallery signs unique');
  assert.equal(new Set(elevSigns.map((m) => m.material.map.uuid)).size, 2, 'both elevator signs unique');
});

test('Tasks 2, 3, and 4 UI contracts are present in main.js and style.css', async () => {
  const fs = await import('node:fs/promises');
  const mainSrc = await fs.readFile(new URL('../src/main.js', import.meta.url), 'utf8');
  const cssSrc = await fs.readFile(new URL('../src/style.css', import.meta.url), 'utf8');
  assert.match(mainSrc, /isLineOfSightClear/);
  assert.match(mainSrc, /losRaycaster\.far\s*=\s*dist\s*-\s*0\.18/);
  assert.match(mainSrc, /const DOCK_HOLD_DURATION = 600/);
  assert.match(mainSrc, /长按 Q 充电/);
  assert.match(mainSrc, /lowPowerStage === 'wait-anim'/);
  assert.match(mainSrc, /forcedAnimActive = wakeUpActive \|\| pickupInteraction\.active \|\| batteryRevealLock/);
  assert.match(mainSrc, /tutorialModal\.classList\.add\('is-visible'\)/);
  assert.match(cssSrc, /\.tutorial-modal\.is-visible/);
});

test('getShaderVariantKey deduplicates non-program pipeline states and hashes ShaderMaterial source', () => {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const matA = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    transparent: false,
    depthTest: true,
    depthWrite: true,
  });
  const matB = new THREE.MeshStandardMaterial({
    color: 0x333333,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const meshA = new THREE.Mesh(geo, matA);
  const meshB = new THREE.Mesh(geo, matB);
  meshA.castShadow = true;
  meshA.receiveShadow = true;
  meshB.castShadow = false;
  meshB.receiveShadow = false;

  assert.equal(
    getShaderVariantKey(meshA, matA, { shadowMapEnabled: false }),
    getShaderVariantKey(meshB, matB, { shadowMapEnabled: false }),
    'depthTest, depthWrite, castShadow, plain transparent, and receiveShadow (when shadowMap disabled) share one program key',
  );
  assert.notEqual(
    getShaderVariantKey(meshA, matA, { shadowMapEnabled: true }),
    getShaderVariantKey(meshB, matB, { shadowMapEnabled: true }),
    'receiveShadow splits program key only when shadowMap is enabled',
  );

  const doubleSideMat = matA.clone();
  doubleSideMat.side = THREE.DoubleSide;
  assert.notEqual(
    getShaderVariantKey(meshA, matA, { shadowMapEnabled: false }),
    getShaderVariantKey(meshA, doubleSideMat, { shadowMapEnabled: false }),
    'DoubleSide remains a distinct WebGLProgram variant per Three.js getProgramCacheKeyBooleans',
  );

  const shaderA = new THREE.ShaderMaterial({
    vertexShader: 'void main() { gl_Position = vec4(1.0); }',
    fragmentShader: 'void main() { gl_FragColor = vec4(1.0); }',
  });
  const shaderB = new THREE.ShaderMaterial({
    vertexShader: 'void main() { gl_Position = vec4(1.0); }',
    fragmentShader: 'void main() { gl_FragColor = vec4(1.0); }',
  });
  const shaderC = new THREE.ShaderMaterial({
    vertexShader: 'void main() { gl_Position = vec4(1.0); }',
    fragmentShader: 'void main() { gl_FragColor = vec4(0.5); }',
  });
  assert.equal(getShaderVariantKey(meshA, shaderA), getShaderVariantKey(meshB, shaderB));
  assert.notEqual(getShaderVariantKey(meshA, shaderA), getShaderVariantKey(meshA, shaderC));

  const s = new THREE.Scene();
  s.add(meshA, meshB, new THREE.Mesh(geo, shaderA), new THREE.Mesh(geo, shaderB), new THREE.Mesh(geo, shaderC));
  const collected = collectShaderVariantTargets(s, { shadowMapEnabled: false });
  assert.equal(collected.totalMaterials, 5);
  assert.equal(collected.variantCount, 3);
  assert.equal(collected.targets.length, 3);
});

test('compileShaderTargetsInBatches compiles all variants in parallel batches and supports cancellation', async () => {
  const targets = Array.from({ length: 17 }, (_, i) => ({ obj: { id: i }, key: `k-${i}` }));
  let active = 0;
  let maxActive = 0;
  let yields = 0;
  const compiledIds = [];
  const progressEvents = [];
  const renderer = {
    async compileAsync(obj) {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await Promise.resolve();
      compiledIds.push(obj.id);
      active -= 1;
    },
  };
  const res = await compileShaderTargetsInBatches({
    renderer,
    scene: {},
    camera: {},
    targets,
    batchSize: 8,
    onProgress: (done, total) => progressEvents.push([done, total]),
    yieldFrame: async () => { yields += 1; },
  });
  assert.deepEqual(res, { compiled: 17, total: 17, cancelled: false });
  assert.equal(compiledIds.length, 17);
  assert.equal(maxActive, 8, 'runs up to batchSize compileAsync calls concurrently');
  assert.equal(yields, 2, 'yields only between batches (8, 8, 1 -> 2 yields)');
  assert.deepEqual(progressEvents, [[8, 17], [16, 17], [17, 17]]);

  let cancel = false;
  const cancelledIds = [];
  const cancelRes = await compileShaderTargetsInBatches({
    renderer: {
      async compileAsync(obj) {
        cancelledIds.push(obj.id);
      },
    },
    scene: {},
    camera: {},
    targets,
    batchSize: 6,
    onProgress: (done) => { if (done >= 6) cancel = true; },
    isCancelled: () => cancel,
    yieldFrame: async () => {},
  });
  assert.equal(cancelRes.cancelled, true);
  assert.equal(cancelledIds.length, 6);
});

test('Machinery Hall uses a compact point light budget and baked lightmap GLSL avoids 4x tracePlayerShadow duplication', async () => {
  const machinery = room.group.getObjectByName('machinery-hall-room2');
  assert.ok(machinery);
  let machineryPointLights = 0;
  let totalPointLights = 0;
  machinery.traverse((o) => { if (o.isPointLight) machineryPointLights += 1; });
  room.group.traverse((o) => { if (o.isPointLight) totalPointLights += 1; });
  assert.ok(machineryPointLights <= 6, `expected <= 6 machinery point lights, got ${machineryPointLights}`);
  assert.ok(totalPointLights <= 8, `expected <= 8 total scene point lights, got ${totalPointLights}`);

  const fs = await import('node:fs/promises');
  const lmSrc = await fs.readFile(new URL('../src/systems/createBakedLightmapSystem.js', import.meta.url), 'utf8');
  const traceCalls = (lmSrc.match(/tracePlayerShadow\s*\(/g) || []).length;
  // 1 definition + 1 loop call site
  assert.equal(traceCalls, 2, `expected 1 definition + 1 call site for tracePlayerShadow, got ${traceCalls}`);
  const evalCalls = (lmSrc.match(/evalSpotUnshadowedIrr\s*\(/g) || []).length;
  // 1 definition + 1 call site in LM_APPLY_END_WORLD_GLSL + 1 in LM_APPLY_END_ELEV_GLSL
  assert.equal(evalCalls, 3, `expected 1 definition + 2 loop call sites for evalSpotUnshadowedIrr, got ${evalCalls}`);
  assert.match(lmSrc, /if \( mat\.emissiveMap && isBrightEmissive\( mat, 0\.4 \) \)|if \(mat\.emissiveMap && isBrightEmissive\(mat, 0\.4\)\)/);
});

test('FreeCamera portal visibility culls by camera position instead of enabling all 9 regions', () => {
  const visRoom = createIndustrialRoom();
  const countVisible = () => visRoom.hybridShadowConfig.portalGroups.filter((g) => g.visible).length;
  const totalGroups = visRoom.hybridShadowConfig.portalGroups.length;
  assert.equal(totalGroups, 9);

  const f1Hall = visRoom.group.getObjectByName('f1-hall-group');
  const machinery = visRoom.group.getObjectByName('machinery-hall-room2');
  const b1North = visRoom.group.getObjectByName('b1-north-airlock-group');
  const elev = visRoom.group.getObjectByName('puzzle-elev-room-group') ?? visRoom.hybridShadowConfig.portalGroups[3];
  const room1 = visRoom.hybridShadowConfig.portalGroups[0];
  assert.ok(f1Hall && machinery && b1North && elev && room1);

  // FreeCam in Room 1
  visRoom.updatePortalVisibility(new THREE.Vector3(0, 2.0, 2.0), true);
  assert.ok(room1.visible, 'Room 1 visible when FreeCam is in Room 1');
  assert.equal(f1Hall.visible, false, 'F1 hidden when FreeCam is in Room 1');
  assert.equal(machinery.visible, false, 'Machinery Hall hidden when FreeCam is in Room 1');
  assert.ok(countVisible() <= 4, `expected <= 4 visible groups in Room 1 FreeCam, got ${countVisible()}`);

  // FreeCam in F1 Atrium
  visRoom.updatePortalVisibility(new THREE.Vector3(0, 18.0, -64.0), true);
  assert.ok(f1Hall.visible, 'F1 visible when FreeCam is in F1');
  assert.equal(room1.visible, false, 'Room 1 hidden when FreeCam is in F1');
  assert.equal(machinery.visible, false, 'Machinery Hall hidden when FreeCam is in F1');
  assert.ok(countVisible() <= 4, `expected <= 4 visible groups in F1 FreeCam, got ${countVisible()}`);

  // FreeCam in Machinery Hall
  visRoom.updatePortalVisibility(new THREE.Vector3(0, 4.0, -110.0), true);
  assert.ok(machinery.visible, 'Machinery Hall visible when FreeCam is in Machinery Hall');
  assert.ok(b1North.visible, 'B1 north airlock visible adjacent to Machinery Hall');
  assert.equal(room1.visible, false, 'Room 1 hidden when FreeCam is in Machinery Hall');
  assert.equal(f1Hall.visible, false, 'F1 hidden when FreeCam is in Machinery Hall');
  assert.ok(countVisible() <= 4, `expected <= 4 visible groups in Machinery Hall FreeCam, got ${countVisible()}`);

  // Null position fallback also avoids rendering all 9 groups
  visRoom.updatePortalVisibility(null, false);
  assert.ok(countVisible() < totalGroups, 'null position fallback does not turn on all 9 regions');
});

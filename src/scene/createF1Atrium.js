import { createChargingDock } from './createChargingDock.js';
import { createMonitorMount, createTelemetry } from './createF1Monitor.js';
import * as THREE from 'three';
import { F1_W, F1_D, F1_H, F1_MIN_Z, F1_MAX_Z, F1_Y, F1_MID_Z } from './f1Layout.js';

const HALF_PI = Math.PI / 2;
const SIDES = [-1, 1];

function canvasMap(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function signMaterial(title, subtitle, random) {
  const map = canvasMap(1024, 208, (c) => {
    c.fillStyle = '#233d49';
    c.fillRect(0, 0, 1024, 512);
    c.fillStyle = '#d5ac65';
    c.fillRect(0, 0, 23, 512);
    c.font = 'bold 30px monospace';
    c.fillText(subtitle, 65, 55);
    c.fillStyle = '#e2e8e6';
    c.font = 'bold 80px Arial';
    c.fillText(title, 60, 154, 915);
    c.fillStyle = '#b4a99530';
    for (let i = 0; i < 1500; i++) c.fillRect(random() * 1024, random() * 208, random() * 3, 1.5);
  });
  return new THREE.MeshStandardMaterial({
    map, roughness: 0.6, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.24,
  });
}

function rounded(width, depth, r) {
  const w = width / 2;
  const d = depth / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-w + r, -d);
  shape.lineTo(w - r, -d);
  shape.quadraticCurveTo(w, -d, w, -d + r);
  shape.lineTo(w, d - r);
  shape.quadraticCurveTo(w, d, w - r, d);
  shape.lineTo(-w + r, d);
  shape.quadraticCurveTo(-w, d, -w, d - r);
  shape.lineTo(-w, -d + r);
  shape.quadraticCurveTo(-w, -d, -w + r, -d);
  return shape;
}

function profile(points) {
  return new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
}

// Positions below are in local metres relative to the centre of the resin slab.
export function createF1Atrium({
  parent, addBox, addColliderBox, addHull, occluders, puzzleLightsGroup, hybridLights, f1Spots, materials,
}) {
  const { floor, wall, frame, trim, equipment, accent, diffuser, indicator } = materials;
  const glass = new THREE.MeshStandardMaterial({
    color: 0xc4cbd0, roughness: 0.32, metalness: 0.06, transparent: true,
    opacity: 0.18, depthWrite: false, side: THREE.DoubleSide,
  });
  const rubber = trim.clone();
  rubber.color.setHex(0x383d40);
  rubber.metalness = 0.05;
  const dark = frame.clone();
  dark.color.setHex(0x415460);
  let seed = 752;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const pos = ([x, y, z]) => [x, F1_Y + y, F1_MID_Z + z];
  const collider = (p, size) => addColliderBox(pos(p), size);
  function box(name, p, size, mat = wall, solid = false, tile = 2.8) {
    return addBox('f1-' + name, size, pos(p), mat, tile, {
      parent, collide: solid, occlude: solid, castShadow: solid, isWall: solid && size[1] > 4,
      shapeType: name === 'floor' ? 'platform' : 'wall',
    });
  }
  function mesh(name, p, geometry, material, solid = false) {
    const m = new THREE.Mesh(geometry, material);
    m.name = 'f1-' + name;
    m.position.set(...pos(p));
    m.receiveShadow = true;
    m.castShadow = solid;
    if (solid) occluders.push(m);
    parent.add(m);
    return m;
  }
  function hull(m) {
    const vertices = m.geometry.attributes.position.array;
    const world = [];
    const v = new THREE.Vector3();
    for (let i = 0; i < vertices.length; i += 3) {
      v.fromArray(vertices, i).applyEuler(m.rotation);
      world.push(v.x, v.y, v.z);
    }
    addHull(m.position.toArray(), world);
  }
  function extrude(name, p, shape, depth, mat, bevel = 0.035, horizontal = false) {
    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 5,
    });
    geometry.translate(0, 0, -depth / 2);
    const uv = geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 3, uv.getY(i) / 3);
    const m = mesh(name, p, geometry, mat, true);
    if (horizontal) m.rotation.x = -HALF_PI;
    return m;
  }
  function drum(name, p, radius, height, mat, axis = 'y') {
    const m = mesh(name, p, new THREE.CylinderGeometry(radius, radius, height, radius > 0.5 ? 36 : 14), mat);
    if (axis === 'z') m.rotation.x = HALF_PI;
    if (axis === 'x') m.rotation.z = HALF_PI;
    return m;
  }
  function hose(name, points, r, mat = trim, closed = false) {
    const path = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), closed);
    return mesh(name, [0, 0, 0], new THREE.TubeGeometry(path, Math.max(12, points.length * 2), r, 8, closed), mat);
  }
  function plate(name, p, w, h, mat, yaw = 0, pitch = 0) {
    const m = mesh(name, p, new THREE.PlaneGeometry(w, h), mat);
    m.rotation.set(pitch, yaw, 0, 'YXZ');
    return m;
  }
  const mount = createMonitorMount();
  const displays = [];
  const makeDisplay = (text, status, wide = false, options = {}) => {
    const d = createTelemetry(text, status, wide, options);
    displays.push({ display: d, text, status, progress: options.progress ?? 0.88 });
    return d;
  };
  const diagDisplays = [
    makeDisplay('GRID 142 kW', 'F1 // POWER BUS', false, { style: 'bars', accent: '#62f2c8', progress: 0.78, seed: 1 }),
    makeDisplay('STANDBY', 'F1 // UNIT 02', false, { style: 'grid', accent: '#75ede7', progress: 0.64, seed: 2 }),
    makeDisplay('O2  20.9%', 'F1 // ATMOSPHERE', false, { style: 'gauge', accent: '#80d8ff', progress: 0.94, seed: 3 }),
  ];
  const diagnostics = diagDisplays.map((d) => d.glass);
  const portalSigns = {
    north: [
      signMaterial('NORTH CONCOURSE', 'F1 // LIFT-B ACCESS', random),
      signMaterial('ABYSS TRANSIT', 'LEVEL B1 // DEEP HALL', random),
    ],
    south: [
      signMaterial('CENTRAL ATRIUM', 'LEVEL F1 // OPERATIONS', random),
      signMaterial('SOUTH CONCOURSE', 'F1 // LIFT-A ACCESS', random),
    ],
  };
  const gallerySigns = {
    [-1]: [
      signMaterial('WEST GALLERY', 'F1 // AIR & THERMAL', random),
      signMaterial('CONTROL WING W', 'F1 // SECTOR 01-W', random),
    ],
    [1]: [
      signMaterial('EAST GALLERY', 'F1 // POWER & NET', random),
      signMaterial('CONTROL WING E', 'F1 // SECTOR 01-E', random),
    ],
  };
  const consoleSpecs = [
    // West wall (-1), 4 bays x 3 monitors = 12 unique displays
    ['THERMAL 21.4°C', 'HVAC // ZONE A', 'wave', '#64e8ff', 0.58],
    ['HUMIDITY 41%', 'AIR // RETURN', 'gauge', '#62f2c8', 0.41],
    ['FILTER 96.4%', 'SCRUBBER // W1', 'bars', '#75ede7', 0.96],
    ['O2  20.9%', 'ATMOS // WEST', 'gauge', '#80d8ff', 0.92],
    ['CO2  412 ppm', 'SENSOR // W2', 'wave', '#9ae6b4', 0.34],
    ['PRESS 101.3 kPa', 'SEAL // AIRLOCK', 'grid', '#75ede7', 0.85],
    ['FLOW  92%', 'PURIFIER // A', 'bars', '#62f2c8', 0.92],
    ['VALVE OPEN', 'DUCT // MAIN-W', 'grid', '#ffd166', 0.72],
    ['TEMP  22.1°C', 'COOLANT // LOOP', 'wave', '#64e8ff', 0.61],
    ['LIFT-B ABYSS', 'SHAFT // NORTH', 'grid', '#ffb86c', 0.68],
    ['LOCK ARMED', 'AIRLOCK // N1', 'gauge', '#ff9f7f', 0.88],
    ['CABIN  F1', 'STATUS // B-CAR', 'wave', '#75ede7', 1.0],
    // East wall (+1), 4 bays x 3 monitors = 12 unique displays
    ['LOAD 142.8 kW', 'POWER // BUS-E', 'bars', '#ffd166', 0.71],
    ['FREQ  50.0 Hz', 'GRID // SYNC', 'wave', '#62f2c8', 0.98],
    ['BUS  400 V', 'PHASE // THREE', 'gauge', '#80d8ff', 0.82],
    ['DOCK-01 READY', 'CHARGE // BAY', 'grid', '#75ede7', 0.90],
    ['CHARGE  0 A', 'INDUCTOR // A', 'bars', '#64e8ff', 0.50],
    ['CELL  OK', 'BMS // MONITOR', 'gauge', '#9ae6b4', 0.86],
    ['SEC-NET ON', 'COMMS // RELAY', 'grid', '#75ede7', 0.94],
    ['PING  2.4 ms', 'UPLINK // CORE', 'wave', '#62f2c8', 0.95],
    ['LOG  SYNCED', 'ARCHIVE // F1', 'bars', '#80d8ff', 0.76],
    ['LIFT-A SOUTH', 'SHAFT // MAIN', 'grid', '#ffb86c', 0.73],
    ['SEAL  NOMINAL', 'AIRLOCK // S1', 'gauge', '#62f2c8', 0.97],
    ['ACCESS  F1/B1', 'AUTH // CLEAR', 'wave', '#ffd166', 0.80],
  ];
  let consoleIdx = 0;

  box('floor', [0, -0.2, 0], [F1_W, 0.4, F1_D], floor, true, 5.6);
  box('ceiling', [0, F1_H + 0.2, 0], [F1_W + 0.8, 0.4, F1_D + 0.8], frame, true, 4.2);
  for (const [end, edge, sign, lift] of [['north', F1_MIN_Z, -1, 'B'], ['south', F1_MAX_Z, 1, 'A']]) {
    const z = edge - F1_MID_Z;
    const sideWidth = (F1_W - 4) / 2;
    const yaw = sign > 0 ? Math.PI : 0;
    for (const side of SIDES) {
      box('wall-' + end + '-' + side, [side * (2 + sideWidth / 2), F1_H / 2, z + sign * 0.06],
        [sideWidth, F1_H, 0.12], wall, true, 4.2);
      box('portal-jamb', [side * 2.11, 1.912, z - sign * 0.085], [0.21, 3.816, 0.16], trim, true);
      box('portal-bumper', [side * 8.52, 0.31, z - sign * 0.085], [12.45, 0.62, 0.15], frame, true);
      const arch = profile([[0, 0], [0.62, 0], [0.62, 3.9], [1.9, 5.55], [1.9, 6.35], [0, 4.32]]);
      const rib = extrude('portal-buttress', [side * 4.82, 0.05, z - sign * 0.28], arch, 0.44, frame);
      rib.rotation.y = side < 0 ? Math.PI : 0;
      hull(rib);
      plate('level-sign', [side * 9.04, 4.75, z - sign * 0.025], 3.38, 0.71,
        portalSigns[end][side < 0 ? 0 : 1], yaw);
    }
    box('wall-' + end + '-lintel', [0, (F1_H + 3.86) / 2, z + sign * 0.06],
      [4, F1_H - 3.86, 0.12], wall, true);
    const display = makeDisplay(
      lift === 'B' ? 'ELEVATOR B - ABYSS' : 'ELEVATOR A - MAIN',
      lift === 'B' ? 'F1 // NORTH AIRLOCK' : 'F1 // SOUTH AIRLOCK',
      true,
      { style: lift === 'B' ? 'grid' : 'bars', accent: lift === 'B' ? '#ffb86c' : '#75ede7', progress: lift === 'B' ? 0.76 : 0.92, seed: lift === 'B' ? 5 : 9 },
    );
    mount(parent, 'f1-elevator-' + lift + '-sign', pos([0, 5.08, z]), yaw, 5.43, 1.07, display.glass);
    box('portal-strip-housing', [0, 4.39, z - sign * 0.078], [5.57, 0.09, 0.156], trim);
    box('portal-strip', [0, 4.39, z - sign * 0.164], [5.45, 0.032, 0.018], indicator);
  }

  // Four recessed light wells. The angled returns meet the central roof ribs.
  // Dual-layer luminous cores brighten overhead fixtures visually without altering room lighting.
  const diffuserCoreMat = new THREE.MeshBasicMaterial({
    color: 0xfaffff,
    toneMapped: false,
  });
  for (let bay = 0; bay < 4; bay++) {
    const z = (bay - 1.5) * 7;
    box('coffer-diffuser-' + bay, [0, 10.34, z], [12.1, 0.12, 5.1], diffuser);
    for (const lane of [-1.45, 0, 1.45]) {
      box('coffer-diffuser-core-' + bay, [0, 10.272, z + lane], [11.6, 0.016, 1.02], diffuserCoreMat);
    }
    for (const s of SIDES) {
      box('coffer-side', [s * 6.76, 9.8, z], [1.72, 0.18, 5.32], frame).rotation.z = -s * 0.61;
      box('coffer-return', [0, 9.8, z + s * 2.93], [15.2, 0.18, 1.3], frame).rotation.x = s * 0.83;
      box('coffer-reveal', [s * 7.5, 9.27, z], [0.16, 0.1, 6.8], trim);
      box('pendant', [s * 4.4, 8.72, z], [0.32, 0.18, 5.35], trim);
      box('pendant-diffuser', [s * 4.4, 8.61, z], [0.26, 0.045, 5.18], diffuser);
      box('pendant-diffuser-core', [s * 4.4, 8.58, z], [0.17, 0.016, 5.04], diffuserCoreMat);
      for (const a of SIDES) drum('hanger', [s * 4.4, 9.51, z + a * 2.25], 0.018, 1.46, trim);
    }
    // Slimmer, shallower louvers keep architectural depth while opening the sightline up to the glowing well.
    for (let i = -2; i <= 2; i++) {
      box('skylight-louver', [0, 10.04, z + i * 0.92], [12.12, 0.105, 0.036], frame).rotation.x = 0.11;
    }
    const light = new THREE.SpotLight(0xf3f9ff, 0, 18.5, 1.04, 0.83, 0.95);
    light.position.set(...pos([0, 9.55, z]));
    light.target.position.set(...pos([0, 0, z]));
    puzzleLightsGroup.add(light, light.target);
    f1Spots.push({ light, intensity: 32 });
    hybridLights.push({ light, near: 0.4, far: 18.5, bias: 0.0005, normalBias: 0.025, sourceRadius: 1.35,
      bakeIntensity: 32, roomZone: 'f1', label: 'f1-well-' + bay });
  }
  // Four tapered, rounded galleries and access ribs on each long wall.
  for (const side of SIDES) {
    const x = (v) => v * side;
    const yaw = -side * HALF_PI;
    box('wall-east-west', [x(15.2), F1_H / 2, 0], [0.4, F1_H, F1_D], wall, true, 4);
    box('gallery-deck', [x(13.24), 4.42, 0], [3.5, 0.32, 27.92], frame, true);
    box('gallery-edge', [x(11.42), 4.47, 0], [0.16, 0.51, 27.94], wall, true);
    box('gallery-reveal', [x(11.32), 4.32, 0], [0.045, 0.08, 27.91], trim);
    box('gallery-rail', [x(11.48), 5.68, 0], [0.105, 0.09, 27.9], trim, true);
    // The former full-length blue pane floated across every gallery bay.
    drum('supply-duct', [x(10.12), 8.75, 0], 0.39, 27.85, frame, 'z');
    hose('duct-return', [[x(10.12), 8.75, -13.4], [x(10.32), 8.75, -13.72],
      [x(11.2), 8.36, -13.76], [x(14.95), 8.36, -13.76]], 0.25, trim);
    box('cable-trunk', [x(14.42), 0.23, 0], [1.06, 0.46, 27.94], trim, true);
    for (let i = 0; i <= 4; i++) {
      const z = (i - 2) * 6.8;
      const p = profile([[0, 0], [1.16, 0], [1.08, 7.19], [0.86, 9.75], [-4.56, 10.34],
        [-5.52, 9.53], [0.07, 8.87], [0.25, 6.93], [0.25, 3.45], [-0.34, 0.72]]);
      const rib = extrude('arch-rib', [x(12.8), 0.055, z], p, 0.46, wall, 0.055);
      rib.rotation.y = side === -1 ? Math.PI : 0;
      collider([x(13.31), 4.17, z], [1.38, 8.34, 0.55]);
      box('rib-foot', [x(13.08), 0.37, z], [1.77, 0.74, 0.77], rubber, true);
      box('rib-brace', [x(12.64), 1.29, z], [0.27, 1.33, 0.45], trim, true).rotation.z = -side * 0.31;
      box('rib-band', [x(13.05), 0.79, z], [1.53, 0.09, 0.65], accent);
      drum('duct-flange', [x(10.12), 8.75, z], 0.45, 0.14, trim, 'z');
      drum('duct-hanger', [x(10.12), 9.78, z], 0.035, 1.42, trim);
      box('gallery-stanchion', [x(11.49), 5.08, z], [0.085, 1.15, 0.08], trim, true);
    }
  }
  for (const side of SIDES) {
    const x = (v) => v * side;
    const yaw = -side * HALF_PI;
    for (let bay = 0; bay < 4; bay++) {
      const z = (bay - 1.5) * 6.8;
      box('control-recess', [x(14.84), 6.57, z], [0.16, 3.92, 6.56], dark);
      box('control-sill', [x(14.12), 5.55, z], [1.42, 1.92, 6.18], equipment, true);
      // The wide glass plate read as a floating blue slab from the atrium floor.
      box('control-window-hood', [x(14), 8.55, z], [1.62, 0.33, 6.23], frame, true);
      for (let col = -1; col <= 1; col++) {
        const [txt, stat, style, accent, prog] = consoleSpecs[consoleIdx % consoleSpecs.length];
        consoleIdx += 1;
        const mon = makeDisplay(txt, stat, false, { style, accent, progress: prog, seed: consoleIdx });
        mount(parent, 'f1-console-screen', pos([x(14.76), 7.41, z + col * 1.87]), yaw,
          1.55, 0.65, mon.glass);
      }
      if (bay % 2 === 0) {
        plate('level-sector-sign', [x(11.3), 5.02, z], 3.4, 0.61,
          gallerySigns[side][bay === 0 ? 0 : 1], yaw);
      }
      box('equipment-recess', [x(14.84), 2.45, z], [0.14, 3.64, 6.22], dark);
      box('bay-cabinet', [x(14.2), 2.14, z], [0.92, 3.12, 3.28], equipment, true);
      box('inspection-window', [x(13.70), 2.52, z], [0.065, 1.1, 2.58], glass);
      for (let vent = 0; vent < 5; vent++) {
        box('cabinet-vent', [x(13.65), 1.08 + vent * 0.105, z], [0.085, 0.032, 2.15], trim);
      }
      box('bay-plinth', [x(14.21), 0.29, z], [0.90, 0.58, 3.22], frame, true);
    }
  }
  const bigConsole = rounded(6.3, 2.28, 0.48);
  const consoleTop = extrude('central-control-counter', [9.75, 1.1, -1.1], bigConsole, 0.3, equipment, 0.07, true);
  collider([9.75, 1.09, -1.1], [6.2, 0.55, 2.25]);
  for (let i = -1; i <= 1; i++) {
    const screen = plate('central-control-display', [9.75 + i * 1.75, 1.52, -1.55], 1.42, 0.73, diagnostics[i + 1], -0.33, -0.31);
    screen.rotation.z = -0.25;
  }
  for (let i = 0; i < 5; i++) drum('cooling-filter', [11.76, 2.5, 4.0], 0.69 - i * 0.095, 0.12, trim, 'y');
  drum('purification-cylinder', [11.76, 2.18, 4], 1.05, 4.36, equipment);
  drum('purification-top-ring', [11.76, 4.42, 4], 1.12, 0.14, trim);
  drum('purification-base-ring', [11.76, 0.32, 4], 1.1, 0.14, trim);
  collider([11.76, 2.2, 4], [2.25, 4.5, 2.25]);
  hose('purifier-duct', [[11.76, 4.48, 4], [11.76, 4.94, 4.55], [12.8, 5.1, 5.65],
    [14.86, 5.1, 5.65]], 0.16, trim);

  // The original gantry crossbeam and display case were misaligned and read
  // as suspended slabs. Replace the clutter with grounded service cabinets.
  for (const [x, z] of [[-11.8, -2.0], [-11.8, 0.7], [-11.8, 3.4]]) {
    box('service-cabinet', [x, 1.0, z], [2.0, 2.0, 2.0], equipment, true);
    box('service-cabinet-plinth', [x, 0.12, z], [2.08, 0.16, 2.08], trim);
    box('service-cabinet-seam', [x, 1.0, z + 1.012], [1.64, 0.018, 0.012], frame);
  }
  function createWeatheringDecal(kind, peakAlpha) {
    return canvasMap(128, 128, (ctx) => {
      if (kind === 'drip') {
        // Subtle vertical water/rust streak (feathered, never hard-edged).
        const streaks = 2 + Math.floor(random() * 2);
        for (let s = 0; s < streaks; s++) {
          const sx = 34 + s * 26 + (random() - 0.5) * 16;
          const sy = 10 + random() * 14;
          const len = 58 + random() * 44;
          const w = 10 + random() * 10;
          const g = ctx.createLinearGradient(sx, sy, sx, sy + len);
          g.addColorStop(0, `rgba(148,112,84,${(peakAlpha * 0.9).toFixed(3)})`);
          g.addColorStop(0.45, `rgba(138,108,86,${(peakAlpha * 0.48).toFixed(3)})`);
          g.addColorStop(1, 'rgba(138,108,86,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.ellipse(sx, sy + len * 0.5, w * 0.55, len * 0.5, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        return;
      }
      const isRust = kind === 'rust';
      const r = isRust ? 148 : 138;
      const gCol = isRust ? 112 : 140;
      const b = isRust ? 82 : 142;
      const main = ctx.createRadialGradient(64, 64, 4, 64, 64, 58);
      main.addColorStop(0, `rgba(${r},${gCol},${b},${peakAlpha.toFixed(3)})`);
      main.addColorStop(0.5, `rgba(${r + 8},${gCol + 8},${b + 6},${(peakAlpha * 0.45).toFixed(3)})`);
      main.addColorStop(1, `rgba(${r + 12},${gCol + 12},${b + 12},0)`);
      ctx.fillStyle = main;
      ctx.fillRect(0, 0, 128, 128);
      for (let s = 0; s < 4; s++) {
        const ox = 38 + random() * 52;
        const oy = 38 + random() * 52;
        const rad = 14 + random() * 20;
        const sub = ctx.createRadialGradient(ox, oy, 1, ox, oy, rad);
        sub.addColorStop(0, `rgba(${r - 10},${gCol - 10},${b - 8},${(peakAlpha * (0.26 + random() * 0.2)).toFixed(3)})`);
        sub.addColorStop(1, `rgba(${r},${gCol},${b},0)`);
        ctx.fillStyle = sub;
        ctx.fillRect(0, 0, 128, 128);
      }
      if (isRust) {
        for (let d = 0; d < 18; d++) {
          const ang = random() * Math.PI * 2;
          const dist = Math.sqrt(random()) * 36;
          ctx.fillStyle = `rgba(${r - 22},${gCol - 20},${b - 16},${(peakAlpha * (0.3 + random() * 0.3)).toFixed(3)})`;
          ctx.fillRect(64 + Math.cos(ang) * dist, 64 + Math.sin(ang) * dist, 1.5 + random() * 1.5, 1.5 + random() * 1.5);
        }
      }
    });
  }

  function addDecal(kind, p, w, h, alpha, rotX = 0, rotY = 0, rotZ = 0) {
    const tex = createWeatheringDecal(kind, alpha);
    const decal = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({
        map: tex, transparent: true, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -2, side: THREE.DoubleSide,
      }),
    );
    decal.rotation.set(rotX, rotY, rotZ, 'YXZ');
    decal.name = 'f1-dust-decal';
    decal.position.set(p[0], F1_Y + p[1], F1_MID_Z + p[2]);
    parent.add(decal);
  }

  // Sparse, asymmetric floor smudges & faint rust stains (keep atrium overall bright & clean).
  const floorDecals = [
    ['smudge', [-9.8, 0.010, -8.4], 1.7, 1.3, 0.11],
    ['rust', [-11.5, 0.011, 2.2], 1.15, 0.9, 0.13],
    ['smudge', [4.2, 0.010, 6.8], 1.9, 1.25, 0.09],
    ['smudge', [11.6, 0.011, 4.1], 1.65, 1.5, 0.12],
    ['rust', [12.8, 0.011, -7.2], 1.0, 0.85, 0.14],
    ['smudge', [-3.4, 0.010, 10.6], 1.4, 1.1, 0.08],
    ['smudge', [-13.2, 0.011, -11.4], 1.6, 1.4, 0.11],
  ];
  for (const [kind, p, w, h, alpha] of floorDecals) {
    addDecal(kind, p, w, h, alpha, -HALF_PI, 0, random() * Math.PI * 2);
  }

  // Sparse, asymmetric wall & pillar weathering decals (varied height, off-center, under ducts/pipes).
  const wallDecals = [
    // West wall (-X, facing +X -> rotY = +HALF_PI)
    ['drip', [-14.96, 3.6, -9.8], 1.2, 1.9, 0.17, 0, HALF_PI, 0],
    ['smudge', [-14.96, 1.35, -4.1], 1.6, 1.2, 0.12, 0, HALF_PI, 0.25],
    ['rust', [-14.96, 2.4, 5.4], 1.1, 1.0, 0.15, 0, HALF_PI, -0.4],
    ['drip', [-14.96, 7.7, 1.6], 1.0, 1.5, 0.14, 0, HALF_PI, 0],
    // East wall (+X, facing -X -> rotY = -HALF_PI)
    ['smudge', [14.96, 1.65, -8.5], 1.5, 1.1, 0.11, 0, -HALF_PI, -0.3],
    ['drip', [14.96, 3.9, -1.9], 1.1, 1.75, 0.16, 0, -HALF_PI, 0],
    ['rust', [14.96, 0.9, 8.7], 1.25, 0.95, 0.14, 0, -HALF_PI, 0.2],
    ['smudge', [14.96, 7.2, -5.2], 1.4, 1.1, 0.10, 0, -HALF_PI, 0.5],
    // North wall (z = -14.0, facing +Z -> rotY = 0)
    ['smudge', [-7.2, 2.1, -13.97], 1.65, 1.15, 0.11, 0, 0, -0.2],
    ['drip', [6.4, 3.8, -13.97], 0.95, 1.6, 0.15, 0, 0, 0],
    ['rust', [-11.8, 0.95, -13.97], 1.1, 0.9, 0.13, 0, 0, 0.3],
    // South wall (z = +14.0, facing -Z -> rotY = PI)
    ['smudge', [11.2, 1.85, 13.97], 1.5, 1.2, 0.10, 0, Math.PI, 0.15],
    ['drip', [-6.9, 3.4, 13.97], 1.05, 1.7, 0.15, 0, Math.PI, 0],
    ['rust', [5.1, 0.85, 13.97], 0.95, 0.8, 0.13, 0, Math.PI, -0.35],
    // Gallery edge / rib accents (off-center asymmetry)
    ['smudge', [-11.31, 4.46, 7.3], 1.4, 0.5, 0.13, 0, HALF_PI, 0],
    ['rust', [11.31, 4.46, -6.1], 1.1, 0.45, 0.14, 0, -HALF_PI, 0],
  ];
  for (const [kind, p, w, h, alpha, rx, ry, rz] of wallDecals) {
    addDecal(kind, p, w, h, alpha, rx, ry, rz);
  }

  // Subtle GPU-animated floating dust motes confined inside the 4 overhead light wells.
  const moteCount = 180;
  const motePositions = new Float32Array(moteCount * 3);
  const moteSeeds = new Float32Array(moteCount * 3);
  for (let i = 0; i < moteCount; i++) {
    const bay = i % 4;
    const bayZ = (bay - 1.5) * 7;
    motePositions[i * 3] = (random() - 0.5) * 14.5;
    motePositions[i * 3 + 1] = 0.7 + random() * 8.4;
    motePositions[i * 3 + 2] = bayZ + (random() - 0.5) * 5.8;
    moteSeeds[i * 3] = random() * Math.PI * 2;
    moteSeeds[i * 3 + 1] = 0.65 + random() * 1.15;
    moteSeeds[i * 3 + 2] = 0.16 + random() * 0.18;
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
  moteGeo.setAttribute('aSeed', new THREE.BufferAttribute(moteSeeds, 3));
  const moteMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: `
      attribute vec3 aSeed;
      uniform float uTime;
      varying float vAlpha;
      void main() {
        vec3 p = position;
        float t = uTime * 0.35 + aSeed.x;
        p.x += sin(t * 0.9 + aSeed.x) * 0.28;
        p.y += sin(t * 0.55 + aSeed.x * 1.7) * 0.22;
        p.z += cos(t * 0.8 + aSeed.x * 1.3) * 0.24;
        vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
        float dist = max(-mvPos.z, 1.0);
        gl_PointSize = clamp((28.0 * aSeed.y) / dist, 1.5, 6.0);
        float heightFade = smoothstep(0.4, 1.8, p.y) * smoothstep(9.5, 7.6, p.y);
        float twinkle = 0.72 + 0.28 * sin(uTime * 1.1 + aSeed.x * 3.1);
        vAlpha = aSeed.z * heightFade * twinkle * smoothstep(34.0, 6.0, dist);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - vec2(0.5));
        float soft = smoothstep(0.5, 0.08, d);
        if (soft * vAlpha < 0.01) discard;
        gl_FragColor = vec4(0.95, 0.94, 0.90, soft * vAlpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
  const motes = new THREE.Points(moteGeo, moteMat);
  motes.name = 'f1-atrium-motes';
  motes.position.set(0, F1_Y, F1_MID_Z);
  motes.frustumCulled = true;
  parent.add(motes);

  const dock = createChargingDock(parent, addColliderBox, addHull, mount, occluders);
  // Keep the spotlight in the common light group so room culling cannot
  // change the order of the hybrid shader's indexed spotlights.
  puzzleLightsGroup.add(dock.light, dock.light.target);
  hybridLights.push({
    light: dock.light, near: 0.1, far: 3.5, bias: 0.0004, normalBias: 0.012, sourceRadius: 0.19,
    isDynamicLight: true, roomZone: 'f1', label: 'f1-charge-light',
  });
  return {
    dock,
    updateScreens(time) {
      if (!parent.visible) return;
      moteMat.uniforms.uTime.value = time;
      const tick = Math.floor(time * 6) % 79;
      for (const entry of displays) entry.display.paint(entry.text, entry.status, entry.progress, tick);
    },
  };
}

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { createRobotPbrMaterial } from '../models/createPbrMaterial.js';
import { createTelemetry } from './createF1Monitor.js';
import { F1_DOCK } from './f1Layout.js';

const sides = [-1, 1];
const halfPi = Math.PI / 2;

export function createChargingDock(parent, addColliderBox, addHull, mount, occluders) {
  const root = new THREE.Group();
  root.name = 'f1-charging-dock';
  root.position.copy(F1_DOCK);
  parent.add(root);
  const steel = createRobotPbrMaterial('f1Gunmetal');
  const aluminium = steel.clone();
  aluminium.color.setHex(0xb9c6cd);
  const copper = createRobotPbrMaterial('f1Copper');
  const ceramic = createRobotPbrMaterial('f1Ceramic');
  const rubber = new THREE.MeshStandardMaterial({ color: 0x141d24, roughness: 0.79 });
  const lamp = new THREE.MeshStandardMaterial({ color: 0xdcffff, emissive: 0x8bfaff, emissiveIntensity: 2 });
  const on = lamp.clone();
  const off = new THREE.MeshStandardMaterial({ color: 0x274448, roughness: 0.32 });
  const segments = [];

  function part(name, geometry, material, x, y, z) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'dock-' + name;
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
    return mesh;
  }
  function box(name, material, p, size, r = 0) {
    const geo = r ? new RoundedBoxGeometry(...size, 1, r) : new THREE.BoxGeometry(...size);
    return part(name, geo, material, ...p);
  }
  function solid(name, material, p, size, r) {
    const mesh = box(name, material, p, size, r);
    occluders.push(mesh);
    addColliderBox(mesh.position.clone().add(root.position).toArray(), size);
    return mesh;
  }
  function drum(name, material, p, r, h, count = 32) {
    return part(name, new THREE.CylinderGeometry(r, r, h, count), material, ...p);
  }
  function ring(name, material, y, radius, tube, z = 0, arc = Math.PI * 2) {
    const m = part(name, new THREE.TorusGeometry(radius, tube, 7, Math.ceil(12 * arc), arc), material, 0, y, z);
    m.rotation.x = -halfPi;
    return m;
  }
  function bolt(x, y, z, axis = 'y') {
    const m = drum('hex-bolt', aluminium, [x, y, z], 0.027, 0.026, 6);
    if (axis === 'z') m.rotation.x = halfPi;
    if (axis === 'x') m.rotation.z = halfPi;
  }
  // Extrude the same longitudinal section for the visible ramp and its rigid hull.
  function section(name, points, width, x, material, slot) {
    const path = (pts) => pts.map(([z, y]) => new THREE.Vector2(-z, y));
    const profile = new THREE.Shape(path(points));
    if (slot) profile.holes.push(new THREE.Path(path(slot)));
    const geometry = new THREE.ExtrudeGeometry(profile, {
      depth: width, bevelEnabled: !!slot, bevelSize: 0.009, bevelThickness: 0.009, bevelSegments: 2,
    });
    geometry.translate(0, 0, -width / 2).rotateY(halfPi);
    const mesh = part(name, geometry, material, x, 0, 0);
    const vertices = new Float32Array(sides.flatMap(s => points.flatMap(([z, y]) => [s * width / 2, y, z])));
    if (slot) occluders.push(mesh);
    addHull(mesh.position.clone().add(root.position).toArray(), vertices, slot ? 'wall' : 'platform', slot ? 1.2 : 0);
  }

  section('deck', [[-1.3, 0], [-0.98, 0.08], [1, 0.08], [1, 0]], 2.5, 0, steel);
  // A pierced faceplate leaves the coil well below the running strips.
  const plate = new THREE.Shape();
  plate.moveTo(-1.22, -0.97);
  plate.lineTo(1.22, -0.97);
  plate.lineTo(1.22, 0.97);
  plate.lineTo(-1.22, 0.97);
  const hole = new THREE.Path();
  hole.absarc(0, 0, 0.426, 0, Math.PI * 2, true);
  plate.holes.push(hole);
  const face = new THREE.ExtrudeGeometry(plate, { depth: 0.016, bevelEnabled: false, curveSegments: 40 });
  part('recess', face, aluminium, 0, 0.079, 0).rotation.x = -halfPi;
  drum('inductor', rubber, [0, 0.081, 0], 0.427, 0.003, 80);
  for (let i = 0; i < 6; i++) ring('copper-coil', copper, 0.088, 0.165 + 0.035 * i, 0.009);
  for (let i = -3; i <= 3; i++) {
    box('grate', steel, [i * 0.036, 0.087, 0], [0.021, 0.009, 2 * Math.sqrt(0.14 ** 2 - (0.036 * i) ** 2)]);
  }
  for (let i = 0; i < 24; i++) {
    const angle = i * Math.PI / 12;
    const led = ring('charge-led', off, 0.091, 0.39, 0.014, 0, 0.223);
    led.rotation.z = angle;
    segments.push([led, (i + 1) / 24]);
    if (i % 3 === 0) {
      box('busbar', copper, [Math.cos(angle) * 0.26, 0.099, -Math.sin(angle) * 0.26],
        [0.207, 0.008, 0.023]).rotation.y = angle;
    }
  }

  box('rear-mount', steel, [0, 1.65, 1.61], [1.73, 1.6, 0.22], 0.034);
  solid('spine', steel, [0, 1.45, 1.27], [2.4, 2.9, 0.5], 0.065);
  solid('terminal', rubber, [0, 0.67, 0.96], [0.79, 0.45, 0.17], 0.04);
  box('bus-box', ceramic, [0, 1.72, 0.95], [0.95, 0.21, 0.17], 0.023);
  for (let i = -7; i <= 7; i++) {
    box('fin', aluminium, [i * 0.055, 1.26, 0.946], [0.023, 0.57, 0.17], 0.005);
  }
  for (const s of sides) {
    const x = s * 0.76;
    box('track-guide', steel, [s * 0.659, 0.098, 0], [0.414, 0.014, 1.91], 0.005);
    for (const edge of [0.449, 0.866]) {
      box('track-lip', aluminium, [s * edge, 0.11, 0], [0.025, 0.032, 1.85], 0.008);
    }
    for (const z of [-0.83, 0.83]) {
      box('corner', steel, [s * 1.065, 0.107, z], [0.32, 0.065, 0.25], 0.03);
      bolt(s * 1.065, 0.145, z);
    }
    box('foot-anchor', steel, [s * 0.91, 0.077, 1.012], [0.49, 0.141, 0.27], 0.023);
    box('armour', ceramic, [s * 0.807, 1.4, 1.005], [0.67, 2.59, 0.108], 0.042);
    for (const y of [0.19, 2.58]) for (const dx of [0.54, 1.06]) bolt(s * dx, y, 0.945, 'z');
    box('led-channel', rubber, [s * 1.061, 1.39, 0.94], [0.092, 2.1, 0.052], 0.013);
    for (let i = 0; i < 12; i++) {
      const strip = box('power-led', off, [s * 1.061, 0.46 + i * 0.17, 0.91], [0.064, 0.128, 0.023], 0.009);
      segments.push([strip, (i + 1) / 12]);
    }
    drum('contact', copper, [s * 0.185, 0.67, 0.849], 0.092, 0.1).rotation.x = halfPi;
    for (const y of [0.53, 1.81]) {
      addColliderBox([root.position.x + x, root.position.y + y, root.position.z + 0.829], [0.33, 0.071, 0.33]);
    }
    addColliderBox([root.position.x + x, root.position.y + 1.17, root.position.z + 0.829], [0.29, 1.28, 0.29]);
    drum('capacitor', steel, [x, 1.17, 0.829], 0.147, 1.28);
    for (const y of [0.53, 1.81]) drum('flange', aluminium, [x, y, 0.829], 0.169, 0.071);
    for (const y of [0.64, 0.72, 1.62, 1.7]) drum('copper-band', copper, [x, y, 0.829], 0.154, 0.043);
    const cable = new THREE.CatmullRomCurve3([
      [x, 1.82, 0.83], [x, 1.96, 0.76], [s * 0.55, 1.94, 0.68],
      [s * 0.38, 1.73, 0.74], [s * 0.38, 1.73, 0.89],
    ].map(p => new THREE.Vector3(...p)));
    part('hv-cable', new THREE.TubeGeometry(cable, 32, 0.038, 10), rubber, 0, 0, 0);
    const strands = cable.computeFrenetFrames(120, false);
    for (const twist of sides) {
      const braid = Array.from({ length: 121 }, (_, i) => cable.getPointAt(i / 120)
        .addScaledVector(strands.normals[i], 0.037 * Math.cos(i * 0.64))
        .addScaledVector(strands.binormals[i], twist * 0.037 * Math.sin(i * 0.64)));
      part('braid', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(braid), 120, 0.004, 4), steel, 0, 0, 0);
    }
    section('cantilever', [[-1.1, 2.75], [-1, 2.94], [1.44, 2.94], [1.44, 2.25], [0.9, 2.25], [0.53, 2.59]],
      0.145, s * 1.108, steel, [[-0.65, 2.83], [0.62, 2.83], [0.62, 2.71], [-0.56, 2.79]]);
    box('gusset', aluminium, [s * 1.19, 2.64, 1.17], [0.04, 0.48, 0.44], 0.018);
    for (const y of [2.48, 2.8]) for (const z of [1.03, 1.31]) bolt(s * 1.22, y, z, 'x');
    box('lamp-channel', steel, [s * 0.72, 2.763, -0.04], [0.29, 0.068, 1.7], 0.022);
    box('diffuser', lamp, [s * 0.72, 2.73, -0.04], [0.21, 0.018, 1.59]);
    for (let i = -6; i <= 6; i++) box('louver', aluminium, [s * 0.72, 2.718, i * 0.123 - 0.04], [0.25, 0.024, 0.014]);
  }
  solid('canopy', ceramic, [0, 2.865, -0.01], [2.08, 0.19, 2.1], 0.052);
  drum('exhaust', rubber, [0, 2.968, 0], 0.467, 0.035, 64);
  for (let i = 0; i < 9; i++) {
    const a = i * 2 * Math.PI / 9;
    box('fan-blade', aluminium, [0.26 * Math.cos(a), 3.026, -0.26 * Math.sin(a)],
      [0.34, 0.018, 0.123], 0.008).rotation.set(0.42, a, 0, 'YXZ');
  }
  drum('fan-hub', steel, [0, 3.025, 0], 0.115, 0.09);
  for (let i = 0; i < 7; i++) ring('fan-guard', steel, 3.081, 0.126 + 0.056 * i, 0.008);
  for (const a of [0, halfPi]) box('fan-brace', steel, [0, 3.095, 0], [0.94, 0.018, 0.022]).rotation.y = a;
  for (const s of sides) drum('fan-post', steel, [s * 0.45, 3.035, 0], 0.019, 0.13);
  const light = new THREE.SpotLight(0xb9f9ff, 2.3, 3.5, 0.67, 0.75, 1.4);
  light.position.copy(root.position);
  light.position.y += 2.69;
  light.target.position.copy(root.position);
  const display = createTelemetry('STANDBY', 'F1   //   DOCK A');
  mount(root, 'dock-screen', [0, 2.311, 1.012], Math.PI, 1.21, 0.46, display.glass);

  return {
    position: root.position, light,
    update(time, charging, progress, saved) {
      light.intensity = charging ? 3.5 + 0.65 * Math.sin(time * 6) : 2.3;
      const ratio = charging || saved ? progress : 0;
      on.emissiveIntensity = charging ? 2.7 + 1.35 * Math.sin(time * 6) : 1;
      for (const [mesh, threshold] of segments) {
        mesh.material = threshold <= ratio || (charging && threshold <= ratio + 1 / 24) ? on : off;
      }
      const percent = Math.floor(ratio * 100);
      display.paint(charging ? 'CHARGING  ' + percent + '%' : saved ? 'SAVED' : 'STANDBY',
        'F1   //   DOCK A' + (saved ? '   /   SAVED' : ''), percent / 100, charging ? Math.floor(time * 8) : 0);
    },
  };
}

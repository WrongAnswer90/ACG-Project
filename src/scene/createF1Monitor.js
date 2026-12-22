import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { createRobotPbrMaterial } from '../models/createPbrMaterial.js';

export function createTelemetry(title, label, wide = false, options = {}) {
  const {
    style = 'wave',
    accent = '#75ede7',
    bg = '#0b131b',
    gridColor = '#24414c66',
    barOff = '#273c45',
    progress: defaultProgress = 0.92,
    seed = 0,
  } = options;
  const panel = document.createElement('canvas');
  const logicalH = wide ? 208 : 400;
  panel.width = 512;
  panel.height = logicalH / 2;
  const c = panel.getContext('2d');
  c.setTransform(0.5, 0, 0, 0.5, 0, 0);
  const map = new THREE.CanvasTexture(panel);
  map.colorSpace = THREE.SRGBColorSpace;
  map.generateMipmaps = false;
  map.minFilter = THREE.LinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.anisotropy = 4;
  const glass = new THREE.MeshStandardMaterial({
    map, color: 0x555e67, metalness: 0.12, roughness: 0.12,
    emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.95,
  });
  let previous;
  function paint(text = title, status = label, progress = defaultProgress, tick = 0) {
    const key = [text, status, progress, tick].join('/');
    if (key === previous) return;
    previous = key;
    const h = logicalH;
    c.fillStyle = bg;
    c.fillRect(0, 0, 1024, h);
    c.fillStyle = gridColor;
    for (let x = 0; x < 1024; x += 32) c.fillRect(x, 0, 1, h);
    for (let y = 0; y < h; y += 5) c.fillRect(0, y, 1024, y % 30 ? 0.45 : 1.4);
    c.fillStyle = accent;
    c.font = 'bold ' + (wide ? 30 : 40) + 'px monospace';
    c.fillText(status, 36, h * 0.22, 918);
    c.fillStyle = '#f2fafb';
    c.font = 'bold ' + (wide ? 82 : 96) + 'px Arial';
    c.fillText(text, 32, h * 0.67, 720);

    // Visual widget on the right side (x: 775..992)
    if (style === 'bars') {
      const count = 12;
      const bw = 13;
      const gap = 5;
      const baseBottom = h * 0.77;
      const maxH = h * 0.48;
      for (let i = 0; i < count; i++) {
        const wave = 0.5 + 0.5 * Math.sin((i + seed * 1.7 + tick * 0.45) * 0.72);
        const bh = Math.max(8, maxH * (0.2 + 0.78 * wave));
        c.fillStyle = i % 4 === 0 ? '#f2fafb' : accent;
        c.fillRect(776 + i * (bw + gap), baseBottom - bh, bw, bh);
        c.fillStyle = barOff;
        c.fillRect(776 + i * (bw + gap), baseBottom - maxH, bw, Math.max(0, maxH - bh - 4));
      }
    } else if (style === 'grid') {
      const cols = 6;
      const rows = wide ? 3 : 5;
      const cellW = 28;
      const cellH = wide ? 22 : 28;
      const gx = 782;
      const gy = h * 0.30;
      for (let r = 0; r < rows; r++) {
        for (let col = 0; col < cols; col++) {
          const idx = r * cols + col;
          const active = Math.sin(idx * 1.9 + seed * 3.1 + tick * 0.3) > -0.25;
          c.fillStyle = active ? accent : barOff;
          c.fillRect(gx + col * (cellW + 6), gy + r * (cellH + 6), cellW, cellH);
        }
      }
    } else if (style === 'gauge') {
      const bars = wide ? 3 : 4;
      const gx = 776;
      const gw = 212;
      const bh = wide ? 14 : 22;
      const step = (h * 0.46) / bars;
      for (let i = 0; i < bars; i++) {
        const y = h * 0.32 + i * step;
        const frac = 0.35 + 0.6 * (0.5 + 0.5 * Math.sin(i * 1.6 + seed * 2.3 + tick * 0.25));
        c.fillStyle = barOff;
        c.fillRect(gx, y, gw, bh);
        c.fillStyle = accent;
        c.fillRect(gx, y, Math.round(gw * frac), bh);
      }
    } else {
      c.beginPath();
      for (let i = 0; i < 201; i++) {
        const t = (i + tick * 4 + seed * 11) % 79;
        const signal = Math.sin(t * 0.23 + seed) * Math.exp(-((t - 39) ** 2) / 170);
        c.lineTo(790 + i, h * (0.53 - 0.26 * signal));
      }
      c.strokeStyle = accent;
      c.lineWidth = 4;
      c.stroke();
    }

    for (let i = 0; i < 48; i++) {
      c.fillStyle = i < 48 * progress ? accent : barOff;
      c.fillRect(36 + i * 20, h * 0.85, 16, h * 0.045);
    }
    map.needsUpdate = true;
  }
  paint();
  return { glass, paint };
}

// Local +Z points into the room. Keep the two mount rails vertical.
export function createMonitorMount() {
  const housing = createRobotPbrMaterial('f1Gunmetal');
  const lip = housing.clone();
  lip.color.setHex(0x89949a);
  const led = new THREE.MeshStandardMaterial({ color: 0xabffff, emissive: 0x43fada, emissiveIntensity: 2 });
  return function mount(parent, name, position, yaw, w, h, glass) {
    const base = new THREE.Group();
    base.name = name + '-mount';
    base.position.set(...position);
    base.rotation.y = yaw;
    parent.add(base);
    function part(root, id, geo, mat, x, y, z) {
      const m = new THREE.Mesh(geo, mat);
      m.name = id;
      m.position.set(x, y, z);
      root.add(m);
      return m;
    }
    const bezel = h * 0.084;
    const d = h * 0.24;
    for (const side of [-1, 1]) {
      const x = side * w * 0.34;
      part(base, 'monitor-bracket', new RoundedBoxGeometry(h * 0.19, h * 0.83, d * 0.82, 1, 0.012),
        housing, x, 0, d * 0.41);
      for (const y of [-0.31, 0.31]) {
        part(base, 'monitor-bolt', new THREE.CylinderGeometry(h * 0.042, h * 0.042, h * 0.21, 6),
          lip, x, h * y, d * 0.23).rotation.z = Math.PI / 2;
      }
    }
    const head = new THREE.Group();
    head.position.z = d;
    head.rotation.x = THREE.MathUtils.degToRad(10);
    base.add(head);
    part(head, 'monitor-back', new RoundedBoxGeometry(w + 2 * bezel, h + 2 * bezel, d * 0.57, 2, bezel * 0.51),
      housing, 0, 0, -d * 0.31);
    const rim = new THREE.Shape();
    const a = w / 2, b = h / 2;
    rim.setFromPoints([[-a-bezel,-b-bezel], [a+bezel,-b-bezel], [a+bezel,b+bezel], [-a-bezel,b+bezel]]
      .map(([x, y]) => new THREE.Vector2(x, y)));
    rim.holes.push(new THREE.Path([[-a,-b], [-a,b], [a,b], [a,-b]].map(([x,y]) => new THREE.Vector2(x,y))));
    part(head, 'monitor-bezel', new THREE.ExtrudeGeometry(rim, {
      depth: bezel * 0.65, bevelThickness: bezel * 0.13, bevelSize: bezel * 0.12, bevelSegments: 2,
    }), lip, 0, 0, -bezel * 0.2);
    part(head, name, new THREE.PlaneGeometry(w, h), glass, 0, 0, 0);
    part(head, 'monitor-led', new THREE.SphereGeometry(bezel * 0.25, 10, 6), led,
      a - bezel, -b - bezel * 0.52, bezel * 0.58);
  };
}

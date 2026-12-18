import * as THREE from 'three';

/**
 * Fine, razor-thin metallic spark streaks (THREE.LineSegments) with gravity,
 * floor bounce, and white-hot-to-amber thermal decay.
 */
export function createImpactSparks(scene, maxParticles = 160) {
  const positions = new Float32Array(maxParticles * 6);
  const colors = new Float32Array(maxParticles * 6);
  const headPositions = new Float32Array(maxParticles * 3);
  const velocities = new Float32Array(maxParticles * 3);
  const ages = new Float32Array(maxParticles);
  const lifetimes = new Float32Array(maxParticles);
  const drags = new Float32Array(maxParticles);

  for (let i = 0; i < maxParticles; i++) {
    positions[i * 6 + 1] = -999;
    positions[i * 6 + 4] = -999;
    ages[i] = 1;
    lifetimes[i] = 0;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const material = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });

  const lines = new THREE.LineSegments(geometry, material);
  lines.name = 'impact-sparks';
  lines.frustumCulled = false;
  scene.add(lines);

  let cursor = 0;

  function emit(origin, direction, strength = 1) {
    const count = Math.round(30 + THREE.MathUtils.clamp(strength, 0, 1) * 35);
    const dir = direction ? direction.clone().normalize() : new THREE.Vector3(1, 0, 0);

    for (let n = 0; n < count; n++) {
      const idx = cursor;
      cursor = (cursor + 1) % maxParticles;

      const lateralSpeed = (2.8 + Math.random() * 6.4) * (0.7 + strength * 0.6);
      const spreadX = (Math.random() - 0.5) * 3.2;
      const spreadZ = (Math.random() - 0.5) * 3.6;
      const vx = dir.x * lateralSpeed + spreadX;
      const vy = (1.0 + Math.random() * 4.4) * (0.75 + strength * 0.55);
      const vz = dir.z * lateralSpeed + spreadZ;

      headPositions[idx * 3] = origin.x + (Math.random() - 0.5) * 0.16;
      headPositions[idx * 3 + 1] = origin.y + Math.random() * 0.18;
      headPositions[idx * 3 + 2] = origin.z + (Math.random() - 0.5) * 0.28;

      velocities[idx * 3] = vx;
      velocities[idx * 3 + 1] = vy;
      velocities[idx * 3 + 2] = vz;

      ages[idx] = 0;
      lifetimes[idx] = 0.18 + Math.random() * 0.34;
      drags[idx] = 0.965 + Math.random() * 0.02;
    }
  }

  function update(deltaTime) {
    if (deltaTime <= 0) return;
    let activeCount = 0;
    const streakScale = 0.022;

    for (let i = 0; i < maxParticles; i++) {
      const life = lifetimes[i];
      if (life <= 0 || ages[i] >= life) {
        positions[i * 6 + 1] = -999;
        positions[i * 6 + 4] = -999;
        continue;
      }

      activeCount++;
      ages[i] += deltaTime;
      const t = ages[i] / life;
      if (t >= 1) {
        positions[i * 6 + 1] = -999;
        positions[i * 6 + 4] = -999;
        lifetimes[i] = 0;
        continue;
      }

      const drag = Math.pow(drags[i], deltaTime * 60);
      velocities[i * 3] *= drag;
      velocities[i * 3 + 1] = velocities[i * 3 + 1] * drag - 15 * deltaTime;
      velocities[i * 3 + 2] *= drag;

      headPositions[i * 3] += velocities[i * 3] * deltaTime;
      headPositions[i * 3 + 1] += velocities[i * 3 + 1] * deltaTime;
      headPositions[i * 3 + 2] += velocities[i * 3 + 2] * deltaTime;

      if (headPositions[i * 3 + 1] < 0.015) {
        headPositions[i * 3 + 1] = 0.015;
        velocities[i * 3 + 1] = Math.abs(velocities[i * 3 + 1]) * (0.25 + Math.random() * 0.35);
        velocities[i * 3] *= 0.78;
        velocities[i * 3 + 2] *= 0.78;
      }

      const hx = headPositions[i * 3];
      const hy = headPositions[i * 3 + 1];
      const hz = headPositions[i * 3 + 2];

      // 头部位置
      positions[i * 6] = hx;
      positions[i * 6 + 1] = hy;
      positions[i * 6 + 2] = hz;
      // 沿速度反方向拉出极细拖尾线段
      positions[i * 6 + 3] = hx - velocities[i * 3] * streakScale;
      positions[i * 6 + 4] = Math.max(0.01, hy - velocities[i * 3 + 1] * streakScale);
      positions[i * 6 + 5] = hz - velocities[i * 3 + 2] * streakScale;

      const fade = Math.pow(1 - t, 1.35);
      // 头部亮白青电火花，尾部电蓝余晖
      colors[i * 6] = (0.72 - t * 0.55) * fade;
      colors[i * 6 + 1] = (0.95 - t * 0.25) * fade;
      colors[i * 6 + 2] = 1.0 * fade;
      colors[i * 6 + 3] = 0.08 * fade * 0.6;
      colors[i * 6 + 4] = (0.58 - t * 0.35) * fade * 0.65;
      colors[i * 6 + 5] = 0.95 * fade * 0.65;
    }

    if (activeCount > 0) {
      geometry.attributes.position.needsUpdate = true;
      geometry.attributes.color.needsUpdate = true;
    }
  }

  function dispose() {
    lines.removeFromParent();
    geometry.dispose();
    material.dispose();
  }

  return { emit, update, dispose };
}

import * as THREE from 'three';

let cachedOilPuddleTex = null;
let cachedTrackOilTex = null;
let cachedStampTex = null;

function hash2D(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function smoothNoise2D(x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let fx = x - ix;
  let fy = y - iy;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const a = hash2D(ix, iy);
  const b = hash2D(ix + 1, iy);
  const c = hash2D(ix, iy + 1);
  const d = hash2D(ix + 1, iy + 1);
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}

function fbm2D(x, y, octaves = 4) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i += 1) {
    sum += amp * smoothNoise2D(x * freq, y * freq);
    freq *= 2.02;
    amp *= 0.5;
  }
  return sum;
}

function periodicNoise(u, v, period) {
  const x = u * period;
  const y = v * period;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let fx = x - ix;
  let fy = y - iy;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);

  const x0 = ((ix % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y0 = ((iy % period) + period) % period;
  const y1 = (y0 + 1) % period;

  const a = hash2D(x0, y0);
  const b = hash2D(x1, y0);
  const c = hash2D(x0, y1);
  const d = hash2D(x1, y1);
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}

/**
 * 256×256 不规则有机油渍 alphaMap，用于地板与尸体下方泄露油洼。
 */
export function getOilPuddleTexture() {
  if (cachedOilPuddleTex) return cachedOilPuddleTex;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      const nx = (px / (size - 1)) * 2 - 1;
      const ny = (py / (size - 1)) * 2 - 1;
      const dist = Math.hypot(nx, ny);
      const angle = Math.atan2(ny, nx);

      // 多瓣不规则外轮廓 + 径向扰动
      const lobe = 0.14 * Math.sin(angle * 3 + 0.7)
        + 0.09 * Math.cos(angle * 5 - 1.2)
        + 0.05 * Math.sin(angle * 8 + 2.4);
      const n = fbm2D(nx * 2.4 + 5.2, ny * 2.4 + 9.7, 4);
      const edge = 0.64 + lobe + (n - 0.5) * 0.42;

      const t = Math.max(0, Math.min(1, (edge - dist) / 0.18));
      const mask = t * t * (3 - 2 * t);
      const innerVar = 0.72 + 0.28 * fbm2D(nx * 4.5 + 1.3, ny * 4.5 + 3.8, 3);
      const v = Math.round(Math.max(0, Math.min(255, mask * innerVar * 255)));

      const i = (py * size + px) * 4;
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  cachedOilPuddleTex = tex;
  return tex;
}

/**
 * 512×512 可无缝平铺的履带油污贴图：
 * R = 黏稠黑机油主体分布，G = 边缘渗油与拖曳拉丝，B = 细腻油点飞溅。
 */
export function getTrackOilTexture() {
  if (cachedTrackOilTex) return cachedTrackOilTex;
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let py = 0; py < size; py += 1) {
    const v = py / size;
    for (let px = 0; px < size; px += 1) {
      const u = px / size;

      // 沿履带纵向 (v) 拉长的油污拖曳斑块
      const blotch = 0.52 * periodicNoise(u, v, 4)
        + 0.30 * periodicNoise(u + 0.27, v + 0.61, 8)
        + 0.18 * periodicNoise(u + 0.53, v + 0.19, 16);
      const streak = 0.58 * periodicNoise(u * 1.0, v * 0.25, 12)
        + 0.42 * periodicNoise(u * 1.0 + 0.13, v * 0.5 + 0.41, 24);
      const spatterRaw = periodicNoise(u + 0.71, v + 0.33, 32)
        * periodicNoise(u + 0.17, v + 0.89, 16);
      const spatter = Math.max(0, Math.min(1, (spatterRaw - 0.34) * 3.8));

      const oilCore = Math.max(0, Math.min(1, blotch * 0.78 + streak * 0.42 - 0.08));
      const oilHalo = Math.max(0, Math.min(1, oilCore * 1.25 + spatter * 0.35));

      const idx = (py * size + px) * 4;
      data[idx] = Math.round(oilCore * 255);
      data[idx + 1] = Math.round(oilHalo * 255);
      data[idx + 2] = Math.round(spatter * 255);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedTrackOilTex = tex;
  return tex;
}

/**
 * 256×256 履带印迹贴图（严格对应 createTrackShoeGeometry 轮廓）：
 * Alpha = 凹凸咬合履带片 + 减重镂空孔 + 抓地筋条；
 * Green = 油污衰减破碎噪声（用于随着油量降低自然斑驳变淡）。
 */
function getTreadStampTexture() {
  if (cachedStampTex) return cachedStampTex;
  const size = 256;
  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = size;
  maskCanvas.height = size;
  const ctx = maskCanvas.getContext('2d');

  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = '#ffffff';

  // 外形轮廓（居中留边缘柔化空间）
  const padX = 24;
  const padY = 30;
  const w = size - padX * 2;
  const h = size - padY * 2;
  const cx = size * 0.5;
  const cy = size * 0.5;
  const lugW = w * 0.23;
  const tabH = h * 0.19;

  ctx.beginPath();
  ctx.moveTo(padX, padY + tabH);
  ctx.lineTo(cx - lugW, padY + tabH);
  ctx.lineTo(cx - lugW, padY - tabH * 0.5);
  ctx.lineTo(cx + lugW, padY - tabH * 0.5);
  ctx.lineTo(cx + lugW, padY + tabH);
  ctx.lineTo(padX + w, padY + tabH);
  ctx.lineTo(padX + w, padY + h + tabH * 0.45);
  ctx.lineTo(cx + lugW + 6, padY + h + tabH * 0.45);
  ctx.lineTo(cx + lugW + 6, padY + h - tabH * 0.9);
  ctx.lineTo(cx - lugW - 6, padY + h - tabH * 0.9);
  ctx.lineTo(cx - lugW - 6, padY + h + tabH * 0.45);
  ctx.lineTo(padX, padY + h + tabH * 0.45);
  ctx.closePath();
  ctx.fill();

  // 扣出左右两个减重镂空孔
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = '#000000';
  const holeW = w * 0.28;
  const holeH = h * 0.34;
  const holeY = cy - holeH * 0.48;
  ctx.fillRect(padX + w * 0.13, holeY, holeW, holeH);
  ctx.fillRect(padX + w * 0.59, holeY, holeW, holeH);

  // 压入横贯履带片的抓地筋纹凹槽
  ctx.globalAlpha = 0.38;
  ctx.fillRect(padX, padY + h * 0.22, w, 8);
  ctx.fillRect(padX, padY + h * 0.72, w, 8);
  ctx.globalAlpha = 1.0;
  ctx.globalCompositeOperation = 'source-over';

  const img = ctx.getImageData(0, 0, size, size);
  const data = img.data;
  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      const i = (py * size + px) * 4;
      const baseAlpha = data[i + 3] / 255;
      if (baseAlpha <= 0.005) {
        data[i] = 0;
        data[i + 1] = 0;
        data[i + 2] = 0;
        data[i + 3] = 0;
        continue;
      }
      const nx = px / size;
      const ny = py / size;
      const ribBoost = (ny < 0.25 || ny > 0.72) ? 0.20 : 0.0;
      const edgeNoise = fbm2D(nx * 14 + 3.1, ny * 14 + 7.4, 3);
      const breakup = Math.max(0, Math.min(1, edgeNoise * 0.85 + ribBoost));
      const a = Math.max(0, Math.min(1, baseAlpha * (0.72 + 0.38 * edgeNoise)));

      // R/B 保留深黑油污底色，G 通道存破碎噪声用于衰减阈值蚀刻
      data[i] = Math.round(14);
      data[i + 1] = Math.round(breakup * 255);
      data[i + 2] = Math.round(10);
      data[i + 3] = Math.round(a * 255);
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(maskCanvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cachedStampTex = tex;
  return tex;
}

/**
 * 为履带/滑轮/齿轮 PBR 材质注入动态油污附着着色器：
 * 通过共享 oilUniform 控制油量 [0, 1]，表现为亮黑湿滑油膜与边缘暗棕渗油。
 */
export function applyTrackOilShader(material, oilUniform, intensityScale = 1.0) {
  const oilTex = getTrackOilTexture();
  material.customProgramCacheKey = () => 'track-oil-overlay-v1';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTrackOilMap = { value: oilTex };
    shader.uniforms.uTrackOilAmount = oilUniform;
    shader.uniforms.uTrackOilScale = { value: intensityScale };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec2 vTrackOilUv;',
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec2 trackOilOffset = vec2( 0.0 );
        #ifdef USE_INSTANCING
          float trackInst = float( gl_InstanceID );
          trackOilOffset = vec2(
            fract( sin( trackInst * 12.9898 ) * 43758.5453 ),
            fract( sin( trackInst * 78.233 ) * 24634.6345 )
          );
        #endif
        vec2 trackBaseUv = vec2( 0.0 );
        #if defined( USE_UV ) || defined( USE_MAP )
          trackBaseUv = uv;
        #else
          trackBaseUv = transformed.zy * 2.4 + transformed.xy * 1.2;
        #endif
        vTrackOilUv = trackBaseUv * 1.35 + trackOilOffset;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 vTrackOilUv;
        uniform sampler2D uTrackOilMap;
        uniform float uTrackOilAmount;
        uniform float uTrackOilScale;`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        float trackOilAmt = clamp( uTrackOilAmount * uTrackOilScale, 0.0, 1.0 );
        vec3 trackOilSample = texture2D( uTrackOilMap, vTrackOilUv ).rgb;
        float trackOilCov = 0.0;
        float trackOilHalo = 0.0;
        if ( trackOilAmt > 0.002 ) {
          float thresh = mix( 1.05, 0.08, trackOilAmt );
          trackOilCov = smoothstep( thresh - 0.16, thresh + 0.22, trackOilSample.r * 0.85 + trackOilSample.g * 0.32 ) * trackOilAmt;
          trackOilHalo = smoothstep( thresh - 0.28, thresh + 0.14, trackOilSample.g + trackOilSample.b * 0.45 ) * trackOilAmt;
          vec3 oilDarkCol = vec3( 0.008, 0.007, 0.006 );
          vec3 oilHaloCol = vec3( 0.042, 0.028, 0.016 );
          diffuseColor.rgb = mix( diffuseColor.rgb, oilHaloCol, trackOilHalo * 0.52 );
          diffuseColor.rgb = mix( diffuseColor.rgb, oilDarkCol, trackOilCov * 0.90 );
        }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        if ( trackOilAmt > 0.002 ) {
          roughnessFactor = mix( roughnessFactor, 0.22, trackOilHalo * 0.55 );
          roughnessFactor = mix( roughnessFactor, 0.06, trackOilCov * 0.94 );
        }`,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
        if ( trackOilAmt > 0.002 ) {
          metalnessFactor = mix( metalnessFactor, 0.24, trackOilCov * 0.78 );
        }`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        if ( trackOilAmt > 0.002 ) {
          reflectedLight.directSpecular *= ( 1.0 + trackOilCov * 1.25 );
        }`,
      );
  };
  material.needsUpdate = true;
  return material;
}

/**
 * 履带沾油与地面印迹系统：
 * 1) 履带压过地板油污/油洼时沾满湿滑黑油；
 * 2) 离开油区行驶时在实体地板上留下渐淡、破碎的履带压痕；
 * 3) 随行驶距离自动减淡履带油污贴图覆盖与地面印迹浓度。
 */
export function createOilTrackSystem(scene, room, player) {
  const MAX_STAMPS = 1800;
  const STAMP_SPACING = 0.145;
  const STAMP_Y = 0.006;
  const OIL_PICKUP_RATE = 4.8;
  const OIL_DECAY_PER_METER = 0.115;
  const MIN_STAMP_OIL = 0.04;
  const TRACK_HALF_SPACING = player.userData?.trackHalfSpacing ?? 0.49;

  const stampTex = getTreadStampTexture();
  const stampGeo = new THREE.PlaneGeometry(0.235, 0.155);
  stampGeo.rotateX(-Math.PI / 2);

  const stampStrengths = new Float32Array(MAX_STAMPS);
  const strengthAttr = new THREE.InstancedBufferAttribute(stampStrengths, 1);
  strengthAttr.setUsage(THREE.DynamicDrawUsage);
  stampGeo.setAttribute('aStampStrength', strengthAttr);

  const stampMat = new THREE.MeshStandardMaterial({
    color: 0x0b0908,
    roughness: 0.14,
    metalness: 0.18,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  stampMat.customProgramCacheKey = () => 'oil-tread-stamp-v1';
  stampMat.onBeforeCompile = (shader) => {
    shader.uniforms.uStampTex = { value: stampTex };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aStampStrength;
        varying float vStampStrength;
        varying vec2 vStampUv;`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vStampStrength = aStampStrength;
        vStampUv = vec2( position.x / 0.235 + 0.5, 0.5 - position.z / 0.155 );`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uStampTex;
        varying float vStampStrength;
        varying vec2 vStampUv;`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        if ( vStampStrength <= 0.002 ) discard;
        vec4 sTex = texture2D( uStampTex, vStampUv );
        float erode = smoothstep( ( 1.0 - vStampStrength ) * 0.88 - 0.16, ( 1.0 - vStampStrength ) * 0.88 + 0.12, sTex.g );
        float finalAlpha = sTex.a * erode * clamp( vStampStrength * 1.15, 0.0, 0.94 );
        if ( finalAlpha <= 0.01 ) discard;
        diffuseColor.rgb = vec3( 0.011, 0.009, 0.008 );
        diffuseColor.a = finalAlpha;`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = mix( 0.65, 0.10, clamp( vStampStrength, 0.0, 1.0 ) );`,
      );
  };

  const stampMesh = new THREE.InstancedMesh(stampGeo, stampMat, MAX_STAMPS);
  stampMesh.name = 'oil-tread-imprints';
  stampMesh.frustumCulled = false;
  stampMesh.receiveShadow = true;
  stampMesh.castShadow = false;
  stampMesh.renderOrder = 2;
  stampMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  const hiddenMatrix = new THREE.Matrix4().makeScale(0, 0, 0);
  hiddenMatrix.setPosition(0, -10, 0);
  for (let i = 0; i < MAX_STAMPS; i += 1) {
    stampMesh.setMatrixAt(i, hiddenMatrix);
  }
  stampMesh.instanceMatrix.needsUpdate = true;
  scene.add(stampMesh);

  let writeIndex = 0;
  const dummy = new THREE.Object3D();
  const forwardVec = new THREE.Vector3();
  const rightVec = new THREE.Vector3();
  const upVec = new THREE.Vector3();

  const tracks = [
    { side: -1, oil: 0, distSinceStamp: 0, prevX: null, prevZ: null },
    { side: 1, oil: 0, distSinceStamp: 0, prevX: null, prevZ: null },
  ];

  function writeStamp(x, z, heading, strength) {
    dummy.position.set(x, STAMP_Y, z);
    dummy.rotation.set(0, heading, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    stampMesh.setMatrixAt(writeIndex, dummy.matrix);
    stampStrengths[writeIndex] = Math.max(0, Math.min(1, strength));
    writeIndex = (writeIndex + 1) % MAX_STAMPS;
  }

  function update(_deltaTime, bodyPos, bodyQuat, hasGroundContact) {
    if (!room.sampleGroundOil) return;

    upVec.set(0, 1, 0).applyQuaternion(bodyQuat);
    const grounded = Boolean(hasGroundContact) && upVec.y > 0.65 && bodyPos.y < 1.1;

    forwardVec.set(0, 0, -1).applyQuaternion(bodyQuat);
    forwardVec.y = 0;
    if (forwardVec.lengthSq() > 1e-6) {
      forwardVec.normalize();
    } else {
      forwardVec.set(0, 0, -1);
    }
    rightVec.set(1, 0, 0).applyQuaternion(bodyQuat);
    rightVec.y = 0;
    if (rightVec.lengthSq() > 1e-6) {
      rightVec.normalize();
    } else {
      rightVec.set(1, 0, 0);
    }

    const heading = Math.atan2(-forwardVec.x, -forwardVec.z);
    let dirty = false;

    for (const track of tracks) {
      const cx = bodyPos.x + rightVec.x * track.side * TRACK_HALF_SPACING;
      const cz = bodyPos.z + rightVec.z * track.side * TRACK_HALF_SPACING;

      if (!grounded) {
        track.prevX = null;
        track.prevZ = null;
        continue;
      }

      if (track.prevX === null || track.prevZ === null) {
        track.prevX = cx;
        track.prevZ = cz;
        continue;
      }

      const dx = cx - track.prevX;
      const dz = cz - track.prevZ;
      const stepDist = Math.hypot(dx, dz);
      if (stepDist > 1.5) {
        track.prevX = cx;
        track.prevZ = cz;
        track.distSinceStamp = 0;
        continue;
      }

      // 沿履带接地面前/中/后 3 点采样地面油污，取最大值
      const g0 = room.sampleGroundOil(cx, cz);
      const gF = room.sampleGroundOil(cx + forwardVec.x * 0.26, cz + forwardVec.z * 0.26);
      const gB = room.sampleGroundOil(cx - forwardVec.x * 0.26, cz - forwardVec.z * 0.26);
      const groundOil = Math.max(g0, gF, gB);

      if (groundOil > 0.14 && stepDist > 0.002) {
        const targetOil = Math.min(1, groundOil * 1.18);
        if (targetOil > track.oil) {
          track.oil = Math.min(targetOil, track.oil + OIL_PICKUP_RATE * stepDist);
        }
      }

      const prevX = track.prevX;
      const prevZ = track.prevZ;
      track.prevX = cx;
      track.prevZ = cz;

      if (stepDist < 1e-4) continue;
      track.distSinceStamp += stepDist;

      while (track.distSinceStamp >= STAMP_SPACING) {
        const remain = track.distSinceStamp - STAMP_SPACING;
        const t = Math.max(0, Math.min(1, 1 - remain / stepDist));
        const sx = prevX + dx * t;
        const sz = prevZ + dz * t;
        const localOil = room.sampleGroundOil(sx, sz);

        if (track.oil > MIN_STAMP_OIL && (!room.isSolidFloor || room.isSolidFloor(sx, sz))) {
          writeStamp(sx, sz, heading, Math.min(1, track.oil * 1.05));
          dirty = true;
        }

        if (track.oil > localOil * 0.9) {
          track.oil = Math.max(0, track.oil - OIL_DECAY_PER_METER * STAMP_SPACING);
        }
        track.distSinceStamp = remain;
      }
    }

    if (dirty) {
      stampMesh.instanceMatrix.needsUpdate = true;
      strengthAttr.needsUpdate = true;
    }

    player.userData?.setTrackOil?.(tracks[0].oil, tracks[1].oil);
  }

  function dispose() {
    scene.remove(stampMesh);
    stampGeo.dispose();
    stampMat.dispose();
    stampMesh.dispose();
  }

  return {
    update,
    getTrackOil: () => [tracks[0].oil, tracks[1].oil],
    dispose,
  };
}

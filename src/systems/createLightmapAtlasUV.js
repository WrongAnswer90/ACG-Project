import * as THREE from 'three';
import { hashLightmapGeometry, lightmapLightSignature } from './lightmapCache.js';

const SKIP_LIGHTMAP_NAME_RE = /skylight|diffuser|lens|bulb|trigger|hand-radius|industrial-lamp|puzzle-lamp|airlock-lamp|exit-airlock-lamp|elev3-ceil-lamp|button-lamp/i;

function isBrightEmissive(mat, threshold = 0.6) {
  if (!mat || !mat.emissive) return false;
  const e = mat.emissive;
  return (e.r + e.g + e.b) > 0.05 && (mat.emissiveIntensity ?? 1) > threshold;
}

function isDescendantOf(obj, rootSet) {
  let cur = obj;
  while (cur) {
    if (rootSet.has(cur)) return true;
    cur = cur.parent;
  }
  return false;
}

function hasAncestorName(obj, targetName) {
  let cur = obj;
  while (cur) {
    if (cur.name === targetName) return true;
    cur = cur.parent;
  }
  return false;
}

function fnv1aUpdate(hash, str) {
  let h = hash >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function getTexelDensityWeight(mesh, isElevCabin, worldBoxSize) {
  if (isElevCabin) return 1.8;
  const n = (mesh.name || '').toLowerCase();
  if (n.includes('floor') || n.includes('platform') || n.includes('landing') || n.includes('sill') || n.includes('dock') || n.includes('console') || n.includes('switch') || n.includes('wall')) {
    return 1.45;
  }
  if (n.includes('ceiling') || n.includes('shaft') || n.includes('roof')) return 0.5;
  if (worldBoxSize && Math.max(worldBoxSize.x, worldBoxSize.y, worldBoxSize.z) < 0.35) return 0.45;
  return 0.9;
}

function bucketAxisAndProject(nx, ny, nz, wx, wy, wz) {
  const ax = Math.abs(nx);
  const ay = Math.abs(ny);
  const az = Math.abs(nz);
  if (ax >= ay && ax >= az) {
    return [nx >= 0 ? 0 : 1, wz, wy];
  }
  if (ay >= ax && ay >= az) {
    return [ny >= 0 ? 2 : 3, wx, wz];
  }
  return [nz >= 0 ? 4 : 5, wx, wy];
}

function projectByBucket(bucket, wx, wy, wz) {
  if (bucket <= 1) return [wz, wy];
  if (bucket <= 3) return [wx, wz];
  return [wx, wy];
}

function tryShelfPack(charts, atlasSize, scale, padPx) {
  const placed = new Array(charts.length);
  const innerSize = atlasSize - padPx * 2;
  let curX = padPx;
  let curY = padPx;
  let shelfH = 0;

  for (let i = 0; i < charts.length; i += 1) {
    const ch = charts[i];
    const wPx = Math.min(768, Math.max(2, Math.ceil(ch.wMeters * ch.weight * scale)));
    const hPx = Math.min(768, Math.max(2, Math.ceil(ch.hMeters * ch.weight * scale)));
    if (wPx > innerSize || hPx > innerSize) return null;

    if (curX + wPx + padPx > atlasSize) {
      curX = padPx;
      curY += shelfH + padPx;
      shelfH = 0;
    }
    if (curY + hPx + padPx > atlasSize) {
      return null;
    }
    placed[i] = { x: curX, y: curY, w: wPx, h: hPx };
    curX += wPx + padPx;
    if (hPx > shelfH) shelfH = hPx;
  }
  return placed;
}

function isLightmappableMaterial(mat) {
  if (!mat || Array.isArray(mat)) return false;
  if (!(mat.isMeshStandardMaterial || mat.isMeshPhysicalMaterial)) return false;
  if (mat.transparent) return false;
  if (isBrightEmissive(mat, 0.6)) return false;
  return true;
}

function cloneMaterialPreservingHooks(origMat) {
  const cloned = origMat.clone();
  if (origMat.onBeforeCompile) cloned.onBeforeCompile = origMat.onBeforeCompile;
  if (origMat.customProgramCacheKey) cloned.customProgramCacheKey = origMat.customProgramCacheKey;
  cloned.userData = { ...(origMat.userData || {}) };
  return cloned;
}

/**
 * Deterministically unwraps and packs all static room/elevator meshes into a non-overlapping
 * uv1 lightmap atlas, and isolates materials shared between elevator cabin, static world,
 * and dynamic/player meshes so each receives its exact specialized shader.
 */
export async function buildStaticLightmapAtlasUVAsync({
  scene,
  player,
  config,
  extraHideRoots = [],
  atlasSize = 2048,
  padPx = 2,
}, yieldFn = null) {
  scene.updateMatrixWorld(true);

  const dynamicRoots = new Set();
  if (player) dynamicRoots.add(player);
  for (const r of (config?.dynamicHideRoots ?? [])) {
    if (r) dynamicRoots.add(r);
  }
  for (const r of extraHideRoots) {
    if (r) dynamicRoots.add(r);
  }

  const staticMeshes = [];
  const elevCabinMeshes = [];
  const dynamicMeshes = [];
  const playerMeshes = [];

  scene.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry || !obj.material) return;

    const inPlayer = player && isDescendantOf(obj, new Set([player]));
    if (inPlayer) {
      playerMeshes.push(obj);
      return;
    }

    if (
      obj.isInstancedMesh
      || isDescendantOf(obj, dynamicRoots)
      || SKIP_LIGHTMAP_NAME_RE.test(obj.name || '')
      || !isLightmappableMaterial(obj.material)
    ) {
      dynamicMeshes.push(obj);
      return;
    }

    const posAttr = obj.geometry.getAttribute('position');
    if (!posAttr || posAttr.count < 3) {
      dynamicMeshes.push(obj);
      return;
    }

    const isElev = (hasAncestorName(obj, 'room3-elevator-cabin') || hasAncestorName(obj, 'lift-B-cabin'));
    staticMeshes.push(obj);
    if (isElev) elevCabinMeshes.push(obj);
  });

  // Deterministic order by name + world position for stable cache hashing
  const tmpBox = new THREE.Box3();
  const tmpCenter = new THREE.Vector3();
  const sortKeyMap = new Map();
  for (const mesh of staticMeshes) {
    mesh.geometry.computeBoundingBox();
    tmpBox.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
    tmpBox.getCenter(tmpCenter);
    sortKeyMap.set(
      mesh,
      `${mesh.name || 'm'}|${tmpCenter.x.toFixed(2)},${tmpCenter.y.toFixed(2)},${tmpCenter.z.toFixed(2)}`,
    );
  }
  staticMeshes.sort((a, b) => sortKeyMap.get(a).localeCompare(sortKeyMap.get(b)));

  // Build world-space orthogonal box-projected charts for every static mesh
  const seenGeos = new Set();
  const charts = [];
  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const nVec = new THREE.Vector3();

  let layoutHash = 0x811c9dc5;
  layoutHash = fnv1aUpdate(layoutHash, `lm-v3|${atlasSize}|${padPx}|${staticMeshes.length}`);

  // Instanced trim and grilles cast shadows even though they do not own UV charts.
  // Include them in the cache fingerprint so rearranging them invalidates the bake.
  scene.traverse((obj) => {
    if (!obj.isInstancedMesh || isDescendantOf(obj, dynamicRoots)) return;
    if (SKIP_LIGHTMAP_NAME_RE.test(obj.name || '')) return;
    if (obj.material?.transparent || isBrightEmissive(obj.material)) return;
    layoutHash = fnv1aUpdate(layoutHash, `|I:${obj.name}:${obj.count}`);
    layoutHash = hashLightmapGeometry(layoutHash, obj.geometry, obj.matrixWorld, obj.instanceMatrix);
  });

  const elevSet = new Set(elevCabinMeshes);
  const tmpSize = new THREE.Vector3();

  for (let mi = 0; mi < staticMeshes.length; mi += 1) {
    const mesh = staticMeshes[mi];
    if (yieldFn && mi > 0 && mi % 220 === 0) {
      await yieldFn();
    }
    let geo = mesh.geometry;
    if (seenGeos.has(geo)) {
      geo = geo.clone();
      mesh.geometry = geo;
    }
    if (geo.index) {
      geo = geo.toNonIndexed();
      mesh.geometry = geo;
    }
    seenGeos.add(geo);

    const posAttr = geo.getAttribute('position');
    const vertCount = posAttr.count;
    const triCount = Math.floor(vertCount / 3);
    const uv1Arr = new Float32Array(vertCount * 2);
    geo.setAttribute('uv1', new THREE.BufferAttribute(uv1Arr, 2));

    const mWorld = mesh.matrixWorld;
    const isElev = elevSet.has(mesh);
    tmpBox.setFromBufferAttribute(posAttr).applyMatrix4(mWorld);
    tmpBox.getSize(tmpSize);
    const weight = getTexelDensityWeight(mesh, isElev, tmpSize);
    layoutHash = fnv1aUpdate(
      layoutHash,
      `|${mesh.name || ''}:${isElev ? 1 : 0}:${tmpBox.min.x.toFixed(2)},${tmpBox.min.y.toFixed(2)},${tmpBox.min.z.toFixed(2)},${tmpBox.max.x.toFixed(2)},${tmpBox.max.y.toFixed(2)},${tmpBox.max.z.toFixed(2)}`,
    );
    layoutHash = hashLightmapGeometry(layoutHash, geo, mWorld);

    const buckets = [null, null, null, null, null, null];
    for (let t = 0; t < triCount; t += 1) {
      const i0 = t * 3;
      const i1 = i0 + 1;
      const i2 = i0 + 2;
      vA.fromBufferAttribute(posAttr, i0).applyMatrix4(mWorld);
      vB.fromBufferAttribute(posAttr, i1).applyMatrix4(mWorld);
      vC.fromBufferAttribute(posAttr, i2).applyMatrix4(mWorld);
      e1.subVectors(vB, vA);
      e2.subVectors(vC, vA);
      nVec.crossVectors(e1, e2);
      const nLenSq = nVec.lengthSq();
      if (nLenSq < 1e-12) continue;

      const [bIdx] = bucketAxisAndProject(nVec.x, nVec.y, nVec.z, vA.x, vA.y, vA.z);
      let b = buckets[bIdx];
      if (!b) {
        b = {
          bucket: bIdx,
          verts: [],
          coords: [],
          minU: Infinity,
          minV: Infinity,
          maxU: -Infinity,
          maxV: -Infinity,
        };
        buckets[bIdx] = b;
      }
      for (const [vi, v] of [[i0, vA], [i1, vB], [i2, vC]]) {
        const [pu, pv] = projectByBucket(bIdx, v.x, v.y, v.z);
        b.verts.push(vi);
        b.coords.push(pu, pv);
        if (pu < b.minU) b.minU = pu;
        if (pu > b.maxU) b.maxU = pu;
        if (pv < b.minV) b.minV = pv;
        if (pv > b.maxV) b.maxV = pv;
      }
    }

    for (let bIdx = 0; bIdx < 6; bIdx += 1) {
      const b = buckets[bIdx];
      if (!b || b.verts.length === 0) continue;
      const wMeters = Math.max(0.05, b.maxU - b.minU);
      const hMeters = Math.max(0.05, b.maxV - b.minV);
      charts.push({
        uv1Arr,
        verts: b.verts,
        coords: b.coords,
        minU: b.minU,
        minV: b.minV,
        wMeters,
        hMeters,
        weight,
      });
    }
  }

  // Include configured light metadata in layoutHash so lighting changes invalidate old PNGs
  for (const entry of (config?.lights ?? [])) {
    if (!entry?.light) continue;
    layoutHash = fnv1aUpdate(layoutHash, lightmapLightSignature(entry));
  }

  // Height-descending sort gives tight shelf packing
  if (yieldFn) await yieldFn();
  charts.sort((a, b) => (b.hMeters * b.weight) - (a.hMeters * a.weight));

  // Binary search maximum global texelsPerMeter that packs all charts cleanly
  let lo = 1.0;
  let hi = 48.0;
  let bestPlaced = tryShelfPack(charts, atlasSize, lo, padPx);
  let bestScale = lo;
  if (!bestPlaced) {
    // Emergency fallback for extremely large future scenes
    for (const s of [0.5, 0.25, 0.125]) {
      bestPlaced = tryShelfPack(charts, atlasSize, s, Math.max(2, padPx - 1));
      if (bestPlaced) {
        bestScale = s;
        break;
      }
    }
  } else {
    for (let iter = 0; iter < 8; iter += 1) {
      const mid = (lo + hi) * 0.5;
      const attempt = tryShelfPack(charts, atlasSize, mid, padPx);
      if (attempt) {
        bestPlaced = attempt;
        bestScale = mid;
        lo = mid;
      } else {
        hi = mid;
      }
    }
  }

  if (yieldFn) await yieldFn();
  const touchedAttrs = new Set();
  if (bestPlaced) {
    for (let i = 0; i < charts.length; i += 1) {
      const ch = charts[i];
      const p = bestPlaced[i];
      const uScale = p.w / ch.wMeters;
      const vScale = p.h / ch.hMeters;
      // Inset by 0.5 texel so bilinear filtering never samples across the chart gutter
      const uBase = (p.x + 0.5) / atlasSize;
      const vBase = (p.y + 0.5) / atlasSize;
      const uSpan = Math.max(0.5, p.w - 1.0) / atlasSize;
      const vSpan = Math.max(0.5, p.h - 1.0) / atlasSize;
      const invW = uSpan / Math.max(1e-5, ch.wMeters * uScale);
      const invH = vSpan / Math.max(1e-5, ch.hMeters * vScale);
      for (let k = 0; k < ch.verts.length; k += 1) {
        const vi = ch.verts[k];
        const lu = (ch.coords[k * 2] - ch.minU) * uScale;
        const lv = (ch.coords[k * 2 + 1] - ch.minV) * vScale;
        ch.uv1Arr[vi * 2] = uBase + lu * invW;
        ch.uv1Arr[vi * 2 + 1] = vBase + lv * invH;
      }
      touchedAttrs.add(ch.uv1Arr);
    }
  }
  for (const mesh of staticMeshes) {
    const attr = mesh.geometry.getAttribute('uv1');
    if (attr && touchedAttrs.has(attr.array)) attr.needsUpdate = true;
  }

  // Isolate materials shared between elevCabin, staticWorld, dynamic, and player meshes
  const worldStaticSet = new Set(staticMeshes.filter((m) => !elevSet.has(m)));
  const elevMatSet = new Set();
  const worldMatSet = new Set();
  const dynamicMatSet = new Set();
  const playerMatSet = new Set();

  for (const m of elevCabinMeshes) elevMatSet.add(m.material);
  for (const m of worldStaticSet) worldMatSet.add(m.material);
  for (const m of dynamicMeshes) {
    if (Array.isArray(m.material)) {
      for (const sm of m.material) if (sm) dynamicMatSet.add(sm);
    } else if (m.material) {
      dynamicMatSet.add(m.material);
    }
  }
  for (const m of playerMeshes) {
    if (Array.isArray(m.material)) {
      for (const sm of m.material) if (sm) playerMatSet.add(sm);
    } else if (m.material) {
      playerMatSet.add(m.material);
    }
  }

  const elevCloneMap = new Map();
  for (const m of elevCabinMeshes) {
    if (worldMatSet.has(m.material)) {
      let cloned = elevCloneMap.get(m.material);
      if (!cloned) {
        cloned = cloneMaterialPreservingHooks(m.material);
        elevCloneMap.set(m.material, cloned);
      }
      m.material = cloned;
    }
  }

  const dynCloneMap = new Map();
  const allStaticMatSet = new Set();
  for (const m of staticMeshes) allStaticMatSet.add(m.material);
  for (const m of dynamicMeshes) {
    if (Array.isArray(m.material)) {
      m.material = m.material.map((sm) => {
        if (!sm || !allStaticMatSet.has(sm)) return sm;
        let cloned = dynCloneMap.get(sm);
        if (!cloned) {
          cloned = cloneMaterialPreservingHooks(sm);
          dynCloneMap.set(sm, cloned);
        }
        return cloned;
      });
    } else if (m.material && allStaticMatSet.has(m.material)) {
      let cloned = dynCloneMap.get(m.material);
      if (!cloned) {
        cloned = cloneMaterialPreservingHooks(m.material);
        dynCloneMap.set(m.material, cloned);
      }
      m.material = cloned;
    }
  }

  const finalElevMats = new Set();
  const finalWorldMats = new Set();
  const finalPlayerMats = new Set();
  for (const m of elevCabinMeshes) finalElevMats.add(m.material);
  for (const m of worldStaticSet) finalWorldMats.add(m.material);
  for (const m of playerMeshes) {
    if (Array.isArray(m.material)) {
      for (const sm of m.material) if (sm) finalPlayerMats.add(sm);
    } else if (m.material) {
      finalPlayerMats.add(m.material);
    }
  }

  return {
    staticMeshes,
    elevCabinMeshes,
    worldStaticMeshes: Array.from(worldStaticSet),
    elevMats: finalElevMats,
    worldStaticMats: finalWorldMats,
    playerMats: finalPlayerMats,
    layoutHash: layoutHash.toString(16).padStart(8, '0'),
    atlasSize,
    chartCount: charts.length,
    texelsPerMeter: bestScale,
  };
}

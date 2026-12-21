const DEFAULT_TEX_KEYS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'aoMap',
  'emissiveMap',
  'alphaMap',
  'bumpMap',
];

export function hashShaderSource(str) {
  const s = typeof str === 'string' ? str : '';
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

function serializeDefines(defines) {
  if (!defines) return '';
  const keys = Object.keys(defines).sort();
  if (keys.length === 0) return '';
  return keys.map((k) => `${k}=${String(defines[k])}`).join(',');
}

function getSideProgramState(side) {
  // Matches Three.js WebGLPrograms.getProgramCacheKeyBooleans:
  // only DoubleSide (2 -> doubleSided) and BackSide (1 -> flipSided) affect program keys.
  if (side === 2) return 2;
  if (side === 1) return 1;
  return 0;
}

/**
 * Computes a deduplication key aligned with Three.js WebGLProgram caching.
 * Excludes non-program pipeline states such as depthTest, depthWrite, castShadow,
 * and plain NormalBlending transparency. Deduplicates ShaderMaterial/RawShaderMaterial
 * by GLSL source content + defines instead of material.uuid.
 */
export function getShaderVariantKey(obj, material, options = {}) {
  const texKeys = options.texKeys ?? DEFAULT_TEX_KEYS;
  const shadowMapEnabled = Boolean(options.shadowMapEnabled);
  const kind = obj.isInstancedMesh ? 'I'
    : obj.isPoints ? 'P'
      : obj.isLine ? 'L'
        : obj.isSprite ? 'S'
          : 'M';

  if (material.isShaderMaterial || material.isRawShaderMaterial) {
    const vsHash = hashShaderSource(material.vertexShader ?? '');
    const fsHash = hashShaderSource(material.fragmentShader ?? '');
    const defs = serializeDefines(material.defines);
    const sideState = getSideProgramState(material.side);
    return `${kind}|${material.type}|${vsHash}:${fsHash}|${defs}|${sideState}`;
  }

  let texMask = 0;
  for (let t = 0; t < texKeys.length; t += 1) {
    if (material[texKeys[t]]) texMask |= (1 << t);
  }
  if (material.envMap) texMask |= (1 << texKeys.length);

  const cacheKey = typeof material.customProgramCacheKey === 'function'
    ? material.customProgramCacheKey()
    : '';
  // NormalBlending is 1 in Three.js; opaque bit differs only for non-default blending or alphaToCoverage.
  const customBlend = (material.blending !== undefined && material.blending !== 1) ? material.blending : 0;
  const flags = [
    material.alphaTest > 0 ? 1 : 0,
    material.vertexColors ? 1 : 0,
    material.flatShading ? 1 : 0,
    material.toneMapped === false ? 0 : 1,
    material.fog === false ? 0 : 1,
    material.alphaToCoverage ? 1 : 0,
    material.premultipliedAlpha ? 1 : 0,
    customBlend,
    getSideProgramState(material.side),
    (shadowMapEnabled && obj.receiveShadow) ? 1 : 0,
  ].join('');

  return `${kind}|${material.type}|${cacheKey}|${texMask}|${flags}`;
}

export function collectShaderVariantTargets(scene, options = {}) {
  const seenKeys = new Set();
  const targets = [];
  let totalMaterials = 0;

  scene.traverse((obj) => {
    if (!(obj.isMesh || obj.isPoints || obj.isLine || obj.isSprite) || !obj.material) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    let added = false;
    for (const mat of mats) {
      if (!mat) continue;
      totalMaterials += 1;
      const key = getShaderVariantKey(obj, mat, options);
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        if (!added) {
          targets.push({ obj, key });
          added = true;
        }
      }
    }
  });

  return {
    totalMaterials,
    variantCount: seenKeys.size,
    targets,
  };
}

export async function compileShaderTargetsInBatches({
  renderer,
  scene,
  camera,
  targets,
  batchSize = 8,
  onProgress = null,
  isCancelled = () => false,
  yieldFrame = () => new Promise((resolve) => requestAnimationFrame(resolve)),
}) {
  const total = targets.length;
  if (total === 0) return { compiled: 0, total: 0, cancelled: false };

  const step = Math.max(1, Math.floor(batchSize));
  const canCompileAsync = typeof renderer.compileAsync === 'function';
  let compiled = 0;

  for (let start = 0; start < total; start += step) {
    if (isCancelled()) return { compiled, total, cancelled: true };
    const end = Math.min(total, start + step);
    const batch = targets.slice(start, end);

    if (canCompileAsync) {
      await Promise.all(batch.map((entry) => renderer.compileAsync(entry.obj ?? entry, camera, scene)));
    } else {
      for (const entry of batch) {
        renderer.compile(entry.obj ?? entry, camera, scene);
      }
    }

    compiled = end;
    onProgress?.(compiled, total);
    if (isCancelled()) return { compiled, total, cancelled: true };
    if (end < total) {
      await yieldFrame();
    }
  }

  return { compiled, total, cancelled: false };
}

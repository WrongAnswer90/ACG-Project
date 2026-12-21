// Cache fingerprint only. These checks detect stale geometry and bake settings.
export const LIGHTMAP_CACHE_VERSION = 8;
export const LIGHTMAP_ENCODING = 'linear-sqrt-rgb-32-v1';

export function updateLightmapHash(hash, value) {
  let h = hash >>> 0;
  const str = String(value);
  for (let i = 0; i < str.length; i += 1) {
    h = Math.imul(h ^ str.charCodeAt(i), 0x01000193) >>> 0;
  }
  return h;
}

export function hashLightmapGeometry(hash, geometry, matrix, instanceMatrix = null) {
  let h = updateLightmapHash(hash, matrix.elements.map((v) => v.toFixed(6)).join(','));
  // Attribute order and topology affect both UV placement and shadow occlusion,
  // even when the mesh name and axis-aligned bounding box remain unchanged.
  for (const attr of [geometry.getAttribute('position'), geometry.getAttribute('normal'), geometry.index, instanceMatrix]) {
    h = updateLightmapHash(h, attr ? `${attr.count}/${attr.itemSize}` : '-');
    if (!attr) continue;
    for (let i = 0; i < attr.count; i += 1) {
      for (let c = 0; c < attr.itemSize; c += 1) {
        h = updateLightmapHash(h, `${attr.getComponent(i, c).toFixed(6)},`);
      }
    }
  }
  return h;
}

export function lightmapLightSignature(entry) {
  const l = entry.light;
  l.updateWorldMatrix(true, false);
  l.target.updateWorldMatrix(true, false);
  return JSON.stringify({
    label: entry.label,
    dynamic: Boolean(entry.isDynamicLight),
    elevator: Boolean(entry.isElevatorLight),
    position: l.matrixWorld.elements.slice(12, 15),
    target: l.target.matrixWorld.elements.slice(12, 15),
    color: l.color.toArray(),
    // Flickering lights are evaluated at runtime and must not invalidate a
    // static cache just because a different animation frame was sampled.
    intensity: entry.isDynamicLight ? null : (entry.bakeIntensity ?? l.intensity),
    distance: l.distance,
    angle: l.angle,
    penumbra: l.penumbra,
    decay: l.decay,
    near: entry.near,
    far: entry.far,
    bias: entry.bias,
    normalBias: entry.normalBias,
    sourceRadius: entry.sourceRadius,
  });
}

export function isLightmapCacheCompatible(meta, atlas, atlasSize, maxRange) {
  return Boolean(meta
    && meta.cacheVersion === LIGHTMAP_CACHE_VERSION
    && meta.encoding === LIGHTMAP_ENCODING
    && meta.layoutHash === atlas.layoutHash
    && meta.atlasSize === atlasSize
    && meta.maxRange === maxRange
    && meta.chartCount === atlas.chartCount);
}

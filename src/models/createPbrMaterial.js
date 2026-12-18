import * as THREE from 'three';

import bodySideMap from '../assets/textures/body_side.jpg';
import bodySideRoughness from '../assets/textures/body_side_roughness.jpg';
import bodySideMetalness from '../assets/textures/body_side_metalness.jpg';
import bodySideBump from '../assets/textures/body_side_bump.jpg';

import bodyBackMap from '../assets/textures/body_back.jpg';
import bodyBackRoughness from '../assets/textures/body_back_roughness.jpg';
import bodyBackMetalness from '../assets/textures/body_back_metalness.jpg';
import bodyBackBump from '../assets/textures/body_back_bump.jpg';

import bodyTopMap from '../assets/textures/body_top.jpg';
import bodyTopRoughness from '../assets/textures/body_top_roughness.jpg';
import bodyTopMetalness from '../assets/textures/body_top_metalness.jpg';
import bodyTopBump from '../assets/textures/body_top_bump.jpg';

import bodyFrontFrameMap from '../assets/textures/body_front_frame.jpg';
import bodyFrontFrameRoughness from '../assets/textures/body_front_frame_roughness.jpg';
import bodyFrontFrameMetalness from '../assets/textures/body_front_frame_metalness.jpg';
import bodyFrontFrameBump from '../assets/textures/body_front_frame_bump.jpg';

import frontHatchMap from '../assets/textures/body_front_hatch.jpg';
import frontHatchRoughness from '../assets/textures/body_front_hatch_roughness.jpg';
import frontHatchMetalness from '../assets/textures/body_front_hatch_metalness.jpg';
import frontHatchBump from '../assets/textures/body_front_hatch_bump.jpg';

import trimSteelMap from '../assets/textures/trim_steel.jpg';
import trimSteelRoughness from '../assets/textures/trim_steel_roughness.jpg';
import trimSteelMetalness from '../assets/textures/trim_steel_metalness.jpg';
import trimSteelBump from '../assets/textures/trim_steel_bump.jpg';

import armOchreMap from '../assets/textures/arm_ochre.jpg';
import armOchreRoughness from '../assets/textures/arm_ochre_roughness.jpg';
import armOchreMetalness from '../assets/textures/arm_ochre_metalness.jpg';
import armOchreBump from '../assets/textures/arm_ochre_bump.jpg';

import darkMetalMap from '../assets/textures/dark_metal.jpg';
import darkMetalRoughness from '../assets/textures/dark_metal_roughness.jpg';
import darkMetalMetalness from '../assets/textures/dark_metal_metalness.jpg';
import darkMetalBump from '../assets/textures/dark_metal_bump.jpg';

import rivetSocketMap from '../assets/textures/rivet_socket.jpg';
import rivetSocketRoughness from '../assets/textures/rivet_socket_roughness.jpg';
import rivetSocketMetalness from '../assets/textures/rivet_socket_metalness.jpg';
import rivetSocketBump from '../assets/textures/rivet_socket_bump.jpg';

import trackShoeMap from '../assets/textures/track_shoe.jpg';
import trackShoeRoughness from '../assets/textures/track_shoe_roughness.jpg';
import trackShoeMetalness from '../assets/textures/track_shoe_metalness.jpg';
import trackShoeBump from '../assets/textures/track_shoe_bump.jpg';

import trackPadMap from '../assets/textures/track_pad.jpg';
import trackPadRoughness from '../assets/textures/track_pad_roughness.jpg';
import trackPadMetalness from '../assets/textures/track_pad_metalness.jpg';
import trackPadBump from '../assets/textures/track_pad_bump.jpg';

import headArmorMap from '../assets/textures/head_armor.jpg';
import headArmorRoughness from '../assets/textures/head_armor_roughness.jpg';
import headArmorMetalness from '../assets/textures/head_armor_metalness.jpg';
import headArmorBump from '../assets/textures/head_armor_bump.jpg';

import headHoodMap from '../assets/textures/head_hood.jpg';
import headHoodRoughness from '../assets/textures/head_hood_roughness.jpg';
import headHoodMetalness from '../assets/textures/head_hood_metalness.jpg';
import headHoodBump from '../assets/textures/head_hood_bump.jpg';

import headDarkMap from '../assets/textures/head_dark.jpg';
import headDarkRoughness from '../assets/textures/head_dark_roughness.jpg';
import headDarkMetalness from '../assets/textures/head_dark_metalness.jpg';
import headDarkBump from '../assets/textures/head_dark_bump.jpg';

import batteryBodyMap from '../assets/textures/battery_body.jpg';
import batteryBodyRoughness from '../assets/textures/battery_body_roughness.jpg';
import batteryBodyMetalness from '../assets/textures/battery_body_metalness.jpg';
import batteryBodyBump from '../assets/textures/battery_body_bump.jpg';

import batteryTapeMap from '../assets/textures/battery_tape.jpg';
import batteryTapeRoughness from '../assets/textures/battery_tape_roughness.jpg';
import batteryTapeMetalness from '../assets/textures/battery_tape_metalness.jpg';
import batteryTapeBump from '../assets/textures/battery_tape_bump.jpg';

import batteryTopMap from '../assets/textures/battery_top.jpg';
import batteryTopRoughness from '../assets/textures/battery_top_roughness.jpg';
import batteryTopMetalness from '../assets/textures/battery_top_metalness.jpg';
import batteryTopBump from '../assets/textures/battery_top_bump.jpg';

import gearRustMap from '../assets/textures/gear_rust.jpg';
import gearRustRoughness from '../assets/textures/gear_rust_roughness.jpg';
import gearRustMetalness from '../assets/textures/gear_rust_metalness.jpg';
import gearRustBump from '../assets/textures/gear_rust_bump.jpg';

import gearRust2Map from '../assets/textures/gear_rust_2.jpg';
import gearRust2Roughness from '../assets/textures/gear_rust_2_roughness.jpg';
import gearRust2Metalness from '../assets/textures/gear_rust_2_metalness.jpg';
import gearRust2Bump from '../assets/textures/gear_rust_2_bump.jpg';

import gearRust3Map from '../assets/textures/gear_rust_3.jpg';
import gearRust3Roughness from '../assets/textures/gear_rust_3_roughness.jpg';
import gearRust3Metalness from '../assets/textures/gear_rust_3_metalness.jpg';
import gearRust3Bump from '../assets/textures/gear_rust_3_bump.jpg';

import gearRust4Map from '../assets/textures/gear_rust_4.jpg';
import gearRust4Roughness from '../assets/textures/gear_rust_4_roughness.jpg';
import gearRust4Metalness from '../assets/textures/gear_rust_4_metalness.jpg';
import gearRust4Bump from '../assets/textures/gear_rust_4_bump.jpg';

const textureLoader = new THREE.TextureLoader();
const textureCache = new Map();
let preloadPromise = null;

const TEXTURE_SETS = {
  bodySide: {
    map: bodySideMap,
    roughnessMap: bodySideRoughness,
    metalnessMap: bodySideMetalness,
    bumpMap: bodySideBump,
    bumpScale: 0.026,
  },
  bodyBack: {
    map: bodyBackMap,
    roughnessMap: bodyBackRoughness,
    metalnessMap: bodyBackMetalness,
    bumpMap: bodyBackBump,
    bumpScale: 0.026,
  },
  bodyTop: {
    map: bodyTopMap,
    roughnessMap: bodyTopRoughness,
    metalnessMap: bodyTopMetalness,
    bumpMap: bodyTopBump,
    bumpScale: 0.024,
  },
  bodyFrontFrame: {
    map: bodyFrontFrameMap,
    roughnessMap: bodyFrontFrameRoughness,
    metalnessMap: bodyFrontFrameMetalness,
    bumpMap: bodyFrontFrameBump,
    bumpScale: 0.024,
  },
  frontHatch: {
    map: frontHatchMap,
    roughnessMap: frontHatchRoughness,
    metalnessMap: frontHatchMetalness,
    bumpMap: frontHatchBump,
    bumpScale: 0.026,
  },
  trimSteel: {
    map: trimSteelMap,
    roughnessMap: trimSteelRoughness,
    metalnessMap: trimSteelMetalness,
    bumpMap: trimSteelBump,
    bumpScale: 0.022,
  },
  armOchre: {
    map: armOchreMap,
    roughnessMap: armOchreRoughness,
    metalnessMap: armOchreMetalness,
    bumpMap: armOchreBump,
    bumpScale: 0.025,
  },
  darkMetal: {
    map: darkMetalMap,
    roughnessMap: darkMetalRoughness,
    metalnessMap: darkMetalMetalness,
    bumpMap: darkMetalBump,
    bumpScale: 0.014,
  },
  rivetSocket: {
    map: rivetSocketMap,
    roughnessMap: rivetSocketRoughness,
    metalnessMap: rivetSocketMetalness,
    bumpMap: rivetSocketBump,
    bumpScale: 0.018,
  },
  trackShoe: {
    map: trackShoeMap,
    roughnessMap: trackShoeRoughness,
    metalnessMap: trackShoeMetalness,
    bumpMap: trackShoeBump,
    bumpScale: 0.016,
  },
  trackPad: {
    map: trackPadMap,
    roughnessMap: trackPadRoughness,
    metalnessMap: trackPadMetalness,
    bumpMap: trackPadBump,
    bumpScale: 0.02,
  },
  headArmor: {
    map: headArmorMap,
    roughnessMap: headArmorRoughness,
    metalnessMap: headArmorMetalness,
    bumpMap: headArmorBump,
    bumpScale: 0.022,
  },
  headHood: {
    map: headHoodMap,
    roughnessMap: headHoodRoughness,
    metalnessMap: headHoodMetalness,
    bumpMap: headHoodBump,
    bumpScale: 0.02,
  },
  headDark: {
    map: headDarkMap,
    roughnessMap: headDarkRoughness,
    metalnessMap: headDarkMetalness,
    bumpMap: headDarkBump,
    bumpScale: 0.016,
  },
  batteryBody: {
    map: batteryBodyMap,
    roughnessMap: batteryBodyRoughness,
    metalnessMap: batteryBodyMetalness,
    bumpMap: batteryBodyBump,
    bumpScale: 0.018,
  },
  batteryTape: {
    map: batteryTapeMap,
    roughnessMap: batteryTapeRoughness,
    metalnessMap: batteryTapeMetalness,
    bumpMap: batteryTapeBump,
    bumpScale: 0.016,
  },
  batteryTop: {
    map: batteryTopMap,
    roughnessMap: batteryTopRoughness,
    metalnessMap: batteryTopMetalness,
    bumpMap: batteryTopBump,
    bumpScale: 0.014,
  },
  gearRust: {
    map: gearRustMap,
    roughnessMap: gearRustRoughness,
    metalnessMap: gearRustMetalness,
    bumpMap: gearRustBump,
    bumpScale: 0.022,
  },
  gearRust2: {
    map: gearRust2Map,
    roughnessMap: gearRust2Roughness,
    metalnessMap: gearRust2Metalness,
    bumpMap: gearRust2Bump,
    bumpScale: 0.022,
  },
  gearRust3: {
    map: gearRust3Map,
    roughnessMap: gearRust3Roughness,
    metalnessMap: gearRust3Metalness,
    bumpMap: gearRust3Bump,
    bumpScale: 0.022,
  },
  gearRust4: {
    map: gearRust4Map,
    roughnessMap: gearRust4Roughness,
    metalnessMap: gearRust4Metalness,
    bumpMap: gearRust4Bump,
    bumpScale: 0.022,
  },
};

function loadTexture(url, isColor = false, onSettled) {
  const key = `${url}|${isColor ? 'srgb' : 'linear'}`;
  const cached = textureCache.get(key);
  if (cached) {
    onSettled?.();
    return cached;
  }
  const texture = textureLoader.load(
    url,
    () => onSettled?.(),
    undefined,
    () => onSettled?.(),
  );
  texture.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  textureCache.set(key, texture);
  return texture;
}

const progressListeners = new Set();
let preloadLoaded = 0;
let preloadTotal = 0;

/**
 * Preload all robot PBR textures in the background (e.g. while on the main menu)
 * and resolve once every texture has finished loading or failed.
 */
export function preloadRobotTextures(onProgress) {
  if (onProgress) {
    progressListeners.add(onProgress);
    if (preloadTotal > 0) {
      onProgress(preloadLoaded, preloadTotal);
    }
  }
  if (preloadPromise) {
    return preloadPromise.finally(() => {
      if (onProgress) progressListeners.delete(onProgress);
    });
  }
  const tasks = [];
  for (const preset of Object.values(TEXTURE_SETS)) {
    for (const [key, isColor] of [
      ['map', true],
      ['roughnessMap', false],
      ['metalnessMap', false],
      ['bumpMap', false],
    ]) {
      const url = preset[key];
      if (!url) continue;
      preloadTotal += 1;
      tasks.push(new Promise((resolve) => {
        loadTexture(url, isColor, () => {
          preloadLoaded += 1;
          for (const listener of progressListeners) {
            listener(preloadLoaded, preloadTotal);
          }
          resolve();
        });
      }));
    }
  }
  if (preloadTotal === 0) {
    for (const listener of progressListeners) listener(1, 1);
  }
  preloadPromise = Promise.all(tasks);
  return preloadPromise.finally(() => {
    if (onProgress) progressListeners.delete(onProgress);
  });
}

/**
 * Create a MeshStandardMaterial configured with aligned albedo, roughness,
 * metalness, and bump maps so rusted areas stay matte while bare metal shines.
 */
export function createRobotPbrMaterial(presetName) {
  const preset = TEXTURE_SETS[presetName];
  if (!preset) {
    throw new Error(`Unknown PBR texture preset: ${presetName}`);
  }
  return new THREE.MeshStandardMaterial({
    map: loadTexture(preset.map, true),
    roughnessMap: loadTexture(preset.roughnessMap, false),
    metalnessMap: loadTexture(preset.metalnessMap, false),
    bumpMap: loadTexture(preset.bumpMap, false),
    bumpScale: preset.bumpScale,
    roughness: 1.0,
    metalness: 1.0,
  });
}

/**
 * Create a BoxGeometry whose face UVs are scaled proportionally to each face's
 * physical dimensions, preventing texture stretching on non-square boxes.
 */
export function createBoxGeometryWithWorldUV(width, height, depth, tileSize = 1.0) {
  const geometry = new THREE.BoxGeometry(width, height, depth);
  const uv = geometry.attributes.uv;
  // BoxGeometry face order: +X, -X, +Y, -Y, +Z, -Z (4 vertices per face)
  const faceDimensions = [
    [depth, height],
    [depth, height],
    [width, depth],
    [width, depth],
    [width, height],
    [width, height],
  ];

  for (let face = 0; face < 6; face++) {
    const [uScale, vScale] = faceDimensions[face];
    const startVertex = face * 4;
    for (let i = 0; i < 4; i++) {
      const idx = startVertex + i;
      uv.setXY(
        idx,
        uv.getX(idx) * (uScale / tileSize),
        uv.getY(idx) * (vScale / tileSize),
      );
    }
  }
  uv.needsUpdate = true;
  return geometry;
}

/**
 * Create a circular socket-head rivet geometry (axis along +Y) with a real
 * recessed center hole and radial planar UVs for concentric rivet textures.
 */
export function createSocketRivetGeometry(
  outerRadius = 0.015,
  innerRadius = 0.0072,
  height = 0.011,
  segments = 20,
) {
  const halfH = height / 2;
  const holeFloorY = -halfH * 0.4;
  const profile = [
    new THREE.Vector2(outerRadius, -halfH),
    new THREE.Vector2(outerRadius * 0.9, halfH * 0.72),
    new THREE.Vector2(outerRadius * 0.78, halfH),
    new THREE.Vector2(innerRadius, halfH),
    new THREE.Vector2(innerRadius * 0.85, holeFloorY),
    new THREE.Vector2(0, holeFloorY),
  ];
  const geometry = new THREE.LatheGeometry(profile, segments);
  const pos = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(
      i,
      pos.getX(i) / (2 * outerRadius) + 0.5,
      pos.getZ(i) / (2 * outerRadius) + 0.5,
    );
  }
  uv.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * Assign proportional box/triplanar UVs to any BufferGeometry based on vertex
 * positions and normals so custom/extruded meshes display PBR textures evenly.
 */
export function applyTriplanarUV(geometry, tileSize = 0.55) {
  if (!geometry.attributes.normal) {
    geometry.computeVertexNormals();
  }
  const pos = geometry.attributes.position;
  const norm = geometry.attributes.normal;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = Math.abs(norm.getX(i));
    const ny = Math.abs(norm.getY(i));
    const nz = Math.abs(norm.getZ(i));
    let u;
    let v;
    if (nx >= ny && nx >= nz) {
      u = z / tileSize + 0.5;
      v = y / tileSize + 0.5;
    } else if (ny >= nx && ny >= nz) {
      u = x / tileSize + 0.5;
      v = z / tileSize + 0.5;
    } else {
      u = x / tileSize + 0.5;
      v = y / tileSize + 0.5;
    }
    uv[i * 2] = u;
    uv[i * 2 + 1] = v;
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geometry;
}

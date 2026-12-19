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

import envSteelWallMap from '../assets/textures/env_steel_wall.jpg';
import envSteelWallRoughness from '../assets/textures/env_steel_wall_roughness.jpg';
import envSteelWallMetalness from '../assets/textures/env_steel_wall_metalness.jpg';
import envSteelWallBump from '../assets/textures/env_steel_wall_bump.jpg';

import envFloorPlateMap from '../assets/textures/env_floor_plate.jpg';
import envFloorPlateRoughness from '../assets/textures/env_floor_plate_roughness.jpg';
import envFloorPlateMetalness from '../assets/textures/env_floor_plate_metalness.jpg';
import envFloorPlateNormal from '../assets/textures/env_floor_plate_normal.jpg';

import envGrateMap from '../assets/textures/env_grate.jpg';
import envGrateRoughness from '../assets/textures/env_grate_roughness.jpg';
import envGrateMetalness from '../assets/textures/env_grate_metalness.jpg';
import envGrateBump from '../assets/textures/env_grate_bump.jpg';
import envGrateAlpha from '../assets/textures/env_grate_alpha.png';

import envPipeMetalMap from '../assets/textures/env_pipe_metal.jpg';
import envPipeMetalRoughness from '../assets/textures/env_pipe_metal_roughness.jpg';
import envPipeMetalMetalness from '../assets/textures/env_pipe_metal_metalness.jpg';
import envPipeMetalBump from '../assets/textures/env_pipe_metal_bump.jpg';

import envVoltageBoxMap from '../assets/textures/env_voltage_box.jpg';
import envVoltageBoxRoughness from '../assets/textures/env_voltage_box_roughness.jpg';
import envVoltageBoxMetalness from '../assets/textures/env_voltage_box_metalness.jpg';
import envVoltageBoxBump from '../assets/textures/env_voltage_box_bump.jpg';

import envRustWallMap from '../assets/textures/env_rust_wall.jpg';
import envRustWallRoughness from '../assets/textures/env_rust_wall_roughness.jpg';
import envRustWallMetalness from '../assets/textures/env_rust_wall_metalness.jpg';
import envRustWallBump from '../assets/textures/env_rust_wall_bump.jpg';

import envCorpseRustMap from '../assets/textures/env_corpse_rust.jpg';
import envCorpseRustRoughness from '../assets/textures/env_corpse_rust_roughness.jpg';
import envCorpseRustMetalness from '../assets/textures/env_corpse_rust_metalness.jpg';
import envCorpseRustBump from '../assets/textures/env_corpse_rust_bump.jpg';

import envRustFloorMap from '../assets/textures/env_rust_floor.jpg';
import envRustFloorRoughness from '../assets/textures/env_rust_floor_roughness.jpg';
import envRustFloorMetalness from '../assets/textures/env_rust_floor_metalness.jpg';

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
  envSteelWall: {
    map: envSteelWallMap,
    roughnessMap: envSteelWallRoughness,
    metalnessMap: envSteelWallMetalness,
    bumpMap: envSteelWallBump,
    bumpScale: 0.025,
  },
  envFloorPlate: {
    map: envFloorPlateMap,
    roughnessMap: envFloorPlateRoughness,
    metalnessMap: envFloorPlateMetalness,
    normalMap: envFloorPlateNormal,
    normalScale: [1.15, 1.15],
  },
  envGrate: {
    map: envGrateMap,
    roughnessMap: envGrateRoughness,
    metalnessMap: envGrateMetalness,
    bumpMap: envGrateBump,
    alphaMap: envGrateAlpha,
    alphaTest: 0.5,
    side: THREE.DoubleSide,
    bumpScale: 0.028,
  },
  envPipeMetal: {
    map: envPipeMetalMap,
    roughnessMap: envPipeMetalRoughness,
    metalnessMap: envPipeMetalMetalness,
    bumpMap: envPipeMetalBump,
    bumpScale: 0.022,
  },
  envVoltageBox: {
    map: envVoltageBoxMap,
    roughnessMap: envVoltageBoxRoughness,
    metalnessMap: envVoltageBoxMetalness,
    bumpMap: envVoltageBoxBump,
    bumpScale: 0.02,
  },
  envRustWall: {
    map: envRustWallMap,
    roughnessMap: envRustWallRoughness,
    metalnessMap: envRustWallMetalness,
    bumpMap: envRustWallBump,
    bumpScale: 0.032,
  },
  envCorpseRust: {
    map: envCorpseRustMap,
    roughnessMap: envCorpseRustRoughness,
    metalnessMap: envCorpseRustMetalness,
    bumpMap: envCorpseRustBump,
    bumpScale: 0.03,
  },
  envRustFloor: {
    map: envRustFloorMap,
    roughnessMap: envRustFloorRoughness,
    metalnessMap: envRustFloorMetalness,
    normalMap: envFloorPlateNormal,
    normalScale: [1.1, 1.1],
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
      ['normalMap', false],
      ['alphaMap', false],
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
  const params = {
    map: loadTexture(preset.map, true),
    roughnessMap: loadTexture(preset.roughnessMap, false),
    metalnessMap: loadTexture(preset.metalnessMap, false),
    roughness: 1.0,
    metalness: 1.0,
  };
  if (preset.bumpMap) {
    params.bumpMap = loadTexture(preset.bumpMap, false);
    params.bumpScale = preset.bumpScale;
  }
  if (preset.normalMap) {
    params.normalMap = loadTexture(preset.normalMap, false);
    const [nx, ny] = preset.normalScale ?? [1, 1];
    params.normalScale = new THREE.Vector2(nx, ny);
  }
  if (preset.alphaMap) {
    params.alphaMap = loadTexture(preset.alphaMap, false);
  }
  if (preset.alphaTest !== undefined) {
    params.alphaTest = preset.alphaTest;
  }
  if (preset.side !== undefined) {
    params.side = preset.side;
  }
  return new THREE.MeshStandardMaterial(params);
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

/**
 * Inject randomized, non-repeating world-space 3D FBM rust, vertical drip streaks
 * (for walls), damp floor-edge corrosion, and oil grime stains onto a standard PBR material.
 */
export function applyWorldSpaceRust(material, {
  mode = 'floor',
  seed = Math.random() * 100,
  rustScale = 0.34,
  rustStrength = 0.85,
  grimeStrength = 0.5,
  dampHeight = 1.6,
} = {}) {
  const modeId = mode === 'wall' ? 1.0 : (mode === 'metal' ? 2.0 : 0.0);
  material.customProgramCacheKey = () => `world-rust-${mode}`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRustSeed = { value: seed };
    shader.uniforms.uRustScale = { value: rustScale };
    shader.uniforms.uRustStrength = { value: rustStrength };
    shader.uniforms.uGrimeStrength = { value: grimeStrength };
    shader.uniforms.uDampHeight = { value: dampHeight };
    shader.uniforms.uRustMode = { value: modeId };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vRustWorldPos;',
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 rustWp = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          rustWp = instanceMatrix * rustWp;
        #endif
        vRustWorldPos = ( modelMatrix * rustWp ).xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vRustWorldPos;
        uniform float uRustSeed;
        uniform float uRustScale;
        uniform float uRustStrength;
        uniform float uGrimeStrength;
        uniform float uDampHeight;
        uniform float uRustMode;

        float rustHash3( vec3 p ) {
          p = fract( p * 0.3183099 + vec3( 0.1, 0.2, 0.3 ) );
          p *= 17.0;
          return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) );
        }

        float rustNoise3( vec3 x ) {
          vec3 i = floor( x );
          vec3 f = fract( x );
          f = f * f * ( 3.0 - 2.0 * f );
          return mix(
            mix(
              mix( rustHash3( i + vec3( 0.0, 0.0, 0.0 ) ), rustHash3( i + vec3( 1.0, 0.0, 0.0 ) ), f.x ),
              mix( rustHash3( i + vec3( 0.0, 1.0, 0.0 ) ), rustHash3( i + vec3( 1.0, 1.0, 0.0 ) ), f.x ),
              f.y
            ),
            mix(
              mix( rustHash3( i + vec3( 0.0, 0.0, 1.0 ) ), rustHash3( i + vec3( 1.0, 0.0, 1.0 ) ), f.x ),
              mix( rustHash3( i + vec3( 0.0, 1.0, 1.0 ) ), rustHash3( i + vec3( 1.0, 1.0, 1.0 ) ), f.x ),
              f.y
            ),
            f.z
          );
        }

        float rustFbm3( vec3 p ) {
          float value = 0.0;
          float amp = 0.5;
          for ( int i = 0; i < 4; i++ ) {
            value += amp * rustNoise3( p );
            p = p * 2.03 + vec3( 13.1, 7.7, 19.3 );
            amp *= 0.5;
          }
          return value;
        }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        vec3 rustCoord = vRustWorldPos * uRustScale + vec3( uRustSeed, uRustSeed * 0.37, uRustSeed * 0.71 );
        vec3 rustWarp = vec3(
          rustNoise3( rustCoord * 0.75 + vec3( 4.1, 1.7, 9.2 ) ),
          rustNoise3( rustCoord * 0.75 + vec3( 8.3, 6.4, 2.8 ) ),
          rustNoise3( rustCoord * 0.75 + vec3( 2.5, 11.9, 5.3 ) )
        ) - 0.5;
        vec3 rustP = rustCoord + rustWarp * 0.76;

        float rustMacro = smoothstep( 0.28, 0.58, rustFbm3( rustP ) );
        float rustDetail = smoothstep( 0.24, 0.66, rustFbm3( rustP * 3.1 + vec3( 17.3, 9.1, 5.4 ) ) );
        float rustCombined = rustMacro * ( 0.62 + 0.58 * rustDetail );

        if ( uRustMode > 0.5 && uRustMode < 1.5 ) {
          float rustDrips = smoothstep( 0.50, 0.80, rustFbm3( vec3( rustP.x * 1.65, rustP.y * 0.22, rustP.z * 1.65 ) + vec3( 3.7, 0.0, 12.4 ) ) );
          float rustDamp = ( 1.0 - smoothstep( 0.0, uDampHeight, vRustWorldPos.y ) ) * 0.45;
          rustCombined = max( rustCombined, rustDrips * 0.72 ) + rustDamp * ( 0.4 + 0.6 * rustDetail );
        }

        float macroRustMask = clamp( rustCombined * uRustStrength, 0.0, 0.97 );
        float deepRustMask = smoothstep( 0.36, 0.74, rustCombined ) * macroRustMask;
        float macroGrimeMask = clamp( smoothstep( 0.42, 0.64, rustFbm3( rustP * 0.85 + vec3( 29.4, 3.2, 11.8 ) ) ) * uGrimeStrength, 0.0, 0.95 );

        float baseLuma = clamp( dot( diffuseColor.rgb, vec3( 0.299, 0.587, 0.114 ) ) * 3.2, 0.55, 1.45 );
        vec3 rustOxideColor = vec3( 0.135, 0.034, 0.009 ) * baseLuma;
        vec3 rustDeepColor = vec3( 0.042, 0.012, 0.004 ) * baseLuma;
        vec3 rustGrimeColor = vec3( 0.007, 0.006, 0.006 ) * baseLuma;

        diffuseColor.rgb = mix( diffuseColor.rgb, rustOxideColor, macroRustMask * 0.94 );
        diffuseColor.rgb = mix( diffuseColor.rgb, rustDeepColor, deepRustMask * 0.82 );
        diffuseColor.rgb = mix( diffuseColor.rgb, rustGrimeColor, macroGrimeMask * 0.82 );`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = mix( roughnessFactor, 0.90, macroRustMask * 0.88 );
        roughnessFactor = mix( roughnessFactor, 0.22, macroGrimeMask * 0.78 );`,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
        metalnessFactor = mix( metalnessFactor, 0.14, macroRustMask * 0.82 );`,
      );
  };
  material.needsUpdate = true;
  return material;
}

function jsFract(v) {
  return v - Math.floor(v);
}

function jsSmoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function rustHash3Js(x, y, z) {
  const px = jsFract(x * 0.3183099 + 0.1) * 17.0;
  const py = jsFract(y * 0.3183099 + 0.2) * 17.0;
  const pz = jsFract(z * 0.3183099 + 0.3) * 17.0;
  return jsFract(px * py * pz * (px + py + pz));
}

function rustNoise3Js(x, y, z) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  let fx = x - ix;
  let fy = y - iy;
  let fz = z - iz;
  fx = fx * fx * (3.0 - 2.0 * fx);
  fy = fy * fy * (3.0 - 2.0 * fy);
  fz = fz * fz * (3.0 - 2.0 * fz);

  const n000 = rustHash3Js(ix, iy, iz);
  const n100 = rustHash3Js(ix + 1, iy, iz);
  const n010 = rustHash3Js(ix, iy + 1, iz);
  const n110 = rustHash3Js(ix + 1, iy + 1, iz);
  const n001 = rustHash3Js(ix, iy, iz + 1);
  const n101 = rustHash3Js(ix + 1, iy, iz + 1);
  const n011 = rustHash3Js(ix, iy + 1, iz + 1);
  const n111 = rustHash3Js(ix + 1, iy + 1, iz + 1);

  const nx00 = n000 + (n100 - n000) * fx;
  const nx10 = n010 + (n110 - n010) * fx;
  const nx01 = n001 + (n101 - n001) * fx;
  const nx11 = n011 + (n111 - n011) * fx;

  const nxy0 = nx00 + (nx10 - nx00) * fy;
  const nxy1 = nx01 + (nx11 - nx01) * fy;
  return nxy0 + (nxy1 - nxy0) * fz;
}

function rustFbm3Js(x, y, z) {
  let value = 0.0;
  let amp = 0.5;
  let px = x;
  let py = y;
  let pz = z;
  for (let i = 0; i < 4; i += 1) {
    value += amp * rustNoise3Js(px, py, pz);
    px = px * 2.03 + 13.1;
    py = py * 2.03 + 7.7;
    pz = pz * 2.03 + 19.3;
    amp *= 0.5;
  }
  return value;
}

/**
 * 与 applyWorldSpaceRust 片元着色器 1:1 对应的 CPU 端地板油污采样函数 (y = 0)，
 * 返回 [0, 0.95] 范围内的油污浓度。
 */
export function sampleWorldSpaceOil(x, z, {
  seed = 0,
  rustScale = 0.4,
  grimeStrength = 0.95,
} = {}) {
  const cx = x * rustScale + seed;
  const cy = seed * 0.37;
  const cz = z * rustScale + seed * 0.71;

  const wx = rustNoise3Js(cx * 0.75 + 4.1, cy * 0.75 + 1.7, cz * 0.75 + 9.2) - 0.5;
  const wy = rustNoise3Js(cx * 0.75 + 8.3, cy * 0.75 + 6.4, cz * 0.75 + 2.8) - 0.5;
  const wz = rustNoise3Js(cx * 0.75 + 2.5, cy * 0.75 + 11.9, cz * 0.75 + 5.3) - 0.5;

  const px = cx + wx * 0.76;
  const py = cy + wy * 0.76;
  const pz = cz + wz * 0.76;

  const grimeNoise = rustFbm3Js(px * 0.85 + 29.4, py * 0.85 + 3.2, pz * 0.85 + 11.8);
  return Math.max(0, Math.min(0.95, jsSmoothstep(0.42, 0.64, grimeNoise) * grimeStrength));
}

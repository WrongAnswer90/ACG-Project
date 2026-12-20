import * as THREE from 'three';

const MAX_HYBRID_LIGHTS = 20;
const MAX_PLAYER_OBBS = 4;
const ATLAS_COLS = 5;
const ATLAS_ROWS = 4;

const SKIP_OCCLUDER_NAME_RE = /skylight|diffuser|lens|bulb|trigger|hand-radius|industrial-lamp|puzzle-lamp|airlock-lamp|exit-airlock-lamp|elev3-ceil-lamp|button-lamp/i;

const ADJACENT_ZONES = {
  room1: new Set(['room1', 'airlock1', 'room2']),
  airlock1: new Set(['room1', 'airlock1', 'room2']),
  room2: new Set(['room1', 'airlock1', 'room2', 'airlock2', 'elevator']),
  airlock2: new Set(['room2', 'airlock2', 'elevator']),
  elevator: new Set(['room2', 'airlock2', 'elevator', 'f1']),
  f1: new Set(['elevator', 'f1']),
};

function classifyPlayerZone(pos) {
  if (pos.y > 6.5 && pos.z < -46.1) return 'f1';
  if (pos.z < -37.8) return 'elevator';
  if (pos.z < -33.6) return 'airlock2';
  if (pos.z < -13.2) return 'room2';
  if (pos.z < -9.1) return 'airlock1';
  return 'room1';
}

function isBrightEmissive(mat, threshold = 0.6) {
  if (!mat || !mat.emissive) return false;
  const e = mat.emissive;
  return (e.r + e.g + e.b) > 0.05 && (mat.emissiveIntensity ?? 1) > threshold;
}

function computeLocalBounds(rootObj, shrink = 0.94) {
  rootObj.updateMatrixWorld(true);
  const rootInv = new THREE.Matrix4().copy(rootObj.matrixWorld).invert();
  const toLocal = new THREE.Matrix4();
  const min = new THREE.Vector3(Infinity, Infinity, Infinity);
  const max = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
  const corner = new THREE.Vector3();
  let found = false;

  rootObj.traverse((child) => {
    if (!child.isMesh || !child.geometry) return;
    if (child.material && !Array.isArray(child.material) && child.material.transparent) return;
    const geo = child.geometry;
    if (!geo.boundingBox) geo.computeBoundingBox();
    const bb = geo.boundingBox;
    if (!bb || bb.isEmpty()) return;
    toLocal.multiplyMatrices(rootInv, child.matrixWorld);
    for (let ix = 0; ix < 2; ix += 1) {
      for (let iy = 0; iy < 2; iy += 1) {
        for (let iz = 0; iz < 2; iz += 1) {
          corner.set(
            ix ? bb.max.x : bb.min.x,
            iy ? bb.max.y : bb.min.y,
            iz ? bb.max.z : bb.min.z,
          ).applyMatrix4(toLocal);
          min.min(corner);
          max.max(corner);
          found = true;
        }
      }
    }
  });

  if (!found) {
    return {
      localCenter: new THREE.Vector3(),
      localHalfExtents: new THREE.Vector3(0.1, 0.1, 0.1),
    };
  }
  const localCenter = new THREE.Vector3().addVectors(min, max).multiplyScalar(0.5);
  const localHalfExtents = new THREE.Vector3().subVectors(max, min).multiplyScalar(0.5 * shrink);
  localHalfExtents.x = Math.max(0.02, localHalfExtents.x);
  localHalfExtents.y = Math.max(0.02, localHalfExtents.y);
  localHalfExtents.z = Math.max(0.02, localHalfExtents.z);
  return { localCenter, localHalfExtents };
}

function buildLightsFragmentChunk({
  elevLightIndex = -1,
  exitAirlockLightIndex = -1,
  airlock1LightIndex = -1,
  includePlayerShadow = true,
} = {}) {
  const original = THREE.ShaderChunk.lights_fragment_begin;
  const spotBlockHeader = '#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )';
  const spotInfoTarget = 'getSpotLightInfo( spotLight, geometryPosition, directLight );';
  if (original.indexOf(spotBlockHeader) === -1) {
    throw new Error('[HybridShadows] Unable to locate NUM_SPOT_LIGHTS block in lights_fragment_begin.');
  }
  if (original.indexOf(spotInfoTarget) === -1) {
    throw new Error('[HybridShadows] Unable to locate getSpotLightInfo in lights_fragment_begin.');
  }

  // Player-only 4-OBB shadow evaluated for up to 4 active lights across current + adjacent rooms
  // OUTSIDE the unrolled 20-light loop (4 x 4 = 16 OBB checks total; >95% pixel early-out).
  // Skipped on the player's own materials so coarse rectangular track/body OBBs never self-shadow the triangular tracks.
  const headerInject = includePlayerShadow ? `${spotBlockHeader}
	vec3 hWorldN = normalize( vHybridWorldNormal ) * ( gl_FrontFacing ? 1.0 : -1.0 );
	float hDynVis0 = 1.0;
	float hDynVis1 = 1.0;
	float hDynVis2 = 1.0;
	float hDynVis3 = 1.0;
	if ( uHybridShadowEnabled > 0.5 && uPlayerObbCount > 0 ) {
		if ( uDynLightIdx0 >= 0 && uDynLightParam0.y > 0.001 ) {
			vec3 hToL0 = uDynLightPos0.xyz - vHybridWorldPos;
			if ( dot( hToL0, hWorldN ) > 0.0 && dot( hToL0, hToL0 ) < uDynLightParam0.x * uDynLightParam0.x ) {
				hDynVis0 = mix( 1.0, tracePlayerShadow( vHybridWorldPos, hWorldN, uDynLightPos0.xyz, uDynLightPos0.w ), uDynLightParam0.y );
			}
		}
		if ( uDynLightIdx1 >= 0 && uDynLightParam1.y > 0.001 ) {
			vec3 hToL1 = uDynLightPos1.xyz - vHybridWorldPos;
			if ( dot( hToL1, hWorldN ) > 0.0 && dot( hToL1, hToL1 ) < uDynLightParam1.x * uDynLightParam1.x ) {
				hDynVis1 = mix( 1.0, tracePlayerShadow( vHybridWorldPos, hWorldN, uDynLightPos1.xyz, uDynLightPos1.w ), uDynLightParam1.y );
			}
		}
		if ( uDynLightIdx2 >= 0 && uDynLightParam2.y > 0.001 ) {
			vec3 hToL2 = uDynLightPos2.xyz - vHybridWorldPos;
			if ( dot( hToL2, hWorldN ) > 0.0 && dot( hToL2, hToL2 ) < uDynLightParam2.x * uDynLightParam2.x ) {
				hDynVis2 = mix( 1.0, tracePlayerShadow( vHybridWorldPos, hWorldN, uDynLightPos2.xyz, uDynLightPos2.w ), uDynLightParam2.y );
			}
		}
		if ( uDynLightIdx3 >= 0 && uDynLightParam3.y > 0.001 ) {
			vec3 hToL3 = uDynLightPos3.xyz - vHybridWorldPos;
			if ( dot( hToL3, hWorldN ) > 0.0 && dot( hToL3, hToL3 ) < uDynLightParam3.x * uDynLightParam3.x ) {
				hDynVis3 = mix( 1.0, tracePlayerShadow( vHybridWorldPos, hWorldN, uDynLightPos3.xyz, uDynLightPos3.w ), uDynLightParam3.y );
			}
		}
	}` : `${spotBlockHeader}
	vec3 hWorldN = normalize( vHybridWorldNormal ) * ( gl_FrontFacing ? 1.0 : -1.0 );`;

  const doorSlitBlocks = [];
  if (elevLightIndex >= 0) {
    doorSlitBlocks.push(`
			#if UNROLLED_LOOP_INDEX == ${elevLightIndex}
			hVis *= evalDoorSlit( vHybridWorldPos, uElevLightWorldPos, -37.89, uDoorSlitOpenings.z, 0.0, 3.86 );
			hVis *= evalDoorSlit( vHybridWorldPos, uElevLightWorldPos, -45.88, uDoorSlitOpenings.w, 14.0, 17.86 );
			#endif`);
  }
  if (exitAirlockLightIndex >= 0) {
    doorSlitBlocks.push(`
			#if UNROLLED_LOOP_INDEX == ${exitAirlockLightIndex}
			hVis *= evalDoorSlit( vHybridWorldPos, uExitAirlockLightWorldPos, -33.90, uDoorSlitOpenings.y, 0.0, 4.0 );
			hVis *= evalDoorSlit( vHybridWorldPos, uExitAirlockLightWorldPos, -37.89, uDoorSlitOpenings.z, 0.0, 3.86 );
			#endif`);
  }
  if (airlock1LightIndex >= 0) {
    doorSlitBlocks.push(`
			#if UNROLLED_LOOP_INDEX == ${airlock1LightIndex}
			hVis *= evalDoorSlit( vHybridWorldPos, uAirlock1LightWorldPos, -9.29, uDoorSlitOpenings.x, 0.0, 4.0 );
			hVis *= evalDoorSlit( vHybridWorldPos, uAirlock1LightWorldPos, -13.26, uDoorSlitOpenings.x, 0.0, 4.0 );
			#endif`);
  }

  const dynCombineLines = includePlayerShadow ? `
				if ( UNROLLED_LOOP_INDEX == uDynLightIdx0 ) hVis = min( hVis, hDynVis0 );
				else if ( UNROLLED_LOOP_INDEX == uDynLightIdx1 ) hVis = min( hVis, hDynVis1 );
				else if ( UNROLLED_LOOP_INDEX == uDynLightIdx2 ) hVis = min( hVis, hDynVis2 );
				else if ( UNROLLED_LOOP_INDEX == uDynLightIdx3 ) hVis = min( hVis, hDynVis3 );` : '';

  const perLightSample = `${spotInfoTarget}
		if ( directLight.visible ) {
			#if UNROLLED_LOOP_INDEX < ${MAX_HYBRID_LIGHTS}
			float hVis = 1.0;
			if ( uHybridShadowEnabled > 0.5 ) {
				float hNdl = clamp( dot( geometryNormal, directLight.direction ), 0.0, 1.0 );
				hVis = sampleHybridStaticAtlas( uHybridLightVP[ UNROLLED_LOOP_INDEX ], uHybridLightAtlas[ UNROLLED_LOOP_INDEX ], vHybridWorldPos, hWorldN, hNdl );${dynCombineLines}
			}${doorSlitBlocks.join('')}
			directLight.color *= hVis;
			#endif
		}`;

  return original
    .replace(spotBlockHeader, headerInject)
    .replace(spotInfoTarget, perLightSample);
}

const HYBRID_FRAGMENT_PARS = `
varying vec3 vHybridWorldPos;
varying vec3 vHybridWorldNormal;

uniform sampler2D uStaticShadowAtlas;
uniform float uHybridShadowEnabled;
uniform vec4 uHybridAtlasTileInfo;
uniform mat4 uHybridLightVP[ ${MAX_HYBRID_LIGHTS} ];
uniform vec4 uHybridLightAtlas[ ${MAX_HYBRID_LIGHTS} ];

uniform vec4 uPlayerBound;
uniform int uDynLightIdx0;
uniform int uDynLightIdx1;
uniform int uDynLightIdx2;
uniform int uDynLightIdx3;
uniform vec4 uDynLightPos0;
uniform vec4 uDynLightPos1;
uniform vec4 uDynLightPos2;
uniform vec4 uDynLightPos3;
uniform vec2 uDynLightParam0;
uniform vec2 uDynLightParam1;
uniform vec2 uDynLightParam2;
uniform vec2 uDynLightParam3;
uniform int uPlayerObbCount;
uniform vec4 uPlayerObbCenter[ ${MAX_PLAYER_OBBS} ];
uniform vec4 uPlayerObbAxisX[ ${MAX_PLAYER_OBBS} ];
uniform vec4 uPlayerObbAxisY[ ${MAX_PLAYER_OBBS} ];
uniform vec4 uPlayerObbAxisZ[ ${MAX_PLAYER_OBBS} ];

uniform vec3 uElevLightWorldPos;
uniform vec3 uExitAirlockLightWorldPos;
uniform vec3 uAirlock1LightWorldPos;
uniform vec4 uDoorSlitOpenings;

float evalDoorSlit( const in vec3 worldPos, const in vec3 lightPos, const in float doorZ, const in float openHalfW, const in float minY, const in float maxY ) {
	float dL = lightPos.z - doorZ;
	float dP = worldPos.z - doorZ;
	if ( dL * dP >= 0.0 ) return 1.0;
	if ( openHalfW <= 0.002 ) return 0.0;
	float t = dL / ( dL - dP );
	float xCross = mix( lightPos.x, worldPos.x, t );
	float yCross = mix( lightPos.y, worldPos.y, t );
	if ( yCross < minY || yCross > maxY ) return 0.0;
	return 1.0 - smoothstep( max( 0.0, openHalfW - 0.04 ), openHalfW + 0.02, abs( xCross ) );
}

float sampleHybridStaticAtlas( const in mat4 lightVP, const in vec4 atlasRect, const in vec3 worldPos, const in vec3 worldNormal, const in float ndl ) {
	if ( atlasRect.z < 0.0 ) return 1.0;
	float slope = clamp( 1.0 - ndl, 0.0, 1.0 );
	vec4 clip = lightVP * vec4( worldPos + worldNormal * ( atlasRect.w * ( 0.4 + 1.2 * slope ) ), 1.0 );
	if ( clip.w <= 0.0 ) return 1.0;
	vec3 proj = ( clip.xyz / clip.w ) * 0.5 + 0.5;
	if ( proj.z <= 0.0 || proj.z >= 1.0 || proj.x < 0.002 || proj.x > 0.998 || proj.y < 0.002 || proj.y > 0.998 ) return 1.0;
	float texel = uHybridAtlasTileInfo.z;
	float atlasDim = uHybridAtlasTileInfo.w;
	vec2 tileMin = atlasRect.xy + vec2( texel * 0.5 );
	vec2 tileMax = atlasRect.xy + uHybridAtlasTileInfo.xy - vec2( texel * 0.5 );
	vec2 uv = atlasRect.xy + proj.xy * uHybridAtlasTileInfo.xy;
	float zRef = proj.z - atlasRect.z * ( 1.0 + 3.0 * slope );

	// 3x3 sub-pixel bilinear tent PCF (total weight = 4.0)
	vec2 tc = uv * atlasDim - 0.5;
	vec2 f = fract( tc );
	vec2 base = ( floor( tc ) + 0.5 ) * texel;
	float wx0 = 1.0 - f.x;
	float wx1 = 1.0;
	float wx2 = f.x;
	float wy0 = 1.0 - f.y;
	float wy1 = 1.0;
	float wy2 = f.y;

	float sum = 0.0;
	sum += step( zRef, texture2D( uStaticShadowAtlas, clamp( base + vec2( -texel, -texel ), tileMin, tileMax ) ).r ) * ( wx0 * wy0 );
	sum += step( zRef, texture2D( uStaticShadowAtlas, clamp( base + vec2( 0.0,    -texel ), tileMin, tileMax ) ).r ) * ( wx1 * wy0 );
	sum += step( zRef, texture2D( uStaticShadowAtlas, clamp( base + vec2( texel,  -texel ), tileMin, tileMax ) ).r ) * ( wx2 * wy0 );
	sum += step( zRef, texture2D( uStaticShadowAtlas, clamp( base + vec2( -texel,  0.0   ), tileMin, tileMax ) ).r ) * ( wx0 * wy1 );
	sum += step( zRef, texture2D( uStaticShadowAtlas, clamp( base + vec2( 0.0,     0.0   ), tileMin, tileMax ) ).r ) * ( wx1 * wy1 );
	sum += step( zRef, texture2D( uStaticShadowAtlas, clamp( base + vec2( texel,   0.0   ), tileMin, tileMax ) ).r ) * ( wx2 * wy1 );
	sum += step( zRef, texture2D( uStaticShadowAtlas, clamp( base + vec2( -texel,  texel ), tileMin, tileMax ) ).r ) * ( wx0 * wy2 );
	sum += step( zRef, texture2D( uStaticShadowAtlas, clamp( base + vec2( 0.0,     texel ), tileMin, tileMax ) ).r ) * ( wx1 * wy2 );
	sum += step( zRef, texture2D( uStaticShadowAtlas, clamp( base + vec2( texel,   texel ), tileMin, tileMax ) ).r ) * ( wx2 * wy2 );
	return sum * 0.25;
}

float tracePlayerShadow( const in vec3 worldPos, const in vec3 worldNormal, const in vec3 lightPos, const in float lightRadius ) {
	vec3 toLight = lightPos - worldPos;
	float distToLight = length( toLight );
	if ( distToLight < 0.05 ) return 1.0;
	vec3 rd = toLight / distToLight;
	vec3 ro = worldPos + worldNormal * 0.014 + rd * 0.014;
	float maxT = distToLight - 0.03;

	// Whole-robot bounding-sphere early-out skips >95% of screen pixels immediately
	vec3 bOc = uPlayerBound.xyz - ro;
	float bProj = dot( bOc, rd );
	float bRad = uPlayerBound.w;
	if ( bProj + bRad < 0.0 || bProj - bRad > maxT ) return 1.0;
	float bPerpSq = dot( bOc, bOc ) - bProj * bProj;
	float bRadPad = bRad + 0.35;
	if ( bPerpSq > bRadPad * bRadPad ) return 1.0;

	float vis = 1.0;
	for ( int oi = 0; oi < ${MAX_PLAYER_OBBS}; oi ++ ) {
		if ( oi >= uPlayerObbCount ) break;
		vec4 cData = uPlayerObbCenter[ oi ];
		vec3 oc = cData.xyz - ro;
		float proj = dot( oc, rd );
		float rad = cData.w;
		if ( proj + rad < 0.0 || proj - rad > maxT ) continue;

		vec4 axData = uPlayerObbAxisX[ oi ];
		vec4 ayData = uPlayerObbAxisY[ oi ];
		vec4 azData = uPlayerObbAxisZ[ oi ];
		vec3 halfExt = vec3( axData.w, ayData.w, azData.w );

		vec3 dRo = ro - cData.xyz;
		vec3 localRo = vec3( dot( dRo, axData.xyz ), dot( dRo, ayData.xyz ), dot( dRo, azData.xyz ) );
		vec3 localRd = vec3( dot( rd, axData.xyz ), dot( rd, ayData.xyz ), dot( rd, azData.xyz ) );

		vec3 safeRd = vec3(
			abs( localRd.x ) < 1e-6 ? ( localRd.x >= 0.0 ? 1e-6 : -1e-6 ) : localRd.x,
			abs( localRd.y ) < 1e-6 ? ( localRd.y >= 0.0 ? 1e-6 : -1e-6 ) : localRd.y,
			abs( localRd.z ) < 1e-6 ? ( localRd.z >= 0.0 ? 1e-6 : -1e-6 ) : localRd.z
		);
		vec3 invRd = 1.0 / safeRd;
		vec3 t1 = ( -halfExt - localRo ) * invRd;
		vec3 t2 = (  halfExt - localRo ) * invRd;
		vec3 tMinV = min( t1, t2 );
		vec3 tMaxV = max( t1, t2 );
		float tEnter = max( max( tMinV.x, tMinV.y ), tMinV.z );
		float tExit = min( min( tMaxV.x, tMaxV.y ), tMaxV.z );

		vec3 qRo = abs( localRo ) - halfExt;
		float sdRo = max( qRo.x, max( qRo.y, qRo.z ) );
		if ( sdRo < 0.002 ) {
			if ( tExit > 0.08 && tExit < maxT ) {
				vis = 0.0;
				break;
			}
			continue;
		}

		float tMid = clamp( 0.5 * ( tEnter + tExit ), 0.0, maxT );
		if ( tMid <= 0.025 ) continue;

		vec3 pMid = localRo + localRd * tMid;
		vec3 q = abs( pMid ) - halfExt;
		float sd = length( max( q, 0.0 ) ) + min( max( q.x, max( q.y, q.z ) ), 0.0 );
		float penumbra = clamp( lightRadius * ( tMid / max( distToLight - tMid, 0.2 ) ), 0.015, 0.26 );
		if ( sd < penumbra ) {
			vis = min( vis, smoothstep( -penumbra * 0.45, penumbra * 0.85, sd ) );
			if ( vis <= 0.01 ) {
				vis = 0.0;
				break;
			}
		}
	}
	return vis;
}
`;

/**
 * Hybrid Shadow System (v7):
 * 1) 1-slot up to 4096x4096 hardware DepthTexture static atlas (5x4 grid = 20 SpotLights, matched 1:1 to UNROLLED_LOOP_INDEX)
 *    with 3x3 sub-pixel bilinear tent PCF, slope-scaled bias, and hardware polygonOffset to eliminate grazing sawtooth artifacts.
 * 2) 0-slot player-only 4-OBB analytical soft shadow for up to 4 active lights across current + adjacent rooms,
 *    with smooth range fade so shadows never pop when moving between rooms.
 * 3) Compile-time specialized evalDoorSlit branches for sealed airlock/elevator doorways.
 */
export function createHybridShadowSystem({
  renderer,
  scene,
  player,
  config,
  extraHideRoots = [],
}) {
  const maxTex = renderer?.capabilities?.maxTextureSize || 4096;
  const atlasSize = Math.min(4096, maxTex);
  const cellStep = Math.floor(atlasSize / ATLAS_COLS); // 819 at 4096
  const tilePad = 6;
  const tilePx = cellStep - tilePad * 2; // 807 at 4096

  const atlasTarget = new THREE.WebGLRenderTarget(atlasSize, atlasSize, {
    depthBuffer: true,
    stencilBuffer: false,
  });
  atlasTarget.depthTexture = new THREE.DepthTexture(atlasSize, atlasSize, THREE.UnsignedIntType);
  atlasTarget.depthTexture.format = THREE.DepthFormat;
  atlasTarget.depthTexture.compareFunction = null;
  atlasTarget.depthTexture.minFilter = THREE.NearestFilter;
  atlasTarget.depthTexture.magFilter = THREE.NearestFilter;
  atlasTarget.depthTexture.generateMipmaps = false;

  // Collect visible SpotLights in exact Three.js scene.traverse order.
  // With castShadow=false & map=null on all lights, WebGLLights stable sort preserves this order 1:1.
  const configLightMap = new Map();
  for (const entry of (config?.lights ?? [])) {
    if (entry?.light) {
      entry.light.castShadow = false;
      configLightMap.set(entry.light, entry);
    }
  }

  const orderedLights = [];
  scene.traverse((obj) => {
    if (obj.isSpotLight && obj.visible) {
      orderedLights.push(obj);
    }
  });
  if (orderedLights.length > MAX_HYBRID_LIGHTS) {
    console.warn(`[HybridShadows] Scene SpotLight count ${orderedLights.length} exceeds ${MAX_HYBRID_LIGHTS}.`);
  }

  const lightEntries = orderedLights.slice(0, MAX_HYBRID_LIGHTS).map((light) => {
    const entry = configLightMap.get(light);
    light.castShadow = false;
    if (!entry) {
      return {
        light,
        skipStatic: true,
        near: 0.35,
        far: Math.max(2.0, light.distance || 18.0),
        bias: -1.0,
        normalBias: 0.025,
        sourceRadius: 0.14,
        movingGroup: null,
        isElevatorLight: false,
        isExitAirlockLight: false,
        isAirlock1Light: false,
        roomZone: null,
        label: light.name || 'unregistered-spot',
        bakedVP: new THREE.Matrix4(),
        bakedWorldPos: new THREE.Vector3(),
        bakedGroupY: 0,
      };
    }
    return {
      light,
      skipStatic: false,
      near: entry.near ?? 0.35,
      far: entry.far ?? Math.max(2.0, light.distance || 18.0),
      bias: entry.bias ?? 0.0005,
      normalBias: entry.normalBias ?? 0.025,
      sourceRadius: entry.sourceRadius ?? 0.14,
      movingGroup: entry.movingGroup ?? null,
      isElevatorLight: Boolean(entry.isElevatorLight),
      isExitAirlockLight: Boolean(entry.isExitAirlockLight),
      isAirlock1Light: Boolean(entry.isAirlock1Light),
      roomZone: entry.roomZone ?? null,
      label: entry.label ?? light.name ?? 'spot',
      bakedVP: new THREE.Matrix4(),
      bakedWorldPos: new THREE.Vector3(),
      bakedGroupY: 0,
    };
  });
  const elevLightIndex = lightEntries.findIndex((e) => e.isElevatorLight);
  const exitAirlockLightIndex = lightEntries.findIndex((e) => e.isExitAirlockLight);
  const airlock1LightIndex = lightEntries.findIndex((e) => e.isAirlock1Light);

  const sharedUniforms = {
    uStaticShadowAtlas: { value: atlasTarget.depthTexture },
    uHybridShadowEnabled: { value: 1.0 },
    uHybridAtlasTileInfo: {
      value: new THREE.Vector4(tilePx / atlasSize, tilePx / atlasSize, 1 / atlasSize, atlasSize),
    },
    uHybridLightVP: {
      value: Array.from({ length: MAX_HYBRID_LIGHTS }, () => new THREE.Matrix4()),
    },
    uHybridLightAtlas: {
      // bias = -1.0 marks unused/unregistered slots to skip sampling immediately
      value: Array.from({ length: MAX_HYBRID_LIGHTS }, () => new THREE.Vector4(0, 0, -1.0, 0)),
    },
    uPlayerBound: { value: new THREE.Vector4(0, 0.5, 0, 1.15) },
    uDynLightIdx0: { value: -1 },
    uDynLightIdx1: { value: -1 },
    uDynLightIdx2: { value: -1 },
    uDynLightIdx3: { value: -1 },
    uDynLightPos0: { value: new THREE.Vector4(0, 0, 0, 0.14) },
    uDynLightPos1: { value: new THREE.Vector4(0, 0, 0, 0.14) },
    uDynLightPos2: { value: new THREE.Vector4(0, 0, 0, 0.14) },
    uDynLightPos3: { value: new THREE.Vector4(0, 0, 0, 0.14) },
    uDynLightParam0: { value: new THREE.Vector2(14.0, 0.0) },
    uDynLightParam1: { value: new THREE.Vector2(14.0, 0.0) },
    uDynLightParam2: { value: new THREE.Vector2(14.0, 0.0) },
    uDynLightParam3: { value: new THREE.Vector2(14.0, 0.0) },
    uPlayerObbCount: { value: 0 },
    uPlayerObbCenter: {
      value: Array.from({ length: MAX_PLAYER_OBBS }, () => new THREE.Vector4()),
    },
    uPlayerObbAxisX: {
      value: Array.from({ length: MAX_PLAYER_OBBS }, () => new THREE.Vector4()),
    },
    uPlayerObbAxisY: {
      value: Array.from({ length: MAX_PLAYER_OBBS }, () => new THREE.Vector4()),
    },
    uPlayerObbAxisZ: {
      value: Array.from({ length: MAX_PLAYER_OBBS }, () => new THREE.Vector4()),
    },
    uElevLightWorldPos: { value: new THREE.Vector3(0, 4.48, -42.22) },
    uExitAirlockLightWorldPos: { value: new THREE.Vector3(0, 4.0, -35.87) },
    uAirlock1LightWorldPos: { value: new THREE.Vector3(0, 3.9, -11.29) },
    uDoorSlitOpenings: { value: new THREE.Vector4(0, 0, 0, 0) },
  };

  // Precompute local bounds for the 4 core player OBBs
  player.updateMatrixWorld(true);
  const playerObbBindings = [];
  for (const [name, shrink] of [
    ['robot-body', 0.94],
    ['head-roll', 0.94],
    ['left-track', 0.92],
    ['right-track', 0.92],
  ]) {
    const obj = player.getObjectByName(name);
    if (!obj) continue;
    const bounds = computeLocalBounds(obj, shrink);
    playerObbBindings.push({
      object: obj,
      localCenter: bounds.localCenter,
      localHalfExtents: bounds.localHalfExtents,
    });
  }

  const shadowCam = new THREE.PerspectiveCamera(60, 1.0, 0.3, 20.0);
  const opaqueDepthMat = new THREE.MeshDepthMaterial({
    colorWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: 2.5,
    polygonOffsetUnits: 2.5,
  });
  const alphaDepthMatCache = new Map();

  function getDepthMaterialFor(origMat) {
    if (!origMat || Array.isArray(origMat)) return opaqueDepthMat;
    if (!origMat.alphaMap) return opaqueDepthMat;
    const key = `${origMat.alphaMap.uuid}|${origMat.alphaTest || 0.45}|${origMat.side}`;
    let cached = alphaDepthMatCache.get(key);
    if (!cached) {
      cached = new THREE.MeshDepthMaterial({
        colorWrite: false,
        alphaMap: origMat.alphaMap,
        alphaTest: origMat.alphaTest || 0.45,
        side: origMat.side,
        polygonOffset: true,
        polygonOffsetFactor: 2.5,
        polygonOffsetUnits: 2.5,
      });
      alphaDepthMatCache.set(key, cached);
    }
    return cached;
  }

  const tmpPos = new THREE.Vector3();
  const tmpTarget = new THREE.Vector3();
  const tmpDir = new THREE.Vector3();
  const tmpAx = new THREE.Vector3();
  const tmpAy = new THREE.Vector3();
  const tmpAz = new THREE.Vector3();
  const tmpCenter = new THREE.Vector3();
  const tmpShiftMat = new THREE.Matrix4();
  const tmpLightsChunk = buildLightsFragmentChunk({
    elevLightIndex,
    exitAirlockLightIndex,
    airlock1LightIndex,
    includePlayerShadow: true,
  });
  const tmpPlayerLightsChunk = buildLightsFragmentChunk({
    elevLightIndex,
    exitAirlockLightIndex,
    airlock1LightIndex,
    includePlayerShadow: false,
  });
  const patchedMaterials = new Set();

  function computeLightCamera(entry) {
    entry.light.updateMatrixWorld(true);
    entry.light.target.updateMatrixWorld(true);
    tmpPos.setFromMatrixPosition(entry.light.matrixWorld);
    tmpTarget.setFromMatrixPosition(entry.light.target.matrixWorld);
    tmpDir.subVectors(tmpTarget, tmpPos);
    if (tmpDir.lengthSq() < 1e-6) tmpDir.set(0, -1, 0);
    else tmpDir.normalize();

    if (Math.abs(tmpDir.y) > 0.99) {
      shadowCam.up.set(0, 0, 1);
    } else {
      shadowCam.up.set(0, 1, 0);
    }
    shadowCam.fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * entry.light.angle), 2, 176);
    shadowCam.aspect = 1.0;
    shadowCam.near = entry.near;
    shadowCam.far = entry.far;
    shadowCam.position.copy(tmpPos);
    shadowCam.lookAt(tmpTarget);
    shadowCam.updateMatrixWorld(true);
    shadowCam.updateProjectionMatrix();

    entry.bakedVP.multiplyMatrices(shadowCam.projectionMatrix, shadowCam.matrixWorldInverse);
    entry.bakedWorldPos.copy(tmpPos);
    entry.bakedGroupY = entry.movingGroup ? entry.movingGroup.position.y : 0;
  }

  function prepareBakeSceneState() {
    const savedVis = [];
    const savedMats = [];
    const hiddenSet = new Set();
    const forceVisible = (obj) => {
      if (!obj || !obj.isObject3D) return;
      if (!obj.visible) {
        savedVis.push([obj, false]);
        obj.visible = true;
      }
    };
    const hideRoot = (obj) => {
      if (!obj || !obj.isObject3D || hiddenSet.has(obj)) return;
      hiddenSet.add(obj);
      savedVis.push([obj, obj.visible]);
      obj.visible = false;
    };

    // Temporarily reveal all portal-culled rooms so static atlas & elevator tile rebakes never miss geometry
    for (const pg of (config?.portalGroups ?? [])) forceVisible(pg);

    hideRoot(player);
    for (const obj of (config?.dynamicHideRoots ?? [])) hideRoot(obj);
    for (const obj of extraHideRoots) hideRoot(obj);

    scene.traverse((obj) => {
      if (obj.isLine || obj.isPoints) {
        if (obj.visible) {
          savedVis.push([obj, true]);
          obj.visible = false;
        }
        return;
      }
      if (SKIP_OCCLUDER_NAME_RE.test(obj.name || '')) {
        if (obj.visible) {
          savedVis.push([obj, true]);
          obj.visible = false;
        }
        return;
      }
      if (!obj.isMesh) return;
      const origMat = obj.material;
      const singleMat = Array.isArray(origMat) ? null : origMat;
      if (singleMat && (singleMat.transparent || isBrightEmissive(singleMat, 0.6))) {
        if (obj.visible) {
          savedVis.push([obj, true]);
          obj.visible = false;
        }
        return;
      }
      savedMats.push([obj, origMat]);
      obj.material = getDepthMaterialFor(origMat);
    });

    return () => {
      for (let i = 0; i < savedMats.length; i += 1) {
        savedMats[i][0].material = savedMats[i][1];
      }
      // Restore visibility in reverse order so portal groups revert cleanly
      for (let i = savedVis.length - 1; i >= 0; i -= 1) {
        savedVis[i][0].visible = savedVis[i][1];
      }
    };
  }

  function withAtlasRenderState(fn) {
    const prevTarget = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;
    const prevShadowAuto = renderer.shadowMap.autoUpdate;
    const prevBackground = scene.background;
    const prevFog = scene.fog;

    scene.background = null;
    scene.fog = null;
    renderer.autoClear = false;
    renderer.shadowMap.autoUpdate = false;

    try {
      fn();
    } finally {
      scene.background = prevBackground;
      scene.fog = prevFog;
      atlasTarget.scissorTest = false;
      atlasTarget.viewport.set(0, 0, atlasSize, atlasSize);
      atlasTarget.scissor.set(0, 0, atlasSize, atlasSize);
      renderer.setRenderTarget(prevTarget);
      renderer.autoClear = prevAutoClear;
      renderer.shadowMap.autoUpdate = prevShadowAuto;
    }
  }

  function clearFullAtlasDepth() {
    atlasTarget.viewport.set(0, 0, atlasSize, atlasSize);
    atlasTarget.scissor.set(0, 0, atlasSize, atlasSize);
    atlasTarget.scissorTest = false;
    renderer.setRenderTarget(atlasTarget);
    renderer.clearDepth();
  }

  function renderLightTile(index) {
    const entry = lightEntries[index];
    if (!entry || entry.skipStatic) return;
    const col = index % ATLAS_COLS;
    const row = Math.floor(index / ATLAS_COLS);
    const vx = col * cellStep + tilePad;
    const vy = row * cellStep + tilePad;

    atlasTarget.viewport.set(vx, vy, tilePx, tilePx);
    atlasTarget.scissor.set(vx, vy, tilePx, tilePx);
    atlasTarget.scissorTest = true;
    renderer.setRenderTarget(atlasTarget);
    renderer.clearDepth();

    computeLightCamera(entry);
    renderer.render(scene, shadowCam);

    sharedUniforms.uHybridLightAtlas.value[index].set(
      vx / atlasSize,
      vy / atlasSize,
      entry.bias,
      entry.normalBias,
    );
    sharedUniforms.uHybridLightVP.value[index].copy(entry.bakedVP);
  }

  let lastElevTileVersion = config?.getElevatorTileVersion?.() ?? 0;

  function bakeStaticAtlas() {
    scene.updateMatrixWorld(true);
    const restoreScene = prepareBakeSceneState();
    try {
      withAtlasRenderState(() => {
        clearFullAtlasDepth();
        for (let i = 0; i < lightEntries.length; i += 1) {
          renderLightTile(i);
        }
      });
    } finally {
      restoreScene();
    }
    lastElevTileVersion = config?.getElevatorTileVersion?.() ?? 0;
  }

  async function bakeStaticAtlasAsync(yieldFn, batchSize = 4) {
    scene.updateMatrixWorld(true);
    withAtlasRenderState(() => {
      clearFullAtlasDepth();
    });
    for (let start = 0; start < lightEntries.length; start += batchSize) {
      const end = Math.min(lightEntries.length, start + batchSize);
      const restoreScene = prepareBakeSceneState();
      try {
        withAtlasRenderState(() => {
          for (let i = start; i < end; i += 1) {
            renderLightTile(i);
          }
        });
      } finally {
        restoreScene();
      }
      if (yieldFn) await yieldFn();
    }
    lastElevTileVersion = config?.getElevatorTileVersion?.() ?? 0;
  }

  function rebakeLight(index) {
    if (index < 0 || index >= lightEntries.length) return;
    if (lightEntries[index].skipStatic) return;
    scene.updateMatrixWorld(true);
    const restoreScene = prepareBakeSceneState();
    try {
      withAtlasRenderState(() => {
        renderLightTile(index);
      });
    } finally {
      restoreScene();
    }
  }

  function patchSingleMaterial(mat, isPlayerMaterial = false) {
    if (!mat || patchedMaterials.has(mat)) return;
    if (mat.userData?.__hybridShadowPatched) return;
    if (!(mat.isMeshStandardMaterial || mat.isMeshPhysicalMaterial || mat.isMeshPhongMaterial || mat.isMeshLambertMaterial)) {
      return;
    }
    if (isBrightEmissive(mat, 1.2)) return;

    patchedMaterials.add(mat);
    mat.userData = mat.userData || {};
    mat.userData.__hybridShadowPatched = true;

    const prevOnBeforeCompile = mat.onBeforeCompile;
    const prevCacheKey = mat.customProgramCacheKey;
    mat.customProgramCacheKey = () => {
      const base = typeof prevCacheKey === 'function' ? prevCacheKey.call(mat) : '';
      return `${base}|hybrid-shadow-v8-${isPlayerMaterial ? 'player' : 'world'}-${elevLightIndex}-${exitAirlockLightIndex}-${airlock1LightIndex}`;
    };
    mat.onBeforeCompile = (shader, r) => {
      if (typeof prevOnBeforeCompile === 'function') {
        prevOnBeforeCompile.call(mat, shader, r);
      }
      Object.assign(shader.uniforms, sharedUniforms);

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
varying vec3 vHybridWorldPos;
varying vec3 vHybridWorldNormal;`,
        )
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
vec4 hybridWp = vec4( transformed, 1.0 );
vec3 hybridWn = objectNormal;
#ifdef USE_INSTANCING
	hybridWp = instanceMatrix * hybridWp;
	hybridWn = mat3( instanceMatrix ) * hybridWn;
#endif
vHybridWorldPos = ( modelMatrix * hybridWp ).xyz;
vHybridWorldNormal = normalize( mat3( modelMatrix ) * hybridWn );`,
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
${HYBRID_FRAGMENT_PARS}`,
        )
        .replace(
          '#include <lights_fragment_begin>',
          isPlayerMaterial ? tmpPlayerLightsChunk : tmpLightsChunk,
        );
    };
    mat.needsUpdate = true;
  }

  function patchMaterials(root) {
    const playerMats = new Set();
    player?.traverse?.((obj) => {
      if (!obj.isMesh || !obj.material) return;
      if (Array.isArray(obj.material)) {
        for (const m of obj.material) {
          if (m) playerMats.add(m);
        }
      } else {
        playerMats.add(obj.material);
      }
    });
    root.traverse((obj) => {
      if (!obj.isMesh || !obj.material) return;
      if (Array.isArray(obj.material)) {
        for (const m of obj.material) patchSingleMaterial(m, playerMats.has(m));
      } else {
        patchSingleMaterial(obj.material, playerMats.has(obj.material));
      }
    });
  }

  function packPlayerObb(slotIndex, obj, localCenter, localHalfExtents) {
    const m = obj.matrixWorld;
    tmpAx.setFromMatrixColumn(m, 0);
    tmpAy.setFromMatrixColumn(m, 1);
    tmpAz.setFromMatrixColumn(m, 2);
    const sx = tmpAx.length();
    const sy = tmpAy.length();
    const sz = tmpAz.length();
    if (sx < 1e-4 || sy < 1e-4 || sz < 1e-4) return false;

    tmpAx.divideScalar(sx);
    tmpAy.divideScalar(sy);
    tmpAz.divideScalar(sz);

    const hx = localHalfExtents.x * sx;
    const hy = localHalfExtents.y * sy;
    const hz = localHalfExtents.z * sz;
    const radius = Math.hypot(hx, hy, hz);
    tmpCenter.copy(localCenter).applyMatrix4(m);

    sharedUniforms.uPlayerObbCenter.value[slotIndex].set(tmpCenter.x, tmpCenter.y, tmpCenter.z, radius);
    sharedUniforms.uPlayerObbAxisX.value[slotIndex].set(tmpAx.x, tmpAx.y, tmpAx.z, hx);
    sharedUniforms.uPlayerObbAxisY.value[slotIndex].set(tmpAy.x, tmpAy.y, tmpAy.z, hy);
    sharedUniforms.uPlayerObbAxisZ.value[slotIndex].set(tmpAz.x, tmpAz.y, tmpAz.z, hz);
    return true;
  }

  const dynIdxUniforms = [
    sharedUniforms.uDynLightIdx0,
    sharedUniforms.uDynLightIdx1,
    sharedUniforms.uDynLightIdx2,
    sharedUniforms.uDynLightIdx3,
  ];
  const dynPosUniforms = [
    sharedUniforms.uDynLightPos0,
    sharedUniforms.uDynLightPos1,
    sharedUniforms.uDynLightPos2,
    sharedUniforms.uDynLightPos3,
  ];
  const dynParamUniforms = [
    sharedUniforms.uDynLightParam0,
    sharedUniforms.uDynLightParam1,
    sharedUniforms.uDynLightParam2,
    sharedUniforms.uDynLightParam3,
  ];

  function update() {
    const d = config?.getDoorOpenings?.();
    if (d) {
      const elevSouthEff = d.elevY < 1.5 ? Math.min(d.exitAirlock, d.elevSouthOpen) : 0.0;
      const elevNorthEff = d.elevY > 12.5 ? d.elevNorthOpen : 0.0;
      sharedUniforms.uDoorSlitOpenings.value.set(d.northAirlock, d.exitAirlock, elevSouthEff, elevNorthEff);
    }
    if (elevLightIndex >= 0) {
      lightEntries[elevLightIndex].light.updateMatrixWorld(true);
      sharedUniforms.uElevLightWorldPos.value.setFromMatrixPosition(lightEntries[elevLightIndex].light.matrixWorld);
    }
    if (exitAirlockLightIndex >= 0) {
      lightEntries[exitAirlockLightIndex].light.updateMatrixWorld(true);
      sharedUniforms.uExitAirlockLightWorldPos.value.setFromMatrixPosition(lightEntries[exitAirlockLightIndex].light.matrixWorld);
    }
    if (airlock1LightIndex >= 0) {
      lightEntries[airlock1LightIndex].light.updateMatrixWorld(true);
      sharedUniforms.uAirlock1LightWorldPos.value.setFromMatrixPosition(lightEntries[airlock1LightIndex].light.matrixWorld);
    }

    if (sharedUniforms.uHybridShadowEnabled.value < 0.5) return;

    const elevVer = config?.getElevatorTileVersion?.() ?? 0;
    if (elevLightIndex >= 0 && elevVer !== lastElevTileVersion) {
      lastElevTileVersion = elevVer;
      rebakeLight(elevLightIndex);
    }

    player.updateMatrixWorld(true);
    sharedUniforms.uPlayerBound.value.set(
      player.position.x,
      player.position.y + 0.12,
      player.position.z,
      1.15,
    );

    let count = 0;
    for (let i = 0; i < playerObbBindings.length && count < MAX_PLAYER_OBBS; i += 1) {
      const b = playerObbBindings[i];
      if (packPlayerObb(count, b.object, b.localCenter, b.localHalfExtents)) {
        count += 1;
      }
    }
    sharedUniforms.uPlayerObbCount.value = count;

    // Pick up to 4 strongest active SpotLights across the current room and adjacent rooms,
    // with smooth distance fade so shadows never pop when walking through doorways.
    const px = player.position.x;
    const py = player.position.y;
    const pz = player.position.z;
    const playerZone = classifyPlayerZone(player.position);
    const allowedZones = ADJACENT_ZONES[playerZone];
    const candidates = [];

    for (let i = 0; i < lightEntries.length; i += 1) {
      const entry = lightEntries[i];
      if (entry.movingGroup && !entry.skipStatic) {
        entry.light.updateMatrixWorld(true);
        tmpPos.setFromMatrixPosition(entry.light.matrixWorld);
        const dy = entry.movingGroup.position.y - entry.bakedGroupY;
        tmpShiftMat.makeTranslation(0, -dy, 0);
        sharedUniforms.uHybridLightVP.value[i].multiplyMatrices(entry.bakedVP, tmpShiftMat);
      } else {
        tmpPos.copy(entry.bakedWorldPos);
      }

      if (entry.roomZone && allowedZones && !allowedZones.has(entry.roomZone)) continue;
      const intensity = entry.light.intensity || 0;
      if (intensity <= 0.05) continue;

      const range = entry.light.distance || entry.far || 18.0;
      const maxRange = range + 2.5;
      const distSq = (tmpPos.x - px) ** 2 + (tmpPos.y - py) ** 2 + (tmpPos.z - pz) ** 2;
      if (distSq > maxRange * maxRange) continue;

      const dist = Math.sqrt(distSq);
      const t = Math.max(0, Math.min(1, ((range + 2.5) - dist) / 3.0));
      const weight = t * t * (3 - 2 * t);
      const score = (intensity / (1.0 + distSq)) * (0.25 + 0.75 * weight);
      candidates.push({
        index: i,
        score,
        x: tmpPos.x,
        y: tmpPos.y,
        z: tmpPos.z,
        radius: entry.sourceRadius,
        range,
        weight,
      });
    }

    candidates.sort((a, b) => b.score - a.score);
    for (let s = 0; s < 4; s += 1) {
      if (s < candidates.length) {
        const c = candidates[s];
        dynIdxUniforms[s].value = c.index;
        dynPosUniforms[s].value.set(c.x, c.y, c.z, c.radius);
        dynParamUniforms[s].value.set(c.range, c.weight);
      } else {
        dynIdxUniforms[s].value = -1;
        dynParamUniforms[s].value.set(14.0, 0.0);
      }
    }
  }

  function setEnabled(enabled) {
    sharedUniforms.uHybridShadowEnabled.value = enabled ? 1.0 : 0.0;
  }

  function dispose() {
    atlasTarget.depthTexture?.dispose();
    atlasTarget.dispose();
    opaqueDepthMat.dispose();
    for (const mat of alphaDepthMatCache.values()) {
      mat.dispose();
    }
    alphaDepthMatCache.clear();
    patchedMaterials.clear();
  }

  return {
    atlasSize,
    tilePx,
    lightCount: lightEntries.length,
    bakeStaticAtlas,
    bakeStaticAtlasAsync,
    rebakeLight,
    patchMaterials,
    update,
    setEnabled,
    dispose,
  };
}

import * as THREE from 'three';
import { buildStaticLightmapAtlasUVAsync } from './createLightmapAtlasUV.js';
import { LIGHTMAP_CACHE_VERSION, LIGHTMAP_ENCODING, isLightmapCacheCompatible } from './lightmapCache.js';

const MAX_HYBRID_LIGHTS = 24;
const MAX_DYN_DEPTH_TILES = 4; // 2x2 grid @ 1024x1024 -> 504x504 per dynamic shadow light
const MAX_PLAYER_OBBS = 4;
const LM_SIZE = 2048;
const LM_MAX_RANGE = 32.0;

const SKIP_OCCLUDER_NAME_RE = /skylight|diffuser|lens|bulb|trigger|hand-radius|industrial-lamp|puzzle-lamp|airlock-lamp|exit-airlock-lamp|elev3-ceil-lamp|button-lamp/i;

const ADJACENT_ZONES = {
  room1: new Set(['room1', 'airlock1', 'room2']),
  airlock1: new Set(['room1', 'airlock1', 'room2']),
  room2: new Set(['room1', 'airlock1', 'room2', 'airlock2', 'elevator']),
  airlock2: new Set(['room2', 'airlock2', 'elevator']),
  elevator: new Set(['room2', 'airlock2', 'elevator', 'f1']),
  f1: new Set(['elevator', 'f1']),
  b1north: new Set(['b1north', 'machinery', 'f1']),
  machinery: new Set(['b1north', 'machinery']),
};

function classifyPlayerZone(pos) {
  if (pos.z < -95.8) return 'machinery';
  if (pos.y < 5.5 && pos.z < -91.2) return 'b1north';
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

function makeFallbackTexture(r, g, b, a) {
  const data = new Uint8Array([r, g, b, a]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function createFullscreenQuadScene(material) {
  const quadScene = new THREE.Scene();
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  quadScene.add(quad);
  return { quadScene, quadCam, quad };
}

function createCanvasTextureFromRT(renderer, rt, width, height) {
  const buf = new Uint8Array(width * height * 4);
  renderer.readRenderTargetPixels(rt, 0, 0, width, height, buf);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const imgData = ctx.createImageData(width, height);
  const dst = imgData.data;
  const rowBytes = width * 4;
  for (let y = 0; y < height; y += 1) {
    const srcOff = (height - 1 - y) * rowBytes;
    dst.set(buf.subarray(srcOff, srcOff + rowBytes), y * rowBytes);
  }
  ctx.putImageData(imgData, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.flipY = true;
  tex.needsUpdate = true;
  return { canvas, tex };
}

function canvasToPngBlob(canvas) {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

async function saveFileToDevServer(name, body, contentType) {
  if (!import.meta.env?.DEV) return false;
  try {
    const url = `${import.meta.env.BASE_URL}__save-lightmap?name=${encodeURIComponent(name)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': contentType },
      body,
    });
    return res.ok;
  } catch {
    return false;
  }
}

// ------------------------------------------------------------
// UV-Space Lightmap Baking Shaders (16-tap Vogel-disk PCF)
// ------------------------------------------------------------
const VOGEL_PCF_GLSL = `
float sampleBakeDepthPCF16( const in sampler2D depthTex, const in mat4 lightVP, const in vec3 worldPos, const in vec3 worldN, const in float ndl, const in float bias, const in float normalBias, const in float depthDim ) {
	float slope = clamp( 1.0 - ndl, 0.0, 1.0 );
	vec4 clip = lightVP * vec4( worldPos + worldN * ( normalBias * ( 0.45 + 1.35 * slope ) ), 1.0 );
	if ( clip.w <= 0.0 ) return 1.0;
	vec3 proj = ( clip.xyz / clip.w ) * 0.5 + 0.5;
	if ( proj.z <= 0.0 || proj.z >= 1.0 || proj.x < 0.002 || proj.x > 0.998 || proj.y < 0.002 || proj.y > 0.998 ) return 1.0;
	float zRef = proj.z - bias * ( 1.0 + 3.0 * slope );
	float radius = 2.0 / depthDim;
	float angle0 = fract( sin( dot( worldPos.xz + worldPos.y, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ) * 6.2831853;
	float sum = 0.0;
	for ( int i = 0; i < 16; i ++ ) {
		float fi = float( i );
		float r = sqrt( ( fi + 0.5 ) / 16.0 ) * radius;
		float a = fi * 2.39996323 + angle0;
		vec2 uv = clamp( proj.xy + vec2( cos( a ), sin( a ) ) * r, vec2( 0.001 ), vec2( 0.999 ) );
		sum += step( zRef, texture2D( depthTex, uv ).r );
	}
	return sum / 16.0;
}
`;

async function buildMergedBakeMeshAsync(meshes, yieldFn) {
  let totalVerts = 0;
  for (let i = 0; i < meshes.length; i += 1) {
    const geo = meshes[i]?.geometry;
    const pos = geo?.getAttribute('position');
    const uv1 = geo?.getAttribute('uv1');
    if (pos && uv1 && pos.count >= 3 && pos.count === uv1.count) {
      totalVerts += pos.count;
    }
  }
  if (totalVerts === 0) return null;

  const posArr = new Float32Array(totalVerts * 3);
  const normArr = new Float32Array(totalVerts * 3);
  const uv1Arr = new Float32Array(totalVerts * 2);
  const tmpV = new THREE.Vector3();
  const tmpN = new THREE.Vector3();
  const normalMat = new THREE.Matrix3();
  let offset = 0;

  for (let i = 0; i < meshes.length; i += 1) {
    if (yieldFn && i > 0 && i % 250 === 0) {
      await yieldFn();
    }
    const mesh = meshes[i];
    const geo = mesh?.geometry;
    const pos = geo?.getAttribute('position');
    const uv1 = geo?.getAttribute('uv1');
    if (!pos || !uv1 || pos.count < 3 || pos.count !== uv1.count) continue;
    const norm = geo.getAttribute('normal');
    const mw = mesh.matrixWorld;
    normalMat.getNormalMatrix(mw);

    for (let k = 0; k < pos.count; k += 1) {
      const dst3 = (offset + k) * 3;
      const dst2 = (offset + k) * 2;
      tmpV.fromBufferAttribute(pos, k).applyMatrix4(mw);
      posArr[dst3] = tmpV.x;
      posArr[dst3 + 1] = tmpV.y;
      posArr[dst3 + 2] = tmpV.z;

      if (norm) {
        tmpN.fromBufferAttribute(norm, k).applyMatrix3(normalMat);
        if (tmpN.lengthSq() > 1e-8) tmpN.normalize();
        else tmpN.set(0, 1, 0);
      } else {
        tmpN.set(0, 1, 0);
      }
      normArr[dst3] = tmpN.x;
      normArr[dst3 + 1] = tmpN.y;
      normArr[dst3 + 2] = tmpN.z;

      uv1Arr[dst2] = uv1.getX(k);
      uv1Arr[dst2 + 1] = uv1.getY(k);
    }
    offset += pos.count;
  }

  const mergedGeo = new THREE.BufferGeometry();
  mergedGeo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  mergedGeo.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
  mergedGeo.setAttribute('uv1', new THREE.BufferAttribute(uv1Arr, 2));
  const mesh = new THREE.Mesh(mergedGeo);
  mesh.frustumCulled = false;
  return mesh;
}

const BAKE_VERT = `
attribute vec2 uv1;
varying vec3 vBakeWorldPos;
varying vec3 vBakeWorldNormal;
void main() {
	vBakeWorldPos = position;
	vBakeWorldNormal = normal;
	gl_Position = vec4( uv1 * 2.0 - 1.0, 0.0, 1.0 );
}
`;

const BAKE_COVERAGE_FRAG = `
void main() {
	gl_FragColor = vec4( 1.0, 1.0, 1.0, 1.0 );
}
`;

const BAKE_LIGHT_FRAG = `
uniform sampler2D uBakeDepth;
uniform mat4 uBakeLightVP;
uniform vec3 uBakeLightPos;
uniform vec3 uBakeLightDir;
uniform vec3 uBakeLightColor;
uniform vec4 uBakeLightParams; // x: distance, y: decay, z: coneCos, w: penumbraCos
uniform vec3 uBakeShadowParams; // x: bias, y: normalBias, z: depthDim
uniform float uBakeModeDir; // 0 = irr, 1 = dir
varying vec3 vBakeWorldPos;
varying vec3 vBakeWorldNormal;
${VOGEL_PCF_GLSL}
void main() {
	vec3 worldN = normalize( vBakeWorldNormal );
	vec3 lVec = uBakeLightPos - vBakeWorldPos;
	float dist = length( lVec );
	if ( dist < 0.001 ) discard;
	vec3 L = lVec / dist;
	float ndl = max( dot( worldN, L ), 0.0 );
	if ( ndl <= 0.0 ) discard;
	float angleCos = dot( L, uBakeLightDir );
	float spotAtten = smoothstep( uBakeLightParams.z, uBakeLightParams.w, angleCos );
	if ( spotAtten <= 0.0 ) discard;
	float distAtten = 1.0 / max( pow( dist, uBakeLightParams.y ), 0.01 );
	if ( uBakeLightParams.x > 0.0 ) {
		float r = clamp( dist / uBakeLightParams.x, 0.0, 1.0 );
		float r2 = r * r;
		float w = clamp( 1.0 - r2 * r2, 0.0, 1.0 );
		distAtten *= w * w;
	}
	if ( distAtten <= 0.0001 ) discard;
	float pcf = sampleBakeDepthPCF16(
		uBakeDepth,
		uBakeLightVP,
		vBakeWorldPos,
		worldN,
		ndl,
		uBakeShadowParams.x,
		uBakeShadowParams.y,
		uBakeShadowParams.z
	);
	if ( pcf <= 0.0001 ) discard;
	vec3 irr = uBakeLightColor * ( spotAtten * distAtten * ndl * pcf );
	if ( uBakeModeDir > 0.5 ) {
		float lum = dot( irr, vec3( 0.2126, 0.7152, 0.0722 ) );
		gl_FragColor = vec4( L * lum, lum );
	} else {
		gl_FragColor = vec4( irr, 1.0 );
	}
}
`;

const POST_VERT = `
varying vec2 vUv;
void main() {
	vUv = uv;
	gl_Position = vec4( position.xy, 0.0, 1.0 );
}
`;

const PACK_MASK_FRAG = `
uniform sampler2D uSrc;
uniform sampler2D uCov;
varying vec2 vUv;
void main() {
	vec3 c = texture2D( uSrc, vUv ).rgb;
	float m = texture2D( uCov, vUv ).r;
	gl_FragColor = vec4( c, m > 0.5 ? 1.0 : 0.0 );
}
`;

const PACK_DIR_MASK_FRAG = `
uniform sampler2D uSrc;
uniform sampler2D uCov;
varying vec2 vUv;
void main() {
	vec4 d = texture2D( uSrc, vUv );
	float m = texture2D( uCov, vUv ).r;
	if ( m > 0.5 && d.a > 1e-5 ) {
		vec3 avgDir = clamp( d.rgb / d.a, vec3( -1.0 ), vec3( 1.0 ) );
		gl_FragColor = vec4( avgDir * 0.5 + 0.5, 1.0 );
	} else {
		gl_FragColor = vec4( 0.5, 1.0, 0.5, 0.0 );
	}
}
`;

const DILATE_FRAG = `
uniform sampler2D uSrc;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
	vec4 c = texture2D( uSrc, vUv );
	if ( c.a > 0.5 ) {
		gl_FragColor = c;
		return;
	}
	vec3 sum = vec3( 0.0 );
	float cnt = 0.0;
	for ( int dy = -1; dy <= 1; dy ++ ) {
		for ( int dx = -1; dx <= 1; dx ++ ) {
			if ( dx == 0 && dy == 0 ) continue;
			vec4 n = texture2D( uSrc, clamp( vUv + vec2( float( dx ), float( dy ) ) * uTexel, vec2( 0.0 ), vec2( 1.0 ) ) );
			if ( n.a > 0.5 ) {
				sum += n.rgb;
				cnt += 1.0;
			}
		}
	}
	if ( cnt > 0.0 ) {
		gl_FragColor = vec4( sum / cnt, 1.0 );
	} else {
		gl_FragColor = c;
	}
}
`;

const ENCODE_RGBM_FRAG = `
uniform sampler2D uSrc;
uniform float uMaxRange;
varying vec2 vUv;
void main() {
	vec3 irr = max( texture2D( uSrc, vUv ).rgb, vec3( 0.0 ) );
	vec3 sq = sqrt( clamp( irr / uMaxRange, 0.0, 1.0 ) );
	gl_FragColor = vec4( sq, 1.0 );
}
`;

const ENCODE_DIR_FRAG = `
uniform sampler2D uSrc;
varying vec2 vUv;
void main() {
	gl_FragColor = vec4( texture2D( uSrc, vUv ).rgb, 1.0 );
}
`;

// ------------------------------------------------------------
// Runtime Shader Fragments (Lightmap + Tiny Dynamic Depth + Player OBB)
// ------------------------------------------------------------
const RUNTIME_PARS = `
varying vec3 vHybridWorldPos;
varying vec3 vHybridWorldNormal;

uniform sampler2D uStaticShadowAtlas;
uniform sampler2D uBakedLightmap;
uniform sampler2D uBakedDirMap;
uniform float uHybridShadowEnabled;
uniform float uLightmapReady;
uniform float uLmMaxRange;
uniform vec4 uHybridAtlasTileInfo;
uniform mat4 uHybridLightVP[ ${MAX_HYBRID_LIGHTS} ];
uniform vec4 uHybridLightAtlas[ ${MAX_HYBRID_LIGHTS} ];

uniform vec4 uPlayerBound;
uniform int uDynLightCount;
uniform int uDynLightIdx[ 4 ];
uniform vec4 uDynLightPos[ 4 ];
uniform vec2 uDynLightParam[ 4 ];
uniform vec4 uDynLightDir[ 4 ];
uniform vec4 uDynLightColor[ 4 ];
uniform vec4 uDynLightCone[ 4 ];
uniform int uPlayerObbCount;
uniform vec4 uPlayerObbCenter[ ${MAX_PLAYER_OBBS} ];
uniform vec4 uPlayerObbAxisX[ ${MAX_PLAYER_OBBS} ];
uniform vec4 uPlayerObbAxisY[ ${MAX_PLAYER_OBBS} ];
uniform vec4 uPlayerObbAxisZ[ ${MAX_PLAYER_OBBS} ];

uniform vec3 uElevLightWorldPos;
uniform vec3 uLiftBLightWorldPos;
uniform vec3 uExitAirlockLightWorldPos;
uniform vec3 uAirlock1LightWorldPos;
uniform vec4 uDoorSlitOpenings;
uniform vec4 uElevCabinSlitOpenings;
uniform vec4 uLiftBSlitOpenings;
uniform float uF1HallSlitOpening;

vec3 decodeSqrtRGBM( const in vec4 texel, const in float maxRange ) {
	return texel.rgb * texel.rgb * maxRange;
}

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

vec3 evalSpotUnshadowedIrr( const in vec3 worldPos, const in vec3 worldN, const in vec3 lightPos, const in vec3 lightDir, const in vec3 lightColor, const in vec4 cone ) {
	vec3 lVec = lightPos - worldPos;
	float dist = length( lVec );
	if ( dist < 0.001 ) return vec3( 0.0 );
	vec3 L = lVec / dist;
	float ndl = max( dot( worldN, L ), 0.0 );
	if ( ndl <= 0.0 ) return vec3( 0.0 );
	float spotAtten = smoothstep( cone.x, cone.y, dot( L, lightDir ) );
	if ( spotAtten <= 0.0 ) return vec3( 0.0 );
	float distAtten = 1.0 / max( pow( dist, cone.w ), 0.01 );
	if ( cone.z > 0.0 ) {
		float r = clamp( dist / cone.z, 0.0, 1.0 );
		float r2 = r * r;
		float w = clamp( 1.0 - r2 * r2, 0.0, 1.0 );
		distAtten *= w * w;
	}
	return lightColor * ( spotAtten * distAtten * ndl );
}

float tracePlayerShadow( const in vec3 worldPos, const in vec3 worldNormal, const in vec3 lightPos, const in float lightRadius ) {
	vec3 toLight = lightPos - worldPos;
	float distToLight = length( toLight );
	if ( distToLight < 0.05 ) return 1.0;
	vec3 rd = toLight / distToLight;
	vec3 ro = worldPos + worldNormal * 0.014 + rd * 0.014;
	float maxT = distToLight - 0.03;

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

function buildRuntimeLightsChunk({
  mode, // 'lm-world' | 'lm-elev' | 'dynamic' | 'player'
  dynamicIndices = [],
  elevLightIndex = -1,
  liftBLightIndex = -1,
  exitAirlockLightIndex = -1,
  airlock1LightIndex = -1,
  f1NorthAirlockLightIndex = -1,
  f1SouthAirlockLightIndex = -1,
  f1WellLightIndices = [],
}) {
  const original = THREE.ShaderChunk.lights_fragment_begin;
  const spotBlockHeader = '#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )';
  const spotInfoTarget = 'getSpotLightInfo( spotLight, geometryPosition, directLight );';
  if (original.indexOf(spotBlockHeader) === -1 || original.indexOf(spotInfoTarget) === -1) {
    throw new Error('[BakedLightmaps] Unable to patch lights_fragment_begin.');
  }

  const isLm = mode === 'lm-world' || mode === 'lm-elev';
  const includePlayerShadow = mode !== 'player';

  const headerInject = includePlayerShadow ? `${spotBlockHeader}
	vec3 hWorldN = normalize( vHybridWorldNormal ) * ( gl_FrontFacing ? 1.0 : -1.0 );
	float hDynVis[ 4 ];
	hDynVis[ 0 ] = 1.0;
	hDynVis[ 1 ] = 1.0;
	hDynVis[ 2 ] = 1.0;
	hDynVis[ 3 ] = 1.0;
	if ( uHybridShadowEnabled > 0.5 && uPlayerObbCount > 0 ) {
		for ( int di = 0; di < 4; di ++ ) {
			if ( di >= uDynLightCount ) break;
			if ( uDynLightIdx[ di ] >= 0 && uDynLightParam[ di ].y > 0.001 ) {
				vec3 hToL = uDynLightPos[ di ].xyz - vHybridWorldPos;
				if ( dot( hToL, hWorldN ) > 0.0 && dot( hToL, hToL ) < uDynLightParam[ di ].x * uDynLightParam[ di ].x ) {
					hDynVis[ di ] = mix( 1.0, tracePlayerShadow( vHybridWorldPos, hWorldN, uDynLightPos[ di ].xyz, uDynLightPos[ di ].w ), uDynLightParam[ di ].y );
				}
			}
		}
	}` : `${spotBlockHeader}
	vec3 hWorldN = normalize( vHybridWorldNormal ) * ( gl_FrontFacing ? 1.0 : -1.0 );`;

  const doorSlitBlocks = [];
  if (elevLightIndex >= 0 && mode !== 'lm-elev') {
    doorSlitBlocks.push(`
			#if UNROLLED_LOOP_INDEX == ${elevLightIndex}
			hVis *= evalDoorSlit( vHybridWorldPos, uElevLightWorldPos, -38.30, uElevCabinSlitOpenings.x, 0.0, 3.84 );
			hVis *= evalDoorSlit( vHybridWorldPos, uElevLightWorldPos, -37.89, uElevCabinSlitOpenings.y, 0.0, 3.86 );
			hVis *= evalDoorSlit( vHybridWorldPos, uElevLightWorldPos, -33.90, uDoorSlitOpenings.y, 0.0, 4.0 );
			hVis *= evalDoorSlit( vHybridWorldPos, uElevLightWorldPos, -46.06, uElevCabinSlitOpenings.z, 14.0, 17.84 );
			hVis *= evalDoorSlit( vHybridWorldPos, uElevLightWorldPos, -46.55, uElevCabinSlitOpenings.w, 14.0, 17.86 );
			hVis *= evalDoorSlit( vHybridWorldPos, uElevLightWorldPos, -50.54, uF1HallSlitOpening, 14.0, 17.86 );
			#endif`);
  }
  if (liftBLightIndex >= 0 && mode !== 'lm-elev') {
    doorSlitBlocks.push(`
			#if UNROLLED_LOOP_INDEX == ${liftBLightIndex}
			hVis *= evalDoorSlit( vHybridWorldPos, uLiftBLightWorldPos, -91.30, uLiftBSlitOpenings.x, 0.0, 3.84 );
			hVis *= evalDoorSlit( vHybridWorldPos, uLiftBLightWorldPos, -91.75, uLiftBSlitOpenings.y, 0.0, 3.86 );
			hVis *= evalDoorSlit( vHybridWorldPos, uLiftBLightWorldPos, -95.70, uLiftBSlitOpenings.z, 0.0, 3.86 );
			hVis *= evalDoorSlit( vHybridWorldPos, uLiftBLightWorldPos, -83.54, uLiftBSlitOpenings.w, 14.0, 17.84 );
			hVis *= evalDoorSlit( vHybridWorldPos, uLiftBLightWorldPos, -83.42, uDoorSlitOpenings.w, 14.0, 17.86 );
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
  for (const idx of f1WellLightIndices) {
    doorSlitBlocks.push(`
			#if UNROLLED_LOOP_INDEX == ${idx}
			hVis *= evalDoorSlit( vHybridWorldPos, vec3( 0.0, 16.0, -51.0 ), -46.55, uElevCabinSlitOpenings.w, 14.0, 17.86 );
			hVis *= evalDoorSlit( vHybridWorldPos, vec3( 0.0, 16.0, -78.0 ), -83.42, uDoorSlitOpenings.w, 14.0, 17.86 );
			#endif`);
  }
  if (f1SouthAirlockLightIndex >= 0) {
    doorSlitBlocks.push(`
			#if UNROLLED_LOOP_INDEX == ${f1SouthAirlockLightIndex}
			hVis *= evalDoorSlit( vHybridWorldPos, vec3( 0.0, 18.28, -48.55 ), -46.55, uElevCabinSlitOpenings.w, 14.0, 17.86 );
			hVis *= evalDoorSlit( vHybridWorldPos, vec3( 0.0, 18.28, -48.55 ), -46.06, uElevCabinSlitOpenings.z, 14.0, 17.84 );
			#endif`);
  }
  if (f1NorthAirlockLightIndex >= 0) {
    doorSlitBlocks.push(`
			#if UNROLLED_LOOP_INDEX == ${f1NorthAirlockLightIndex}
			hVis *= evalDoorSlit( vHybridWorldPos, vec3( 0.0, 18.28, -81.09 ), -83.42, uDoorSlitOpenings.w, 14.0, 17.86 );
			#endif`);
  }

  let activeGuardExpr = '1';
  if (mode === 'lm-world') {
    const keep = [...dynamicIndices];
    if (elevLightIndex >= 0) keep.push(elevLightIndex);
    activeGuardExpr = keep.length > 0
      ? keep.map((idx) => `( UNROLLED_LOOP_INDEX == ${idx} )`).join(' || ')
      : '0';
  } else if (mode === 'lm-elev') {
    activeGuardExpr = dynamicIndices.length > 0
      ? dynamicIndices.map((idx) => `( UNROLLED_LOOP_INDEX == ${idx} )`).join(' || ')
      : '0';
  }

  const dynCombineLines = includePlayerShadow ? `
				for ( int di = 0; di < 4; di ++ ) {
					if ( di >= uDynLightCount ) break;
					if ( UNROLLED_LOOP_INDEX == uDynLightIdx[ di ] ) {
						hVis = min( hVis, hDynVis[ di ] );
						break;
					}
				}` : '';

  const perLightSample = isLm
    ? `${spotInfoTarget}
		#if !( ${activeGuardExpr} )
		if ( uLightmapReady > 0.5 ) {
			directLight.visible = false;
			directLight.color = vec3( 0.0 );
		}
		#else
		if ( directLight.visible ) {
			#if UNROLLED_LOOP_INDEX < ${MAX_HYBRID_LIGHTS}
			float hVis = 1.0;
			if ( uHybridShadowEnabled > 0.5 ) {
				float hNdl = clamp( dot( geometryNormal, directLight.direction ), 0.0, 1.0 );
				hVis = sampleHybridStaticAtlas( uHybridLightVP[ UNROLLED_LOOP_INDEX ], uHybridLightAtlas[ UNROLLED_LOOP_INDEX ], vHybridWorldPos, hWorldN, hNdl );${dynCombineLines}
			}${doorSlitBlocks.join('')}
			directLight.color *= hVis;
			#endif
		}
		#endif`
    : `${spotInfoTarget}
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

  const pointInfoTarget = 'getPointLightInfo( pointLight, geometryPosition, directLight );';
  const pointDeckOcclusion = `${pointInfoTarget}
		if ( directLight.visible && vHybridWorldPos.y > -0.01 ) {
			vec3 pLightDelta = pointLight.position - viewMatrix[ 3 ].xyz;
			vec3 pLightWorld = vec3(
				dot( viewMatrix[ 0 ].xyz, pLightDelta ),
				dot( viewMatrix[ 1 ].xyz, pLightDelta ),
				dot( viewMatrix[ 2 ].xyz, pLightDelta )
			);
			if ( pLightWorld.y < -4.0 ) {
				float tDeck = ( 0.0 - pLightWorld.y ) / max( 0.001, vHybridWorldPos.y - pLightWorld.y );
				vec2 hitXZ = mix( pLightWorld.xz, vHybridWorldPos.xz, tDeck );
				float landingHalfW = mix( 4.55, 1.08, clamp( ( -96.0 - hitXZ.y ) / 5.0, 0.0, 1.0 ) );
				float inLandingZ = smoothstep( -101.18, -100.85, hitXZ.y ) * ( 1.0 - smoothstep( -95.45, -95.15, hitXZ.y ) );
				float inLandingX = 1.0 - smoothstep( landingHalfW - 0.16, landingHalfW + 0.16, abs( hitXZ.x ) );
				float deckVis = ( 1.0 - inLandingZ * inLandingX ) * ( 1.0 - smoothstep( -95.72, -95.48, vHybridWorldPos.z ) );
				directLight.color *= deckVis;
			}
		}`;

  const patched = original
    .replace(spotBlockHeader, headerInject)
    .replace(spotInfoTarget, perLightSample)
    .replace(pointInfoTarget, pointDeckOcclusion);
  // Keep the scene's actual HemisphereLight and AmbientLight contribution.
  // A fixed upper-floor override would discard the smooth lift transition.
  return patched;
}

const LM_APPLY_END_WORLD_GLSL = `
if ( uLightmapReady > 0.5 ) {
	vec3 hLmIrr = decodeSqrtRGBM( texture2D( uBakedLightmap, vLmUv ), uLmMaxRange );
	vec4 hDirData = texture2D( uBakedDirMap, vLmUv );
	if ( uHybridShadowEnabled > 0.5 && uPlayerObbCount > 0 ) {
		for ( int di = 0; di < 4; di ++ ) {
			if ( di >= uDynLightCount ) break;
			if ( hDynVis[ di ] < 0.999 && abs( uDynLightDir[ di ].w - 1.0 ) < 0.25 ) {
				hLmIrr -= ( 1.0 - hDynVis[ di ] ) * evalSpotUnshadowedIrr( vHybridWorldPos, hWorldN, uDynLightPos[ di ].xyz, uDynLightDir[ di ].xyz, uDynLightColor[ di ].rgb, uDynLightCone[ di ] );
			}
		}
		hLmIrr = max( hLmIrr, vec3( 0.0 ) );
	}
	reflectedLight.directDiffuse += hLmIrr * BRDF_Lambert( material.diffuseColor );
	vec3 hDirVec = hDirData.rgb * 2.0 - 1.0;
	float hDirLen = clamp( length( hDirVec ), 0.0, 1.0 );
	vec3 hDomW = hDirLen > 0.02 ? ( hDirVec / hDirLen ) : vec3( 0.0, 1.0, 0.0 );
	vec3 hDomView = normalize( mat3( viewMatrix ) * hDomW );
	if ( hDirLen > 0.02 && dot( geometryNormal, hDomView ) > 0.0 ) {
		reflectedLight.directSpecular += hLmIrr * hDirLen * BRDF_GGX( hDomView, geometryViewDir, geometryNormal, material );
	}
}
`;

const LM_APPLY_END_ELEV_GLSL = `
if ( uLightmapReady > 0.5 ) {
	vec3 hLmIrr = decodeSqrtRGBM( texture2D( uBakedLightmap, vLmUv ), uLmMaxRange );
	vec4 hDirData = texture2D( uBakedDirMap, vLmUv );
	if ( uHybridShadowEnabled > 0.5 && uPlayerObbCount > 0 ) {
		for ( int di = 0; di < 4; di ++ ) {
			if ( di >= uDynLightCount ) break;
			if ( hDynVis[ di ] < 0.999 && uDynLightDir[ di ].w > 1.5 ) {
				hLmIrr -= ( 1.0 - hDynVis[ di ] ) * evalSpotUnshadowedIrr( vHybridWorldPos, hWorldN, uDynLightPos[ di ].xyz, uDynLightDir[ di ].xyz, uDynLightColor[ di ].rgb, uDynLightCone[ di ] );
			}
		}
		hLmIrr = max( hLmIrr, vec3( 0.0 ) );
	}
	reflectedLight.directDiffuse += hLmIrr * BRDF_Lambert( material.diffuseColor );
	vec3 hDirVec = hDirData.rgb * 2.0 - 1.0;
	float hDirLen = clamp( length( hDirVec ), 0.0, 1.0 );
	vec3 hDomW = hDirLen > 0.02 ? ( hDirVec / hDirLen ) : vec3( 0.0, 1.0, 0.0 );
	vec3 hDomView = normalize( mat3( viewMatrix ) * hDomW );
	if ( hDirLen > 0.02 && dot( geometryNormal, hDomView ) > 0.0 ) {
		reflectedLight.directSpecular += hLmIrr * hDirLen * BRDF_GGX( hDomView, geometryViewDir, geometryNormal, material );
	}
}
`;

/**
 * Pre-Baked Static Lightmap Storage System (v9):
 * - Packs all static room + elevator cabin meshes into a deterministic non-overlapping uv1 atlas.
 * - Bakes 16 static SpotLights (+ elevCarSpot exclusively onto elevator cabin meshes) in GPU UV-space
 *   with 16-tap Vogel-disk PCF, 8-pass gutter dilation, sqrt-RGBM HDR encoding, and a dominant light
 *   direction map for PBR GGX specular highlights.
 * - Saves lightmap_irr.png, lightmap_dir.png, and lightmap_meta.json into public/lightmaps/ via Vite dev middleware
 *   and validates format, atlas dimensions, geometry, topology and light settings before reuse.
 * - Keeps a tiny 1024x1024 (2x2) dynamic depth atlas for flickering/airlock lights, evalDoorSlit seals,
 *   and 0-slot analytical 4-OBB player floor shadows (with NO self-shadowing on player meshes).
 */
export function createBakedLightmapSystem({
  renderer,
  scene,
  player,
  config,
  extraHideRoots = [],
}) {
  let atlasInfo = null;
  let initialized = false;

  // Collect visible SpotLights in exact Three.js scene.traverse order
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

  const lightEntries = orderedLights.slice(0, MAX_HYBRID_LIGHTS).map((light) => {
    const entry = configLightMap.get(light);
    light.castShadow = false;
    if (!entry) {
      return {
        light,
        skipStatic: true,
        isDynamicLight: false,
        isElevatorLight: false,
        isExitAirlockLight: false,
        isAirlock1Light: false,
        bakeIntensity: light.intensity || 0,
        near: 0.35,
        far: Math.max(2.0, light.distance || 18.0),
        bias: -1.0,
        normalBias: 0.025,
        sourceRadius: 0.14,
        movingGroup: null,
        roomZone: null,
        label: light.name || 'unregistered-spot',
        dynTileSlot: -1,
        bakedVP: new THREE.Matrix4(),
        bakedWorldPos: new THREE.Vector3(),
        bakedWorldDir: new THREE.Vector3(0, 1, 0),
        bakedGroupY: 0,
      };
    }
    return {
      light,
      skipStatic: false,
      isDynamicLight: Boolean(entry.isDynamicLight),
      isElevatorLight: Boolean(entry.isElevatorLight),
      isExitAirlockLight: Boolean(entry.isExitAirlockLight),
      isAirlock1Light: Boolean(entry.isAirlock1Light),
      bakeIntensity: entry.bakeIntensity ?? light.intensity ?? 0,
      near: entry.near ?? 0.35,
      far: entry.far ?? Math.max(2.0, light.distance || 18.0),
      bias: entry.bias ?? 0.0005,
      normalBias: entry.normalBias ?? 0.025,
      sourceRadius: entry.sourceRadius ?? 0.14,
      movingGroup: entry.movingGroup ?? null,
      roomZone: entry.roomZone ?? null,
      label: entry.label ?? light.name ?? 'spot',
      dynTileSlot: -1,
      bakedVP: new THREE.Matrix4(),
      bakedWorldPos: new THREE.Vector3(),
      bakedWorldDir: new THREE.Vector3(0, 1, 0),
      bakedGroupY: 0,
    };
  });

  const dynamicIndices = [];
  let nextTile = 0;
  for (let i = 0; i < lightEntries.length; i += 1) {
    if (lightEntries[i].isDynamicLight && !lightEntries[i].skipStatic) {
      dynamicIndices.push(i);
      if (nextTile < MAX_DYN_DEPTH_TILES) {
        lightEntries[i].dynTileSlot = nextTile;
        nextTile += 1;
      }
    }
  }
  const elevLightIndex = lightEntries.findIndex((e) => e.isElevatorLight);
  const liftBLightIndex = lightEntries.findIndex((e) => e.label === 'lift-b-car-spot');
  const exitAirlockLightIndex = lightEntries.findIndex((e) => e.isExitAirlockLight);
  const airlock1LightIndex = lightEntries.findIndex((e) => e.isAirlock1Light);
  const f1NorthAirlockLightIndex = lightEntries.findIndex((e) => e.label === 'f1-airlock-spot-F1North');
  const f1SouthAirlockLightIndex = lightEntries.findIndex((e) => e.label === 'f1-airlock-spot-F1');
  const f1WellLightIndices = lightEntries
    .map((e, idx) => (e.label?.startsWith('f1-well-') ? idx : -1))
    .filter((idx) => idx >= 0);

  // Tiny 1024x1024 (2x2) dynamic depth atlas (only ~4 MB VRAM!)
  const dynAtlasSize = 1024;
  const dynCellStep = 512;
  const dynPad = 4;
  const dynTilePx = dynCellStep - dynPad * 2; // 504
  const dynAtlasTarget = new THREE.WebGLRenderTarget(dynAtlasSize, dynAtlasSize, {
    depthBuffer: true,
    stencilBuffer: false,
  });
  dynAtlasTarget.depthTexture = new THREE.DepthTexture(dynAtlasSize, dynAtlasSize, THREE.UnsignedIntType);
  dynAtlasTarget.depthTexture.format = THREE.DepthFormat;
  dynAtlasTarget.depthTexture.compareFunction = null;
  dynAtlasTarget.depthTexture.minFilter = THREE.NearestFilter;
  dynAtlasTarget.depthTexture.magFilter = THREE.NearestFilter;
  dynAtlasTarget.depthTexture.generateMipmaps = false;

  const fallbackIrrTex = makeFallbackTexture(0, 0, 0, 255);
  const fallbackDirTex = makeFallbackTexture(128, 255, 128, 255);
  let loadedIrrTex = null;
  let loadedDirTex = null;
  let statusText = '未加载';

  const sharedUniforms = {
    uStaticShadowAtlas: { value: dynAtlasTarget.depthTexture },
    uBakedLightmap: { value: fallbackIrrTex },
    uBakedDirMap: { value: fallbackDirTex },
    uHybridShadowEnabled: { value: 1.0 },
    uLightmapReady: { value: 0.0 },
    uLmMaxRange: { value: LM_MAX_RANGE },
    uHybridAtlasTileInfo: {
      value: new THREE.Vector4(dynTilePx / dynAtlasSize, dynTilePx / dynAtlasSize, 1 / dynAtlasSize, dynAtlasSize),
    },
    uHybridLightVP: {
      value: Array.from({ length: MAX_HYBRID_LIGHTS }, () => new THREE.Matrix4()),
    },
    uHybridLightAtlas: {
      value: Array.from({ length: MAX_HYBRID_LIGHTS }, () => new THREE.Vector4(0, 0, -1.0, 0)),
    },
    uPlayerBound: { value: new THREE.Vector4(0, 0.5, 0, 1.15) },
    uDynLightCount: { value: 0 },
    uDynLightIdx: { value: [-1, -1, -1, -1] },
    uDynLightPos: {
      value: Array.from({ length: 4 }, () => new THREE.Vector4(0, 0, 0, 0.14)),
    },
    uDynLightParam: {
      value: Array.from({ length: 4 }, () => new THREE.Vector2(14.0, 0.0)),
    },
    uDynLightDir: {
      value: Array.from({ length: 4 }, () => new THREE.Vector4(0, 1, 0, 0)),
    },
    uDynLightColor: {
      value: Array.from({ length: 4 }, () => new THREE.Vector4(0, 0, 0, 0)),
    },
    uDynLightCone: {
      value: Array.from({ length: 4 }, () => new THREE.Vector4(0, 1, 14, 2)),
    },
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
    uLiftBLightWorldPos: { value: new THREE.Vector3(0, 18.48, -87.42) },
    uExitAirlockLightWorldPos: { value: new THREE.Vector3(0, 4.0, -35.87) },
    uAirlock1LightWorldPos: { value: new THREE.Vector3(0, 3.9, -11.29) },
    uDoorSlitOpenings: { value: new THREE.Vector4(0, 0, 0, 0) },
    uElevCabinSlitOpenings: { value: new THREE.Vector4(0, 0, 0, 0) },
    uLiftBSlitOpenings: { value: new THREE.Vector4(0, 0, 0, 0) },
    uF1HallSlitOpening: { value: 0.0 },
  };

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
    // Direction pointing FROM fragment TOWARD light (matches Three.js spotLight.direction)
    entry.bakedWorldDir.copy(tmpDir).negate();
    entry.bakedGroupY = entry.movingGroup ? entry.movingGroup.position.y : 0;
  }

  function prepareDepthSceneState() {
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
      for (let i = savedVis.length - 1; i >= 0; i -= 1) {
        savedVis[i][0].visible = savedVis[i][1];
      }
    };
  }

  function bakeDynamicDepthAtlas() {
    scene.updateMatrixWorld(true);
    const prevTarget = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;
    const prevShadowAuto = renderer.shadowMap.autoUpdate;
    const prevBg = scene.background;
    const prevFog = scene.fog;
    const restore = prepareDepthSceneState();
    scene.background = null;
    scene.fog = null;
    renderer.autoClear = false;
    renderer.shadowMap.autoUpdate = false;

    try {
      dynAtlasTarget.viewport.set(0, 0, dynAtlasSize, dynAtlasSize);
      dynAtlasTarget.scissor.set(0, 0, dynAtlasSize, dynAtlasSize);
      dynAtlasTarget.scissorTest = false;
      renderer.setRenderTarget(dynAtlasTarget);
      renderer.clearDepth();

      for (let i = 0; i < lightEntries.length; i += 1) {
        const entry = lightEntries[i];
        if (entry.skipStatic) continue;
        computeLightCamera(entry);
        if (entry.dynTileSlot < 0) continue;

        const col = entry.dynTileSlot % 2;
        const row = Math.floor(entry.dynTileSlot / 2);
        const vx = col * dynCellStep + dynPad;
        const vy = row * dynCellStep + dynPad;
        dynAtlasTarget.viewport.set(vx, vy, dynTilePx, dynTilePx);
        dynAtlasTarget.scissor.set(vx, vy, dynTilePx, dynTilePx);
        dynAtlasTarget.scissorTest = true;
        renderer.setRenderTarget(dynAtlasTarget);
        renderer.clearDepth();
        renderer.render(scene, shadowCam);

        sharedUniforms.uHybridLightAtlas.value[i].set(
          vx / dynAtlasSize,
          vy / dynAtlasSize,
          entry.bias,
          entry.normalBias,
        );
        sharedUniforms.uHybridLightVP.value[i].copy(entry.bakedVP);
      }
    } finally {
      restore();
      scene.background = prevBg;
      scene.fog = prevFog;
      dynAtlasTarget.scissorTest = false;
      dynAtlasTarget.viewport.set(0, 0, dynAtlasSize, dynAtlasSize);
      dynAtlasTarget.scissor.set(0, 0, dynAtlasSize, dynAtlasSize);
      renderer.setRenderTarget(prevTarget);
      renderer.autoClear = prevAutoClear;
      renderer.shadowMap.autoUpdate = prevShadowAuto;
    }
  }

  // Reusable UV-space GPU Lightmap Baker
  async function bakeLightmapsOnGPU(yieldFn, onProgress) {
    const t0 = performance.now();
    scene.updateMatrixWorld(true);

    const depthSize = 1024;
    const bakeDepthTarget = new THREE.WebGLRenderTarget(depthSize, depthSize, {
      depthBuffer: true,
      stencilBuffer: false,
    });
    bakeDepthTarget.depthTexture = new THREE.DepthTexture(depthSize, depthSize, THREE.UnsignedIntType);
    bakeDepthTarget.depthTexture.format = THREE.DepthFormat;
    bakeDepthTarget.depthTexture.compareFunction = null;
    bakeDepthTarget.depthTexture.minFilter = THREE.NearestFilter;
    bakeDepthTarget.depthTexture.magFilter = THREE.NearestFilter;
    bakeDepthTarget.depthTexture.generateMipmaps = false;

    const accumType = renderer.capabilities.isWebGL2 ? THREE.HalfFloatType : THREE.UnsignedByteType;
    const makeLmRT = (type) => new THREE.WebGLRenderTarget(LM_SIZE, LM_SIZE, {
      type,
      format: THREE.RGBAFormat,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: false,
      stencilBuffer: false,
    });

    const irrAccum = makeLmRT(accumType);
    const dirAccum = makeLmRT(accumType);
    const covRT = makeLmRT(THREE.UnsignedByteType);
    const pingA = makeLmRT(accumType);
    const pingB = makeLmRT(accumType);
    const encodedRT = makeLmRT(THREE.UnsignedByteType);

    const bakeCovMat = new THREE.ShaderMaterial({
      vertexShader: BAKE_VERT,
      fragmentShader: BAKE_COVERAGE_FRAG,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
    });

    const bakeLightMat = new THREE.ShaderMaterial({
      uniforms: {
        uBakeDepth: { value: bakeDepthTarget.depthTexture },
        uBakeLightVP: { value: new THREE.Matrix4() },
        uBakeLightPos: { value: new THREE.Vector3() },
        uBakeLightDir: { value: new THREE.Vector3(0, 1, 0) },
        uBakeLightColor: { value: new THREE.Vector3() },
        uBakeLightParams: { value: new THREE.Vector4(14, 2, 0, 1) },
        uBakeShadowParams: { value: new THREE.Vector3(0.0005, 0.025, depthSize) },
        uBakeModeDir: { value: 0.0 },
      },
      vertexShader: BAKE_VERT,
      fragmentShader: BAKE_LIGHT_FRAG,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneFactor,
    });

    const packMaskMat = new THREE.ShaderMaterial({
      uniforms: { uSrc: { value: null }, uCov: { value: covRT.texture } },
      vertexShader: POST_VERT,
      fragmentShader: PACK_MASK_FRAG,
      depthTest: false,
      depthWrite: false,
    });
    const packDirMaskMat = new THREE.ShaderMaterial({
      uniforms: { uSrc: { value: null }, uCov: { value: covRT.texture } },
      vertexShader: POST_VERT,
      fragmentShader: PACK_DIR_MASK_FRAG,
      depthTest: false,
      depthWrite: false,
    });
    const dilateMat = new THREE.ShaderMaterial({
      uniforms: { uSrc: { value: null }, uTexel: { value: new THREE.Vector2(1 / LM_SIZE, 1 / LM_SIZE) } },
      vertexShader: POST_VERT,
      fragmentShader: DILATE_FRAG,
      depthTest: false,
      depthWrite: false,
    });
    const encodeRgbMat = new THREE.ShaderMaterial({
      uniforms: { uSrc: { value: null }, uMaxRange: { value: LM_MAX_RANGE } },
      vertexShader: POST_VERT,
      fragmentShader: ENCODE_RGBM_FRAG,
      depthTest: false,
      depthWrite: false,
    });
    const encodeDirMat = new THREE.ShaderMaterial({
      uniforms: { uSrc: { value: null } },
      vertexShader: POST_VERT,
      fragmentShader: ENCODE_DIR_FRAG,
      depthTest: false,
      depthWrite: false,
    });

    const { quadScene, quadCam, quad } = createFullscreenQuadScene(packMaskMat);
    const prevTarget = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;
    const prevShadowAuto = renderer.shadowMap.autoUpdate;
    const prevClearColor = new THREE.Color();
    renderer.getClearColor(prevClearColor);
    const prevClearAlpha = renderer.getClearAlpha();
    const prevBg = scene.background;
    const prevFog = scene.fog;

    const worldMergedMesh = await buildMergedBakeMeshAsync(atlasInfo.worldStaticMeshes, yieldFn);
    const elevMergedMesh = await buildMergedBakeMeshAsync(atlasInfo.elevCabinMeshes, yieldFn);
    if (yieldFn) await yieldFn();

    const uvPassScene = new THREE.Scene();
    const uvPassCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    if (worldMergedMesh) uvPassScene.add(worldMergedMesh);
    if (elevMergedMesh) uvPassScene.add(elevMergedMesh);

    function renderMergedUvPass(meshList, material, target) {
      if (worldMergedMesh) worldMergedMesh.visible = false;
      if (elevMergedMesh) elevMergedMesh.visible = false;
      let any = false;
      for (let i = 0; i < meshList.length; i += 1) {
        const m = meshList[i];
        if (!m) continue;
        m.material = material;
        m.visible = true;
        any = true;
      }
      if (!any) return;
      renderer.setRenderTarget(target);
      renderer.render(uvPassScene, uvPassCam);
    }

    let irrCanvasInfo = null;
    let dirCanvasInfo = null;

    try {
      renderer.autoClear = false;
      renderer.shadowMap.autoUpdate = false;
      renderer.setClearColor(0x000000, 0.0);

      // Clear accumulation targets
      for (const rt of [irrAccum, dirAccum, covRT]) {
        renderer.setRenderTarget(rt);
        renderer.clearColor();
      }

      // Coverage pass for all static charts (2 draw calls total)
      renderMergedUvPass([worldMergedMesh, elevMergedMesh], bakeCovMat, covRT);
      if (yieldFn) await yieldFn();

      const bakeEntries = lightEntries.filter((e) => !e.skipStatic && !e.isDynamicLight);
      for (let bi = 0; bi < bakeEntries.length; bi += 1) {
        const entry = bakeEntries[bi];
        if (entry.bakeIntensity <= 0.01) continue;
        const targetMesh = entry.isElevatorLight ? elevMergedMesh : worldMergedMesh;
        if (!targetMesh) continue;

        // 1. Depth pass into 1024x1024 shadow map
        const restoreDepth = prepareDepthSceneState();
        scene.background = null;
        scene.fog = null;
        renderer.setRenderTarget(bakeDepthTarget);
        renderer.clearDepth();
        computeLightCamera(entry);
        renderer.render(scene, shadowCam);
        restoreDepth();

        // 2. Populate baking light uniforms
        const col = entry.light.color;
        bakeLightMat.uniforms.uBakeLightVP.value.copy(entry.bakedVP);
        bakeLightMat.uniforms.uBakeLightPos.value.copy(entry.bakedWorldPos);
        bakeLightMat.uniforms.uBakeLightDir.value.copy(entry.bakedWorldDir);
        bakeLightMat.uniforms.uBakeLightColor.value.set(
          col.r * entry.bakeIntensity,
          col.g * entry.bakeIntensity,
          col.b * entry.bakeIntensity,
        );
        const coneCos = Math.cos(entry.light.angle);
        const penumbraCos = Math.cos(entry.light.angle * (1 - entry.light.penumbra));
        bakeLightMat.uniforms.uBakeLightParams.value.set(
          entry.light.distance || 0,
          entry.light.decay || 2.0,
          coneCos,
          penumbraCos,
        );
        bakeLightMat.uniforms.uBakeShadowParams.value.set(entry.bias, entry.normalBias, depthSize);

        // 3. Accumulate irradiance + dominant direction in UV space (1 draw call each!)
        bakeLightMat.uniforms.uBakeModeDir.value = 0.0;
        renderMergedUvPass([targetMesh], bakeLightMat, irrAccum);
        bakeLightMat.uniforms.uBakeModeDir.value = 1.0;
        renderMergedUvPass([targetMesh], bakeLightMat, dirAccum);

        onProgress?.(bi + 1, bakeEntries.length, entry.label);
        if (yieldFn) {
          await yieldFn();
        }
      }

      // Dilate & encode irradiance -> opaque sqrt-HDR PNG
      quad.material = packMaskMat;
      packMaskMat.uniforms.uSrc.value = irrAccum.texture;
      renderer.setRenderTarget(pingA);
      renderer.clearColor();
      renderer.render(quadScene, quadCam);

      quad.material = dilateMat;
      let readRT = pingA;
      let writeRT = pingB;
      for (let p = 0; p < 6; p += 1) {
        dilateMat.uniforms.uSrc.value = readRT.texture;
        renderer.setRenderTarget(writeRT);
        renderer.clearColor();
        renderer.render(quadScene, quadCam);
        const tmp = readRT;
        readRT = writeRT;
        writeRT = tmp;
      }

      quad.material = encodeRgbMat;
      encodeRgbMat.uniforms.uSrc.value = readRT.texture;
      renderer.setRenderTarget(encodedRT);
      renderer.clearColor();
      renderer.render(quadScene, quadCam);
      irrCanvasInfo = createCanvasTextureFromRT(renderer, encodedRT, LM_SIZE, LM_SIZE);
      if (yieldFn) await yieldFn();

      // Dilate & encode dominant direction -> opaque RGBA PNG
      quad.material = packDirMaskMat;
      packDirMaskMat.uniforms.uSrc.value = dirAccum.texture;
      renderer.setRenderTarget(pingA);
      renderer.clearColor();
      renderer.render(quadScene, quadCam);

      quad.material = dilateMat;
      readRT = pingA;
      writeRT = pingB;
      for (let p = 0; p < 6; p += 1) {
        dilateMat.uniforms.uSrc.value = readRT.texture;
        renderer.setRenderTarget(writeRT);
        renderer.clearColor();
        renderer.render(quadScene, quadCam);
        const tmp = readRT;
        readRT = writeRT;
        writeRT = tmp;
      }

      quad.material = encodeDirMat;
      encodeDirMat.uniforms.uSrc.value = readRT.texture;
      renderer.setRenderTarget(encodedRT);
      renderer.clearColor();
      renderer.render(quadScene, quadCam);
      dirCanvasInfo = createCanvasTextureFromRT(renderer, encodedRT, LM_SIZE, LM_SIZE);
      if (yieldFn) await yieldFn();
    } finally {
      scene.background = prevBg;
      scene.fog = prevFog;
      renderer.setClearColor(prevClearColor, prevClearAlpha);
      renderer.setRenderTarget(prevTarget);
      renderer.autoClear = prevAutoClear;
      renderer.shadowMap.autoUpdate = prevShadowAuto;

      worldMergedMesh?.geometry?.dispose();
      elevMergedMesh?.geometry?.dispose();
      bakeDepthTarget.depthTexture.dispose();
      bakeDepthTarget.dispose();
      irrAccum.dispose();
      dirAccum.dispose();
      covRT.dispose();
      pingA.dispose();
      pingB.dispose();
      encodedRT.dispose();
      bakeCovMat.dispose();
      bakeLightMat.dispose();
      packMaskMat.dispose();
      packDirMaskMat.dispose();
      dilateMat.dispose();
      encodeRgbMat.dispose();
      encodeDirMat.dispose();
      quad.geometry.dispose();
    }

    // Bind newly baked CanvasTextures immediately
    loadedIrrTex?.dispose();
    loadedDirTex?.dispose();
    loadedIrrTex = irrCanvasInfo.tex;
    loadedDirTex = dirCanvasInfo.tex;
    sharedUniforms.uBakedLightmap.value = loadedIrrTex;
    sharedUniforms.uBakedDirMap.value = loadedDirTex;
    sharedUniforms.uLightmapReady.value = 1.0;

    // Auto-save PNGs + metadata into public/lightmaps/ sequentially with frame yields
    const elapsedSec = ((performance.now() - t0) / 1000).toFixed(2);
    let saved = false;
    if (import.meta.env?.DEV) {
      const irrBlob = await canvasToPngBlob(irrCanvasInfo.canvas);
      if (yieldFn) await yieldFn();
      const dirBlob = await canvasToPngBlob(dirCanvasInfo.canvas);
      if (yieldFn) await yieldFn();
      const metaJson = JSON.stringify({
        cacheVersion: LIGHTMAP_CACHE_VERSION,
        encoding: LIGHTMAP_ENCODING,
        layoutHash: atlasInfo.layoutHash,
        atlasSize: LM_SIZE,
        maxRange: LM_MAX_RANGE,
        chartCount: atlasInfo.chartCount,
        texelsPerMeter: Number(atlasInfo.texelsPerMeter.toFixed(2)),
        bakedAt: new Date().toISOString(),
      }, null, 2);
      // Publish metadata last. A failed image save must leave no valid new manifest.
      const [okIrr, okDir] = await Promise.all([
        irrBlob ? saveFileToDevServer('lightmap_irr.png', irrBlob, 'image/png') : Promise.resolve(false),
        dirBlob ? saveFileToDevServer('lightmap_dir.png', dirBlob, 'image/png') : Promise.resolve(false),
      ]);
      const okMeta = okIrr && okDir && await saveFileToDevServer('lightmap_meta.json', metaJson, 'application/json');
      saved = okIrr && okDir && okMeta;
    }

    statusText = saved
      ? `已烘焙并保存 (${elapsedSec}s, ${atlasInfo.chartCount} 块)`
      : `已实时烘焙 (${elapsedSec}s, ${atlasInfo.chartCount} 块)`;
    return { saved, elapsedSec };
  }

  function loadTextureAsync(url) {
    return new Promise((resolve, reject) => {
      const loader = new THREE.TextureLoader();
      loader.load(
        url,
        (tex) => {
          tex.colorSpace = THREE.NoColorSpace;
          tex.minFilter = THREE.LinearFilter;
          tex.magFilter = THREE.LinearFilter;
          tex.generateMipmaps = false;
          tex.flipY = true;
          tex.needsUpdate = true;
          resolve(tex);
        },
        undefined,
        reject,
      );
    });
  }

  async function tryLoadCachedLightmaps() {
    try {
      const base = import.meta.env.BASE_URL;
      const metaRes = await fetch(`${base}lightmaps/lightmap_meta.json`, { cache: 'no-store' });
      if (!metaRes.ok) return false;
      const meta = await metaRes.json();
      if (!isLightmapCacheCompatible(meta, atlasInfo, LM_SIZE, LM_MAX_RANGE)) return false;
      const v = encodeURIComponent(meta.bakedAt || meta.layoutHash);
      const [irrTex, dirTex] = await Promise.all([
        loadTextureAsync(`${base}lightmaps/lightmap_irr.png?v=${v}`),
        loadTextureAsync(`${base}lightmaps/lightmap_dir.png?v=${v}`),
      ]);
      if ([irrTex, dirTex].some((tex) => tex.image.width !== LM_SIZE || tex.image.height !== LM_SIZE)) {
        irrTex.dispose();
        dirTex.dispose();
        return false;
      }
      loadedIrrTex?.dispose();
      loadedDirTex?.dispose();
      loadedIrrTex = irrTex;
      loadedDirTex = dirTex;
      sharedUniforms.uBakedLightmap.value = loadedIrrTex;
      sharedUniforms.uBakedDirMap.value = loadedDirTex;
      sharedUniforms.uLightmapReady.value = 1.0;
      statusText = `已读取缓存 (${atlasInfo.chartCount} 块)`;
      return true;
    } catch {
      return false;
    }
  }

  async function initAtlasAndPatchAsync(yieldFn) {
    if (initialized) return;
    atlasInfo = await buildStaticLightmapAtlasUVAsync({
      scene,
      player,
      config,
      extraHideRoots,
      atlasSize: LM_SIZE,
      padPx: 2,
    }, yieldFn);
    patchMaterials(scene);
    initialized = true;
  }

  async function bakeStaticAtlasAsync(yieldFn, onProgress) {
    await initAtlasAndPatchAsync(yieldFn);
    if (yieldFn) await yieldFn();
    bakeDynamicDepthAtlas();
    if (yieldFn) await yieldFn();
    const loaded = await tryLoadCachedLightmaps();
    if (!loaded) {
      await bakeLightmapsOnGPU(yieldFn, onProgress);
    }
  }

  async function rebakeAndSave(yieldFn, onProgress) {
    await initAtlasAndPatchAsync(yieldFn);
    if (yieldFn) await yieldFn();
    bakeDynamicDepthAtlas();
    if (yieldFn) await yieldFn();
    return bakeLightmapsOnGPU(yieldFn, onProgress);
  }

  const chunkOpts = {
    dynamicIndices, elevLightIndex, liftBLightIndex, exitAirlockLightIndex, airlock1LightIndex,
    f1NorthAirlockLightIndex, f1SouthAirlockLightIndex, f1WellLightIndices,
  };
  const chunkMap = {
    'lm-world': buildRuntimeLightsChunk({ mode: 'lm-world', ...chunkOpts }),
    'lm-elev': buildRuntimeLightsChunk({ mode: 'lm-elev', ...chunkOpts }),
    dynamic: buildRuntimeLightsChunk({ mode: 'dynamic', ...chunkOpts }),
    player: buildRuntimeLightsChunk({ mode: 'player', ...chunkOpts }),
  };

  const patchedMaterials = new Set();

  function shouldSkipHybridPatch(mat, mode) {
    if (!(mat.isMeshStandardMaterial || mat.isMeshPhysicalMaterial || mat.isMeshPhongMaterial || mat.isMeshLambertMaterial)) {
      return true;
    }
    if (isBrightEmissive(mat, 1.2)) return true;
    // Emissive screens, signs, glass/invisible triggers, and oil decals do not need
    // baked lightmap or analytical player-OBB shadow shader injection.
    if (mat.emissiveMap && isBrightEmissive(mat, 0.4)) return true;
    if (mat.transparent && !mat.alphaMap && (mat.opacity ?? 1) <= 0.55) return true;
    if (mat.transparent && !mat.alphaTest && mat.alphaMap && mode === 'dynamic') return true;
    const ck = typeof mat.customProgramCacheKey === 'function' ? mat.customProgramCacheKey() : '';
    if (ck && ck.includes('oil-tread-stamp')) return true;
    return false;
  }

  function patchSingleMaterial(mat, mode) {
    if (!mat || patchedMaterials.has(mat)) return;
    if (mat.userData?.__hybridShadowPatched) return;
    if (shouldSkipHybridPatch(mat, mode)) return;

    patchedMaterials.add(mat);
    mat.userData = mat.userData || {};
    mat.userData.__hybridShadowPatched = true;

    const isLm = mode === 'lm-world' || mode === 'lm-elev';
    const prevOnBeforeCompile = mat.onBeforeCompile;
    const prevCacheKey = mat.customProgramCacheKey;
    mat.customProgramCacheKey = () => {
      const base = typeof prevCacheKey === 'function' ? prevCacheKey.call(mat) : '';
      return `${base}|baked-lm-v17-${mode}-${elevLightIndex}-${liftBLightIndex}-${exitAirlockLightIndex}-${airlock1LightIndex}`;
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
${isLm ? 'attribute vec2 uv1;\nvarying vec2 vLmUv;' : ''}
varying vec3 vHybridWorldPos;
varying vec3 vHybridWorldNormal;`,
        )
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
${isLm ? 'vLmUv = uv1;' : ''}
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
${isLm ? 'varying vec2 vLmUv;' : ''}
${RUNTIME_PARS}`,
        )
        .replace(
          '#include <lights_fragment_begin>',
          chunkMap[mode],
        );

      if (isLm) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <lights_fragment_end>',
          `${mode === 'lm-elev' ? LM_APPLY_END_ELEV_GLSL : LM_APPLY_END_WORLD_GLSL}
#include <lights_fragment_end>`,
        );
      }
    };
    mat.needsUpdate = true;
  }

  function patchMaterials(root) {
    if (!atlasInfo) return;
    root.traverse((obj) => {
      if (!obj.isMesh || !obj.material) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (!m) continue;
        let mode = 'dynamic';
        if (atlasInfo.elevMats.has(m)) mode = 'lm-elev';
        else if (atlasInfo.worldStaticMats.has(m)) mode = 'lm-world';
        else if (atlasInfo.playerMats.has(m)) mode = 'player';
        patchSingleMaterial(m, mode);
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

  const dynIdxUniform = sharedUniforms.uDynLightIdx.value;
  const dynPosUniforms = sharedUniforms.uDynLightPos.value;
  const dynParamUniforms = sharedUniforms.uDynLightParam.value;
  const dynDirUniforms = sharedUniforms.uDynLightDir.value;
  const dynColorUniforms = sharedUniforms.uDynLightColor.value;
  const dynConeUniforms = sharedUniforms.uDynLightCone.value;

  const candidatePool = Array.from({ length: MAX_HYBRID_LIGHTS }, () => ({
    index: 0,
    entry: null,
    score: 0,
    x: 0,
    y: 0,
    z: 0,
    range: 0,
    weight: 0,
  }));
  const activeCandidates = [];
  let staticLightPositionsSynced = false;

  function update() {
    const d = config?.getDoorOpenings?.();
    if (d) {
      const atB1 = d.elevY < 1.5;
      const atF1 = d.elevY > 12.5;
      const sCabin = atB1 ? (d.elevSouthCabinOpen ?? 0) : 0.0;
      const sLobby = atB1 ? (d.elevSouthLobbyOpen ?? 0) : 0.0;
      const nCabin = atF1 ? (d.elevNorthCabinOpen ?? 0) : 0.0;
      const nLobby = atF1 ? (d.elevNorthLobbyOpen ?? 0) : 0.0;
      const northF1Open = d.northF1SlitOpen ?? 0.0;
      const northAtB1 = (d.northY ?? 14) < 1.5;
      const northAtF1 = (d.northY ?? 14) > 12.5;
      sharedUniforms.uElevCabinSlitOpenings.value.set(sCabin, sLobby, nCabin, nLobby);
      sharedUniforms.uLiftBSlitOpenings.value.set(
        northAtB1 ? (d.liftBB1CabinOpen ?? 0) : 0.0,
        northAtB1 ? (d.liftBB1LobbyOpen ?? 0) : 0.0,
        northAtB1 ? (d.liftBB1HallOpen ?? 0) : 0.0,
        northAtF1 ? (d.liftBF1CabinOpen ?? 0) : 0.0,
      );
      sharedUniforms.uDoorSlitOpenings.value.set(d.northAirlock, d.exitAirlock, Math.min(sCabin, sLobby), northF1Open);
      sharedUniforms.uF1HallSlitOpening.value = atF1 ? (d.f1HallDoorOpen ?? 0.0) : 0.0;
    }
    if (elevLightIndex >= 0) {
      lightEntries[elevLightIndex].light.updateMatrixWorld(false);
      sharedUniforms.uElevLightWorldPos.value.setFromMatrixPosition(lightEntries[elevLightIndex].light.matrixWorld);
    }
    if (liftBLightIndex >= 0) {
      lightEntries[liftBLightIndex].light.updateMatrixWorld(false);
      sharedUniforms.uLiftBLightWorldPos.value.setFromMatrixPosition(lightEntries[liftBLightIndex].light.matrixWorld);
    }
    if (!staticLightPositionsSynced) {
      if (exitAirlockLightIndex >= 0) {
        lightEntries[exitAirlockLightIndex].light.updateMatrixWorld(false);
        sharedUniforms.uExitAirlockLightWorldPos.value.setFromMatrixPosition(lightEntries[exitAirlockLightIndex].light.matrixWorld);
      }
      if (airlock1LightIndex >= 0) {
        lightEntries[airlock1LightIndex].light.updateMatrixWorld(false);
        sharedUniforms.uAirlock1LightWorldPos.value.setFromMatrixPosition(lightEntries[airlock1LightIndex].light.matrixWorld);
      }
      staticLightPositionsSynced = true;
    }

    if (sharedUniforms.uHybridShadowEnabled.value < 0.5) return;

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

    const px = player.position.x;
    const py = player.position.y;
    const pz = player.position.z;
    const playerZone = classifyPlayerZone(player.position);
    const allowedZones = ADJACENT_ZONES[playerZone];
    activeCandidates.length = 0;

    for (let i = 0; i < lightEntries.length; i += 1) {
      const entry = lightEntries[i];
      if (entry.movingGroup) {
        entry.light.updateMatrixWorld(false);
        tmpPos.setFromMatrixPosition(entry.light.matrixWorld);
      } else {
        tmpPos.copy(entry.bakedWorldPos);
      }
      if (entry.roomZone && allowedZones && !allowedZones.has(entry.roomZone)) continue;
      const isBaked = !entry.skipStatic && !entry.isDynamicLight;
      const intensity = isBaked ? entry.bakeIntensity : (entry.light.intensity || 0);
      if (intensity <= 0.05) continue;

      const range = entry.light.distance || entry.far || 18.0;
      const maxRange = range + 2.5;
      const dx = tmpPos.x - px;
      const dy = tmpPos.y - py;
      const dz = tmpPos.z - pz;
      const distSq = dx * dx + dy * dy + dz * dz;
      if (distSq > maxRange * maxRange) continue;

      const dist = Math.sqrt(distSq);
      const t = Math.max(0, Math.min(1, ((range + 2.5) - dist) / 3.0));
      const weight = t * t * (3 - 2 * t);
      const invDist = dist > 1e-4 ? 1 / dist : 0;
      const angleCos = (
        dx * entry.bakedWorldDir.x
        + dy * entry.bakedWorldDir.y
        + dz * entry.bakedWorldDir.z
      ) * invDist;
      const coneCosWide = Math.cos(Math.min(Math.PI * 0.49, (entry.light.angle || 1.0) * 1.18));
      const coneBoost = angleCos >= coneCosWide ? 1.0 : 0.08;
      const score = (intensity / (1.0 + distSq)) * (0.25 + 0.75 * weight) * coneBoost;
      const slot = candidatePool[activeCandidates.length];
      slot.index = i;
      slot.entry = entry;
      slot.score = score;
      slot.x = tmpPos.x;
      slot.y = tmpPos.y;
      slot.z = tmpPos.z;
      slot.range = range;
      slot.weight = weight;
      activeCandidates.push(slot);
    }

    activeCandidates.sort((a, b) => b.score - a.score);
    const activeCount = Math.min(4, activeCandidates.length);
    sharedUniforms.uDynLightCount.value = activeCount;
    for (let s = 0; s < 4; s += 1) {
      if (s < activeCount) {
        const c = activeCandidates[s];
        const e = c.entry;
        const isBaked = (!e.skipStatic && !e.isDynamicLight);
        const bakedKind = !isBaked ? 0.0 : (e.isElevatorLight ? 2.0 : 1.0);
        const lCol = e.light.color;
        const useInt = isBaked ? e.bakeIntensity : (e.light.intensity || 0);
        dynIdxUniform[s] = c.index;
        dynPosUniforms[s].set(c.x, c.y, c.z, e.sourceRadius);
        dynParamUniforms[s].set(c.range, c.weight);
        dynDirUniforms[s].set(e.bakedWorldDir.x, e.bakedWorldDir.y, e.bakedWorldDir.z, bakedKind);
        dynColorUniforms[s].set(lCol.r * useInt, lCol.g * useInt, lCol.b * useInt, 1.0);
        dynConeUniforms[s].set(
          Math.cos(e.light.angle),
          Math.cos(e.light.angle * (1 - e.light.penumbra)),
          e.light.distance || 0,
          e.light.decay || 2.0,
        );
      } else {
        dynIdxUniform[s] = -1;
        dynParamUniforms[s].set(14.0, 0.0);
        dynDirUniforms[s].set(0, 1, 0, 0);
      }
    }
  }

  function setEnabled(enabled) {
    sharedUniforms.uHybridShadowEnabled.value = enabled ? 1.0 : 0.0;
  }

  function getStatus() {
    return statusText;
  }

  function dispose() {
    dynAtlasTarget.depthTexture?.dispose();
    dynAtlasTarget.dispose();
    fallbackIrrTex.dispose();
    fallbackDirTex.dispose();
    loadedIrrTex?.dispose();
    loadedDirTex?.dispose();
    opaqueDepthMat.dispose();
    for (const mat of alphaDepthMatCache.values()) {
      mat.dispose();
    }
    alphaDepthMatCache.clear();
    patchedMaterials.clear();
  }

  return {
    atlasSize: LM_SIZE,
    lightCount: lightEntries.length,
    bakeStaticAtlasAsync,
    rebakeAndSave,
    patchMaterials,
    update,
    setEnabled,
    getStatus,
    dispose,
  };
}

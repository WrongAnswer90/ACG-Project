import * as THREE from 'three';

const BLEND_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const BLEND_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D tNew;
  uniform sampler2D tOld;
  uniform float uDamp;
  varying vec2 vUv;

  void main() {
    vec4 texNew = texture2D(tNew, vUv);
    vec4 texOld = texture2D(tOld, vUv);
    gl_FragColor = mix(texNew, texOld, uDamp);
  }
`;

const COPY_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D tDiffuse;
  varying vec2 vUv;

  void main() {
    gl_FragColor = texture2D(tDiffuse, vUv);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/**
 * 可调参的时域累积动态模糊后处理：
 * - enabled: 是否启用
 * - intensity: 基础拖尾/模糊强度 [0, 0.92]
 * - speedScale: 速度响应系数 [0, 2]，>0 时静止清晰、高速/快转时自动增强模糊
 */
export function createMotionBlur(renderer, {
  enabled = true,
  intensity = 0.62,
  speedScale = 1.0,
} = {}) {
  const params = {
    enabled,
    intensity,
    speedScale,
  };

  const targetOptions = {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    type: THREE.HalfFloatType,
    depthBuffer: true,
  };

  let sceneTarget = new THREE.WebGLRenderTarget(1, 1, targetOptions);
  let accumRead = new THREE.WebGLRenderTarget(1, 1, { ...targetOptions, depthBuffer: false });
  let accumWrite = new THREE.WebGLRenderTarget(1, 1, { ...targetOptions, depthBuffer: false });
  let hasHistory = false;

  const quadGeo = new THREE.PlaneGeometry(2, 2);
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const blendMat = new THREE.ShaderMaterial({
    uniforms: {
      tNew: { value: null },
      tOld: { value: null },
      uDamp: { value: 0 },
    },
    vertexShader: BLEND_VERTEX_SHADER,
    fragmentShader: BLEND_FRAGMENT_SHADER,
    depthTest: false,
    depthWrite: false,
  });
  const blendScene = new THREE.Scene();
  blendScene.add(new THREE.Mesh(quadGeo, blendMat));

  const copyMat = new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: null },
    },
    vertexShader: BLEND_VERTEX_SHADER,
    fragmentShader: COPY_FRAGMENT_SHADER,
    depthTest: false,
    depthWrite: false,
    toneMapped: true,
  });
  const copyScene = new THREE.Scene();
  copyScene.add(new THREE.Mesh(quadGeo, copyMat));

  function setSize(width, height, pixelRatio = 1) {
    const w = Math.max(1, Math.floor(width * pixelRatio));
    const h = Math.max(1, Math.floor(height * pixelRatio));
    sceneTarget.setSize(w, h);
    accumRead.setSize(w, h);
    accumWrite.setSize(w, h);
    hasHistory = false;
  }

  function reset() {
    hasHistory = false;
  }

  function render(scene, camera, motionSpeed = 1, deltaTime = 1 / 60) {
    if (!params.enabled || params.intensity <= 0.001) {
      hasHistory = false;
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
      return;
    }

    // 1. 渲染当前帧到离屏缓冲
    renderer.setRenderTarget(sceneTarget);
    renderer.render(scene, camera);

    // 2. 根据强度与运动速度计算时域混合权重（按 60fps 归一化，帧率变化时保持一致拖尾）
    const speedFactor = params.speedScale <= 0.001
      ? 1
      : THREE.MathUtils.clamp(motionSpeed * params.speedScale, 0, 1);
    const baseDamp = THREE.MathUtils.clamp(params.intensity * speedFactor, 0, 0.94);
    const frameDamp = hasHistory ? Math.pow(baseDamp, Math.max(deltaTime * 60, 0.25)) : 0;

    blendMat.uniforms.tNew.value = sceneTarget.texture;
    blendMat.uniforms.tOld.value = accumRead.texture;
    blendMat.uniforms.uDamp.value = frameDamp;

    renderer.setRenderTarget(accumWrite);
    renderer.render(blendScene, quadCam);

    // 3. 输出到屏幕（应用 ACES 色调映射与 sRGB 色彩空间）
    copyMat.uniforms.tDiffuse.value = accumWrite.texture;
    renderer.setRenderTarget(null);
    renderer.render(copyScene, quadCam);

    const swap = accumRead;
    accumRead = accumWrite;
    accumWrite = swap;
    hasHistory = true;
  }

  function dispose() {
    sceneTarget.dispose();
    accumRead.dispose();
    accumWrite.dispose();
    quadGeo.dispose();
    blendMat.dispose();
    copyMat.dispose();
  }

  return {
    params,
    setSize,
    reset,
    render,
    dispose,
  };
}

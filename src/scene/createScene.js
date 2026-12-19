import * as THREE from 'three';

export function createScene({
  outdoorLighting = true,
  showGrid = true,
  showDefaultGround = true,
  indoorAmbientIntensity = 0.95,
  backgroundColor = 0x202a35,
  fogColor = 0x202a35,
  fogNear = 18,
  fogFar = 60,
} = {}) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(backgroundColor);
  scene.fog = new THREE.Fog(fogColor, fogNear, fogFar);

  if (outdoorLighting) {
    const ambientLight = new THREE.HemisphereLight(0xdcefff, 0x54504b, 2);
    scene.add(ambientLight);

    const sun = new THREE.DirectionalLight(0xfff0d6, 3);
    sun.position.set(16, 24, 12);
    sun.castShadow = true;
    // 覆盖完整房间和墙体，避免阴影在默认的较小范围边缘被截断。
    sun.shadow.camera.left = -22;
    sun.shadow.camera.right = 22;
    sun.shadow.camera.top = 22;
    sun.shadow.camera.bottom = -22;
    sun.shadow.camera.near = 0.5;
    sun.shadow.camera.far = 70;
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.mapSize.set(2048, 2048);
    // 小幅偏移用于缓解阴影深度比较误差，同时控制接触阴影的分离程度。
    sun.shadow.normalBias = 0.1;
    sun.shadow.bias = -0.0001;
    scene.add(sun);
  } else {
    // 正式场景的室内环境光强度。
    scene.add(new THREE.AmbientLight(0xffffff, indoorAmbientIntensity));
  }

  if (showDefaultGround) {
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(60, 60),
      new THREE.MeshStandardMaterial({ color: 0x626a72, roughness: 0.9 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);
  }

  if (showGrid) {
    const grid = new THREE.GridHelper(28, 28, 0x909aa4, 0x77818b);
    grid.position.y = 0.005;
    scene.add(grid);
  }

  return scene;
}

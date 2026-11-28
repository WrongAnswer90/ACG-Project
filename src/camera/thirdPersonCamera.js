import * as THREE from 'three';

export function createThirdPersonCamera(player, occluders = []) {
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
  const minZoomDistance = 0.8;
  const maxZoomDistance = 12;
  let zoomDistance = 6;
  const sensitivity = 0.003;
  const minPitch = THREE.MathUtils.degToRad(10);
  const maxPitch = THREE.MathUtils.degToRad(75);
  const yaw = { value: 0, target: 0, velocity: 0 };
  let orbitOffset = 0;
  const pitch = {
    value: THREE.MathUtils.degToRad(25),
    target: THREE.MathUtils.degToRad(25),
    velocity: 0,
  };
  const targetOffset = new THREE.Vector3(0, 0, 0);
  const target = player.position.clone().add(targetOffset);
  const followTarget = target.clone();
  const followVelocity = new THREE.Vector3();
  const followError = new THREE.Vector3();
  const followStep = new THREE.Vector3();
  let currentDistance = zoomDistance;
  const direction = new THREE.Vector3();
  const raycaster = new THREE.Raycaster();
  const intersections = [];
  const previousVelocity = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const shakePitch = { value: 0, target: 0, velocity: 0 };
  let shakeTime = 0;
  let shakeStrength = 0;

  function updateSpring(state, deltaTime, frequency = 25) {
    const error = state.value - state.target;
    const step = (state.velocity + frequency * error) * deltaTime;
    const decay = Math.exp(-frequency * deltaTime);
    state.value = state.target + (error + step) * decay;
    state.velocity = (state.velocity - frequency * step) * decay;
  }

  function updatePosition(deltaTime = 0) {
    target.copy(player.position).add(targetOffset);
    // 跟随点带少量滞后，吸收主角启停带来的突变。
    const frequency = 10;
    const decay = Math.exp(-frequency * deltaTime);
    followError.copy(followTarget).sub(target);
    followStep.copy(followVelocity).addScaledVector(followError, frequency).multiplyScalar(deltaTime);
    followTarget.copy(target).addScaledVector(followError, decay).addScaledVector(followStep, decay);
    followVelocity.addScaledVector(followStep, -frequency).multiplyScalar(decay);

    // 将小幅震动计入实际射线方向，镜头避障也跟随震动后的视角。
    const displayedPitch = pitch.value + shakePitch.value
      + shakeStrength * 0.0015 * Math.sin(shakeTime * 47);
    const displayedYaw = yaw.value + shakeStrength * 0.001 * Math.sin(shakeTime * 53 + 0.7);
    direction.set(
      Math.cos(displayedPitch) * Math.sin(displayedYaw),
      Math.sin(displayedPitch),
      Math.cos(displayedPitch) * Math.cos(displayedYaw),
    );
    // 从相机实际注视点向外检测，直接与墙、平台和坡面的网格相交。
    let collisionDistance = Infinity;
    raycaster.set(followTarget, direction);
    raycaster.near = 0;
    raycaster.far = maxZoomDistance;

    // 为相机近裁剪面的边角留出距离，避免镜头边缘穿过遮挡物。
    const nearHalfHeight = camera.near * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const clearance = Math.max(
      0.2,
      Math.hypot(nearHalfHeight * camera.aspect, nearHalfHeight, camera.near),
    );
    const hits = raycaster.intersectObjects(occluders, false, intersections);
    if (hits.length > 0) {
      collisionDistance = Math.max(camera.near, hits[0].distance - clearance);
    }
    intersections.length = 0;

    // 滚轮距离独立保存，墙体只限制实际距离，离开遮挡后恢复玩家选择的远近。
    const allowedDistance = Math.min(zoomDistance, collisionDistance);
    const recovery = 1 - Math.exp(-8 * deltaTime);
    currentDistance = Math.min(
      allowedDistance,
      THREE.MathUtils.lerp(currentDistance, allowedDistance, recovery),
    );
    camera.position.copy(followTarget).addScaledVector(direction, currentDistance);
    camera.lookAt(followTarget);
    camera.rotateZ(shakeStrength * 0.0018 * Math.sin(shakeTime * 37));
  }

  updatePosition();

  return {
    camera,

    get yaw() {
      return yaw.value;
    },

    get pitch() {
      return pitch.value;
    },

    get zoomDistance() {
      return zoomDistance;
    },

    updateZoom(wheelDelta) {
      zoomDistance = THREE.MathUtils.clamp(
        zoomDistance * Math.exp(THREE.MathUtils.clamp(wheelDelta, -1000, 1000) * 0.0015),
        minZoomDistance,
        maxZoomDistance,
      );
    },

    updateMotion(linearVelocity, angularVelocity, deltaTime) {
      if (deltaTime <= 0) {
        return;
      }
      forward.set(0, 0, -1).applyQuaternion(player.quaternion);
      const speedChange = (linearVelocity.x - previousVelocity.x) * forward.x
        + (linearVelocity.z - previousVelocity.z) * forward.z;
      const verticalChange = linearVelocity.y - previousVelocity.y;
      shakePitch.velocity += THREE.MathUtils.clamp(speedChange, -4, 4) * 0.08
        + THREE.MathUtils.clamp(verticalChange, -3, 3) * 0.04;
      previousVelocity.copy(linearVelocity);
      updateSpring(shakePitch, deltaTime, 14);
      shakePitch.value = THREE.MathUtils.clamp(shakePitch.value, -0.012, 0.012);
      const movement = THREE.MathUtils.clamp(
        (Math.hypot(linearVelocity.x, linearVelocity.z) + Math.abs(angularVelocity.y) * 0.5) / 2,
        0,
        1,
      );
      shakeStrength = THREE.MathUtils.damp(shakeStrength, movement, 8, deltaTime);
      shakeTime += deltaTime;
    },

    updateRotation(mouse, playerHeading, deltaTime) {
      // 车头和鼠标更新相机目标角，再由弹簧平滑实际视角。
      orbitOffset -= mouse.deltaX * sensitivity;
      yaw.target = playerHeading + orbitOffset;
      pitch.target = THREE.MathUtils.clamp(
        pitch.target + mouse.deltaY * sensitivity,
        minPitch,
        maxPitch,
      );
      updateSpring(yaw, deltaTime);
      updateSpring(pitch, deltaTime);
    },

    updatePosition,
  };
}

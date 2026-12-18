import * as THREE from 'three';
import { createRoomVisibility } from './createRoomVisibility.js';

export function createThirdPersonCamera(player, room, doorController) {
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
  const minZoomDistance = 0.8;
  const maxZoomDistance = 12;
  let zoomDistance = 6;
  const sensitivity = 0.003;
  const minPitch = THREE.MathUtils.degToRad(-30);
  const maxPitch = THREE.MathUtils.degToRad(89);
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
  const direction = new THREE.Vector3();
  const visibility = createRoomVisibility(room, doorController);
  const raycaster = new THREE.Raycaster();
  const intersections = [];
  let currentDistance = zoomDistance;
  let introActive = true;
  let introStarted = false;
  let introElapsed = 0;
  const INTRO_DURATION = 1.8;
  const INTRO_DISTANCE_OFFSET = -4.4;
  const INTRO_PITCH_OFFSET = THREE.MathUtils.degToRad(-22);
  const previousVelocity = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const shakePitch = { value: 0, target: 0, velocity: 0 };
  let shakeTime = 0;
  let shakeStrength = 0;
  let impactStrength = 0;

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
    const frequency = 12*2;
    const decay = Math.exp(-frequency * deltaTime);
    followError.copy(followTarget).sub(target);
    followStep.copy(followVelocity).addScaledVector(followError, frequency).multiplyScalar(deltaTime);
    followTarget.copy(target).addScaledVector(followError, decay).addScaledVector(followStep, decay);
    followVelocity.addScaledVector(followStep, -frequency).multiplyScalar(decay);

    // 将小幅震动计入实际视角。
    let introDistOffset = 0;
    let introPitchOffset = 0;
    if (introActive) {
      if (introStarted && deltaTime > 0) {
        introElapsed = Math.min(introElapsed + deltaTime, INTRO_DURATION);
      }
      const t = introElapsed / INTRO_DURATION;
      const easeInOut = t * t * t * (t * (t * 6 - 15) + 10);
      introDistOffset = INTRO_DISTANCE_OFFSET * (1 - easeInOut);
      introPitchOffset = INTRO_PITCH_OFFSET * (1 - easeInOut);
      if (introElapsed >= INTRO_DURATION) {
        introActive = false;
      }
    }

    const displayedPitch = pitch.value + introPitchOffset + shakePitch.value
      + (shakeStrength * 0.0015 + impactStrength * 0.012) * Math.sin(shakeTime * 47);
    const displayedYaw = yaw.value + (shakeStrength * 0.001 + impactStrength * 0.009) * Math.sin(shakeTime * 53 + 0.7);
    direction.set(
      Math.cos(displayedPitch) * Math.sin(displayedYaw),
      Math.sin(displayedPitch),
      Math.cos(displayedPitch) * Math.cos(displayedYaw),
    );
    visibility.update(player.position);
    room.group.updateMatrixWorld(true);
    const desiredDistance = Math.max(minZoomDistance, zoomDistance + introDistOffset);
    raycaster.set(followTarget, direction);
    raycaster.near = 0;
    raycaster.far = desiredDistance;
    const nearHalfHeight = camera.near * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const clearance = Math.max(0.2, Math.hypot(nearHalfHeight * camera.aspect, nearHalfHeight, camera.near));
    const visibleOccluders = room.occluders.filter(object => {
      for (let current = object; current; current = current.parent) {
        if (!current.visible) return false;
      }
      return true;
    });
    raycaster.intersectObjects(visibleOccluders, false, intersections);
    const collisionDistance = intersections.length
      ? Math.max(camera.near, intersections[0].distance - clearance)
      : Infinity;
    intersections.length = 0;
    const allowedDistance = Math.min(desiredDistance, collisionDistance);
    const recovery = 1 - Math.exp(-8 * deltaTime);
    currentDistance = introActive
      ? allowedDistance
      : Math.min(allowedDistance, THREE.MathUtils.lerp(currentDistance, allowedDistance, recovery));
    camera.position.copy(followTarget).addScaledVector(direction, currentDistance);
    camera.lookAt(followTarget);
    camera.rotateZ((shakeStrength * 0.0018 + impactStrength * 0.01) * Math.sin(shakeTime * 37));
    camera.updateMatrixWorld();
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

    startIntro() {
      introStarted = true;
    },

    updateBoostFov(active, deltaTime) {
      const targetFov = active ? 57 : 50;
      if (Math.abs(camera.fov - targetFov) < 0.02) {
        if (camera.fov !== targetFov) {
          camera.fov = targetFov;
          camera.updateProjectionMatrix();
        }
        return;
      }
      camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 6, deltaTime);
      camera.updateProjectionMatrix();
    },

    triggerImpact(strength) {
      impactStrength = Math.max(impactStrength, THREE.MathUtils.clamp(strength, 0, 1));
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
        (Math.hypot(linearVelocity.x, linearVelocity.y, linearVelocity.z)
          + Math.hypot(angularVelocity.x, angularVelocity.y, angularVelocity.z) * 0.5) / 2,
        0,
        1,
      );
      shakeStrength = THREE.MathUtils.damp(shakeStrength, movement, 8, deltaTime);
      impactStrength *= Math.exp(-5 * deltaTime);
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

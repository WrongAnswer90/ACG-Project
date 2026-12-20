import * as THREE from 'three';
import { createRoomVisibility } from './createRoomVisibility.js';

export function createThirdPersonCamera(player, room, doorController, { introDuration = 1.8, initialYaw = Math.PI } = {}) {
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
  const minZoomDistance = 0.8;
  const maxZoomDistance = 12;
  let zoomDistance = 6;
  const sensitivity = 0.003;
  const minPitch = THREE.MathUtils.degToRad(-30);
  const maxPitch = THREE.MathUtils.degToRad(89);
  const yaw = { value: initialYaw, target: initialYaw, velocity: 0 };
  let orbitOffset = initialYaw;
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
  const minFloorClearance = 0.28;
  const probeRadiusMax = 0.18;
  const worldUp = new THREE.Vector3(0, 1, 0);
  const worldFallbackUp = new THREE.Vector3(1, 0, 0);
  const camRight = new THREE.Vector3();
  const camUp = new THREE.Vector3();
  const probeEnd = new THREE.Vector3();
  const probeDir = new THREE.Vector3();
  const probeOffsets = [
    [0, 0],
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [0.707, 0.707],
    [-0.707, 0.707],
    [0.707, -0.707],
    [-0.707, -0.707],
  ];
  // 自由视角参数（长按 Space 进入，短按 Esc 退出）。
  const FREE_CAM_BASE_SPEED = 6.5;
  const FREE_CAM_MIN_SPEED = 2.0;
  const FREE_CAM_MAX_SPEED = 20.0;
  const FREE_CAM_DAMPING = 14;
  const FREE_CAM_SENSITIVITY = 0.0026;
  const FREE_CAM_MAX_PITCH = Math.PI / 2 - 0.02;
  const FREE_CAM_RETURN_DURATION = 0.65;
  let freeCamActive = false;
  let freeCamYaw = 0;
  let freeCamPitch = 0;
  let freeCamSpeed = FREE_CAM_BASE_SPEED;
  let waitSpaceRelease = false;
  let returnActive = false;
  let returnElapsed = 0;
  const returnStartPos = new THREE.Vector3();
  const returnStartQuat = new THREE.Quaternion();
  const returnTargetPos = new THREE.Vector3();
  const returnTargetQuat = new THREE.Quaternion();
  const freeCamPosition = new THREE.Vector3();
  const freeCamVelocity = new THREE.Vector3();
  const freeCamDesiredVelocity = new THREE.Vector3();
  const freeCamForward = new THREE.Vector3();
  const freeCamRight = new THREE.Vector3();
  const freeCamLookDir = new THREE.Vector3();
  const freeCamEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  let currentDistance = zoomDistance;
  let introActive = true;
  let introStarted = false;
  let introElapsed = 0;
  const INTRO_DURATION = introDuration;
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
    visibility.update(player.position, false);
    room.group.updateMatrixWorld(true);
    const desiredDistance = Math.max(minZoomDistance, zoomDistance + introDistOffset);
    const nearHalfHeight = camera.near * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const clearance = Math.max(0.32, Math.hypot(nearHalfHeight * camera.aspect, nearHalfHeight, camera.near));
    const floorClearance = Math.max(clearance, minFloorClearance);
    const probeRadius = Math.min(probeRadiusMax, clearance * 0.65);
    const visibleOccluders = room.occluders.filter(object => {
      for (let current = object; current; current = current.parent) {
        if (!current.visible) return false;
      }
      return true;
    });

    // 构建与视线方向正交的探针基向量，使用 5 射线束避免穿入二楼细梁/护栏与立柱。
    const upRef = Math.abs(direction.y) > 0.99 ? worldFallbackUp : worldUp;
    camRight.crossVectors(upRef, direction).normalize();
    camUp.crossVectors(direction, camRight).normalize();

    let collisionDistance = Infinity;
    for (const [ox, oy] of probeOffsets) {
      probeEnd.copy(followTarget)
        .addScaledVector(direction, desiredDistance)
        .addScaledVector(camRight, ox * probeRadius)
        .addScaledVector(camUp, oy * probeRadius);
      probeDir.subVectors(probeEnd, followTarget);
      const probeLen = probeDir.length();
      if (probeLen <= 1e-5) continue;
      probeDir.divideScalar(probeLen);
      raycaster.set(followTarget, probeDir);
      raycaster.near = 0;
      raycaster.far = probeLen;
      intersections.length = 0;
      raycaster.intersectObjects(visibleOccluders, false, intersections);
      if (intersections.length) {
        const hitDist = intersections[0].distance * probeDir.dot(direction);
        collisionDistance = Math.min(collisionDistance, Math.max(camera.near, hitDist - clearance));
      }
    }
    intersections.length = 0;

    // 地面防下沉保护（自动适配 F1 y = 14.0 与坑底 y = -1.8，避免下沉穿地）。
    const dynamicFloorY = followTarget.y > 10.0 ? 14.0 : (followTarget.y < -0.2 ? -1.8 : 0.0);
    const safeFloorY = dynamicFloorY + floorClearance;
    if (direction.y < -1e-4 && followTarget.y > safeFloorY) {
      const groundDistance = (followTarget.y - safeFloorY) / -direction.y;
      collisionDistance = Math.min(collisionDistance, Math.max(camera.near, groundDistance));
    }

    const allowedDistance = Math.min(desiredDistance, collisionDistance);
    const recovery = 1 - Math.exp(-8 * deltaTime);
    currentDistance = introActive
      ? allowedDistance
      : Math.min(allowedDistance, THREE.MathUtils.lerp(currentDistance, allowedDistance, recovery));
    camera.position.copy(followTarget).addScaledVector(direction, currentDistance);
    if (camera.position.y < safeFloorY) {
      camera.position.y = safeFloorY;
    }
    camera.lookAt(followTarget);
    camera.rotateZ((shakeStrength * 0.0018 + impactStrength * 0.01) * Math.sin(shakeTime * 37));
    if (returnActive) {
      returnElapsed = Math.min(FREE_CAM_RETURN_DURATION, returnElapsed + Math.max(deltaTime, 0));
      const t = returnElapsed / FREE_CAM_RETURN_DURATION;
      const ease = t * t * t * (t * (t * 6 - 15) + 10);
      returnTargetPos.copy(camera.position);
      returnTargetQuat.copy(camera.quaternion);
      camera.position.lerpVectors(returnStartPos, returnTargetPos, ease);
      camera.quaternion.slerpQuaternions(returnStartQuat, returnTargetQuat, ease);
      if (returnElapsed >= FREE_CAM_RETURN_DURATION) {
        returnActive = false;
      }
    }
    camera.updateMatrixWorld();
  }

  updatePosition();

  return {
    camera,

    get yaw() {
      return freeCamActive ? freeCamYaw : yaw.value;
    },

    get pitch() {
      return freeCamActive ? freeCamPitch : pitch.value;
    },

    get zoomDistance() {
      return zoomDistance;
    },

    get freeCamActive() {
      return freeCamActive;
    },

    get freeCamSpeed() {
      return freeCamSpeed;
    },

    enterFreeCam({ requireSpaceRelease = true } = {}) {
      if (freeCamActive) return;
      returnActive = false;
      returnElapsed = 0;
      freeCamPosition.copy(camera.position);
      camera.getWorldDirection(freeCamLookDir);
      freeCamPitch = Math.asin(THREE.MathUtils.clamp(freeCamLookDir.y, -0.999, 0.999));
      freeCamYaw = Math.atan2(-freeCamLookDir.x, -freeCamLookDir.z);
      freeCamVelocity.set(0, 0, 0);
      waitSpaceRelease = requireSpaceRelease;
      freeCamActive = true;
      freeCamEuler.set(freeCamPitch, freeCamYaw, 0, 'YXZ');
      camera.quaternion.setFromEuler(freeCamEuler);
      camera.position.copy(freeCamPosition);
      camera.updateMatrixWorld();
    },

    exitFreeCam() {
      if (!freeCamActive) return;
      returnStartPos.copy(camera.position);
      returnStartQuat.copy(camera.quaternion);
      freeCamActive = false;
      freeCamVelocity.set(0, 0, 0);
      waitSpaceRelease = false;
      returnActive = true;
      returnElapsed = 0;
      camera.rotation.order = 'XYZ';
    },

    updateFreeCam(input, deltaTime) {
      if (!freeCamActive) return;
      freeCamYaw -= input.mouse.deltaX * FREE_CAM_SENSITIVITY;
      freeCamPitch = THREE.MathUtils.clamp(
        freeCamPitch - input.mouse.deltaY * FREE_CAM_SENSITIVITY,
        -FREE_CAM_MAX_PITCH,
        FREE_CAM_MAX_PITCH,
      );
      if (input.mouse.wheelDelta !== 0) {
        freeCamSpeed = THREE.MathUtils.clamp(
          freeCamSpeed * Math.exp(-THREE.MathUtils.clamp(input.mouse.wheelDelta, -600, 600) * 0.001),
          FREE_CAM_MIN_SPEED,
          FREE_CAM_MAX_SPEED,
        );
      }
      if (waitSpaceRelease && !input.isPressed('Space')) {
        waitSpaceRelease = false;
      }

      freeCamForward.set(-Math.sin(freeCamYaw), 0, -Math.cos(freeCamYaw));
      freeCamRight.set(Math.cos(freeCamYaw), 0, -Math.sin(freeCamYaw));
      const moveForward = (input.isPressed('KeyW') ? 1 : 0) - (input.isPressed('KeyS') ? 1 : 0);
      const moveRight = (input.isPressed('KeyD') ? 1 : 0) - (input.isPressed('KeyA') ? 1 : 0);
      const moveUp = ((!waitSpaceRelease && input.isPressed('Space')) ? 1 : 0)
        - ((input.isPressed('ShiftLeft') || input.isPressed('ShiftRight')) ? 1 : 0);

      freeCamDesiredVelocity.set(0, moveUp, 0)
        .addScaledVector(freeCamForward, moveForward)
        .addScaledVector(freeCamRight, moveRight);
      if (freeCamDesiredVelocity.lengthSq() > 1) {
        freeCamDesiredVelocity.normalize();
      }
      freeCamDesiredVelocity.multiplyScalar(freeCamSpeed);

      const dampAlpha = 1 - Math.exp(-FREE_CAM_DAMPING * Math.max(deltaTime, 0));
      freeCamVelocity.lerp(freeCamDesiredVelocity, dampAlpha);
      freeCamPosition.addScaledVector(freeCamVelocity, Math.max(deltaTime, 0));

      freeCamEuler.set(freeCamPitch, freeCamYaw, 0, 'YXZ');
      camera.position.copy(freeCamPosition);
      camera.quaternion.setFromEuler(freeCamEuler);
      visibility.update(camera.position, true);
      camera.updateMatrixWorld();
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

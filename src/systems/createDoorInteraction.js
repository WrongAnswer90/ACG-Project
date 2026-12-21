import * as THREE from 'three';

// 自动转向的角速度，单位为弧度每秒。
const TURN_SPEED = 2;
// 转动超过此角度后等待，单位为弧度。
const WAIT_ANGLE = THREE.MathUtils.degToRad(30);
// 大角度转向后的等待时间，单位为秒。
const TURN_WAIT = 0.1;
// 前进停止时，人物中心与按钮的水平距离，单位为米。
const BUTTON_DISTANCE = 1.1;
// 接近目标距离时的物理位置误差，单位为米。
const DISTANCE_TOLERANCE = 0.01;
// 自动前进速度，单位为米每秒。
const MOVE_SPEED = 1;
// 指尖与按钮表面的接触容差，单位为米。
const CONTACT_TOLERANCE = 0.025;
// 按钮按下和弹回的时长，单位为秒。
const BUTTON_PRESS_TIME = 0.15;
// 按钮按下的深度，单位为米。
const BUTTON_PRESS_DEPTH = 0.025;

export function createDoorInteraction(player, physics, doorController, { onComplete } = {}) {
  let action = null;
  const buttonPosition = new THREE.Vector3();
  const shoulderPosition = new THREE.Vector3();
  const fingerBox = new THREE.Box3();
  const buttonBox = new THREE.Box3();

  function stop() {
    if (!action) return;
    action.button.cap.position[action.pressAxis] = action.capRest;
    const velocity = physics.playerBody.linvel();
    const angular = physics.playerBody.angvel();
    physics.playerBody.setLinvel({ x: 0, y: velocity.y, z: 0 }, true);
    physics.playerBody.setAngvel({ x: angular.x, y: 0, z: angular.z }, true);
    action = null;
  }

  function start(door, button, face) {
    button.object.getWorldPosition(buttonPosition);
    player.updateWorldMatrix(true, true);
    const shoulder = player.getObjectByName(`${button.hand}-shoulder-pitch`);
    shoulder.getWorldPosition(shoulderPosition);
    const position = physics.playerBody.translation();
    const rotation = physics.playerBody.rotation();
    const yaw = Math.atan2(2 * (rotation.w * rotation.y + rotation.x * rotation.z),
      1 - 2 * (rotation.y * rotation.y + rotation.z * rotation.z));
    const shoulderOffset = Math.hypot(shoulderPosition.x - position.x, shoulderPosition.z - position.z);
    const distance = Math.hypot(buttonPosition.x - position.x, buttonPosition.z - position.z);
    const facingYaw = Math.atan2(position.x - buttonPosition.x, position.z - buttonPosition.z);
    const side = button.hand === 'left' ? -1 : 1;
    const targetYaw = facingYaw + side * Math.asin(Math.min(shoulderOffset / Math.max(distance, 0.001), 1));
    const angle = Math.atan2(Math.sin(targetYaw - yaw), Math.cos(targetYaw - yaw));
    const pressAxis = button.pressAxis ?? 'x';
    const pressSign = button.pressSign ?? face;
    action = { door, button, face, pressSign, targetYaw, turnAngle: Math.abs(angle), phase: 'turn', timer: 0,
      moveStallTimer: 0, lastMoveDist: Infinity, pressTimer: 0,
      pressAxis, capRest: button.cap.position[pressAxis] };
  }

  function update(deltaTime) {
    if (!action) return;
    const body = physics.playerBody;
    const position = body.translation();
    const rotation = body.rotation();
    const yaw = Math.atan2(2 * (rotation.w * rotation.y + rotation.x * rotation.z),
      1 - 2 * (rotation.y * rotation.y + rotation.z * rotation.z));
    const velocity = body.linvel();
    const angular = body.angvel();
    let turn = 0;
    let speedX = 0;
    let speedZ = 0;
    if (action.phase === 'turn') {
      const difference = Math.atan2(Math.sin(action.targetYaw - yaw), Math.cos(action.targetYaw - yaw));
      if (Math.abs(difference) <= TURN_SPEED * deltaTime) {
        action.phase = action.turnAngle > WAIT_ANGLE ? 'wait' : 'move';
        action.timer = 0;
      } else {
        turn = Math.sign(difference) * TURN_SPEED;
      }
    } else if (action.phase === 'wait') {
      action.timer += deltaTime;
      if (action.timer >= TURN_WAIT) action.phase = 'move';
    } else if (action.phase === 'move') {
      action.button.object.getWorldPosition(buttonPosition);
      const dx = buttonPosition.x - position.x;
      const dz = buttonPosition.z - position.z;
      const distance = Math.hypot(dx, dz);
      if (distance <= BUTTON_DISTANCE + DISTANCE_TOLERANCE) {
        action.phase = 'press';
        action.pressTimer = 0;
      } else {
        if (action.lastMoveDist - distance < 0.004) {
          action.moveStallTimer += deltaTime;
        } else {
          action.moveStallTimer = 0;
        }
        action.lastMoveDist = distance;
        if (action.moveStallTimer >= 0.45) {
          action.phase = 'press';
          action.pressTimer = 0;
        } else {
          const forwardX = -Math.sin(yaw);
          const forwardZ = -Math.cos(yaw);
          const forwardDistance = dx * forwardX + dz * forwardZ;
          const lateralDistance = dx * forwardZ - dz * forwardX;
          const remaining = forwardDistance - Math.sqrt(Math.max(0,
            BUTTON_DISTANCE * BUTTON_DISTANCE - lateralDistance * lateralDistance));
          const speed = Math.min(MOVE_SPEED, Math.max(0, remaining) / deltaTime);
          speedX = forwardX * speed;
          speedZ = forwardZ * speed;
        }
      }
    } else if (action.phase === 'press') {
      action.pressTimer += deltaTime;
    } else if (action.phase === 'button') {
      action.timer += deltaTime;
      const progress = Math.min(action.timer / BUTTON_PRESS_TIME, 1);
      action.button.cap.position[action.pressAxis] = action.capRest - action.pressSign * BUTTON_PRESS_DEPTH * progress;
      if (progress >= 1) action.phase = 'return';
    } else if (action.phase === 'return') {
      action.timer = Math.max(0, action.timer - deltaTime);
      action.button.cap.position[action.pressAxis] = action.capRest - action.pressSign * BUTTON_PRESS_DEPTH * action.timer / BUTTON_PRESS_TIME;
    }
    body.setLinvel({ x: speedX, y: velocity.y, z: speedZ }, true);
    body.setAngvel({ x: angular.x, y: turn, z: angular.z }, true);
  }

  function finishIfReached() {
    if (!action) return;
    if (action.phase === 'return' && !player.userData.isButtonPressActive() && action.timer === 0) {
      const completedDoor = action.door;
      stop();
      onComplete?.(completedDoor);
      return;
    }
    if (action.phase !== 'press') return;
    player.updateWorldMatrix(true, true);
    action.button.cap.updateWorldMatrix(true, false);
    buttonBox.setFromObject(action.button.cap);
    let reached = false;
    for (const finger of [-1, 1]) {
      const tip = player.getObjectByName(`${action.button.hand}-finger-${finger}-tip`);
      fingerBox.setFromObject(tip).expandByScalar(CONTACT_TOLERANCE);
      if (fingerBox.intersectsBox(buttonBox)) {
        reached = true;
        break;
      }
    }
    if (!reached && (player.userData.isButtonPressAtMaxReach?.() || action.pressTimer >= 0.75)) {
      reached = true;
    }
    if (reached) {
      doorController.interact(action.door);
      action.phase = 'button';
      action.timer = 0;
    }
  }

  return {
    start, update, stop, finishIfReached,
    get active() { return action !== null; },
    get looking() { return action !== null && action.phase !== 'return'; },
    get pressing() { return action?.phase === 'press' || action?.phase === 'button'; },
    get hand() { return action?.button.hand; },
    get target() { return action?.button.object ?? null; },
  };
}

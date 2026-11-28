const ROLLOVER_UP_THRESHOLD = Math.cos(70 * Math.PI / 180);
const ROLLOVER_DURATION = 1.5;

export function createDeathDetector(physics) {
  let rolloverTime = 0;

  return {
    update(deltaTime) {
      const rotation = physics.playerBody.rotation();
      // 车身局部上方向与世界上方向的点积，不受车头朝向影响。
      const upY = 1 - 2 * (rotation.x * rotation.x + rotation.z * rotation.z);
      if (upY >= ROLLOVER_UP_THRESHOLD) {
        rolloverTime = 0;
        return null;
      }

      const supported = physics.hasPlayerGroundContact();
      rolloverTime = supported ? rolloverTime + deltaTime : 0;
      return rolloverTime + 1e-8 >= ROLLOVER_DURATION ? 'rollover' : null;
    },
  };
}

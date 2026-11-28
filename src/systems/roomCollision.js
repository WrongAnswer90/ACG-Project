import * as THREE from 'three';

// 以旋转后的矩形底盘尺寸约束主角，沿墙的移动可以继续。
export function createRoomCollision(bounds) {
  return {
    resolve(position, collider, yaw) {
      const halfWidth = Math.abs(Math.cos(yaw)) * collider.halfWidth
        + Math.abs(Math.sin(yaw)) * collider.halfDepth;
      const halfDepth = Math.abs(Math.sin(yaw)) * collider.halfWidth
        + Math.abs(Math.cos(yaw)) * collider.halfDepth;

      position.x = THREE.MathUtils.clamp(
        position.x,
        bounds.minX + halfWidth,
        bounds.maxX - halfWidth,
      );
      position.z = THREE.MathUtils.clamp(
        position.z,
        bounds.minZ + halfDepth,
        bounds.maxZ - halfDepth,
      );
    },
  };
}

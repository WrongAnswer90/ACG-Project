import * as THREE from 'three';

/**
 * 创建沿 Y 轴、以原点为中心的空心金属直管。
 * radius 为外半径，wallThickness 为管壁厚度，length 为长度。
 */
export function createPipe({
  radius = 0.3,
  wallThickness = 0.06,
  length = 3,
} = {}) {
  const dimensions = [radius, wallThickness, length];
  if (!dimensions.every((value) => Number.isFinite(value) && value > 0)) {
    throw new RangeError('管道尺寸必须是大于零的有限数值。');
  }
  if (wallThickness >= radius) {
    throw new RangeError('管壁厚度必须小于外半径。');
  }

  const innerRadius = radius - wallThickness;
  const halfLength = length / 2;

  // 将管壁截面旋转一周，生成外壁、内壁和两端的环形端面。
  const profile = [
    new THREE.Vector2(innerRadius, -halfLength),
    new THREE.Vector2(radius, -halfLength),
    new THREE.Vector2(radius, halfLength),
    new THREE.Vector2(innerRadius, halfLength),
    new THREE.Vector2(innerRadius, -halfLength),
  ];
  const geometry = new THREE.LatheGeometry(profile, 48);
  // 分离三角形顶点，使端面与管壁之间保持清晰的边缘。
  const flatGeometry = geometry.toNonIndexed();
  geometry.dispose();
  flatGeometry.computeVertexNormals();

  const material = new THREE.MeshStandardMaterial({
    color: 0x9aa3aa,
    metalness: 1,
    roughness: 0.25,
  });

  const pipe = new THREE.Mesh(flatGeometry, material);
  pipe.name = 'pipe';
  pipe.castShadow = true;
  pipe.receiveShadow = true;
  return pipe;
}

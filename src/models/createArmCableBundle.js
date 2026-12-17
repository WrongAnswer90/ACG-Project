import * as THREE from 'three';

export function createArmCableBundle(parent, name, side, guides, { minDist = 0.61, maxDist = 1.09 } = {}) {
  const group = new THREE.Group();
  group.name = `${name}-cable-bundle`;
  parent.add(group);
  const colors = [0x22272b, 0x974238, 0xc9a54d, 0x447d95, 0xb9b7a7];
  const wires = colors.map((color, index) => {
    const material = new THREE.MeshStandardMaterial({ color, roughness: 0.72, metalness: 0.1 });
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    mesh.name = `${name}-bundle-wire-${index}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return { mesh, index, offset: (index - 2) * 0.013, radius: index === 0 ? 0.0075 : 0.0052 };
  });
  const previousPoints = [];

  function update() {
    group.updateWorldMatrix(true, false);
    const points = guides.map(({ object, position }) => {
      const point = object.localToWorld(new THREE.Vector3(...position));
      return group.worldToLocal(point);
    });
    const moved = points.some((point, index) => !previousPoints[index]
      || point.distanceToSquared(previousPoints[index]) > 1e-10);
    if (!moved) {
      return;
    }

    const baseDist = points[0].distanceTo(points[1]);
    // 拉紧度：收回时 tension=0（外拱大弧），伸直时 tension=1（几乎绷紧拉直）
    const tension = THREE.MathUtils.clamp((baseDist - minDist) / Math.max(maxDist - minDist, 0.01), 0, 1);
    const slack = THREE.MathUtils.lerp(0.145, 0.016, Math.pow(tension, 0.75));
    const tangentLen = Math.min(baseDist * 0.34, 0.22);

    for (const { mesh, index, offset, radius } of wires) {
      const p0 = guides[0].object.localToWorld(new THREE.Vector3(
        guides[0].position[0],
        guides[0].position[1],
        guides[0].position[2] + offset,
      ));
      const p3 = guides[1].object.localToWorld(new THREE.Vector3(
        guides[1].position[0],
        guides[1].position[1],
        guides[1].position[2] + offset,
      ));
      group.worldToLocal(p0);
      group.worldToLocal(p3);

      // 沿两端连线方向并向外侧偏移，形成顺滑的单一松紧弧线，避免乱扭交叉
      const dir = p3.clone().sub(p0).normalize();
      const wireSlack = slack + (index - 2) * 0.004 * (1 - tension * 0.7);
      const p1 = p0.clone()
        .addScaledVector(dir, tangentLen)
        .add(new THREE.Vector3(side * wireSlack, 0, 0));
      const p2 = p3.clone()
        .addScaledVector(dir, -tangentLen)
        .add(new THREE.Vector3(side * wireSlack, 0, 0));

      const curve = new THREE.CubicBezierCurve3(p0, p1, p2, p3);
      const geometry = new THREE.TubeGeometry(curve, 48, radius, 10, false);
      mesh.geometry.dispose();
      mesh.geometry = geometry;
    }
    previousPoints.splice(0, previousPoints.length, ...points);
  }

  return { update };
}

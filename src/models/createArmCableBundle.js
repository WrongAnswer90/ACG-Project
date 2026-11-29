import * as THREE from 'three';

export function createArmCableBundle(parent, name, side, guides) {
  const group = new THREE.Group();
  group.name = `${name}-cable-bundle`;
  parent.add(group);
  const colors = [0x22272b, 0x974238, 0xc9a54d, 0x447d95, 0xb9b7a7];
  const wires = colors.map((color, index) => {
    const material = new THREE.MeshStandardMaterial({ color, roughness: 0.65 });
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    mesh.name = `${name}-bundle-wire-${index}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return { mesh, index, offset: (index - 2) * 0.014, radius: index === 0 ? 0.007 : 0.005 };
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
    for (const { mesh, index, offset, radius } of wires) {
      const wirePoints = guides.map(({ object, position }) => {
        const point = new THREE.Vector3(...position);
        point.z += offset;
        object.localToWorld(point);
        return group.worldToLocal(point);
      });
      const curve = new THREE.CatmullRomCurve3(wirePoints, false, 'centripetal');
      curve.arcLengthDivisions = 384;
      const wireCurve = new THREE.Curve();
      wireCurve.arcLengthDivisions = 384;
      wireCurve.getPoint = (t, target = new THREE.Vector3()) => {
        curve.getPoint(t, target);
        // 波形以线束两端之间的相对位置为参数，伸缩时波长随线束一起变化。
        const envelope = Math.sin(Math.PI * t) ** 2;
        const phase = index * 1.37;
        target.x += side * envelope * (0.035 + 0.018 * Math.sin(t * Math.PI * 4 + phase));
        target.z += envelope * (
          0.024 * Math.sin(t * Math.PI * 4 + phase)
          + 0.012 * Math.cos(t * Math.PI * 6 + phase * 0.7)
        );
        return target;
      };
      const geometry = new THREE.TubeGeometry(wireCurve, 144, radius, 10, false);
      mesh.geometry.dispose();
      mesh.geometry = geometry;
    }
    previousPoints.splice(0, previousPoints.length, ...points);
  }

  return { update };
}

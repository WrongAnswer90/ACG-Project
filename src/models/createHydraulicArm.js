import * as THREE from 'three';
import { createBoxGeometryWithWorldUV, createSocketRivetGeometry } from './createPbrMaterial.js';

export function createHydraulicArm({ name, length, travel, radius, side = 1, materials }) {
  const group = new THREE.Group();
  group.name = `${name}-hydraulic`;
  const slider = new THREE.Group();
  slider.name = name;
  group.add(slider);

  const upperLength = length * 0.9;
  const innerLength = length + travel - upperLength + 0.01;
  const armWidth = radius * 1;
  const armDepth = radius * 2;
  const innerScale = 0.8;

  function mesh(parent, meshName, geometry, material, y, x = 0, z = 0) {
    const object = new THREE.Mesh(geometry, material);
    object.name = meshName;
    object.position.set(x, y, z);
    object.castShadow = true;
    object.receiveShadow = true;
    parent.add(object);
    return object;
  }

  mesh(group, `${name}-upper-barrel`,
    createBoxGeometryWithWorldUV(armWidth, upperLength, armDepth, 0.36),
    materials.arm ?? materials.body, -upperLength / 2);

  const rivetGeometry = createSocketRivetGeometry(0.0075, 0.0036, 0.0055, 16);
  const rivetMat = materials.rivet ?? materials.dark;
  for (const ry of [-0.045, -upperLength + 0.045]) {
    for (const rz of [-armDepth * 0.28, armDepth * 0.28]) {
      const rivet = mesh(group, `${name}-rivet-${ry}-${rz}`,
        rivetGeometry, rivetMat, ry, side * (armWidth / 2 + 0.002), rz);
      rivet.rotation.z = side < 0 ? Math.PI / 2 : -Math.PI / 2;
    }
  }

  mesh(slider, `${name}-lower-barrel`,
    createBoxGeometryWithWorldUV(armWidth * innerScale, innerLength, armDepth * innerScale, 0.5),
    materials.trim, -length + innerLength / 2);

  const end = new THREE.Group();
  end.name = `${name}-end`;
  end.position.y = -length;
  slider.add(end);

  function setExtension(value) {
    slider.position.y = -travel * value / 100;
  }
  return { group, slider, end, setExtension };
}

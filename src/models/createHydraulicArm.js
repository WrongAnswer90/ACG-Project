import * as THREE from 'three';

export function createHydraulicArm({ name, length, travel, radius, materials }) {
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

  function mesh(parent, meshName, geometry, material, y) {
    const object = new THREE.Mesh(geometry, material);
    object.name = meshName;
    object.position.y = y;
    object.castShadow = true;
    object.receiveShadow = true;
    parent.add(object);
    return object;
  }

  mesh(group, `${name}-upper-barrel`,
    new THREE.BoxGeometry(armWidth, upperLength, armDepth), materials.body, -upperLength / 2);
  mesh(slider, `${name}-lower-barrel`,
    new THREE.BoxGeometry(armWidth * innerScale, innerLength, armDepth * innerScale),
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

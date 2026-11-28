import * as THREE from 'three';

// 电线入口采用带侧壁和深色背板的凹槽，遮住内部活塞杆。
function createBarrelGeometry(radius, length, windowY, windowAngles) {
  const innerRadius = radius - 0.012;
  const windowHalfAngle = 0.19;
  const windowHalfHeight = 0.022;
  const windowBounds = windowAngles.map(angle => {
    const edges = [angle - windowHalfAngle, angle + windowHalfAngle]
      .map(edge => Math.cos(edge) * radius);
    return { side: Math.sign(Math.sin(angle)), minZ: Math.min(...edges), maxZ: Math.max(...edges) };
  });
  const angles = Array.from({ length: 65 }, (_, index) => index * Math.PI * 2 / 64);
  for (const angle of windowAngles) {
    angles.push(angle - windowHalfAngle, angle + windowHalfAngle);
  }
  // 内壁开口沿同一前后边界贯通，留出平行走线所需的完整通道。
  for (const bounds of windowBounds) {
    for (const z of [bounds.minZ, bounds.maxZ]) {
      angles.push(THREE.MathUtils.euclideanModulo(
        Math.atan2(bounds.side * Math.sqrt(innerRadius ** 2 - z ** 2), z), Math.PI * 2));
    }
  }
  angles.sort((a, b) => a - b);
  const heights = [-length / 2, windowY - windowHalfHeight, windowY + windowHalfHeight, length / 2];
  const positions = [];
  const normals = [];

  function point(r, y, angle) {
    return new THREE.Vector3(Math.sin(angle) * r, y, Math.cos(angle) * r);
  }

  function pocketPoint(y, angle) {
    const vertex = point(radius, y, angle);
    vertex.x -= Math.sign(vertex.x) * 0.026;
    return vertex;
  }

  function quad(a, b, c, d, radial = 0) {
    const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    for (const vertex of [a, b, c, a, c, d]) {
      vertex.toArray(positions, positions.length);
      if (radial) {
        const magnitude = Math.hypot(vertex.x, vertex.z);
        normals.push(radial * vertex.x / magnitude, 0, radial * vertex.z / magnitude);
      } else {
        normal.toArray(normals, normals.length);
      }
    }
  }

  for (let index = 0; index < angles.length - 1; index += 1) {
    const start = angles[index];
    const end = angles[index + 1];
    const inWindow = windowAngles.some(angle => Math.abs((start + end) / 2 - angle) < windowHalfAngle);
    const middleAngle = (start + end) / 2;
    const innerZ = Math.cos(middleAngle) * innerRadius;
    const inInnerWindow = windowBounds.some(bounds => Math.sign(Math.sin(middleAngle)) === bounds.side
      && innerZ > bounds.minZ && innerZ < bounds.maxZ);
    for (let row = 0; row < heights.length - 1; row += 1) {
      const bottom = heights[row];
      const top = heights[row + 1];
      if (!(inWindow && row === 1)) {
        quad(point(radius, bottom, start), point(radius, bottom, end),
          point(radius, top, end), point(radius, top, start), 1);
      }
      if (!(inInnerWindow && row === 1)) {
        quad(point(innerRadius, bottom, end), point(innerRadius, bottom, start),
          point(innerRadius, top, start), point(innerRadius, top, end), -1);
      }
    }
    for (const [y, upper] of [[-length / 2, false], [length / 2, true]]) {
      const corners = [point(radius, y, start), point(innerRadius, y, start),
        point(innerRadius, y, end), point(radius, y, end)];
      if (upper) {
        corners.reverse();
      }
      quad(...corners);
    }
    if (inWindow) {
      for (const [y, upper] of [[windowY - windowHalfHeight, false], [windowY + windowHalfHeight, true]]) {
        const corners = [point(radius, y, start), pocketPoint(y, start),
          pocketPoint(y, end), point(radius, y, end)];
        if (!upper) {
          corners.reverse();
        }
        quad(...corners);
      }
    }
  }
  for (const angle of windowAngles) {
    for (const side of [-1, 1]) {
      const edge = angle + side * windowHalfAngle;
      const bottom = windowY - windowHalfHeight;
      const top = windowY + windowHalfHeight;
      const corners = [point(radius, bottom, edge), pocketPoint(bottom, edge),
        pocketPoint(top, edge), point(radius, top, edge)];
      if (side > 0) {
        corners.reverse();
      }
      quad(...corners);
    }
  }
  const shellVertexCount = positions.length / 3;
  for (let index = 0; index < angles.length - 1; index += 1) {
    const start = angles[index];
    const end = angles[index + 1];
    if (windowAngles.some(angle => Math.abs((start + end) / 2 - angle) < windowHalfAngle)) {
      quad(pocketPoint(windowY - windowHalfHeight, start),
        pocketPoint(windowY - windowHalfHeight, end),
        pocketPoint(windowY + windowHalfHeight, end),
        pocketPoint(windowY + windowHalfHeight, start));
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.addGroup(0, shellVertexCount, 0);
  geometry.addGroup(shellVertexCount, positions.length / 3 - shellVertexCount, 1);
  return geometry;
}

export function createHydraulicArm({ name, length, travel, radius, side, materials }) {
  const group = new THREE.Group();
  group.name = `${name}-hydraulic`;
  const slider = new THREE.Group();
  slider.name = name;
  group.add(slider);
  const upperLength = length * 0.48;
  const lowerLength = length * 0.34;
  const lowerRadius = radius * 0.92;
  const upperCenter = -upperLength / 2;
  const lowerCenter = -length + lowerLength / 2;
  const upperWindowY = -upperLength / 2 + 0.03;
  const lowerWindowY = lowerLength / 2 - 0.025;
  const wireOffsets = [-0.018, 0.018];
  const upperWindowAngles = wireOffsets.map(z => THREE.MathUtils.euclideanModulo(
    Math.atan2(side * Math.sqrt(radius ** 2 - z ** 2), z), Math.PI * 2));
  const lowerWindowAngles = wireOffsets.map(z => THREE.MathUtils.euclideanModulo(
    Math.atan2(side * Math.sqrt(lowerRadius ** 2 - z ** 2), z), Math.PI * 2));
  const steel = new THREE.MeshStandardMaterial({ color: 0xe2e8ee, metalness: 0.88, roughness: 0.23 });
  const wireMaterial = new THREE.MeshStandardMaterial({ color: 0x171b20, roughness: 0.76 });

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
    createBarrelGeometry(radius, upperLength, upperWindowY, upperWindowAngles),
    [materials.body, materials.dark], upperCenter);
  mesh(slider, `${name}-lower-barrel`,
    createBarrelGeometry(lowerRadius, lowerLength, lowerWindowY, lowerWindowAngles),
    [materials.body, materials.dark], lowerCenter);
  // 活塞杆保持固定尺寸，向套筒内部滑入，末端始终插入下筒。
  const rodBottom = -length + lowerLength * 0.7;
  const rodLength = travel + upperLength * 0.7;
  mesh(slider, `${name}-piston`, new THREE.CylinderGeometry(radius * 0.48, radius * 0.48, rodLength, 32),
    steel, rodBottom + rodLength / 2);
  for (const [parent, r, y] of [
    [group, radius, -upperLength + 0.008],
    [slider, lowerRadius, -length + lowerLength - 0.008],
  ]) {
    const collar = new THREE.Mesh(new THREE.TorusGeometry(r - 0.004, 0.007, 8, 40), materials.dark);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = y;
    collar.castShadow = true;
    collar.receiveShadow = true;
    parent.add(collar);
  }

  const end = new THREE.Group();
  end.name = `${name}-end`;
  end.position.y = -length;
  slider.add(end);
  // 两根线共用同一条侧面轮廓，只沿前后方向错开，保持并行。
  const wires = wireOffsets.map((offset, index) => {
    const startY = upperCenter + upperWindowY;
    const endY = lowerCenter + lowerWindowY;

    function point(radial, y) {
      return new THREE.Vector3(side * Math.sqrt(radial ** 2 - offset ** 2), y, offset);
    }

    function createWireCurve(extension) {
      const lastY = endY - extension;
      const upperInside = point(radius - 0.017, startY + 0.006);
      const lowerInside = point(lowerRadius - 0.017, lastY - 0.006);
      const curve = new THREE.Curve();
      curve.arcLengthDivisions = 512;
      // 五次平滑函数使整条线的位置、切线和曲率连续，入口过渡尺度固定。
      curve.getPoint = (t, target = new THREE.Vector3()) => {
        target.copy(upperInside).lerp(lowerInside, t);
        const upperRise = THREE.MathUtils.smootherstep(startY + 0.006 - target.y, 0, 0.040);
        const lowerRise = THREE.MathUtils.smootherstep(target.y - lastY + 0.006, 0, 0.040);
        target.x += side * 0.045 * upperRise * lowerRise;
        return target;
      };
      return curve;
    }

    const tube = mesh(group, `${name}-wire-${index}`,
      new THREE.TubeGeometry(createWireCurve(0), 160, 0.004, 12, false), wireMaterial, 0);

    function update(extension) {
      const geometry = new THREE.TubeGeometry(createWireCurve(extension), 160, 0.004, 12, false);
      tube.geometry.dispose();
      tube.geometry = geometry;
    }
    return { update };
  });

  function setExtension(value) {
    const extension = travel * value / 100;
    slider.position.y = -extension;
    for (const wire of wires) wire.update(extension);
  }
  return { group, slider, end, setExtension };
}

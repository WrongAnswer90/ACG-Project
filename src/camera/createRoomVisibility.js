import * as THREE from 'three';

// 墙面透明度与颜色可在这里调整。
const MIN_OPACITY = 0.3;
const WALL_COLOR = 0xffe9a1;
const OPEN_DISTANCE = 0.01;

export function createRoomVisibility(room, doorController) {
  const walls = room.walls ?? [];
  const doors = doorController.doors;
  const groups = new Map();
  const meshStates = new Map();
  const hiddenFaceMaterial = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });

  function getGroup(id) {
    if (!groups.has(id)) groups.set(id, { walls: [], objects: [] });
    return groups.get(id);
  }

  function prepare(mesh, isWall, roomId) {
    if (meshStates.has(mesh)) return;
    const original = mesh.material;
    let faded;
    let surface;
    if (isWall) {
      const surfaceMaterial = new THREE.MeshBasicMaterial({
        color: WALL_COLOR, opacity: MIN_OPACITY, transparent: true,
        depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
        forceSinglePass: true,
        stencilWrite: true, stencilRef: 1,
        stencilFunc: THREE.NotEqualStencilFunc,
        stencilZPass: THREE.ReplaceStencilOp,
      });
      const size = mesh.geometry.parameters;
      const alongX = size.width < size.depth;
      surface = new THREE.Mesh(
        new THREE.PlaneGeometry(alongX ? size.depth : size.width, size.height),
        surfaceMaterial,
      );
      surface.name = `${mesh.name}-transparent-surface`;
      if (alongX) surface.rotation.y = Math.PI / 2;
      const axis = alongX ? 'x' : 'z';
      const center = room.roomCenters[roomId][alongX ? 0 : 2];
      const outward = Math.sign(mesh.position[axis] - center);
      surface.position[axis] = outward * (alongX ? size.width : size.depth) / 2;
      surface.visible = false;
      surface.frustumCulled = false;
      mesh.add(surface);
      // 保留实体墙参与阴影绘制，透明画面只绘制一张墙面。
      faded = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    } else {
      const clone = material => {
        const copy = material.clone();
        copy.transparent = true;
        copy.depthWrite = false;
        return copy;
      };
      faded = Array.isArray(original) ? original.map(clone) : clone(original);
    }
    meshStates.set(mesh, { original, faded, surface, castShadow: mesh.castShadow });
  }

  for (const wall of walls) {
    wall.wallId ??= wall.mesh.name;
    getGroup(wall.wallId).walls.push(wall);
    prepare(wall.mesh, true, wall.roomId);
    wall.mesh.traverse(object => {
      if (object !== wall.mesh && object.isMesh && object !== meshStates.get(wall.mesh).surface) {
        prepare(object, false);
      }
    });
    for (const attachment of wall.attachments) {
      getGroup(wall.wallId).objects.push(attachment);
      attachment.traverse(object => { if (object.isMesh) prepare(object, false); });
    }
  }
  const wallsByName = new Map(walls.map(wall => [wall.mesh.name, wall.mesh]));
  const junctions = walls.flatMap(({ mesh }) => {
    const junction = mesh.userData.junction;
    if (!junction) return [];
    const divider = wallsByName.get(junction.dividerName);
    if (!divider) return [];
    const state = meshStates.get(mesh);
    const materials = Array(6).fill(state.original);
    materials[junction.faceIndex] = hiddenFaceMaterial;
    return [{ mesh, divider, materials }];
  });
  for (const door of doors) {
    for (const id of door.wallIds ?? []) getGroup(id).objects.push(door.leaf);
    prepare(door.leaf, false);
  }
  if (room.accessGate) {
    getGroup(room.accessGateWallId).objects.push(room.accessGate);
    prepare(room.accessGate, false);
  }

  function update(playerPosition, camera) {
    const connected = new Set([room.getRoomId ? room.getRoomId(playerPosition) : 'test']);
    let changed = true;
    while (changed) {
      changed = false;
      for (const door of doors) {
        if (!door.roomIds || door.slide <= OPEN_DISTANCE) continue;
        if (door.roomIds.some(id => connected.has(id))) {
          for (const id of door.roomIds) {
            if (!connected.has(id)) {
              connected.add(id);
              changed = true;
            }
          }
        }
      }
    }
    for (const wall of walls) wall.mesh.visible = connected.has(wall.roomId);
    for (const item of room.roomObjects ?? []) item.object.visible = connected.has(item.roomId);
    for (const door of doors) door.leaf.visible = !door.roomIds || door.roomIds.some(id => connected.has(id));
    if (room.accessGate) room.accessGate.visible = connected.has('hall');

    const opacityByMesh = new Map();
    for (const group of groups.values()) {
      let opacity = 1;
      for (const wall of group.walls) {
        if (!wall.mesh.visible) continue;
        const size = wall.mesh.geometry.parameters;
        const axis = size.width < size.depth ? 'x' : 'z';
        const wallPlane = wall.mesh.position[axis] + meshStates.get(wall.mesh).surface.position[axis];
        const cameraSide = camera.position[axis] - wallPlane;
        const playerSide = playerPosition[axis] - wallPlane;
        if (cameraSide * playerSide < 0) {
          opacity = MIN_OPACITY;
          break;
        }
      }
      for (const wall of group.walls) {
        if (!wall.mesh.visible) continue;
        wall.mesh.traverse(object => {
          if (object.isMesh && meshStates.has(object)) {
            opacityByMesh.set(object, Math.min(opacityByMesh.get(object) ?? 1, opacity));
          }
        });
      }
      for (const object of group.objects) {
        if (!object.visible) continue;
        object.traverse(child => {
          if (child.isMesh && meshStates.has(child)) {
            opacityByMesh.set(child, Math.min(opacityByMesh.get(child) ?? 1, opacity));
          }
        });
      }
    }

    for (const [mesh, state] of meshStates) {
      const opacity = opacityByMesh.get(mesh) ?? 1;
      if (state.surface) state.surface.visible = opacity < 0.999;
      if (opacity >= 0.999) {
        mesh.material = state.original;
        mesh.castShadow = state.castShadow;
        continue;
      }
      mesh.material = state.faded;
      mesh.castShadow = state.castShadow;
      if (state.surface) {
        state.surface.material.opacity = opacity;
        continue;
      }
      for (const material of Array.isArray(state.faded) ? state.faded : [state.faded]) {
        material.opacity = opacity;
      }
    }
    for (const { mesh, divider, materials } of junctions) {
      if (mesh.visible && mesh.material === meshStates.get(mesh).original &&
          !divider.visible) {
        mesh.material = materials;
      }
    }
  }

  function dispose() {
    hiddenFaceMaterial.dispose();
    for (const { faded, surface } of meshStates.values()) {
      for (const material of Array.isArray(faded) ? faded : [faded]) material.dispose();
      if (surface) {
        surface.geometry.dispose();
        surface.material.dispose();
        surface.removeFromParent();
      }
    }
  }
  return { update, dispose };
}

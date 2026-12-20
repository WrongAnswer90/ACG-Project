const OPEN_DISTANCE = 0.01;

export function createRoomVisibility(room, doorController) {
  function update(playerPosition, freeCamActive = false) {
    if (typeof room.updatePortalVisibility === 'function') {
      room.updatePortalVisibility(playerPosition, freeCamActive);
      return;
    }
    const connected = new Set([room.getRoomId ? room.getRoomId(playerPosition) : 'test']);
    let changed = true;
    while (changed) {
      changed = false;
      for (const door of doorController.doors) {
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
    for (const wall of room.walls ?? []) wall.mesh.visible = connected.has(wall.roomId);
    for (const item of room.roomObjects ?? []) item.object.visible = connected.has(item.roomId);
    for (const door of doorController.doors) {
      door.leaf.visible = !door.roomIds || door.roomIds.some(id => connected.has(id));
    }
    if (room.accessGate) room.accessGate.visible = connected.has('hall');
  }

  return { update };
}

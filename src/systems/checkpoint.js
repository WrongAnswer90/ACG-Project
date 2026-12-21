import { F1_DOCK, F1_Y } from '../scene/f1Layout.js';

const STORAGE_KEY = 'acg.checkpoint';
const VERSION = 1;
const ID = 'f1-elevator-a-dock';
const pickups = ['bay-battery-near', 'puzzle-pit-battery-nw', 'puzzle-pit-battery-sw'];
const doorTravel = {
  'north-blast-gate-1-pivot': 2.18, 'north-blast-gate-2-pivot': 2.18,
  'puzzle-drawbridge-pivot': 1.52,
  'puzzle-exit-gate-1-pivot': 2.18, 'puzzle-exit-gate-2-pivot': 2,
  'f1-airlock-gate-elev-pivot': 2, 'f1-airlock-gate-hall-pivot': 2,
  'f1-airlock-gate-elev-north-pivot': 2, 'f1-airlock-gate-hall-north-pivot': 2,
  'b1-north-airlock-gate-elev-pivot': 2, 'b1-north-airlock-gate-hall-pivot': 2,
};

export function captureCheckpoint(room, controller, body, power, maxPower, batteryCount) {
  const { x, y, z } = body.translation();
  const q = body.rotation();
  return {
    version: VERSION, checkpoint: ID, position: { x, y, z },
    rotation: { x: q.x, y: q.y, z: q.z, w: q.w },
    power, maxPower, batteryCount,
    collectedIds: room.pickups.filter(p => p.collected).map(p => p.id),
    doors: controller.captureDoors(), puzzle: room.capturePuzzle(),
  };
}

function within(n, min = 0, max = 1) {
  return Number.isFinite(n) && n >= min && n <= max;
}

function validPuzzle(p) {
  if (!p || !['A', 'B'].includes(p.activeLift)) return false;
  const { liftA: a, liftB: b, airlocks, platform, fence } = p;
  return a && b && [a.floor, a.targetFloor].every(f => ['F1', 'B1'].includes(f))
    && ['idle', 'closing', 'moving', 'opening'].includes(a.phase)
    && ['idle', 'closing', 'moving', 'opening', 'returning'].includes(b.phase)
    && [a.time, b.time].every(t => within(t, 0, 60))
    && [a.y, a.startY, a.targetY, b.y].every(y => within(y, 0, F1_Y))
    && (b.floor === undefined || ['F1', 'B1'].includes(b.floor))
    && (b.targetFloor === undefined || ['F1', 'B1'].includes(b.targetFloor))
    && (b.startY === undefined || within(b.startY, 0, F1_Y))
    && (b.targetY === undefined || within(b.targetY, 0, F1_Y))
    && (b.south === undefined || within(b.south))
    && (b.north === undefined || within(b.north))
    && (b.southTarget === undefined || within(b.southTarget))
    && (b.northTarget === undefined || within(b.northTarget))
    && [a.north, a.south, a.northTarget, a.southTarget, b.door, b.target, platform?.progress].every(v => within(v))
    && within(platform.hold, 0, 2)
    && ['B1', 'F1', 'F1North'].every(k => ['idle', 'open-outer', 'exit-airlock', 'enter-elevator'].includes(airlocks?.[k]))
    && (airlocks?.B1North === undefined || ['idle', 'open-outer', 'exit-airlock', 'enter-elevator'].includes(airlocks.B1North))
    && Number.isInteger(fence?.hits) && within(fence.hits, 0, 3)
    && Array.isArray(fence.dents) && fence.dents.length === Math.min(fence.hits, 2)
    && fence.dents.every(d => within(d?.radiusZ, 0.1, 2) && within(d.radiusY, 0.1, 2)
      && ['hitY', 'hitZ', 'targetDepth', 'curDepth', 'vibAmp', 'vibPhase'].every(k => Number.isFinite(d[k])));
}

export function validCheckpoint(data) {
  if (data?.version !== VERSION || data.checkpoint !== ID) return false;
  const { position: p, rotation: q, power, maxPower, collectedIds, batteryCount, doors } = data;
  return Boolean(p && q && within(p.x, F1_DOCK.x - 0.15, F1_DOCK.x + 0.15)
    && within(p.z, F1_DOCK.z - 0.15, F1_DOCK.z + 0.15) && within(p.y, F1_Y + 0.45, F1_Y + 0.85)
    && [q.x, q.y, q.z, q.w].every(Number.isFinite) && Math.abs(Math.hypot(q.x, q.y, q.z, q.w) - 1) < 0.001
    && maxPower === 100 && within(power, 0, maxPower) && power > 0
    && Array.isArray(collectedIds) && collectedIds.every(id => pickups.includes(id))
    && new Set(collectedIds).size === collectedIds.length
    && Number.isInteger(batteryCount) && within(batteryCount, 0, collectedIds.length)
    && Object.entries(doorTravel).every(([name, max]) => {
      const door = doors?.[name];
      return door && typeof door.paused === 'boolean' && within(door.motionTime, 0, 60)
        && [door.slide, door.targetSlide, door.motionStart].every(v => within(v, 0, max + 1e-6));
    }) && validPuzzle(data.puzzle));
}

export function readCheckpoint(storage) {
  try {
    const data = JSON.parse((storage ?? globalThis.localStorage).getItem(STORAGE_KEY));
    return validCheckpoint(data) ? data : null;
  } catch {
    return null;
  }
}

export function saveCheckpoint(data, storage) {
  if (!validCheckpoint(data)) return false;
  try {
    (storage ?? globalThis.localStorage).setItem(STORAGE_KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

// Restore into a newly built room, before the first physics step.
export function restoreCheckpoint(data, room, controller, physics, player) {
  controller.restoreDoors(data.doors);
  room.restorePuzzle(data.puzzle);
  for (const pickup of room.pickups) {
    if (!data.collectedIds.includes(pickup.id)) continue;
    pickup.collected = true;
    pickup.removePhysics?.();
    pickup.object.removeFromParent();
  }
  physics.playerBody.setTranslation(data.position, true);
  physics.playerBody.setRotation(data.rotation, true);
  player.position.copy(data.position);
  player.quaternion.copy(data.rotation);
  physics.syncPlayerColliders();
}

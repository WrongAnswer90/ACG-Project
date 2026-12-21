import { MathUtils } from 'three';

export const F1_Y = 14.0;
export const F1_W = 30.0;
export const F1_D = 28.0;
export const F1_H = 10.5;
export const F1_MAX_Z = -50.82;
export const F1_DOCK = Object.freeze({ x: 7.65, y: F1_Y, z: F1_MAX_Z - 1.72 });
export const F1_MIN_Z = F1_MAX_Z - F1_D;
export const F1_MID_Z = (F1_MIN_Z + F1_MAX_Z) / 2;
export const F1_AIRLOCK_D = 4.58;
export const NORTH_CABIN_Z = -87.42;
export const B1_CABIN_Z = -42.22;
export const CABIN_W = 8.4;
export const CABIN_D = 8.0;
export const CABIN_H = 4.6;
export const B1_NORTH_AIRLOCK_START_Z = NORTH_CABIN_Z - CABIN_D / 2; // -91.42
export const B1_NORTH_AIRLOCK_END_Z = B1_NORTH_AIRLOCK_START_Z - F1_AIRLOCK_D; // -96.00
export const MACHINERY_SOUTH_Z = B1_NORTH_AIRLOCK_END_Z; // -96.00
export const MACHINERY_Z_OFFSET = MACHINERY_SOUTH_Z - (-13.58); // -82.42
export const MACHINERY_NORTH_Z = -44.58 + MACHINERY_Z_OFFSET; // -127.00
export const F1_HEMISPHERE = 1.25;
export const F1_AMBIENT = 0.75;
export const B1_AMBIENT = 0.22;

export function isInF1Hall({ x, z }) {
  return Math.abs(x) <= F1_W / 2 && z >= F1_MIN_Z && z <= F1_MAX_Z;
}

export function isInF1Airlock({ x, z }) {
  return Math.abs(x) <= 3.25 && (
    (z > F1_MAX_Z && z <= F1_MAX_Z + F1_AIRLOCK_D + 0.14)
    || (z < F1_MIN_Z && z >= F1_MIN_Z - F1_AIRLOCK_D - 0.14)
  );
}

export function isInB1NorthAirlock({ x, z, y }) {
  return (y === undefined || y < 5.5)
    && Math.abs(x) <= 3.25
    && z <= B1_NORTH_AIRLOCK_START_Z + 0.14
    && z >= B1_NORTH_AIRLOCK_END_Z - 0.14;
}

export function isInMachineryHall({ x, z, y }) {
  return (y === undefined || y < 14.5)
    && Math.abs(x) <= 17.2
    && z < B1_NORTH_AIRLOCK_END_Z + 0.2
    && z >= MACHINERY_NORTH_Z - 0.4;
}

export function isInCabin({ x, z }, cz, margin = 0) {
  return Math.abs(x) <= CABIN_W / 2 + margin && Math.abs(z - cz) <= CABIN_D / 2 + margin;
}

/**
 * Computes F1 ambient/fog blend [0..1].
 * When `portalState` is provided and the player is inside a lift cabin,
 * closed doors cut off F1 ambient light leakage into the cabin.
 */
export function f1LightBlend(pos, portalState = null) {
  if (!pos) return 0;
  if (isInF1Hall(pos)) return MathUtils.smoothstep(pos.y, 4, 12.5);
  if (isInF1Airlock(pos)) return MathUtils.smoothstep(pos.y, 4, 12.5);
  const inNorth = isInCabin(pos, NORTH_CABIN_Z, 0.1);
  const inSouth = isInCabin(pos, B1_CABIN_Z, 0.1);
  if (!inNorth && !inSouth) return 0;
  const base = MathUtils.smoothstep(pos.y, 4, 12.5);
  if (!portalState) return base;
  if (inNorth) {
    const cabinOpen = MathUtils.clamp(portalState.northSouthOpen ?? 0, 0, 1);
    const lobbyOpen = MathUtils.clamp((portalState.northElevDoorOpen ?? 0) / 1.8, 0, 1);
    return base * Math.min(cabinOpen, lobbyOpen);
  }
  const cabinOpen = MathUtils.clamp(portalState.elevNorthOpen ?? 0, 0, 1);
  const lobbyOpen = MathUtils.clamp((portalState.f1ElevDoorOpen ?? 0) / 1.8, 0, 1);
  return base * Math.min(cabinOpen, lobbyOpen);
}


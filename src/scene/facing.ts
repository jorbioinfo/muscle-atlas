import type { Box3, Vector3 } from 'three';

/**
 * Turning the camera to a muscle picked from search or the highlight list. Azimuths follow
 * THREE.Spherical's theta around the orbit target: 0 = in front of the body (+z), π/2 = the
 * subject's left (+x).
 */

/** The turns tried, relative to the current azimuth: stay, a quarter round either way, half round. */
export const TURNS: readonly number[] = [0, Math.PI / 2, -Math.PI / 2, Math.PI];

/**
 * Pure: the turns worth trying for a selection. One side: all of TURNS. Both sides (a search
 * pick): only staying or the half turn, so the view faces the front or the back and shows both;
 * a quarter turn would show one side and hide the other behind the body.
 */
export function turnsFor(bothSides: boolean): number[] {
  return bothSides ? [0, Math.PI] : [...TURNS];
}

/** Keep the current view while it shows at least this share of what the best turn would show. */
export const KEEP_SHARE = 0.6;

/**
 * A turn must show at least this many pickable pixels of the selection in the 128×96 probe
 * (about 0.3 % of it); less is a glimpse (e.g. the floor of the mouth, seen only from below) and
 * not worth swinging the view round for.
 */
export const MIN_SEEN = 40;

/**
 * Pure: the azimuth to ease the orbit to, or null to keep the view. `visible[i]` is how much of
 * the selection (pickable pixels) is seen after `turns[i]`, and `turns[0]` must be 0 (stay). The
 * view is kept when no turn shows MIN_SEEN pixels, or when it already shows KEEP_SHARE of the
 * best; otherwise the best turn wins (the earlier one on a tie). The result is written next to
 * `current`, so a tween to it goes the short way round.
 */
export function chooseAzimuth(current: number, turns: readonly number[], visible: readonly number[]): number | null {
  let best = 0;
  for (let i = 1; i < turns.length; i++) if ((visible[i] ?? 0) > (visible[best] ?? 0)) best = i;
  const top = visible[best] ?? 0;
  if (top < MIN_SEEN || (visible[0] ?? 0) >= KEEP_SHARE * top) return null;
  return current + turns[best]!;
}

/** Front and back views tipped towards the same anatomical side. */
export function theatreFacing(bias: number, seen: readonly number[]): number {
  const back = Math.PI - bias;
  return chooseAzimuth(bias, [0, back - bias], seen) ?? bias;
}

/** Distance that fits every corner of a world-space box in both dimensions of the stage. */
export function theatreFitDistance(box: Box3, aim: Vector3, theta: number, phi: number, fov: number, aspect: number): number {
  const sinTheta = Math.sin(theta);
  const cosTheta = Math.cos(theta);
  const sinPhi = Math.sin(phi);
  const cosPhi = Math.cos(phi);
  const vertical = 0.82 * Math.tan(fov * Math.PI / 360);
  const horizontal = vertical * aspect;
  let distance = 0;
  for (let i = 0; i < 8; i++) {
    const x = (i & 1 ? box.max.x : box.min.x) - aim.x;
    const y = (i & 2 ? box.max.y : box.min.y) - aim.y;
    const z = (i & 4 ? box.max.z : box.min.z) - aim.z;
    const radial = x * sinTheta + z * cosTheta;
    const towardsCamera = radial * sinPhi + y * cosPhi;
    const right = x * cosTheta - z * sinTheta;
    const up = y * sinPhi - radial * cosPhi;
    distance = Math.max(distance, towardsCamera + Math.max(Math.abs(right) / horizontal, Math.abs(up) / vertical));
  }
  return distance;
}

/** Pure: a polar angle (from straight up) kept within a sensible band around the horizon for a turned view. */
export function sensiblePolar(phi: number): number {
  const lo = (55 * Math.PI) / 180;
  const hi = (115 * Math.PI) / 180;
  return Math.min(hi, Math.max(lo, phi));
}

/**
 * Pure: `angle` moved by whole turns to lie within π of `from`, so a tween from `from` to it goes
 * the short way round (a half turn exactly may go either way).
 */
export function unwrapAngle(angle: number, from: number): number {
  const TAU = 2 * Math.PI;
  const d = (((angle - from) % TAU) + TAU) % TAU; // 0 ≤ d < 2π
  return from + (d > Math.PI ? d - TAU : d);
}

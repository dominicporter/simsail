import type { BoatSpec } from '../physics/boatSpec';
import type { BoatState } from '../physics/boat';

/** Anything that can say how high the bottom (or an obstacle) is at a point, m above sea level. */
export interface Seabed {
  heightAt(east: number, north: number): number;
}

/** Points checked along each hull; close enough that a 3 m wide pier can't pass between them. */
const POINTS_PER_HULL = 6;

/**
 * The shallowest point under the hulls: the highest seabed or structure under
 * points spread along each hull, m (negative is below sea level).
 */
export function groundUnderHulls(seabed: Seabed, spec: BoatSpec, east: number, north: number, heading: number): number {
  const sinH = Math.sin(heading);
  const cosH = Math.cos(heading);
  const halfLength = spec.hull.lwl / 2;
  const halfSpacing = spec.hull.count > 1 ? spec.hull.spacing / 2 : 0;
  let highest = -Infinity;
  for (let k = 0; k < POINTS_PER_HULL; k++) {
    const x = -halfLength + (2 * halfLength * k) / (POINTS_PER_HULL - 1);
    for (const y of halfSpacing ? [halfSpacing, -halfSpacing] : [0]) {
      highest = Math.max(highest, seabed.heightAt(east + x * sinH + y * cosH, north + x * cosH - y * sinH));
    }
  }
  return highest;
}

/**
 * Stop the boat where the water is shallower than its draft or it meets a
 * harbour wall. A move that takes it into shallower water is cancelled and
 * the boat brought to rest; a move towards deeper water is allowed, so it can
 * be sailed or blown off.
 * @returns the state to use and whether the boat is aground
 */
export function applyGrounding(
  seabed: Seabed,
  spec: BoatSpec,
  previous: BoatState,
  next: BoatState,
): { state: BoatState; aground: boolean } {
  const ground = groundUnderHulls(seabed, spec, next.east, next.north, next.heading);
  if (ground <= -spec.draft) return { state: next, aground: false };
  const before = groundUnderHulls(seabed, spec, previous.east, previous.north, previous.heading);
  if (ground < before) return { state: next, aground: true };
  return {
    state: { ...next, east: previous.east, north: previous.north, heading: previous.heading, u: 0, v: 0, r: 0 },
    aground: true,
  };
}

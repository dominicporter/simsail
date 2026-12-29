import type { BoatSpec } from '../physics/boatSpec';
import type { BoatState } from '../physics/boat';
import type { Terrain } from './terrain';

/**
 * The shallowest point under the hulls: the highest terrain beneath the bow
 * and stern of each hull, m (negative is below sea level).
 */
export function groundUnderHulls(terrain: Terrain, spec: BoatSpec, east: number, north: number, heading: number): number {
  const sinH = Math.sin(heading);
  const cosH = Math.cos(heading);
  const halfLength = spec.hull.lwl / 2;
  const halfSpacing = spec.hull.count > 1 ? spec.hull.spacing / 2 : 0;
  let highest = -Infinity;
  for (const x of [halfLength, -halfLength]) {
    for (const y of [halfSpacing, -halfSpacing]) {
      highest = Math.max(highest, terrain.heightAt(east + x * sinH + y * cosH, north + x * cosH - y * sinH));
    }
  }
  return highest;
}

/**
 * Stop the boat where the water is shallower than its draft. A move that
 * takes it into shallower water is cancelled and the boat brought to rest;
 * a move towards deeper water is allowed, so it can be sailed or blown off.
 * @returns the state to use and whether the boat is aground
 */
export function applyGrounding(
  terrain: Terrain,
  spec: BoatSpec,
  previous: BoatState,
  next: BoatState,
): { state: BoatState; aground: boolean } {
  const ground = groundUnderHulls(terrain, spec, next.east, next.north, next.heading);
  if (ground <= -spec.draft) return { state: next, aground: false };
  const before = groundUnderHulls(terrain, spec, previous.east, previous.north, previous.heading);
  if (ground < before) return { state: next, aground: true };
  return {
    state: { ...next, east: previous.east, north: previous.north, heading: previous.heading, u: 0, v: 0, r: 0 },
    aground: true,
  };
}

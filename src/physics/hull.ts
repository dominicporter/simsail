import { GRAVITY, NU_SEAWATER, RHO_SEAWATER } from './units';

export interface HullSpec {
  /** Number of hulls: 1 for a monohull, 2 for a catamaran. */
  count: number;
  /** Waterline length, m. */
  lwl: number;
  /** Waterline beam of each hull, m. */
  waterlineBeam: number;
  /** Draft of the canoe body without keels, m. */
  canoeDraft: number;
  /** Distance between hull centrelines, m. */
  spacing: number;
  /** Form factor (1 + k) on friction, including interference between the hulls. */
  formFactor: number;
  /**
   * Residuary (wave-making) resistance as a fraction of the boat's weight,
   * tabulated against Froude number.
   */
  residuaryResistance: ReadonlyArray<readonly [froude: number, fractionOfWeight: number]>;
  /** Cross-flow drag coefficient of the hull sides, used for yaw damping. */
  crossFlowDrag: number;
}

/** ITTC-1957 model–ship correlation line. */
export function frictionCoefficient(reynolds: number): number {
  const re = Math.max(reynolds, 1e5);
  const logTerm = Math.log10(re) - 2;
  return 0.075 / (logTerm * logTerm);
}

export function froudeNumber(speed: number, lwl: number): number {
  return Math.abs(speed) / Math.sqrt(GRAVITY * lwl);
}

/** Denny–Mumford wetted surface estimate for one hull carrying `displacementKg`. */
export function wettedArea(hull: HullSpec, displacementKg: number): number {
  const volume = displacementKg / RHO_SEAWATER;
  return 1.7 * hull.lwl * hull.canoeDraft + volume / hull.canoeDraft;
}

export function residuaryFraction(hull: HullSpec, froude: number): number {
  const table = hull.residuaryResistance;
  const first = table[0];
  const last = table[table.length - 1];
  if (!first || !last) return 0;
  if (froude <= first[0]) return first[1] * (froude / first[0]) ** 2;
  if (froude >= last[0]) return last[1];
  for (let i = 1; i < table.length; i++) {
    const hi = table[i]!;
    const lo = table[i - 1]!;
    if (froude <= hi[0]) {
      const t = (froude - lo[0]) / (hi[0] - lo[0]);
      return lo[1] + t * (hi[1] - lo[1]);
    }
  }
  return last[1];
}

export interface HullResistance {
  friction: number;
  residuary: number;
  total: number;
}

/**
 * Resistance to forward motion, newtons (always positive).
 *
 * @param hullsImmersed how many hulls are in the water; between 1 and 2 on a
 *   catamaran while the windward hull is lifting
 */
export function hullResistance(
  hull: HullSpec,
  displacementKg: number,
  speed: number,
  hullsImmersed: number = hull.count,
): HullResistance {
  const v = Math.abs(speed);
  const perHullDisplacement = displacementKg / hullsImmersed;
  const area = hullsImmersed * wettedArea(hull, perHullDisplacement);
  const reynolds = (v * hull.lwl) / NU_SEAWATER;
  const friction = 0.5 * RHO_SEAWATER * area * v * v * frictionCoefficient(reynolds) * hull.formFactor;
  const residuary = displacementKg * GRAVITY * residuaryFraction(hull, froudeNumber(v, hull.lwl));
  return { friction, residuary, total: friction + residuary };
}

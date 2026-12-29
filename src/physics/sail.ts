import { foilCoefficients, type FoilSection } from './foil';
import { DEG, RHO_AIR, wrapPi } from './units';

export interface SailSpec {
  name: string;
  /** Area when fully hoisted, m². */
  area: number;
  /** Centre of effort of the full sail: metres forward of the CG, and metres above the waterline. */
  centreOfEffort: { x: number; z: number };
  /** Height of the foot above the waterline. A smaller sail's centre of effort drops towards it. */
  footHeight: number;
  /**
   * Slab reefs, deepest last. Each gives the fraction of full area and of full
   * height left. Empty for a sail that is roller furled instead.
   */
  reefs: ReadonlyArray<{ area: number; height: number }>;
  /** Angle of the boom (or jib clew) off the centreline with the sheet fully trimmed, radians. */
  minSheetAngle: number;
  /** Angle with the sheet fully eased, where shrouds or spreaders stop it, radians. */
  maxSheetAngle: number;
  section: FoilSection;
}

export interface SailForce {
  /** Force in body axes, newtons. */
  fx: number;
  fy: number;
  /** Boom or clew angle off the centreline, radians, positive = to starboard. */
  sheetAngle: number;
  /** Angle between the apparent wind and the sail chord, radians. */
  angleOfAttack: number;
  /** True when the sail is too eased to fill and is flapping. */
  luffing: boolean;
  cl: number;
  cd: number;
}

/** Below this angle of attack the luff collapses and the sail flaps. */
const LUFF_ANGLE = 4 * DEG;
/** Extra drag from a flapping sail. */
const FLOGGING_DRAG = 0.04;

export const NO_SAIL_FORCE: SailForce = {
  fx: 0,
  fy: 0,
  sheetAngle: 0,
  angleOfAttack: 0,
  luffing: false,
  cl: 0,
  cd: 0,
};

/** Fraction of lift a roller-furled sail loses when fully rolled away, because its shape gets baggy. */
export const FURLED_SHAPE_LOSS = 0.2;

/**
 * Aerodynamic force from one sail.
 *
 * The sheet only limits how far the sail can swing out. A sail always lies on
 * the leeward side and swings out until the sheet stops it, so the angle of
 * attack is the apparent wind angle minus the sheet angle. Ease too far and
 * the sail lines up with the wind and flaps.
 *
 * @param areaFraction fraction of the full area that is set and drawing (after hoist, reefing, furling and blanketing)
 * @param sheet 0 (fully trimmed) to 1 (fully eased)
 * @param awa apparent wind angle, radians, positive = from starboard
 * @param aws apparent wind speed, m/s
 * @param heel heel angle, radians
 * @param efficiency multiplier on lift for a poorly shaped sail
 * @param heldSide if set, the sail is held out on this side (+1 starboard, -1 port)
 *   whichever side the wind comes from: a backed sail when the wind is on that side
 */
export function sailForce(
  spec: SailSpec,
  areaFraction: number,
  sheet: number,
  awa: number,
  aws: number,
  heel: number,
  efficiency = 1,
  heldSide?: number,
): SailForce {
  if (areaFraction <= 0) return NO_SAIL_FORCE;

  const sheetLimit = spec.minSheetAngle + sheet * (spec.maxSheetAngle - spec.minSheetAngle);
  // Signed angle of the sail chord off the centreline (positive = clew to starboard),
  // and the signed angle of attack: positive when the wind fills it from starboard.
  const chord = heldSide ? Math.sign(heldSide) * sheetLimit : -Math.sign(awa) * Math.min(Math.abs(awa), sheetLimit);
  const alpha = wrapPi(awa + chord);
  const angleOfAttack = Math.abs(alpha);

  const coefficients = foilCoefficients(alpha, spec.section);
  const cl = coefficients.cl * efficiency;
  const cdBase = coefficients.cd;
  const luffing = angleOfAttack < LUFF_ANGLE;
  const cd = cdBase + (luffing ? FLOGGING_DRAG * (1 - angleOfAttack / LUFF_ANGLE) : 0);

  // Heel tilts the sail plan out of the wind.
  const cosHeel = Math.cos(heel);
  const effectiveArea = spec.area * areaFraction * cosHeel * cosHeel;
  const q = 0.5 * RHO_AIR * aws * aws;

  // Body axes (forward, starboard). Air flows along drag; lift is perpendicular to it,
  // away from the side the wind fills the sail from (cl carries the sign of alpha).
  const dragX = -Math.cos(awa);
  const dragY = -Math.sin(awa);
  const liftX = Math.sin(awa);
  const liftY = -Math.cos(awa);

  return {
    fx: q * effectiveArea * (cl * liftX + cd * dragX),
    fy: q * effectiveArea * (cl * liftY + cd * dragY),
    sheetAngle: chord,
    angleOfAttack,
    luffing,
    cl: Math.abs(cl),
    cd,
  };
}

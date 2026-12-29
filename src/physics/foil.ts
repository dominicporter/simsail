import { lerp, smoothstep, wrapPi } from './units';

export interface AeroCoefficients {
  cl: number;
  cd: number;
}

/**
 * Lift and drag behaviour of a lifting surface: a sail, keel, rudder or the
 * canoe body of a hull moving at a leeway angle.
 */
export interface FoilSection {
  /** Lift-curve slope while the flow is attached, per radian. */
  liftSlope: number;
  /** Angle of attack where the flow starts to separate, radians. */
  stallAngle: number;
  /** Width of the transition from attached to fully separated flow, radians. */
  stallBlend: number;
  /** Profile drag at zero lift. */
  cd0: number;
  /** Lift-dependent drag factor: CD = cd0 + k·CL². */
  inducedDragFactor: number;
  /** Normal-force coefficient once fully stalled (a flat plate is about 1.2). */
  flatPlateNormal: number;
}

/** Finite-wing lift-curve slope (Helmbold/Prandtl approximation for low aspect ratio). */
export function liftSlopeFromAspectRatio(aspectRatio: number): number {
  return (2 * Math.PI * aspectRatio) / (aspectRatio + 2);
}

/** Induced drag factor 1/(π·AR·e). */
export function inducedDragFactor(aspectRatio: number, efficiency = 0.9): number {
  return 1 / (Math.PI * aspectRatio * efficiency);
}

/**
 * Lift and drag coefficients for any angle of attack.
 *
 * Below the stall the foil follows its lift-curve slope. Past the stall it
 * blends into flat-plate behaviour, which also covers flow arriving from
 * behind (a boat going backwards, or a sail with the wind on the wrong side).
 * CL is odd in alpha and CD is even.
 */
export function foilCoefficients(alpha: number, section: FoilSection): AeroCoefficients {
  const a = wrapPi(alpha);
  // With flow from behind, a symmetric foil behaves like one at the supplementary angle.
  const attachedAngle = Math.abs(a) > Math.PI / 2 ? a - Math.sign(a) * Math.PI : a;
  const limitedAngle = Math.sign(attachedAngle) * Math.min(Math.abs(attachedAngle), section.stallAngle);

  const clAttached = section.liftSlope * limitedAngle;
  const cdAttached = section.cd0 + section.inducedDragFactor * clAttached * clAttached;

  const normal = section.flatPlateNormal * Math.sin(a);
  const clFlat = normal * Math.cos(a);
  const cdFlat = section.cd0 + Math.abs(normal * Math.sin(a));

  const separated = smoothstep(
    section.stallAngle,
    section.stallAngle + section.stallBlend,
    Math.abs(attachedAngle),
  );
  return {
    cl: lerp(clAttached, clFlat, separated),
    cd: lerp(cdAttached, cdFlat, separated),
  };
}

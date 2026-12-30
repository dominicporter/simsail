import type { BoatSpec } from './boatSpec';
import type { BoatState } from './boat';

/**
 * Lying to an anchor. The rode runs from the bow to the anchor on the sea
 * bed. While the boat is well inside its reach the chain lies on the bottom
 * and barely pulls; as the bow drifts out, more chain lifts and the pull
 * builds quickly. Because it pulls at the bow while the wind and the water act
 * nearer the middle of the boat, she swings to lie head to wind (and sails
 * about a little, as boats do at anchor).
 */
export interface Anchor {
  /** Where the anchor lies, m east and north of the origin. */
  east: number;
  north: number;
  /** Rode paid out, m. */
  rode: number;
  /** Depth of water where it lies, m. */
  depth: number;
}

export interface AnchorPull {
  /** Force on the boat in body axes, N (forward, starboard), and its yaw moment, N m. */
  fx: number;
  fy: number;
  n: number;
  /** Tension in the rode, N. */
  tension: number;
  /** Bow to anchor, horizontally, m. */
  distance: number;
}

/** Rode let out for a depth: five times the depth, the usual rule for chain, and at least 15 m. */
export const scopeFor = (depth: number): number => Math.max(15, Math.round(5 * depth + 3));
/** Deepest water the boat carries enough chain to anchor in, m. */
export const MAX_ANCHOR_DEPTH = 25;
/** Fastest the boat may be moving to let the anchor go, m/s (about 3 kn): drifting back under bare poles is fine. */
export const MAX_ANCHORING_SPEED = 1.55;
/** Rode ranges the windlass can pay out or haul in to, m. */
export const MIN_RODE = 5;
export const MAX_RODE = 150;

/** Pull per metre squared once chain starts lifting off the bottom, N/m². */
const LIFT_STIFFNESS = 300;
/** Fraction of the rode's reach at which the chain starts to lift, and at which it comes bar taut. */
const LIFT_START = 0.8;
const TAUT = 0.97;
/** Stretch of a bar-taut rode (chain and snubber), N/m. */
const TAUT_STIFFNESS = 30_000;
/** Damping of the snubber and chain, N per m/s of the bow moving away. */
const DAMPING = 2500;

/** How far forward of the centre the bow roller is, m. */
export function bowOffset(spec: BoatSpec): number {
  return spec.loa / 2 - 0.2;
}

export function bowPosition(spec: BoatSpec, state: BoatState): { east: number; north: number } {
  const x = bowOffset(spec);
  return { east: state.east + x * Math.sin(state.heading), north: state.north + x * Math.cos(state.heading) };
}

/** How far the rode can reach across the bottom, pulled straight, m. */
export function reach(anchor: Anchor): number {
  return Math.sqrt(Math.max(0, anchor.rode ** 2 - anchor.depth ** 2));
}

/** Tension in the rode with the bow this far from the anchor, N, before damping. */
export function rodeTension(anchor: Anchor, distance: number): number {
  const r = reach(anchor);
  const lift = distance - LIFT_START * r;
  if (lift <= 0) return 0;
  const tautAt = (TAUT - LIFT_START) * r;
  if (lift <= tautAt) return LIFT_STIFFNESS * lift ** 2;
  return LIFT_STIFFNESS * tautAt ** 2 + TAUT_STIFFNESS * (lift - tautAt);
}

export function anchorPull(spec: BoatSpec, state: BoatState, anchor: Anchor): AnchorPull {
  const sinH = Math.sin(state.heading);
  const cosH = Math.cos(state.heading);
  const x = bowOffset(spec);
  const bowEast = state.east + x * sinH;
  const bowNorth = state.north + x * cosH;
  const dE = anchor.east - bowEast;
  const dN = anchor.north - bowNorth;
  const distance = Math.hypot(dE, dN);
  let tension = rodeTension(anchor, distance);
  if (tension > 0 && distance > 1e-6) {
    // The bow's velocity over the ground, including its swing as the boat yaws.
    const vEast = state.u * sinH + state.v * cosH + state.r * x * cosH;
    const vNorth = state.u * cosH - state.v * sinH - state.r * x * sinH;
    const away = -(vEast * dE + vNorth * dN) / distance;
    tension = Math.max(0, tension + DAMPING * away);
  }
  if (tension === 0 || distance < 1e-6) return { fx: 0, fy: 0, n: 0, tension: 0, distance };
  const fe = (tension * dE) / distance;
  const fn = (tension * dN) / distance;
  const fx = fe * sinH + fn * cosH;
  const fy = fe * cosH - fn * sinH;
  return { fx, fy, n: x * fy, tension, distance };
}

/** The most the anchor holds before it starts to drag, N: a typical anchor in mud or sand for a boat of this size. */
export function holdingPower(spec: BoatSpec): number {
  return 4 * spec.displacementKg;
}

/**
 * Pulled harder than it can hold, the anchor ploughs towards the boat, faster
 * the harder it is pulled.
 * @returns the anchor after `dt` seconds, and whether it is dragging
 */
export function dragAnchor(spec: BoatSpec, state: BoatState, anchor: Anchor, tension: number, dt: number): { anchor: Anchor; dragging: boolean } {
  const holding = holdingPower(spec);
  if (tension <= holding) return { anchor, dragging: false };
  const bow = bowPosition(spec, state);
  const dE = bow.east - anchor.east;
  const dN = bow.north - anchor.north;
  const distance = Math.hypot(dE, dN);
  if (distance < 1e-6) return { anchor, dragging: true };
  const speed = Math.min(1, 0.5 * (tension / holding - 1));
  const step = Math.min(distance, speed * dt);
  return { anchor: { ...anchor, east: anchor.east + (dE / distance) * step, north: anchor.north + (dN / distance) * step }, dragging: true };
}

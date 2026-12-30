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
/** Damping of the bridle or snubber and the chain, N per m/s of the boat moving away. */
const DAMPING = 2500;

/** A point in body axes: x forward, y to starboard, z up from the waterline, m. */
type BodyPoint = [x: number, y: number, z: number];
type WorldPoint = { east: number; north: number; height: number };

/**
 * Where the rode is made fast: a catamaran's bridle runs from each bow to a
 * hook on the chain; otherwise the chain comes straight off the bow roller.
 */
function bowPoints(spec: BoatSpec): { bows: BodyPoint[]; leg: number } {
  const bridle = spec.anchorBridle;
  if (!bridle || spec.hull.count < 2) return { bows: [[spec.loa / 2 - 0.2, 0, spec.rig.deckHeight]], leg: 0 };
  // Made fast on deck just aft of each bow.
  const x = spec.loa / 2 - 0.5;
  const half = spec.hull.spacing / 2;
  return { bows: [[x, -half, bridle.height], [x, half, bridle.height]], leg: Math.max(bridle.leg, half) };
}

const along = (from: BodyPoint, direction: BodyPoint, length: number): BodyPoint => [
  from[0] + direction[0] * length,
  from[1] + direction[1] * length,
  from[2] + direction[2] * length,
];
const gap = (a: BodyPoint, b: BodyPoint): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/**
 * Where the bridle's hook ends up when the chain pulls it along `pull` (a unit
 * vector in body axes). Being rope, the bridle lets the hook go as far that
 * way as both legs allow: with the chain ahead both legs share the load and
 * the hook sits ahead of the bows; with it off to one side the leg on the
 * far side goes slack and the other points straight at the anchor; with the
 * anchor astern the hook swings back under the bridgedeck.
 */
export function hookFor(spec: BoatSpec, pull: BodyPoint): BodyPoint {
  const { bows, leg } = bowPoints(spec);
  if (bows.length < 2) return bows[0]!;
  const [port, starboard] = bows as [BodyPoint, BodyPoint];
  // One leg taking it all, if the other can reach.
  for (const [bow, other] of [[port, starboard], [starboard, port]] as const) {
    const hook = along(bow, pull, leg);
    if (gap(hook, other) <= leg + 1e-9) return hook;
  }
  // Both legs taut: the hook lies on the circle where they meet, as far along the pull as it goes.
  const middle: BodyPoint = [(port[0] + starboard[0]) / 2, 0, (port[2] + starboard[2]) / 2];
  const radius = Math.sqrt(Math.max(0, leg ** 2 - (starboard[1] - port[1]) ** 2 / 4));
  const across: BodyPoint = [pull[0], 0, pull[2]];
  const size = Math.hypot(across[0], across[2]);
  return size < 1e-9 ? along(middle, [1, 0, 0], radius) : along(middle, [across[0] / size, 0, across[2] / size], radius);
}

function toWorld(state: BoatState, [x, y, z]: BodyPoint): WorldPoint {
  const sinH = Math.sin(state.heading);
  const cosH = Math.cos(state.heading);
  return { east: state.east + x * sinH + y * cosH, north: state.north + x * cosH - y * sinH, height: z };
}

/** Where the chain leaves the boat with it leading straight ahead: where the anchor goes down. */
export function hookPosition(spec: BoatSpec, state: BoatState): WorldPoint {
  return toWorld(state, hookFor(spec, [1, 0, 0]));
}

/** The direction the chain pulls the hook, in body axes: towards the anchor and down into the water. */
function pullDirection(spec: BoatSpec, state: BoatState, anchor: Anchor): BodyPoint {
  const { bows } = bowPoints(spec);
  const mid = toWorld(state, [bows[0]![0], 0, bows[0]![2]]);
  const dE = anchor.east - mid.east;
  const dN = anchor.north - mid.north;
  const sinH = Math.sin(state.heading);
  const cosH = Math.cos(state.heading);
  const horizontal = Math.max(1, Math.hypot(dE, dN));
  const px = (dE * sinH + dN * cosH) / horizontal;
  const py = (dE * cosH - dN * sinH) / horizontal;
  // The chain leaves the hook sloping down towards the bottom.
  const pz = -(anchor.depth + mid.height) / horizontal;
  const size = Math.hypot(px, py, pz);
  return [px / size, py / size, pz / size];
}

/** The bows, the hook and the anchor as laid out now, for drawing the bridle and chain. */
export function bridleLayout(spec: BoatSpec, state: BoatState, anchor: Anchor): { bows: WorldPoint[]; hook: WorldPoint } {
  const hook = hookFor(spec, pullDirection(spec, state, anchor));
  return { bows: bowPoints(spec).bows.map((b) => toWorld(state, b)), hook: toWorld(state, hook) };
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
  const at = hookFor(spec, pullDirection(spec, state, anchor));
  const hook = toWorld(state, at);
  const dE = anchor.east - hook.east;
  const dN = anchor.north - hook.north;
  const distance = Math.hypot(dE, dN);
  let tension = rodeTension(anchor, distance);
  const sinH = Math.sin(state.heading);
  const cosH = Math.cos(state.heading);
  if (tension > 0 && distance > 1e-6) {
    // Velocity over the ground of the hook, including its swing as the boat yaws.
    const [x, y] = at;
    const bu = state.u - state.r * y;
    const bv = state.v + state.r * x;
    const vEast = bu * sinH + bv * cosH;
    const vNorth = bu * cosH - bv * sinH;
    const away = -(vEast * dE + vNorth * dN) / distance;
    tension = Math.max(0, tension + DAMPING * away);
  }
  if (tension === 0 || distance < 1e-6) return { fx: 0, fy: 0, n: 0, tension: 0, distance };
  // The pull acts along the chain through the hook (and so along any single taut leg).
  const fe = (tension * dE) / distance;
  const fn = (tension * dN) / distance;
  const fx = fe * sinH + fn * cosH;
  const fy = fe * cosH - fn * sinH;
  return { fx, fy, n: at[0] * fy - at[1] * fx, tension, distance };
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
  const bow = hookPosition(spec, state);
  const dE = bow.east - anchor.east;
  const dN = bow.north - anchor.north;
  const distance = Math.hypot(dE, dN);
  if (distance < 1e-6) return { anchor, dragging: true };
  const speed = Math.min(1, 0.5 * (tension / holding - 1));
  const step = Math.min(distance, speed * dt);
  return { anchor: { ...anchor, east: anchor.east + (dE / distance) * step, north: anchor.north + (dN / distance) * step }, dragging: true };
}

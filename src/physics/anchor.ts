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

type BodyPoint = [x: number, y: number];
type WorldPoint = { east: number; north: number };

/**
 * Where the rode is made fast, in body axes (x forward, y starboard, m): a
 * catamaran's bridle runs from each bow to a hook on the chain ahead of the
 * boat; otherwise the chain comes straight off the bow roller.
 */
export function rodeGeometry(spec: BoatSpec): { bows: BodyPoint[]; hook: BodyPoint; leg: number } {
  const x = spec.loa / 2 - 0.2;
  const bridle = spec.anchorBridle;
  if (!bridle || spec.hull.count < 2) return { bows: [[x, 0]], hook: [x, 0], leg: 0 };
  const half = spec.hull.spacing / 2;
  const ahead = Math.sqrt(Math.max(0, bridle.leg ** 2 - half ** 2));
  return { bows: [[x, -half], [x, half]], hook: [x + ahead, 0], leg: bridle.leg };
}

function toWorld(state: BoatState, [x, y]: BodyPoint): WorldPoint {
  const sinH = Math.sin(state.heading);
  const cosH = Math.cos(state.heading);
  return { east: state.east + x * sinH + y * cosH, north: state.north + x * cosH - y * sinH };
}

/** Where the chain leaves the boat (the bridle's hook, or the bow), with the bridle laid out straight. */
export function hookPosition(spec: BoatSpec, state: BoatState): WorldPoint {
  return toWorld(state, rodeGeometry(spec).hook);
}

/**
 * Where the chain pulls from. With both bridle legs taut that is the hook;
 * once the boat sheers far enough for the chain to come from outside the
 * angle between the legs, the leg on the other side goes slack and the pull
 * comes straight from one bow, through the taut leg.
 */
function loadPath(spec: BoatSpec, state: BoatState, anchor: Anchor): { at: BodyPoint; distance: number; dE: number; dN: number } {
  const { bows, hook, leg } = rodeGeometry(spec);
  const h = toWorld(state, hook);
  const dE = anchor.east - h.east;
  const dN = anchor.north - h.north;
  const distance = Math.hypot(dE, dN);
  if (bows.length < 2 || distance < 1e-6) return { at: hook, distance, dE, dN };
  // Direction of the chain in body axes.
  const sinH = Math.sin(state.heading);
  const cosH = Math.cos(state.heading);
  const px = dE * sinH + dN * cosH;
  const py = dE * cosH - dN * sinH;
  const halfAngle = Math.atan2(bows[1]![1], hook[0] - bows[1]![0]);
  const angle = Math.atan2(py, px);
  if (Math.abs(angle) <= halfAngle) return { at: hook, distance, dE, dN };
  // Chain off to starboard: the port leg takes it, and the reverse. With the
  // chain astern it runs back under the boat from between the bows, and pulls
  // her round to face it.
  const bow: BodyPoint = Math.abs(angle) > Math.PI / 2 ? [bows[0]![0], 0] : angle > 0 ? bows[0]! : bows[1]!;
  const b = toWorld(state, bow);
  const bE = anchor.east - b.east;
  const bN = anchor.north - b.north;
  return { at: bow, distance: Math.hypot(bE, bN) - leg, dE: bE, dN: bN };
}

/** The bows, the hook and the anchor as laid out now, for drawing the bridle and chain. */
export function bridleLayout(spec: BoatSpec, state: BoatState, anchor: Anchor): { bows: WorldPoint[]; hook: WorldPoint } {
  const { bows, leg } = rodeGeometry(spec);
  const path = loadPath(spec, state, anchor);
  const bowsWorld = bows.map((b) => toWorld(state, b));
  if (path.at[1] === 0) {
    return { bows: bowsWorld, hook: hookPosition(spec, state) };
  }
  // One leg taut: the hook lies along it, towards the anchor.
  const from = toWorld(state, path.at);
  const length = Math.hypot(path.dE, path.dN);
  return { bows: bowsWorld, hook: { east: from.east + (path.dE / length) * leg, north: from.north + (path.dN / length) * leg } };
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
  const { at, distance, dE, dN } = loadPath(spec, state, anchor);
  const length = Math.hypot(dE, dN);
  let tension = rodeTension(anchor, distance);
  const sinH = Math.sin(state.heading);
  const cosH = Math.cos(state.heading);
  if (tension > 0 && length > 1e-6) {
    // Velocity over the ground of the point taking the pull, including its swing as the boat yaws.
    const [x, y] = at;
    const bu = state.u - state.r * y;
    const bv = state.v + state.r * x;
    const vEast = bu * sinH + bv * cosH;
    const vNorth = bu * cosH - bv * sinH;
    const away = -(vEast * dE + vNorth * dN) / length;
    tension = Math.max(0, tension + DAMPING * away);
  }
  if (tension === 0 || length < 1e-6) return { fx: 0, fy: 0, n: 0, tension: 0, distance };
  const fe = (tension * dE) / length;
  const fn = (tension * dN) / length;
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

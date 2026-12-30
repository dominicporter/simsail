import { anchorPull, type Anchor } from './anchor';
import type { AppendageSpec, BoatSpec } from './boatSpec';
import { foilCoefficients } from './foil';
import { hullResistance } from './hull';
import { FURLED_SHAPE_LOSS, NO_SAIL_FORCE, sailForce, type SailForce, type SailSpec } from './sail';
import { DEG, GRAVITY, RHO_AIR, RHO_SEAWATER, clamp, smoothstep, wrapTwoPi } from './units';
import { apparentWind, type WindField } from './wind';

/** What the crew controls. */
export interface Controls {
  /** Rudder angle, radians, positive turns the boat to starboard. */
  rudder: number;
  /** 0 = fully trimmed, 1 = fully eased. */
  mainSheet: number;
  jibSheet: number;
  /** Main hoist target: 0 = lowered, 1 = fully hoisted. */
  mainHoist: number;
  /** Genoa furler target: 0 = fully rolled away, 1 = fully out. */
  jibHoist: number;
  /** Number of reefs wanted in the main (0 = full sail). */
  mainReef: number;
  /** Staysail target (0 = down or rolled away, the default; 1 = fully set) and sheet, for boats with one. */
  staysailHoist?: number;
  staysailSheet?: number;
  /**
   * Hold the genoa out on the side it is on, even once the wind comes round to
   * that side (backing it), to push the bow round in a tack or out of irons.
   * A staysail with a sheet each side is held back with it; a self-tacker cannot be.
   */
  jibBacked?: boolean;
}

/**
 * Motion is modelled in four degrees of freedom: surge (u), sway (v), yaw (r)
 * and roll (heel). Pitch and heave are left out for now.
 */
export interface BoatState {
  time: number;
  /** Position, metres east and north of the origin. */
  east: number;
  north: number;
  /** Heading, radians clockwise from north. */
  heading: number;
  /** Velocity through the water in body axes, m/s. */
  u: number;
  v: number;
  /** Yaw rate, rad/s, positive = turning to starboard. */
  r: number;
  /** Heel, radians, positive = starboard side down. */
  heel: number;
  heelRate: number;
  /** Actual hoist of the main and how much genoa is unrolled, 0–1. */
  mainHoist: number;
  jibHoist: number;
  /** Reefs in the main; fractional while a reef is going in or being shaken out. */
  mainReef: number;
  /** Side the genoa is on: +1 starboard, -1 port. */
  jibSide: number;
  /** How far the staysail is hoisted or unrolled, 0–1, and the side it is on. */
  staysailHoist: number;
  staysailSide: number;
  capsized: boolean;
}

export interface Telemetry {
  tws: number;
  /** Direction the true wind blows from, radians clockwise from north. */
  twd: number;
  twa: number;
  aws: number;
  awa: number;
  /** Speed through the water, m/s. */
  boatSpeed: number;
  /** Angle between heading and direction of travel, radians, positive = sliding to starboard. */
  leeway: number;
  /** Velocity made good towards the true wind, m/s. */
  vmg: number;
  heel: number;
  rudder: number;
  main: SailForce;
  jib: SailForce;
  staysail: SailForce;
  /** Fraction of the genoa's wind taken away by the main when running, 0–1. */
  jibBlanketed: number;
  /** Number of hulls in the water (between 1 and 2 while a catamaran flies a hull). */
  hullsImmersed: number;
  /** Forces and moments in body axes. */
  forces: {
    sailDrive: number;
    sailSide: number;
    hullResistance: number;
    yawMoment: number;
    heelingMoment: number;
    rightingMoment: number;
  };
  capsized: boolean;
  /** Pull of the anchor rode, N, and the bow's distance from the anchor, m, while anchored. */
  anchor?: { tension: number; distance: number };
}

/** Time to hoist a sail fully, and to lower it. */
const HOIST_SECONDS = 12;
const LOWER_SECONDS = 5;
/** Time to put in or shake out one reef. */
const REEF_SECONDS = 15;
/** Time to roll the genoa fully away or out. */
const FURL_SECONDS = 10;
/** Fraction of the staysail's drive lost in the genoa's wind shadow with the genoa fully out. */
const STAYSAIL_SHADOW = 0.6;

export function initialState(overrides: Partial<BoatState> = {}): BoatState {
  return {
    time: 0,
    east: 0,
    north: 0,
    heading: 0,
    u: 0,
    v: 0,
    r: 0,
    heel: 0,
    heelRate: 0,
    mainHoist: 1,
    jibHoist: 1,
    mainReef: 0,
    jibSide: -1,
    staysailHoist: 0,
    staysailSide: -1,
    capsized: false,
    ...overrides,
  };
}

/** Righting moment of a catamaran at a heel angle, N·m, with the same sign as the heel. */
export function rightingMoment(spec: BoatSpec, heel: number): number {
  const weight = spec.displacementKg * GRAVITY;
  const halfSpacing = spec.hull.spacing / 2;
  const cgHeight = spec.stability.centreOfGravityHeight;
  const fly = spec.stability.hullFlyAngle;
  // Once a hull is clear of the water, the boat pivots on the leeward hull.
  const pivoting = (angle: number) => weight * (halfSpacing * Math.cos(angle) - cgHeight * Math.sin(angle));
  const angle = Math.abs(heel);
  const moment = angle <= fly ? (pivoting(fly) * angle) / fly : pivoting(angle);
  return Math.sign(heel) * moment;
}

/** Heel angle beyond which the righting moment is gone and the boat capsizes. */
export function capsizeAngle(spec: BoatSpec): number {
  return Math.atan2(spec.hull.spacing / 2, spec.stability.centreOfGravityHeight);
}

/** Area and height left after `reefs` reefs, interpolating while a reef goes in. */
export function reefedSize(spec: SailSpec, reefs: number): { area: number; height: number } {
  const table = [{ area: 1, height: 1 }, ...spec.reefs];
  const clamped = clamp(reefs, 0, table.length - 1);
  const lo = table[Math.floor(clamped)]!;
  const hi = table[Math.ceil(clamped)]!;
  const t = clamped - Math.floor(clamped);
  return { area: lo.area + t * (hi.area - lo.area), height: lo.height + t * (hi.height - lo.height) };
}

/**
 * How much of the genoa's wind the main steals when the wind is well aft.
 * A Prout main is small, so the genoa is only partly blanketed.
 */
export function blanketing(awa: number, mainArea: number, jibArea: number): number {
  if (jibArea <= 0) return 0;
  const downwind = smoothstep(110 * DEG, 160 * DEG, Math.abs(awa));
  // The main's wake spreads wider than the sail itself.
  const shadow = clamp((1.5 * mainArea) / jibArea, 0, 1);
  return 0.85 * downwind * shadow;
}

function hullsInWater(spec: BoatSpec, heel: number): number {
  if (spec.hull.count < 2) return spec.hull.count;
  const fly = spec.stability.hullFlyAngle;
  return spec.hull.count - smoothstep(fly, fly + 2 * DEG, Math.abs(heel));
}

interface Force {
  fx: number;
  fy: number;
}

/**
 * Where an appendage's side force acts, metres forward of the CG. Pressure
 * gathers towards whichever end meets the water first, so as the boat gathers
 * sternway the centre moves aft; that is what makes a boat going astern swing
 * its stern round rather than lie stably head to wind.
 */
function pressureCentreX(spec: AppendageSpec, u: number, v: number): number {
  const { x, asternX = x } = spec.centreOfPressure;
  const speed = Math.hypot(u, v);
  const forwardness = speed > 1e-4 ? u / speed : 1;
  return (x + asternX) / 2 + ((x - asternX) / 2) * forwardness;
}

/**
 * Hydrodynamic force on an appendage, in body axes. Accounts for the extra
 * sideways flow from yawing at the appendage's position.
 */
function appendageForce(
  spec: AppendageSpec,
  count: number,
  u: number,
  v: number,
  r: number,
  x: number,
  extraAngle = 0,
  crossFlowFraction = 1,
): Force {
  const up = u;
  const vp = (v + r * x) * crossFlowFraction;
  const speedSq = up * up + vp * vp;
  if (speedSq < 1e-8) return { fx: 0, fy: 0 };
  const speed = Math.sqrt(speedSq);
  const mx = up / speed;
  const my = vp / speed;
  const { cl, cd } = foilCoefficients(Math.atan2(vp, up) + extraAngle, spec.section);
  const qa = 0.5 * RHO_SEAWATER * speedSq * spec.area * count;
  // Lift is perpendicular to the motion and opposes positive angle of attack; drag opposes motion.
  return {
    fx: qa * (cl * my - cd * mx),
    fy: qa * (-cl * mx - cd * my),
  };
}

export interface Evaluation {
  /** Accelerations: du/dt, dv/dt, dr/dt, d(heelRate)/dt. */
  du: number;
  dv: number;
  dr: number;
  dHeelRate: number;
  telemetry: Telemetry;
}

/** Work out every force on the boat and the resulting accelerations. */
export function evaluate(spec: BoatSpec, state: BoatState, controls: Controls, wind: WindField, anchor?: Anchor): Evaluation {
  const { u, v, r, heel, heading } = state;
  const sample = wind.sample(state.east, state.north, state.time);
  const air = apparentWind(sample, heading, u, v);
  const rudder = clamp(controls.rudder, -spec.rudder.maxAngle, spec.rudder.maxAngle);
  const hulls = hullsInWater(spec, heel);
  const immersedFraction = hulls / spec.hull.count;

  let X = 0;
  let Y = 0;
  let N = 0;
  let K = 0;

  // Sails. A reefed or lowered sail is smaller and its centre of effort lower.
  const reef = reefedSize(spec.sails.main, state.mainReef);
  const mainArea = state.mainHoist * reef.area;
  const mainHeight = state.mainHoist * reef.height;
  const jibArea = state.jibHoist;
  const jibHeight = Math.sqrt(state.jibHoist);
  const jibShape = 1 - FURLED_SHAPE_LOSS * (1 - state.jibHoist);
  const jibBlanketed = blanketing(air.awa, mainArea * spec.sails.main.area, jibArea * spec.sails.jib.area);

  const main = state.capsized
    ? NO_SAIL_FORCE
    : sailForce(spec.sails.main, mainArea, controls.mainSheet, air.awa, air.aws, heel);
  const jib = state.capsized
    ? NO_SAIL_FORCE
    : sailForce(
        spec.sails.jib,
        jibArea * (1 - jibBlanketed),
        controls.jibSheet,
        air.awa,
        air.aws,
        heel,
        jibShape,
        controls.jibBacked ? state.jibSide : undefined,
      );
  // A hank-on staysail slides down its stay; a furling one rolls up and loses shape. With the genoa out it sits in the genoa's
  // wind shadow and adds much less than its own area would suggest.
  const staysailSpec = spec.sails.staysail;
  const staysailBackable = spec.rig.staysail?.sheeting.selfTacking === false;
  const staysailFurls = spec.rig.staysail?.furling === true;
  const staysail =
    state.capsized || !staysailSpec
      ? NO_SAIL_FORCE
      : sailForce(
          staysailSpec,
          state.staysailHoist * (1 - STAYSAIL_SHADOW * state.jibHoist) * (1 - jibBlanketed),
          controls.staysailSheet ?? 0.5,
          air.awa,
          air.aws,
          heel,
          staysailFurls ? 1 - FURLED_SHAPE_LOSS * (1 - state.staysailHoist) : 1,
          controls.jibBacked && staysailBackable ? state.staysailSide : undefined,
        );
  const sails: [SailForce, SailSpec, number][] = [
    [main, spec.sails.main, mainHeight],
    [jib, spec.sails.jib, jibHeight],
  ];
  if (staysailSpec) sails.push([staysail, staysailSpec, staysailFurls ? Math.sqrt(state.staysailHoist) : state.staysailHoist]);
  for (const [force, sail, height] of sails) {
    X += force.fx;
    Y += force.fy;
    N += sail.centreOfEffort.x * force.fy;
    K += (sail.footHeight + (sail.centreOfEffort.z - sail.footHeight) * height) * force.fy;
  }
  const sailDrive = X;
  const sailSide = Y;

  // Windage of hull, cabin and rig, acting along the apparent wind.
  if (air.aws > 1e-6) {
    const cosA = Math.cos(air.awa);
    const sinA = Math.sin(air.awa);
    const area = spec.windage.frontalArea * cosA * cosA + spec.windage.sideArea * sinA * sinA;
    const drag = 0.5 * RHO_AIR * air.aws * spec.windage.cd * area;
    const wx = drag * air.flowForward;
    const wy = drag * air.flowStarboard;
    X += wx;
    Y += wy;
    K += spec.windage.height * wy;
  }

  // Keels, rudders and the hulls' own lateral resistance.
  for (const [appendage, extra, crossFlow] of [
    [spec.canoeBody, 0, 1],
    [spec.keel, 0, 1],
    [spec.rudder, rudder, spec.rudder.flowStraightening ?? 1],
  ] as const) {
    const x = pressureCentreX(appendage, u, v);
    const f = appendageForce(appendage, appendage.count * immersedFraction, u, v, r, x, extra, crossFlow);
    X += f.fx;
    Y += f.fy;
    N += x * f.fy;
    K -= appendage.centreOfPressure.depth * f.fy;
  }

  // Hull resistance.
  const resistance = hullResistance(spec.hull, spec.displacementKg, u, hulls).total;
  X -= Math.sign(u) * resistance;

  // Yaw damping from the hull sides moving sideways as the boat turns.
  const { lwl, canoeDraft, crossFlowDrag } = spec.hull;
  N -= 0.5 * RHO_SEAWATER * crossFlowDrag * canoeDraft * (lwl ** 4 / 32) * r * Math.abs(r) * hulls;

  // The anchor rode, pulling at the bow.
  const pull = anchor ? anchorPull(spec, state, anchor) : undefined;
  if (pull) {
    X += pull.fx;
    Y += pull.fy;
    N += pull.n;
  }

  // Roll: heeling moment against the righting moment, with damping.
  const heelingMoment = K;
  const righting = rightingMoment(spec, heel);
  const m = spec.displacementKg;
  const rollInertia = m * spec.mass.rollGyradius ** 2 * (1 + spec.mass.addedInertiaRoll);
  const fly = spec.stability.hullFlyAngle;
  const rollStiffness = Math.abs(rightingMoment(spec, fly)) / fly;
  const rollDamping = 2 * spec.stability.rollDampingRatio * Math.sqrt(rollStiffness * rollInertia);
  K -= righting + rollDamping * state.heelRate;

  const massSurge = m * (1 + spec.mass.addedMassSurge);
  const massSway = m * (1 + spec.mass.addedMassSway);
  const yawInertia = m * spec.mass.yawGyradius ** 2 * (1 + spec.mass.addedInertiaYaw);

  const boatSpeed = Math.hypot(u, v);
  const sinH = Math.sin(heading);
  const cosH = Math.cos(heading);
  const velEast = u * sinH + v * cosH;
  const velNorth = u * cosH - v * sinH;
  const vmg = velEast * Math.sin(sample.fromDirection) + velNorth * Math.cos(sample.fromDirection);

  return {
    du: (X + massSway * v * r) / massSurge,
    dv: (Y - massSurge * u * r) / massSway,
    dr: N / yawInertia,
    dHeelRate: K / rollInertia,
    telemetry: {
      tws: air.tws,
      twd: sample.fromDirection,
      twa: air.twa,
      aws: air.aws,
      awa: air.awa,
      boatSpeed,
      leeway: boatSpeed > 0.05 ? Math.atan2(v, u) : 0,
      vmg,
      heel,
      rudder,
      main,
      jib,
      staysail,
      jibBlanketed,
      hullsImmersed: hulls,
      forces: {
        sailDrive,
        sailSide,
        hullResistance: resistance,
        yawMoment: N,
        heelingMoment,
        rightingMoment: righting,
      },
      capsized: state.capsized,
      ...(pull ? { anchor: { tension: pull.tension, distance: pull.distance } } : {}),
    },
  };
}

function moveTowards(current: number, target: number, maxStep: number): number {
  if (current < target) return Math.min(target, current + maxStep);
  return Math.max(target, current - maxStep);
}

/**
 * Advance the boat by `dt` seconds with semi-implicit Euler integration.
 * Returns a new state; the input is not modified.
 */
export function stepBoat(
  spec: BoatSpec,
  state: BoatState,
  controls: Controls,
  wind: WindField,
  dt: number,
  anchor?: Anchor,
): { state: BoatState; telemetry: Telemetry } {
  const next: BoatState = { ...state, time: state.time + dt };

  next.mainHoist = moveTowards(
    state.mainHoist,
    clamp(controls.mainHoist, 0, 1),
    dt / (controls.mainHoist > state.mainHoist ? HOIST_SECONDS : LOWER_SECONDS),
  );
  const staysailTarget = spec.sails.staysail ? clamp(controls.staysailHoist ?? 0, 0, 1) : 0;
  next.staysailHoist = moveTowards(
    state.staysailHoist,
    staysailTarget,
    spec.rig.staysail?.furling
      ? dt / FURL_SECONDS
      : dt / (staysailTarget > state.staysailHoist ? HOIST_SECONDS / 2 : LOWER_SECONDS),
  );
  next.jibHoist = moveTowards(state.jibHoist, clamp(controls.jibHoist, 0, 1), dt / FURL_SECONDS);
  next.mainReef = moveTowards(
    state.mainReef,
    clamp(Math.round(controls.mainReef), 0, spec.sails.main.reefs.length),
    dt / REEF_SECONDS,
  );

  if (state.capsized) {
    return { state: next, telemetry: evaluate(spec, next, controls, wind, anchor).telemetry };
  }

  const { du, dv, dr, dHeelRate, telemetry } = evaluate(spec, next, controls, wind, anchor);
  // Unless it is held backed, the genoa blows across to whichever side is leeward.
  if (!controls.jibBacked && telemetry.jib.sheetAngle !== 0) next.jibSide = Math.sign(telemetry.jib.sheetAngle);
  const staysailHeld = controls.jibBacked && spec.rig.staysail?.sheeting.selfTacking === false;
  if (!staysailHeld && telemetry.staysail.sheetAngle !== 0) next.staysailSide = Math.sign(telemetry.staysail.sheetAngle);

  next.u += du * dt;
  next.v += dv * dt;
  next.r += dr * dt;
  next.heelRate += dHeelRate * dt;
  next.heel += next.heelRate * dt;
  next.heading = wrapTwoPi(next.heading + next.r * dt);

  const sinH = Math.sin(next.heading);
  const cosH = Math.cos(next.heading);
  next.east += (next.u * sinH + next.v * cosH) * dt;
  next.north += (next.u * cosH - next.v * sinH) * dt;

  if (Math.abs(next.heel) > capsizeAngle(spec)) {
    next.capsized = true;
    next.u = next.v = next.r = next.heelRate = 0;
    next.heel = Math.sign(next.heel) * (Math.PI / 2);
  }

  return { state: next, telemetry: { ...telemetry, capsized: next.capsized } };
}

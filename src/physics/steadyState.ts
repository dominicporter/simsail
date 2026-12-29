import { initialState, stepBoat, type Controls } from './boat';
import type { BoatSpec } from './boatSpec';
import { RHO_SEAWATER } from './units';
import { ConstantWind } from './wind';

export interface SteadyState {
  /** Forward speed through the water, m/s (negative when blown backwards). */
  speed: number;
  leeway: number;
  heel: number;
  mainSheet: number;
  jibSheet: number;
  /** Yaw moment the rudder would need to cancel to hold this course, N·m. */
  yawMoment: number;
  /** Rudder angle that would roughly cancel that moment, radians (positive = to starboard). */
  balancingRudder: number;
}

interface SettleOptions {
  duration?: number;
  dt?: number;
}

/**
 * Sail on a fixed true wind angle with fixed sheets until speed settles.
 * Heading is held exactly, so this measures performance, not helm balance;
 * the yaw moment that would need correcting is reported instead.
 */
export function settle(
  spec: BoatSpec,
  tws: number,
  twa: number,
  mainSheet: number,
  jibSheet: number,
  { duration = 90, dt = 0.05 }: SettleOptions = {},
): SteadyState {
  const wind = new ConstantWind(tws, 0);
  const heading = -twa;
  const controls: Controls = { rudder: 0, mainSheet, jibSheet, mainHoist: 1, jibHoist: 1, mainReef: 0 };
  let state = initialState({ heading, u: 2 });

  const averageFrom = duration - 10;
  let samples = 0;
  let speed = 0;
  let leeway = 0;
  let heel = 0;
  let yawMoment = 0;

  for (let t = 0; t < duration; t += dt) {
    const result = stepBoat(spec, state, controls, wind, dt);
    state = { ...result.state, heading, r: 0 };
    if (t >= averageFrom) {
      samples++;
      speed += result.state.u;
      leeway += result.telemetry.leeway;
      heel += result.telemetry.heel;
      yawMoment += result.telemetry.forces.yawMoment;
    }
  }

  speed /= samples;
  yawMoment /= samples;
  const rudder = spec.rudder;
  const momentPerRadian =
    rudder.centreOfPressure.x * -0.5 * RHO_SEAWATER * speed * speed * rudder.area * rudder.count * rudder.section.liftSlope;

  return {
    speed,
    leeway: leeway / samples,
    heel: heel / samples,
    mainSheet,
    jibSheet,
    yawMoment,
    balancingRudder: momentPerRadian !== 0 ? -yawMoment / momentPerRadian : 0,
  };
}

/** Find the sheet settings that give the best speed on a given point of sail. */
export function optimiseTrim(spec: BoatSpec, tws: number, twa: number, options?: SettleOptions): SteadyState {
  let best = settle(spec, tws, twa, 0.5, 0.5, options);
  const search = (centreMain: number, centreJib: number, step: number) => {
    for (let i = -5; i <= 5; i++) {
      for (let j = -5; j <= 5; j++) {
        const mainSheet = centreMain + i * step;
        const jibSheet = centreJib + j * step;
        if (mainSheet < 0 || mainSheet > 1 || jibSheet < 0 || jibSheet > 1) continue;
        const result = settle(spec, tws, twa, mainSheet, jibSheet, options);
        if (result.speed > best.speed) best = result;
      }
    }
  };
  search(0.5, 0.5, 0.1);
  search(best.mainSheet, best.jibSheet, 0.02);
  return best;
}

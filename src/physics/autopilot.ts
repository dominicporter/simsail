import { DEG, clamp, wrapPi } from './units';

/**
 * A simple autopilot, in the style of a cruising boat's tiller or wheel pilot.
 *
 * - compass: holds a heading.
 * - wind: holds an apparent wind angle, so the course follows wind shifts.
 *
 * Steering is PID on the course error with yaw-rate damping, and the rudder
 * moves no faster than a real drive unit.
 */
export type AutopilotMode = 'off' | 'compass' | 'wind';

export interface Autopilot {
  mode: AutopilotMode;
  /** Heading (radians, clockwise from north) in compass mode; apparent wind angle (radians, + = starboard) in wind mode. */
  target: number;
  integral: number;
  /** Rudder angle the pilot is currently holding, radians. */
  rudder: number;
}

export interface AutopilotGains {
  /** Rudder per radian of course error. */
  proportional: number;
  /** Rudder per rad/s of yaw rate, damping the turn. */
  damping: number;
  /** Rudder per radian-second of accumulated error, to trim out weather or lee helm. */
  integral: number;
  /** Fastest the drive can move the rudder, rad/s. */
  rudderRate: number;
  /** Fraction of full rudder the pilot will use. */
  rudderLimit: number;
}

export const DEFAULT_GAINS: AutopilotGains = {
  proportional: 1.2,
  damping: 3.0,
  integral: 0.06,
  rudderRate: 8 * DEG,
  rudderLimit: 0.8,
};

export function createAutopilot(): Autopilot {
  return { mode: 'off', target: 0, integral: 0, rudder: 0 };
}

/** What the pilot needs to know about the boat. */
export interface PilotInputs {
  heading: number;
  /** Yaw rate, rad/s, positive = turning to starboard. */
  yawRate: number;
  /** Apparent wind angle, radians, positive = from starboard. */
  awa: number;
}

/**
 * Engage in a mode, holding the course the boat is on now. `currentRudder` is
 * where the helm is, so the pilot takes over smoothly.
 */
export function engage(pilot: Autopilot, mode: AutopilotMode, inputs: PilotInputs, currentRudder: number): void {
  pilot.mode = mode;
  pilot.target = mode === 'wind' ? inputs.awa : inputs.heading;
  pilot.integral = 0;
  pilot.rudder = currentRudder;
}

/** Change the course the pilot is holding. Positive turns the boat to starboard in either mode. */
export function adjustTarget(pilot: Autopilot, delta: number): void {
  if (pilot.mode === 'compass') {
    pilot.target = wrapPi(pilot.target + delta - Math.PI) + Math.PI;
  } else if (pilot.mode === 'wind') {
    // Turning to starboard brings the wind further to port: the angle decreases.
    pilot.target = wrapPi(pilot.target - delta);
  }
}

/**
 * Course error expressed as how far the boat should turn, radians, positive =
 * turn to starboard.
 */
export function courseError(pilot: Autopilot, inputs: PilotInputs): number {
  if (pilot.mode === 'compass') return wrapPi(pilot.target - inputs.heading);
  if (pilot.mode === 'wind') return wrapPi(inputs.awa - pilot.target);
  return 0;
}

/** Advance the pilot by dt and return the rudder angle it wants. */
export function steer(
  pilot: Autopilot,
  inputs: PilotInputs,
  maxRudder: number,
  dt: number,
  gains: AutopilotGains = DEFAULT_GAINS,
): number {
  if (pilot.mode === 'off') return pilot.rudder;
  const limit = maxRudder * gains.rudderLimit;
  const error = courseError(pilot, inputs);

  // Accumulate only while the error is modest, and never more than full rudder's worth.
  if (Math.abs(error) < 20 * DEG) pilot.integral += error * dt;
  const integralLimit = limit / gains.integral;
  pilot.integral = clamp(pilot.integral, -integralLimit, integralLimit);

  const wanted = clamp(
    gains.proportional * error - gains.damping * inputs.yawRate + gains.integral * pilot.integral,
    -limit,
    limit,
  );
  const step = gains.rudderRate * dt;
  pilot.rudder = clamp(wanted, pilot.rudder - step, pilot.rudder + step);
  return pilot.rudder;
}

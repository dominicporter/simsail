import { wrapPi } from './units';

export interface WindSample {
  /** True wind speed, m/s. */
  speed: number;
  /** Direction the wind blows from, radians clockwise from north. */
  fromDirection: number;
}

/**
 * Wind as a function of position and time. Everything asks the field for the
 * wind at a point, so gusts, shifts and wind shadow from land can be added
 * later without touching the boat physics.
 */
export interface WindField {
  sample(east: number, north: number, time: number): WindSample;
}

export class ConstantWind implements WindField {
  constructor(
    public speed: number,
    public fromDirection: number,
  ) {}

  sample(): WindSample {
    return { speed: this.speed, fromDirection: this.fromDirection };
  }
}

export interface ApparentWind {
  /** True wind speed, m/s. */
  tws: number;
  /** True wind angle relative to the bow, radians, positive = from starboard. */
  twa: number;
  /** Apparent wind speed, m/s. */
  aws: number;
  /** Apparent wind angle relative to the bow, radians, positive = from starboard. */
  awa: number;
  /** Air velocity relative to the boat in body axes (forward, starboard), m/s. */
  flowForward: number;
  flowStarboard: number;
}

/**
 * Wind felt on board, given the boat's heading and its velocity through the
 * water in body axes (u forward, v to starboard).
 */
export function apparentWind(wind: WindSample, heading: number, u: number, v: number): ApparentWind {
  const sinH = Math.sin(heading);
  const cosH = Math.cos(heading);

  // Air velocity in world axes (east, north): it moves away from where it blows from.
  const windEast = -wind.speed * Math.sin(wind.fromDirection);
  const windNorth = -wind.speed * Math.cos(wind.fromDirection);

  // World velocity of the boat.
  const boatEast = u * sinH + v * cosH;
  const boatNorth = u * cosH - v * sinH;

  const relEast = windEast - boatEast;
  const relNorth = windNorth - boatNorth;

  // Project onto body axes: forward = (sinH, cosH), starboard = (cosH, -sinH).
  const flowForward = relEast * sinH + relNorth * cosH;
  const flowStarboard = relEast * cosH - relNorth * sinH;

  return {
    tws: wind.speed,
    twa: wrapPi(wind.fromDirection - heading),
    aws: Math.hypot(flowForward, flowStarboard),
    awa: Math.atan2(-flowStarboard, -flowForward),
    flowForward,
    flowStarboard,
  };
}

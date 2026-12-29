import { describe, expect, it } from 'vitest';
import { snowgoose37Elite as spec } from '../boats/snowgoose37Elite';
import { adjustTarget, courseError, createAutopilot, engage, steer, type Autopilot } from './autopilot';
import { initialState, stepBoat, type BoatState, type Controls, type Telemetry } from './boat';
import { DEG, KNOT, wrapPi } from './units';
import { ConstantWind } from './wind';

const dt = 1 / 60;

/** Sail with the pilot steering; returns the final state and the largest overshoot seen after settling starts. */
function sail(pilot: Autopilot, state: BoatState, wind: ConstantWind, seconds: number) {
  const controls: Controls = { rudder: 0, mainSheet: 0.6, jibSheet: 0.5, mainHoist: 1, jibHoist: 1, mainReef: 0 };
  let telemetry: Telemetry = stepBoat(spec, state, controls, wind, 0).telemetry;
  const errors: number[] = [];
  for (let t = 0; t < seconds; t += dt) {
    controls.rudder = steer(pilot, { heading: state.heading, yawRate: state.r, awa: telemetry.awa }, spec.rudder.maxAngle, dt);
    const result = stepBoat(spec, state, controls, wind, dt);
    state = result.state;
    telemetry = result.telemetry;
    errors.push(courseError(pilot, { heading: state.heading, yawRate: state.r, awa: telemetry.awa }));
  }
  return { state, telemetry, errors };
}

describe('autopilot', () => {
  const wind = new ConstantWind(14 * KNOT, 0);
  const reaching = () => initialState({ heading: 270 * DEG, u: 3 });

  it('holds its heading in compass mode where the boat would otherwise round up', () => {
    const pilot = createAutopilot();
    const start = reaching();
    engage(pilot, 'compass', { heading: start.heading, yawRate: 0, awa: 0 }, 0);
    const { state } = sail(pilot, start, wind, 120);
    expect(Math.abs(wrapPi(state.heading - 270 * DEG))).toBeLessThan(2 * DEG);
  });

  it('turns to a new heading without large overshoot', () => {
    const pilot = createAutopilot();
    const start = reaching();
    engage(pilot, 'compass', { heading: start.heading, yawRate: 0, awa: 0 }, 0);
    adjustTarget(pilot, -30 * DEG); // 30° to port, bearing away from the northerly
    const { state, errors } = sail(pilot, start, wind, 90);
    expect(Math.abs(wrapPi(state.heading - 240 * DEG))).toBeLessThan(2 * DEG);
    // Once the error has changed sign (overshoot), it should stay small.
    const overshoot = Math.max(...errors.filter((e) => e > 0));
    expect(overshoot).toBeLessThan(6 * DEG);
  });

  it('holds an apparent wind angle in wind mode, following a wind shift', () => {
    const pilot = createAutopilot();
    const shifty = new ConstantWind(14 * KNOT, 0);
    let { state, telemetry } = sail(createAutopilot(), reaching(), shifty, 1);
    engage(pilot, 'wind', { heading: state.heading, yawRate: 0, awa: telemetry.awa }, 0);
    const held = pilot.target;
    ({ state, telemetry } = sail(pilot, state, shifty, 30));

    shifty.fromDirection = 20 * DEG; // the wind veers 20°
    ({ state, telemetry } = sail(pilot, state, shifty, 120));
    expect(Math.abs(wrapPi(telemetry.awa - held))).toBeLessThan(3 * DEG);
    // The boat has turned with the wind, so it now heads further north (towards 290°).
    expect(wrapPi(state.heading - 270 * DEG)).toBeGreaterThan(10 * DEG);
  });

  it('adjusts the wind angle in the right direction', () => {
    const pilot = createAutopilot();
    engage(pilot, 'wind', { heading: 0, yawRate: 0, awa: 60 * DEG }, 0);
    adjustTarget(pilot, 10 * DEG); // turn to starboard: towards a wind from starboard
    expect(pilot.target).toBeCloseTo(50 * DEG, 9);
  });

  it('moves the rudder no faster than its drive allows', () => {
    const pilot = createAutopilot();
    engage(pilot, 'compass', { heading: 0, yawRate: 0, awa: 0 }, 0);
    adjustTarget(pilot, 90 * DEG);
    const rudder = steer(pilot, { heading: 0, yawRate: 0, awa: 0 }, spec.rudder.maxAngle, 0.5);
    expect(rudder).toBeCloseTo(4 * DEG, 9);
  });

  it('does nothing when off', () => {
    const pilot = createAutopilot();
    expect(steer(pilot, { heading: 0, yawRate: 0, awa: 0 }, spec.rudder.maxAngle, 1)).toBe(0);
  });
});

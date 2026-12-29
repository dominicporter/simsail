import { describe, expect, it } from 'vitest';
import { snowgoose37Elite as spec } from '../boats/snowgoose37Elite';
import {
  blanketing,
  capsizeAngle,
  initialState,
  reefedSize,
  rightingMoment,
  stepBoat,
  type BoatState,
  type Controls,
} from './boat';
import { optimiseTrim, settle } from './steadyState';
import { DEG, KNOT } from './units';
import { ConstantWind } from './wind';

const trimmed: Controls = { rudder: 0, mainSheet: 0.4, jibSheet: 0.3, mainHoist: 1, jibHoist: 1, mainReef: 0 };

/** Run with fixed controls, or with `holdCourse` a simple helmsman keeps the starting heading. */
function run(state: BoatState, controls: Controls, wind: ConstantWind, seconds: number, dt = 1 / 60, holdCourse = false) {
  let current = state;
  let telemetry = stepBoat(spec, current, controls, wind, dt).telemetry;
  for (let t = 0; t < seconds; t += dt) {
    const rudder = holdCourse ? 2 * (state.heading - current.heading) - 3 * current.r : controls.rudder;
    const result = stepBoat(spec, current, { ...controls, rudder }, wind, dt);
    current = result.state;
    telemetry = result.telemetry;
  }
  return { state: current, telemetry };
}

describe('righting moment', () => {
  it('is zero upright and restoring either way', () => {
    expect(rightingMoment(spec, 0)).toBe(0);
    expect(rightingMoment(spec, 3 * DEG)).toBeGreaterThan(0);
    expect(rightingMoment(spec, -3 * DEG)).toBeLessThan(0);
  });

  it('peaks when a hull lifts and is gone at the capsize angle', () => {
    const atFly = rightingMoment(spec, spec.stability.hullFlyAngle);
    expect(atFly).toBeGreaterThan(rightingMoment(spec, 2 * DEG));
    expect(atFly).toBeGreaterThan(rightingMoment(spec, 30 * DEG));
    expect(rightingMoment(spec, capsizeAngle(spec))).toBeCloseTo(0, 3);
  });
});

describe('boat dynamics', () => {
  const wind = new ConstantWind(12 * KNOT, 0);

  it('slows down without reversing when coasting with the sails down', () => {
    const calm = new ConstantWind(0, 0);
    const lowered = { ...trimmed, mainHoist: 0, jibHoist: 0 };
    const start = initialState({ u: 3, mainHoist: 0, jibHoist: 0 });
    const after30s = run(start, lowered, calm, 30).state;
    const after120s = run(start, lowered, calm, 120).state;
    expect(after30s.u).toBeLessThan(1.5);
    expect(after120s.u).toBeLessThan(after30s.u);
    expect(after120s.u).toBeGreaterThan(0);
  });

  it('turns to starboard with positive rudder', () => {
    const { state } = run(initialState({ heading: 90 * DEG, u: 3 }), { ...trimmed, rudder: 15 * DEG }, wind, 5);
    expect(state.heading).toBeGreaterThan(100 * DEG);
  });

  it('turns to port with negative rudder', () => {
    const { state } = run(initialState({ heading: 90 * DEG, u: 3 }), { ...trimmed, rudder: -15 * DEG }, wind, 5);
    expect(state.heading).toBeLessThan(80 * DEG);
  });

  it('heels and slides to leeward', () => {
    // Heading east with a northerly: wind from port, so leeward is starboard.
    const { telemetry } = run(initialState({ heading: 90 * DEG, u: 3 }), trimmed, wind, 20);
    expect(telemetry.heel).toBeGreaterThan(0);
    expect(telemetry.leeway).toBeGreaterThan(0);
  });

  it('flies a hull and capsizes if the sheets are held in a storm', () => {
    const storm = new ConstantWind(55 * KNOT, 0);
    const { state } = run(initialState({ heading: 90 * DEG, u: 3 }), { ...trimmed, mainSheet: 0, jibSheet: 0 }, storm, 30);
    expect(state.capsized).toBe(true);
  });

  it('does not capsize in a moderate breeze', () => {
    const { state } = run(initialState({ heading: 90 * DEG, u: 3 }), trimmed, wind, 60);
    expect(state.capsized).toBe(false);
  });
});

describe('reefing and furling', () => {
  const fresh = new ConstantWind(22 * KNOT, 0);
  const reach = initialState({ heading: 90 * DEG, u: 3 });

  it('shrinks the main with each reef', () => {
    const main = spec.sails.main;
    expect(reefedSize(main, 0)).toEqual({ area: 1, height: 1 });
    expect(reefedSize(main, 1).area).toBeLessThan(1);
    expect(reefedSize(main, 2).area).toBeLessThan(reefedSize(main, 1).area);
    expect(reefedSize(main, 1.5).area).toBeCloseTo((reefedSize(main, 1).area + reefedSize(main, 2).area) / 2, 9);
  });

  it('takes time to put a reef in', () => {
    const { state } = run(reach, { ...trimmed, mainReef: 2 }, fresh, 5);
    expect(state.mainReef).toBeGreaterThan(0);
    expect(state.mainReef).toBeLessThan(1);
    const later = run(reach, { ...trimmed, mainReef: 2 }, fresh, 40).state;
    expect(later.mainReef).toBe(2);
  });

  it('reduces heel when reefed and partly furled', () => {
    const full = run(reach, trimmed, fresh, 40, 1 / 60, true).telemetry;
    const reefed = run(
      { ...reach, mainReef: 2, jibHoist: 0.6 },
      { ...trimmed, mainReef: 2, jibHoist: 0.6 },
      fresh,
      40,
      1 / 60,
      true,
    ).telemetry;
    expect(Math.abs(reefed.heel)).toBeLessThan(Math.abs(full.heel));
  });

  it('does not let the main blanket the genoa on a reach', () => {
    expect(blanketing(70 * DEG, 18, 46)).toBe(0);
  });

  it('blanketing the genoa when running, more with a bigger main', () => {
    const small = blanketing(175 * DEG, 10, 46);
    const big = blanketing(175 * DEG, 18, 46);
    expect(small).toBeGreaterThan(0);
    expect(big).toBeGreaterThan(small);
    expect(big).toBeLessThan(1);
  });
});

describe('steady-state performance', () => {
  const tws = 12 * KNOT;


  it('makes no headway straight into the wind', () => {
    const { speed } = settle(spec, tws, 0, 0, 0);
    expect(speed).toBeLessThan(0);
  });

  const quick = { duration: 60 };

  it('is slower close-hauled than on a reach, but still makes way', () => {
    const closeHauled = optimiseTrim(spec, tws, 45 * DEG, quick);
    const reach = optimiseTrim(spec, tws, 90 * DEG, quick);
    expect(closeHauled.speed).toBeLessThan(reach.speed);
    expect(closeHauled.speed / KNOT).toBeGreaterThan(2);
  });

  it('is slower with the sheets badly trimmed', () => {
    const best = optimiseTrim(spec, tws, 90 * DEG, quick);
    const overTrimmed = settle(spec, tws, 90 * DEG, 0, 0, quick);
    expect(overTrimmed.speed).toBeLessThan(best.speed);
  });

  it('goes faster in more wind', () => {
    const light = optimiseTrim(spec, 8 * KNOT, 90 * DEG, quick);
    const fresh = optimiseTrim(spec, 16 * KNOT, 90 * DEG, quick);
    expect(fresh.speed).toBeGreaterThan(light.speed);
  });
});

describe('getting out of irons', () => {
  it('falls off and sails away from sternway with the helm reversed and the main eased', () => {
    const wind = new ConstantWind(12 * KNOT, 0);
    let state = initialState({ heading: 10 * DEG, u: -1 });
    let awa = stepBoat(spec, state, trimmed, wind, 0).telemetry.awa;
    let fallenOff = false;
    for (let t = 0; t < 120; t += 1 / 60) {
      if (Math.abs(awa) > 55 * DEG) fallenOff = true;
      const controls: Controls = { ...trimmed, mainSheet: state.u > 1.5 ? 0.45 : 1, jibSheet: 0.35 };
      if (!fallenOff) {
        // Going astern the rudder works backwards: put it over to push the bow off the wind.
        controls.rudder = Math.sign(state.u) * -Math.sign(awa) * 30 * DEG;
      } else {
        const error = Math.sign(awa) * 75 * DEG - awa;
        controls.rudder = Math.max(-30 * DEG, Math.min(30 * DEG, -1.5 * error));
      }
      const step = stepBoat(spec, state, controls, wind, 1 / 60);
      state = step.state;
      awa = step.telemetry.awa;
    }
    expect(fallenOff).toBe(true);
    expect(state.u).toBeGreaterThan(1.5);
  });
});

describe('tacking', () => {
  it('gets through a tack with the helm hard over and the genoa backed', () => {
    const wind = new ConstantWind(12 * KNOT, 0);
    const trim = optimiseTrim(spec, 12 * KNOT, 50 * DEG, { duration: 40 });
    const controls: Controls = { ...trimmed, mainSheet: trim.mainSheet, jibSheet: trim.jibSheet };
    // Close-hauled on starboard tack (wind on the starboard bow), then put the helm over.
    let state = run(initialState({ heading: 310 * DEG, u: trim.speed }), controls, wind, 20, 1 / 60, true).state;
    let awa = stepBoat(spec, state, controls, wind, 0).telemetry.awa;
    for (let t = 0; t < 40 && awa > -40 * DEG; t += 1 / 60) {
      const step = stepBoat(spec, state, { ...controls, rudder: spec.rudder.maxAngle, jibBacked: true }, wind, 1 / 60);
      state = step.state;
      awa = step.telemetry.awa;
    }
    expect(awa).toBeLessThan(-40 * DEG);
    expect(state.u).toBeGreaterThan(0);
  });
});

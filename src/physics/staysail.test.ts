import { describe, expect, it } from 'vitest';
import { diamond24 } from '../boats/diamond24';
import { snowgoose37Elite } from '../boats/snowgoose37Elite';
import { evaluate, initialState, stepBoat, type Controls } from './boat';
import { DEG, KNOT } from './units';
import { ConstantWind } from './wind';

const base: Controls = { rudder: 0, mainSheet: 0.4, jibSheet: 0.3, mainHoist: 1, jibHoist: 1, mainReef: 0, staysailSheet: 0.3 };
// Wind from the north; the boat heads west on a beam reach, wind on the starboard side.
const wind = new ConstantWind(12 * KNOT, 0);
const reaching = { heading: 270 * DEG, u: 5 * KNOT };

describe('staysail', () => {
  it('is sized from its triangle', () => {
    expect(snowgoose37Elite.sails.staysail!.area).toBeGreaterThan(8);
    expect(snowgoose37Elite.sails.staysail!.area).toBeLessThan(11);
    expect(diamond24.sails.staysail!.area).toBeGreaterThan(3);
    expect(diamond24.sails.staysail!.area).toBeLessThan(4.5);
  });

  it('starts down and adds drive once hoisted', () => {
    for (const spec of [snowgoose37Elite, diamond24]) {
      const down = evaluate(spec, initialState(reaching), base, wind).telemetry;
      expect(down.staysail.fx).toBe(0);
      const up = evaluate(spec, initialState({ ...reaching, staysailHoist: 1 }), { ...base, staysailHoist: 1 }, wind).telemetry;
      expect(up.staysail.fx).toBeGreaterThan(0);
      expect(up.forces.sailDrive).toBeGreaterThan(down.forces.sailDrive);
    }
  });

  it('draws more with the genoa rolled away', () => {
    const controls = { ...base, staysailHoist: 1 };
    const behindGenoa = evaluate(diamond24, initialState({ ...reaching, staysailHoist: 1 }), controls, wind).telemetry;
    const alone = evaluate(diamond24, initialState({ ...reaching, staysailHoist: 1, jibHoist: 0 }), { ...controls, jibHoist: 0 }, wind).telemetry;
    expect(alone.staysail.fx).toBeGreaterThan(behindGenoa.staysail.fx);
  });

  it('hoists over a few seconds', () => {
    let state = initialState(reaching);
    for (let i = 0; i < 60; i++) state = stepBoat(diamond24, state, { ...base, staysailHoist: 1 }, wind, 0.05).state;
    expect(state.staysailHoist).toBeGreaterThan(0.3);
    expect(state.staysailHoist).toBeLessThan(1);
  });

  it('is held backed with sheets each side, but a self-tacker is not', () => {
    // Wind from starboard puts the sails to port; hold them on starboard as if backed.
    const backed = { ...base, staysailHoist: 1, jibBacked: true };
    const held = { ...reaching, staysailHoist: 1, staysailSide: 1, jibSide: 1 };
    const janus = evaluate(diamond24, initialState(held), backed, wind).telemetry;
    const tahnee = evaluate(snowgoose37Elite, initialState(held), backed, wind).telemetry;
    expect(Math.sign(janus.staysail.sheetAngle)).toBe(1);
    expect(Math.sign(tahnee.staysail.sheetAngle)).toBe(-1);
  });
});

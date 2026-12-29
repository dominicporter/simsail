import { describe, expect, it } from 'vitest';
import { optimiseTrim } from '../physics/steadyState';
import { DEG, KNOT } from '../physics/units';
import { CALIBRATION_TARGETS, snowgoose37Elite } from './snowgoose37Elite';

describe('Snowgoose 37 Elite against owner reports', () => {
  for (const target of CALIBRATION_TARGETS) {
    it(`sails ${target.minKnots}–${target.maxKnots} kn at ${target.twa}° in ${target.tws} kn of wind`, () => {
      const { speed } = optimiseTrim(snowgoose37Elite, target.tws * KNOT, target.twa * DEG, { duration: 60 });
      expect(speed / KNOT).toBeGreaterThanOrEqual(target.minKnots);
      expect(speed / KNOT).toBeLessThanOrEqual(target.maxKnots);
    });
  }

  it('has close to neutral helm on a reach', () => {
    const { balancingRudder } = optimiseTrim(snowgoose37Elite, 14 * KNOT, 90 * DEG, { duration: 60 });
    expect(Math.abs(balancingRudder)).toBeLessThan(3 * DEG);
  });

  it('heels very little in a moderate breeze', () => {
    const { heel } = optimiseTrim(snowgoose37Elite, 14 * KNOT, 60 * DEG, { duration: 60 });
    expect(Math.abs(heel)).toBeLessThan(3 * DEG);
  });
});

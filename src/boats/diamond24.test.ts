import { describe, expect, it } from 'vitest';
import { optimiseTrim } from '../physics/steadyState';
import { DEG, KNOT } from '../physics/units';
import { DIAMOND24_EXPECTATIONS, diamond24 } from './diamond24';
import { FLEET, fleetBoat } from './fleet';

describe('Diamond 24 (Janus)', () => {
  for (const target of DIAMOND24_EXPECTATIONS) {
    it(`sails ${target.minKnots}–${target.maxKnots} kn at ${target.twa}° in ${target.tws} kn of wind`, () => {
      const { speed } = optimiseTrim(diamond24, target.tws * KNOT, target.twa * DEG, { duration: 60 });
      expect(speed / KNOT).toBeGreaterThanOrEqual(target.minKnots);
      expect(speed / KNOT).toBeLessThanOrEqual(target.maxKnots);
    });
  }

  it('is slower than the bigger Snowgoose on a reach', () => {
    const janus = optimiseTrim(diamond24, 12 * KNOT, 90 * DEG, { duration: 60 });
    const tahnee = optimiseTrim(fleetBoat('tahnee').spec, 12 * KNOT, 90 * DEG, { duration: 60 });
    expect(janus.speed).toBeLessThan(tahnee.speed);
  });

  it('carries a little weather helm upwind and is close to neutral on a reach', () => {
    const upwind = optimiseTrim(diamond24, 14 * KNOT, 50 * DEG, { duration: 60 });
    const reach = optimiseTrim(diamond24, 14 * KNOT, 90 * DEG, { duration: 60 });
    expect(Math.abs(upwind.balancingRudder)).toBeLessThan(6 * DEG);
    expect(Math.abs(reach.balancingRudder)).toBeLessThan(3 * DEG);
  });
});

describe('fleet', () => {
  it('has Tahnee, Janus and Twin Wakes, each with a unique id', () => {
    expect(FLEET.map((boat) => boat.name)).toEqual(['Tahnee', 'Janus', 'Twin Wakes']);
    expect(new Set(FLEET.map((boat) => boat.id)).size).toBe(FLEET.length);
  });

  it('falls back to the first boat for an unknown id', () => {
    expect(fleetBoat('nonesuch').id).toBe('tahnee');
    expect(fleetBoat('janus').spec).toBe(diamond24);
  });
});

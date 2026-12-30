import { describe, expect, it } from 'vitest';
import { optimiseTrim } from '../physics/steadyState';
import { DEG, KNOT } from '../physics/units';
import { CATALAC8M_EXPECTATIONS, catalac8m } from './catalac8m';
import { fleetBoat } from './fleet';

describe('Catalac 8M (Twin Wakes)', () => {
  for (const target of CATALAC8M_EXPECTATIONS) {
    it(`sails ${target.minKnots}–${target.maxKnots} kn at ${target.twa}° in ${target.tws} kn of wind`, () => {
      const { speed } = optimiseTrim(catalac8m, target.tws * KNOT, target.twa * DEG, { duration: 60 });
      expect(speed / KNOT).toBeGreaterThanOrEqual(target.minKnots);
      expect(speed / KNOT).toBeLessThanOrEqual(target.maxKnots);
    });
  }

  it('sits between Janus and Tahnee on a reach', () => {
    const reach = (id: string) => optimiseTrim(fleetBoat(id).spec, 12 * KNOT, 90 * DEG, { duration: 60 }).speed;
    const twinWakes = reach('twin-wakes');
    expect(twinWakes).toBeGreaterThan(reach('janus'));
    expect(twinWakes).toBeLessThan(reach('tahnee'));
  });

  it('carries a little weather helm upwind and is close to neutral on a reach', () => {
    const upwind = optimiseTrim(catalac8m, 14 * KNOT, 50 * DEG, { duration: 60 });
    const reach = optimiseTrim(catalac8m, 14 * KNOT, 90 * DEG, { duration: 60 });
    expect(Math.abs(upwind.balancingRudder)).toBeLessThan(6 * DEG);
    expect(Math.abs(reach.balancingRudder)).toBeLessThan(3 * DEG);
  });

  it('is in the fleet', () => {
    expect(fleetBoat('twin-wakes').spec).toBe(catalac8m);
  });
});

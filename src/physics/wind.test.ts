import { describe, expect, it } from 'vitest';
import { DEG } from './units';
import { apparentWind } from './wind';

const northerly = { speed: 10, fromDirection: 0 };

describe('apparentWind', () => {
  it('is on the nose when heading into the wind', () => {
    const air = apparentWind(northerly, 0, 0, 0);
    expect(air.awa).toBeCloseTo(0, 9);
    expect(air.aws).toBeCloseTo(10, 9);
  });

  it('comes from port when the wind is on the left', () => {
    const air = apparentWind(northerly, 90 * DEG, 0, 0);
    expect(air.awa).toBeCloseTo(-90 * DEG, 9);
    expect(air.twa).toBeCloseTo(-90 * DEG, 9);
  });

  it('comes from starboard when the wind is on the right', () => {
    const air = apparentWind(northerly, 270 * DEG, 0, 0);
    expect(air.awa).toBeCloseTo(90 * DEG, 9);
  });

  it('moves forward and strengthens as the boat speeds up on a beam reach', () => {
    const air = apparentWind(northerly, 270 * DEG, 5, 0);
    expect(air.awa).toBeCloseTo(Math.atan2(10, 5), 9);
    expect(air.aws).toBeCloseTo(Math.hypot(10, 5), 9);
  });

  it('weakens when running downwind', () => {
    const air = apparentWind(northerly, 180 * DEG, 4, 0);
    expect(air.aws).toBeCloseTo(6, 9);
    expect(Math.abs(air.awa)).toBeCloseTo(Math.PI, 9);
  });
});

import { describe, expect, it } from 'vitest';
import { KNOT } from '../physics/units';
import { effectiveFetch, fetchAlong, OPEN_SEA_FETCH, SeaState, WAVE_COUNT, windSea, type Coast } from './seaState';

/** Land everywhere east of x = 2 km, inside a 50 km square of chart. */
const coast: Coast = {
  heightAt: (east) => (east > 2000 ? 10 : -10),
  covers: (east, north) => Math.abs(east) < 25_000 && Math.abs(north) < 25_000,
};

describe('wind sea', () => {
  it('is calm with no wind', () => {
    expect(windSea(0, 10_000)).toEqual({ height: 0, peakPeriod: 0 });
  });

  it('builds a short, low sea over a short fetch', () => {
    // 15 knots over 20 km: about 0.56 m at 3.3 s.
    const sea = windSea(15 * KNOT, 20_000);
    expect(sea.height).toBeCloseTo(0.56, 2);
    expect(sea.peakPeriod).toBeCloseTo(3.35, 2);
  });

  it('grows with fetch and wind', () => {
    expect(windSea(15 * KNOT, 80_000).height).toBeGreaterThan(windSea(15 * KNOT, 20_000).height);
    expect(windSea(25 * KNOT, 20_000).height).toBeGreaterThan(windSea(15 * KNOT, 20_000).height);
  });

  it('stops growing once fully developed', () => {
    // Pierson–Moskowitz: Hs = 0.243 U²/g, about 2.5 m at 10 m/s.
    const sea = windSea(10, 10_000_000);
    expect(sea.height).toBeCloseTo((0.243 * 100) / 9.81, 5);
    expect(sea.peakPeriod).toBeCloseTo((8.13 * 10) / 9.81, 5);
  });
});

describe('fetch', () => {
  it('runs to the shore upwind', () => {
    // Wind from the east (090°): land 2 km away.
    expect(fetchAlong(coast, 0, 0, Math.PI / 2)).toBe(2100);
  });

  it('is open sea beyond the chart', () => {
    expect(fetchAlong(coast, 0, 0, -Math.PI / 2)).toBe(OPEN_SEA_FETCH);
  });

  it('averages over the radials either side of the wind', () => {
    // The cos²/cos weighting makes a straight shore's effective fetch its distance straight upwind.
    expect(effectiveFetch(coast, 0, 0, Math.PI / 2)).toBeCloseTo(2050, -2);
  });
});

describe('sea state', () => {
  const sea = () => {
    const s = new SeaState();
    s.setWind(15 * KNOT, 0, 20_000);
    s.settle();
    s.advance(0, 0, 0);
    return s;
  };

  it('has the significant wave height it was set to', () => {
    const s = sea();
    let variance = 0;
    for (let i = 0; i < WAVE_COUNT; i++) variance += s.amplitude[i]! ** 2 / 2;
    // Hs = 4σ, less a little where the steepness limit trims the shortest waves.
    expect(4 * Math.sqrt(variance)).toBeGreaterThan(0.95 * s.height);
    expect(4 * Math.sqrt(variance)).toBeLessThanOrEqual(s.height + 1e-9);
  });

  it('sends the waves downwind', () => {
    // Wind from the north: waves travel south, which is +z in the scene.
    const s = sea();
    expect(s.dirZ[0]).toBeCloseTo(1, 5);
  });

  it('builds gradually when the wind rises', () => {
    const s = sea();
    const before = s.height;
    s.setWind(25 * KNOT, 0, 20_000);
    s.advance(5, 0, 0);
    expect(s.height).toBeGreaterThan(before);
    expect(s.height).toBeLessThan(windSea(25 * KNOT, 20_000).height);
  });

  it('keeps the water under the boat steady as the waves turn', () => {
    const s = sea();
    const boat = { x: 4000, z: -3000 };
    s.advance(10, boat.x, boat.z);
    const before = s.sample(boat.x, boat.z).height;
    s.setWind(15 * KNOT, 0.5, 20_000);
    // A tiny time step, so any change comes from the turn, not the waves moving on.
    s.advance(10.0001, boat.x, boat.z);
    expect(s.sample(boat.x, boat.z).height).toBeCloseTo(before, 2);
  });
});

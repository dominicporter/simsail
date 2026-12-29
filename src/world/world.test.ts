import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { snowgoose37Elite as spec } from '../boats/snowgoose37Elite';
import { initialState } from '../physics/boat';
import { formatLatLon, toLatLon, toLocal } from './geo';
import { applyGrounding } from './grounding';
import { Terrain, type TerrainMeta } from './terrain';

const origin = { lat: 55.995, lon: -3.225 };

describe('geo', () => {
  it('converts to local metres and back', () => {
    const point = { lat: 56.0335, lon: -3.1375 };
    const local = toLocal(origin, point);
    // Inchkeith is about 5.5 km east and 4.3 km north of the start.
    expect(local.east).toBeCloseTo(5460, -2);
    expect(local.north).toBeCloseTo(4281, -2);
    const back = toLatLon(origin, local);
    expect(back.lat).toBeCloseTo(point.lat, 9);
    expect(back.lon).toBeCloseTo(point.lon, 9);
  });

  it('formats like a chart plotter', () => {
    expect(formatLatLon(origin)).toBe('55°59.70′N 003°13.50′W');
  });
});

/** A 3×3 grid, 100 m apart, centred on the origin: the north row is land. */
function smallTerrain(): Terrain {
  const meta: TerrainMeta = { name: 'test', origin, cell: 100, cols: 3, rows: 3, west: -100, south: -100, scale: 0.1, attribution: '' };
  return new Terrain(meta, Int16Array.from([-50, -50, -50, -50, -50, -50, 20, 20, 20]));
}

describe('terrain', () => {
  it('interpolates between grid points', () => {
    const terrain = smallTerrain();
    expect(terrain.heightAt(0, 0)).toBeCloseTo(-5);
    expect(terrain.heightAt(0, 50)).toBeCloseTo(-1.5);
    expect(terrain.heightAt(0, 100)).toBeCloseTo(2);
  });

  it('is open sea outside the grid', () => {
    expect(smallTerrain().heightAt(5000, 0)).toBeLessThan(-10);
  });
});

describe('grounding', () => {
  it('stops a boat sailing into shallow water and lets it back off', () => {
    const terrain = smallTerrain();
    // Heading north into shallowing water.
    const before = initialState({ north: 40, heading: 0, u: 3 });
    const deeper = applyGrounding(terrain, spec, before, { ...before, north: 41 });
    expect(deeper.aground).toBe(false);

    // Depth goes from 5 m at north 0 to 2 m above water at north 100; the bow is 5.15 m ahead.
    const shallow = initialState({ north: 56, heading: 0, u: 3 });
    const blocked = applyGrounding(terrain, spec, shallow, { ...shallow, north: 57 });
    expect(blocked.aground).toBe(true);
    expect(blocked.state.north).toBe(56);
    expect(blocked.state.u).toBe(0);

    const backing = applyGrounding(terrain, spec, shallow, { ...shallow, north: 55, u: -1 });
    expect(backing.aground).toBe(true);
    expect(backing.state.north).toBe(55);
  });
});

describe('Firth of Forth data', () => {
  const meta = JSON.parse(readFileSync(new URL('../../public/coast/forth.json', import.meta.url), 'utf8')) as TerrainMeta;
  const heights = new Int16Array(readFileSync(new URL('../../public/coast/forth.bin', import.meta.url)).buffer.slice(0));
  const terrain = new Terrain(meta, heights);
  const height = (lat: number, lon: number) => {
    const { east, north } = toLocal(meta.origin, { lat, lon });
    return terrain.heightAt(east, north);
  };

  it('starts the boat in water deep enough to sail', () => {
    expect(height(meta.origin.lat, meta.origin.lon)).toBeLessThan(-spec.draft);
  });

  it('has the islands and both shores', () => {
    expect(height(56.0335, -3.1375)).toBeGreaterThan(0); // Inchkeith
    expect(height(56.0295, -3.3025)).toBeGreaterThan(0); // Inchcolm
    expect(height(56.1855, -2.557)).toBeGreaterThan(0); // Isle of May
    expect(height(56.11, -3.16)).toBeGreaterThan(0); // Kirkcaldy
    expect(height(55.9486, -3.1999)).toBeGreaterThan(80); // Castle Rock, Edinburgh
    expect(height(56.08, -3.0)).toBeLessThan(-10); // mid-firth
  });
});

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { snowgoose37Elite as spec } from '../boats/snowgoose37Elite';
import { initialState } from '../physics/boat';
import { withDefaults } from '../render/seaMarks';
import { Obstacles, type Features, type Structure } from './features';
import { applyGrounding } from './grounding';
import { isLit, rhythm } from './lightRhythm';

describe('light rhythms', () => {
  const litAt = (character: string, group: number | undefined, period: number | undefined, times: number[]) => {
    const r = rhythm({ colour: 'white', character, group, period });
    return times.map((t) => isLit(r, t));
  };

  it('flashes groups then goes dark: Fl(2) 10s', () => {
    expect(litAt('Fl', 2, 10, [0.2, 0.8, 1.7, 2.5, 5, 10.2])).toEqual([true, false, true, false, false, true]);
  });

  it('gives cardinals their quick flashes: Q(3) 10s, Q(6)+LFl 15s, continuous Q', () => {
    expect(rhythm({ colour: 'white', character: 'Q', group: 3, period: 10 }).on).toHaveLength(3);
    const south = rhythm({ colour: 'white', character: 'Q+LFl', group: 6, period: 15 });
    expect(south.on).toHaveLength(7);
    expect(south.on[6]![1] - south.on[6]![0]).toBe(2);
    expect(south.period).toBe(15);
    expect(litAt('Q', undefined, undefined, [0.2, 0.6, 1.2])).toEqual([true, false, true]);
  });

  it('handles isophase, occulting and fixed lights', () => {
    expect(litAt('Iso', undefined, 4, [1, 3])).toEqual([true, false]);
    expect(litAt('Oc', undefined, 4, [0.5, 2])).toEqual([false, true]);
    expect(litAt('F', undefined, undefined, [0, 7.3])).toEqual([true, true]);
  });

  it('stretches a period too short for its flashes', () => {
    expect(rhythm({ colour: 'red', character: 'Fl', group: 4, period: 2 }).period).toBe(5.5);
  });
});

const pier: Structure = { kind: 'pier', area: false, points: [[0, 50], [0, 150]], height: 2.5, width: 3 };
const breakwater: Structure = { kind: 'breakwater', area: true, points: [[100, 0], [140, 0], [140, 20], [100, 20]], height: 4, width: 6 };

describe('harbour obstacles', () => {
  const obstacles = new Obstacles([pier, breakwater]);

  it('finds centre-line and outlined structures', () => {
    expect(obstacles.heightAt(1, 100)).toBe(2.5);
    expect(obstacles.heightAt(3, 100)).toBe(-Infinity);
    expect(obstacles.heightAt(120, 10)).toBe(4);
    expect(obstacles.heightAt(120, 25)).toBe(-Infinity);
  });

  it('stops a boat running into a pier, even one narrower than the boat is long', () => {
    const open = { heightAt: (e: number, n: number) => Math.max(-10, obstacles.heightAt(e, n)) };
    // Heading east, beam-on to the pier; the bow reaches it at about east = −6.7.
    const before = initialState({ east: -7, north: 100, heading: Math.PI / 2, u: 3 });
    const result = applyGrounding(open, spec, before, { ...before, east: -6.5 });
    expect(result.aground).toBe(true);
    expect(result.state.east).toBe(-7);
  });
});

describe('IALA defaults', () => {
  it('makes port marks red cans and starboard marks green cones', () => {
    expect(withDefaults({ type: 'buoy_lateral', category: 'port', east: 0, north: 0, colours: [] })).toMatchObject({ colours: ['red'], shape: 'can' });
    expect(withDefaults({ type: 'buoy_lateral', category: 'starboard', east: 0, north: 0, colours: [] })).toMatchObject({ colours: ['green'], shape: 'conical' });
  });

  it('gives cardinals their bands and topmarks', () => {
    const north = withDefaults({ type: 'buoy_cardinal', category: 'north', east: 0, north: 0, colours: [] });
    expect(north).toMatchObject({ colours: ['black', 'yellow'], pattern: 'horizontal', shape: 'pillar', topmark: { shape: '2 cones up' } });
  });

  it('paints a cardinal topmark black when the data gives only its shape', () => {
    const south = withDefaults({ type: 'buoy_cardinal', category: 'south', east: 0, north: 0, colours: ['yellow', 'black'], topmark: { shape: '2 cones down', colours: [] } });
    expect(south.topmark).toEqual({ shape: '2 cones down', colours: ['black'] });
  });
});

describe('Firth of Forth harbours and marks', () => {
  const features = JSON.parse(readFileSync(new URL('../../public/coast/forth-features.json', import.meta.url), 'utf8')) as Features;

  it('has the harbour walls and buoyage', () => {
    expect(features.structures.filter((s) => s.kind === 'breakwater').length).toBeGreaterThan(40);
    expect(features.marks.filter((m) => m.type === 'buoy_cardinal')).toHaveLength(8);
    expect(features.marks.find((m) => m.name === 'Leith West Breakwater Lighthouse')?.light).toMatchObject({ character: 'LFl', colour: 'green' });
  });

  it('leaves the start clear of structures', () => {
    expect(new Obstacles(features.structures).heightAt(0, 0)).toBe(-Infinity);
  });
});

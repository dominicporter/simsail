import { describe, expect, it } from 'vitest';
import { catalac8m } from '../boats/catalac8m';
import { diamond24 } from '../boats/diamond24';
import { snowgoose37Elite } from '../boats/snowgoose37Elite';
import { anchorPull, bridleLayout, dragAnchor, holdingPower, reach, rodeTension, scopeFor, type Anchor } from './anchor';
import { initialState, stepBoat, type BoatState, type Controls } from './boat';
import type { BoatSpec } from './boatSpec';
import { DEG, KNOT } from './units';
import { ConstantWind } from './wind';

const sailsDown: Controls = { rudder: 0, mainSheet: 0.6, jibSheet: 0.5, mainHoist: 0, jibHoist: 0, mainReef: 0 };

/** Lie at anchor for a while, with the wind changing direction part way if asked. */
function lie(spec: BoatSpec, anchor: Anchor, windFrom: number[], seconds: number, start: Partial<BoatState> = {}): { state: BoatState; tension: number[] } {
  let state = initialState({ east: 0, north: -10, heading: 90 * DEG, u: 0, mainHoist: 0, jibHoist: 0, ...start });
  const dt = 1 / 60;
  const tension: number[] = [];
  const steps = Math.round(seconds / dt);
  for (let k = 0; k < steps; k++) {
    const from = windFrom[Math.min(windFrom.length - 1, Math.floor((k / steps) * windFrom.length))]!;
    const result = stepBoat(spec, state, sailsDown, new ConstantWind(15 * KNOT, from), dt, anchor);
    state = result.state;
    tension.push(result.telemetry.anchor?.tension ?? 0);
  }
  return { state, tension };
}

/** Difference between two headings, radians, −π..π. */
const turn = (a: number, b: number): number => Math.atan2(Math.sin(a - b), Math.cos(a - b));

describe('anchoring', () => {
  const anchor: Anchor = { east: 0, north: 0, rode: scopeFor(6), depth: 6 };

  it('lets out five times the depth, and at least 15 m', () => {
    expect(scopeFor(6)).toBe(33);
    expect(scopeFor(1)).toBe(15);
  });

  it('barely pulls while the chain lies on the bottom, then pulls hard as it comes taut', () => {
    const r = reach(anchor);
    expect(rodeTension(anchor, 0.5 * r)).toBe(0);
    expect(rodeTension(anchor, 0.9 * r)).toBeGreaterThan(0);
    expect(rodeTension(anchor, r)).toBeGreaterThan(10 * rodeTension(anchor, 0.85 * r));
  });

  for (const spec of [snowgoose37Elite, diamond24, catalac8m]) {
    it(`swings ${spec.name} head to wind and holds her downwind of the anchor`, () => {
      const { state, tension } = lie(spec, anchor, [0], 300);
      // Lying broadly head to wind (boats sail about a little at anchor).
      expect(Math.abs(turn(state.heading, 0))).toBeLessThan(35 * DEG);
      expect(state.north).toBeLessThan(0);
      expect(Math.hypot(state.east, state.north)).toBeLessThan(reach(anchor) + spec.loa);
      // Held without dragging in 15 knots.
      expect(Math.max(...tension.slice(-1000))).toBeLessThan(holdingPower(spec));
    });
  }

  it('swings round with the wind when it changes direction', () => {
    const { state } = lie(snowgoose37Elite, anchor, [0, 270 * DEG], 600);
    expect(Math.abs(turn(state.heading, 270 * DEG))).toBeLessThan(35 * DEG);
    // Blown downwind, east of the anchor.
    expect(state.east).toBeGreaterThan(0);
  });

  it('swings round on the bridle to lie head to wind, even from lying stern to the anchor', () => {
    // Not exactly 180°: that balance is unstable, and any real gust or wave tips her off it.
    for (const startHeading of [120, 175, 240]) {
      let state = initialState({ heading: startHeading * DEG, u: 0, mainHoist: 0, jibHoist: 0 });
      // Let go off the stern side, as if she had drifted back over it.
      const set: Anchor = { east: state.east - 8 * Math.sin(state.heading), north: state.north - 8 * Math.cos(state.heading), depth: 5, rode: scopeFor(5) };
      const wind = new ConstantWind(12 * KNOT, 0);
      for (let k = 0; k < 400 * 30; k++) state = stepBoat(snowgoose37Elite, state, sailsDown, wind, 1 / 30, set).state;
      expect(Math.abs(turn(state.heading, 0))).toBeLessThan(15 * DEG);
    }
  });

  it('lets the rope bridle follow the chain: shared ahead, one leg off to the side, under the boat astern', () => {
    const spec = snowgoose37Elite;
    const state = initialState({ heading: 0, u: 0 });
    const leg = spec.anchorBridle!.leg;
    const length = (a: { east: number; north: number; height: number }, b: typeof a): number =>
      Math.hypot(a.east - b.east, a.north - b.north, a.height - b.height);
    // Dead ahead, both legs share it: the hook sits on the centre line, ahead of the bows, and there is no turning moment.
    const ahead: Anchor = { east: 0, north: 60, depth: 5, rode: 50 };
    const centred = bridleLayout(spec, state, ahead);
    expect(centred.hook.east).toBeCloseTo(0, 5);
    expect(centred.hook.north).toBeGreaterThan(centred.bows[0]!.north);
    expect(anchorPull(spec, state, ahead).n).toBeCloseTo(0, 5);
    // Off to starboard: the port leg comes taut and points at the anchor; the starboard leg goes slack.
    const side = bridleLayout(spec, state, { ...ahead, east: 60, north: 10 });
    expect(length(side.hook, side.bows[0]!)).toBeCloseTo(leg, 5);
    expect(length(side.hook, side.bows[1]!)).toBeLessThan(leg);
    // Astern: the hook swings back under the bridgedeck, between the hulls.
    const astern = bridleLayout(spec, state, { ...ahead, north: -60 });
    expect(astern.hook.north).toBeLessThan(astern.bows[0]!.north);
    expect(Math.abs(astern.hook.east)).toBeLessThan(spec.hull.spacing / 2);
  });

  it('drags towards the boat when pulled harder than it holds', () => {
    const state = initialState({ east: 0, north: -30, heading: 0 });
    const held = dragAnchor(snowgoose37Elite, state, anchor, 0.5 * holdingPower(snowgoose37Elite), 1);
    expect(held.dragging).toBe(false);
    const dragged = dragAnchor(snowgoose37Elite, state, anchor, 2 * holdingPower(snowgoose37Elite), 1);
    expect(dragged.dragging).toBe(true);
    expect(dragged.anchor.north).toBeLessThan(0);
  });
});

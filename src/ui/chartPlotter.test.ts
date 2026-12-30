import { describe, expect, it } from 'vitest';
import { initialState } from '../physics/boat';
import { DEG } from '../physics/units';
import { ChartView, chartColour, overGround } from './chartPlotter';

describe('chart view', () => {
  it('puts north up and east right in north-up', () => {
    const view = new ChartView(100, 200, 0, 10, 200);
    expect(view.toScreen(100, 300)).toEqual([100, 90]);
    expect(view.toScreen(200, 200)).toEqual([110, 100]);
  });

  it('puts the heading up and south on the left when heading west in course-up', () => {
    const view = new ChartView(0, 0, -270 * DEG, 1, 200);
    const [wx, wy] = view.toScreen(-50, 0);
    expect(wx).toBeCloseTo(100);
    expect(wy).toBeCloseTo(50);
    const [sx, sy] = view.toScreen(0, -50);
    expect(sx).toBeCloseTo(50);
    expect(sy).toBeCloseTo(100);
  });

  it('maps screen back to the same place', () => {
    const view = new ChartView(30, -40, 0.7, 3, 260);
    const [e, n] = view.toWorld(...view.toScreen(512, -77));
    expect(e).toBeCloseTo(512);
    expect(n).toBeCloseTo(-77);
  });
});

describe('chart readouts', () => {
  it('shades land, shallows and deep water', () => {
    expect(chartColour(3)).not.toEqual(chartColour(-1));
    expect(chartColour(-1)).not.toEqual(chartColour(-30));
  });

  it('gives course over ground including leeway', () => {
    // Heading north, sliding to port: COG a little west of north.
    const { sog, cog } = overGround(initialState({ heading: 0, u: 3, v: -0.3 }));
    expect(sog).toBeCloseTo(Math.hypot(3, 0.3));
    expect(cog / DEG).toBeCloseTo(-5.7, 1);
  });
});

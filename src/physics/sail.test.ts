import { describe, expect, it } from 'vitest';
import { snowgoose37Elite } from '../boats/snowgoose37Elite';
import { sailForce } from './sail';
import { DEG } from './units';

const main = snowgoose37Elite.sails.main;
const aws = 8;

describe('sailForce', () => {
  it('produces nothing when lowered', () => {
    const f = sailForce(main, 0, 0.3, 60 * DEG, aws, 0);
    expect(f.fx).toBe(0);
    expect(f.fy).toBe(0);
  });

  it('drives forward and pushes to leeward when trimmed on a reach', () => {
    const fromStarboard = sailForce(main, 1, 0.3, 60 * DEG, aws, 0);
    expect(fromStarboard.fx).toBeGreaterThan(0);
    expect(fromStarboard.fy).toBeLessThan(0);
    expect(fromStarboard.sheetAngle).toBeLessThan(0);

    const fromPort = sailForce(main, 1, 0.3, -60 * DEG, aws, 0);
    expect(fromPort.fx).toBeCloseTo(fromStarboard.fx, 9);
    expect(fromPort.fy).toBeCloseTo(-fromStarboard.fy, 9);
    expect(fromPort.sheetAngle).toBeGreaterThan(0);
  });

  it('flaps when eased past the wind', () => {
    const f = sailForce(main, 1, 1, 40 * DEG, aws, 0);
    expect(f.luffing).toBe(true);
    expect(f.angleOfAttack).toBe(0);
    expect(f.fx).toBeLessThan(0);
  });

  it('gives more drive at the right trim than over-trimmed', () => {
    const sheetFor = (angle: number) => (angle - main.minSheetAngle) / (main.maxSheetAngle - main.minSheetAngle);
    const wellTrimmed = sailForce(main, 1, sheetFor(80 * DEG), 95 * DEG, aws, 0);
    const overTrimmed = sailForce(main, 1, sheetFor(main.minSheetAngle), 95 * DEG, aws, 0);
    expect(wellTrimmed.fx).toBeGreaterThan(overTrimmed.fx);
  });

  it('scales with hoist', () => {
    const full = sailForce(main, 1, 0.3, 60 * DEG, aws, 0);
    const half = sailForce(main, 0.5, 0.3, 60 * DEG, aws, 0);
    expect(half.fx).toBeCloseTo(full.fx / 2, 9);
  });
});

describe('backing a sail', () => {
  it('pushes the other way when held on the windward side', () => {
    const jib = snowgoose37Elite.sails.jib;
    // Wind 20° on the starboard bow: normally the genoa sets to port and pushes to port.
    const normal = sailForce(jib, 1, 0, 20 * DEG, 8, 0);
    const backed = sailForce(jib, 1, 0, 20 * DEG, 8, 0, 1, 1);
    expect(normal.sheetAngle).toBeLessThan(0);
    expect(backed.sheetAngle).toBeGreaterThan(0);
    expect(backed.fy).toBeLessThan(normal.fy);
    expect(backed.luffing).toBe(false);
  });

  it('behaves normally when held on the side it would be on anyway', () => {
    const jib = snowgoose37Elite.sails.jib;
    const normal = sailForce(jib, 1, 0.3, 60 * DEG, 8, 0);
    const held = sailForce(jib, 1, 0.3, 60 * DEG, 8, 0, 1, -1);
    expect(held.fx).toBeCloseTo(normal.fx, 6);
    expect(held.fy).toBeCloseTo(normal.fy, 6);
  });
});

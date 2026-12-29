import { describe, expect, it } from 'vitest';
import { foilCoefficients, liftSlopeFromAspectRatio, type FoilSection } from './foil';
import { DEG } from './units';

const section: FoilSection = {
  liftSlope: liftSlopeFromAspectRatio(3),
  stallAngle: 14 * DEG,
  stallBlend: 10 * DEG,
  cd0: 0.01,
  inducedDragFactor: 0.1,
  flatPlateNormal: 1.2,
};

describe('foilCoefficients', () => {
  it('gives no lift at zero angle of attack', () => {
    expect(foilCoefficients(0, section).cl).toBe(0);
  });

  it('follows the lift-curve slope before the stall', () => {
    expect(foilCoefficients(5 * DEG, section).cl).toBeCloseTo(section.liftSlope * 5 * DEG, 6);
  });

  it('has odd lift and even drag', () => {
    for (const angle of [3, 12, 30, 90, 150, 175]) {
      const pos = foilCoefficients(angle * DEG, section);
      const neg = foilCoefficients(-angle * DEG, section);
      expect(neg.cl).toBeCloseTo(-pos.cl, 9);
      expect(neg.cd).toBeCloseTo(pos.cd, 9);
    }
  });

  it('loses lift and gains drag past the stall', () => {
    const atStall = foilCoefficients(14 * DEG, section);
    const deepStall = foilCoefficients(45 * DEG, section);
    expect(deepStall.cl).toBeLessThan(atStall.cl);
    expect(deepStall.cd).toBeGreaterThan(atStall.cd);
  });

  it('acts as a flat plate side-on to the flow', () => {
    const { cl, cd } = foilCoefficients(90 * DEG, section);
    expect(cl).toBeCloseTo(0, 6);
    expect(cd).toBeCloseTo(section.cd0 + section.flatPlateNormal, 6);
  });
});

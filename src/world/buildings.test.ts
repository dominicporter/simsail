import { describe, expect, it } from 'vitest';
import { BuildingKind, decodeBuildings, encodeBuildings, signedArea, type Building } from './buildings';

describe('building file', () => {
  it('round-trips footprints to the nearest half metre, with kind, height and roof', () => {
    const buildings: Building[] = [
      { kind: BuildingKind.House, height: 6, roof: 'auto', points: [[-12000.2, 1500], [-11990, 1500], [-11990, 1508.4], [-12000, 1508]] },
      { kind: BuildingKind.Industrial, height: 11.3, roof: 'flat', points: [[25000, -7000], [25060, -7000], [25060, -6960]] },
      { kind: BuildingKind.Landmark, height: 18, roof: 'pitched', points: [[0, 0], [10, 0], [10, 20], [0, 20]] },
    ];
    const decoded = decodeBuildings(encodeBuildings(buildings).buffer as ArrayBuffer);
    expect(decoded).toHaveLength(3);
    decoded.forEach((b, k) => {
      expect(b.kind).toBe(buildings[k]!.kind);
      expect(b.height).toBeCloseTo(buildings[k]!.height, 1);
      expect(b.roof).toBe(buildings[k]!.roof);
      b.points.forEach((p, c) => {
        expect(Math.abs(p[0] - buildings[k]!.points[c]![0])).toBeLessThanOrEqual(0.25);
        expect(Math.abs(p[1] - buildings[k]!.points[c]![1])).toBeLessThanOrEqual(0.25);
      });
    });
  });

  it('measures footprint area with its winding', () => {
    expect(signedArea([[0, 0], [10, 0], [10, 5], [0, 5]])).toBe(50);
    expect(signedArea([[0, 0], [0, 5], [10, 5], [10, 0]])).toBe(-50);
  });
});

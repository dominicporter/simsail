import { describe, expect, it } from 'vitest';
import { Obstacles } from './features';
import { bridgeObstacles, FORTH_BRIDGE, FORTH_ROAD_BRIDGE, QUEENSFERRY_CROSSING, hangsFromBridge } from './forthBridges';

describe('Forth bridges', () => {
  const supports = new Obstacles(bridgeObstacles());

  it('puts something solid at every tower base', () => {
    for (const [east, north] of [...FORTH_ROAD_BRIDGE.towers, ...QUEENSFERRY_CROSSING.towers.map((t) => t.at)]) {
      expect(supports.heightAt(east, north)).toBeGreaterThan(0);
    }
  });

  it('stands each Forth Bridge cantilever on four piers with water between them', () => {
    const [east, north] = FORTH_BRIDGE.cantilevers[0]!.at;
    expect(supports.heightAt(east, north)).toBe(-Infinity);
    expect(bridgeObstacles().length).toBeGreaterThan(12 + FORTH_BRIDGE.approachPiers.length);
  });

  it('leaves the main channels clear to sail under', () => {
    // Mid-span between the Queensferry and Inchgarvie cantilevers, and under the road bridge.
    expect(supports.heightAt(-10115, 385)).toBe(-Infinity);
    expect(supports.heightAt(-11135, 720)).toBe(-Infinity);
  });

  it('hangs every navigation light under the Forth Bridge from it, but leaves the Inchgarvie beacon on its post', () => {
    // Red and white span lights either side of the centre line, from OpenSeaMap.
    for (const [east, north] of [[-10089.9, 256], [-10138.3, 438.3], [-10301.1, 1037.3], [-10246, 833], [-10070, 261]]) {
      expect(hangsFromBridge(east!, north!, 47)).toBe(true);
    }
    expect(hangsFromBridge(-10221, 730, 9)).toBe(false);
    expect(hangsFromBridge(-10600, 400, 47)).toBe(false);
  });
});

/**
 * Building footprints near the shore, from OpenStreetMap (© OpenStreetMap
 * contributors, ODbL), prebuilt by scripts/buildCoast.ts into a compact
 * binary file. Positions are east/north metres from the terrain's origin.
 *
 * File layout, little-endian: a uint32 count, then for each building a uint8
 * corner count, a uint8 kind (low bits) and roof flags, a uint16 height in
 * decimetres, the first corner as two int32 half-metres, and every further
 * corner as int16 half-metre steps from the one before.
 */

export const BuildingKind = {
  House: 0,
  Residential: 1,
  Commercial: 2,
  Industrial: 3,
  Landmark: 4,
  Small: 5,
  Other: 6,
} as const;
export type BuildingKind = (typeof BuildingKind)[keyof typeof BuildingKind];

export type Roof = 'flat' | 'pitched' | 'auto';

export interface Building {
  kind: BuildingKind;
  /** Walls from the ground to the eaves, m. */
  height: number;
  roof: Roof;
  /** Footprint corners, not repeating the first. */
  points: [number, number][];
}

const FLAT = 0x40;
const PITCHED = 0x80;
const UNIT = 0.5;

export function encodeBuildings(buildings: readonly Building[]): Uint8Array {
  let size = 4;
  for (const b of buildings) size += 12 + (b.points.length - 1) * 4;
  const view = new DataView(new ArrayBuffer(size));
  let o = 0;
  view.setUint32(o, buildings.length, true);
  o += 4;
  for (const b of buildings) {
    const flags = b.roof === 'flat' ? FLAT : b.roof === 'pitched' ? PITCHED : 0;
    view.setUint8(o, b.points.length);
    view.setUint8(o + 1, b.kind | flags);
    view.setUint16(o + 2, Math.min(65535, Math.round(b.height * 10)), true);
    let [x, y] = b.points[0]!.map((v) => Math.round(v / UNIT)) as [number, number];
    view.setInt32(o + 4, x, true);
    view.setInt32(o + 8, y, true);
    o += 12;
    for (const p of b.points.slice(1)) {
      const nx = Math.round(p[0] / UNIT);
      const ny = Math.round(p[1] / UNIT);
      view.setInt16(o, nx - x, true);
      view.setInt16(o + 2, ny - y, true);
      x = nx;
      y = ny;
      o += 4;
    }
  }
  return new Uint8Array(view.buffer);
}

export function decodeBuildings(buffer: ArrayBuffer): Building[] {
  const view = new DataView(buffer);
  const count = view.getUint32(0, true);
  const out: Building[] = [];
  let o = 4;
  for (let k = 0; k < count; k++) {
    const n = view.getUint8(o);
    const byte = view.getUint8(o + 1);
    const height = view.getUint16(o + 2, true) / 10;
    let x = view.getInt32(o + 4, true);
    let y = view.getInt32(o + 8, true);
    o += 12;
    const points: [number, number][] = [[x * UNIT, y * UNIT]];
    for (let c = 1; c < n; c++) {
      x += view.getInt16(o, true);
      y += view.getInt16(o + 2, true);
      points.push([x * UNIT, y * UNIT]);
      o += 4;
    }
    const roof: Roof = byte & FLAT ? 'flat' : byte & PITCHED ? 'pitched' : 'auto';
    out.push({ kind: (byte & 0x3f) as BuildingKind, height, roof, points });
  }
  return out;
}

export async function loadBuildings(url: string): Promise<Building[]> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load buildings from ${url}`);
  return decodeBuildings(await response.arrayBuffer());
}

/** Signed area of a footprint, m²: positive when the corners run anticlockwise (seen from above). */
export function signedArea(points: readonly [number, number][]): number {
  let sum = 0;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    sum += (points[j]![0] - points[i]![0]) * (points[j]![1] + points[i]![1]);
  }
  return sum / 2;
}

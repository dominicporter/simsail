/**
 * Harbour structures and sea marks (buoys, beacons, lights) from OpenStreetMap's
 * seamark data (the data OpenSeaMap shows), prebuilt by scripts/buildCoast.ts.
 * Positions are east/north metres from the terrain's origin.
 */

export type StructureKind = 'breakwater' | 'pier' | 'quay' | 'groyne';

export interface Structure {
  kind: StructureKind;
  name?: string;
  /** True: points outline the structure. False: points run along its centre line. */
  area: boolean;
  points: [number, number][];
  /** Top above sea level, m. */
  height: number;
  /** Width of a centre-line structure, m. */
  width: number;
}

export interface Light {
  /** white, red, green or yellow. */
  colour: string;
  /** Chart abbreviation: F, Fl, LFl, Q, VQ, Iso, Oc, Q+LFl… */
  character: string;
  /** Flashes per group, e.g. 2 for Fl(2). */
  group?: number;
  /** Seconds for the whole pattern to repeat. */
  period?: number;
  /** Height of the light above sea level, m. */
  height?: number;
  /** Nominal range, nautical miles. */
  range?: number;
}

export interface SeaMark {
  /** OpenSeaMap seamark:type, e.g. buoy_lateral, buoy_cardinal, beacon_special_purpose, light_minor, mooring. */
  type: string;
  name?: string;
  east: number;
  north: number;
  /** e.g. port/starboard for lateral marks, north/east/south/west for cardinals. */
  category?: string;
  /** e.g. can, conical, pillar, spar, spherical, stake, tower. */
  shape?: string;
  /** Top to bottom for horizontal bands. */
  colours: string[];
  pattern?: string;
  topmark?: { shape: string; colours: string[] };
  light?: Light;
  /** What a light stands on, from OSM man_made: lighthouse, beacon, mast… */
  structure?: string;
}

export interface Features {
  structures: Structure[];
  marks: SeaMark[];
}

export async function loadFeatures(url: string): Promise<Features> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load sea marks from ${url}`);
  return (await response.json()) as Features;
}

const BUCKET = 100;

/** Looks up which harbour structure, if any, is at a point. */
export class Obstacles {
  private readonly buckets = new Map<string, number[]>();

  constructor(readonly structures: readonly Structure[]) {
    structures.forEach((s, index) => {
      const margin = s.area ? 0 : s.width / 2;
      const es = s.points.map((p) => p[0]);
      const ns = s.points.map((p) => p[1]);
      for (let i = Math.floor((Math.min(...es) - margin) / BUCKET); i <= Math.floor((Math.max(...es) + margin) / BUCKET); i++) {
        for (let j = Math.floor((Math.min(...ns) - margin) / BUCKET); j <= Math.floor((Math.max(...ns) + margin) / BUCKET); j++) {
          const key = `${i},${j}`;
          const list = this.buckets.get(key);
          if (list) list.push(index);
          else this.buckets.set(key, [index]);
        }
      }
    });
  }

  /** Top of the structure at this point, m, or −∞ where there is none. */
  heightAt(east: number, north: number): number {
    const candidates = this.buckets.get(`${Math.floor(east / BUCKET)},${Math.floor(north / BUCKET)}`);
    let highest = -Infinity;
    for (const index of candidates ?? []) {
      const s = this.structures[index]!;
      const hit = s.area ? insidePolygon(s.points, east, north) : distanceToLine(s.points, east, north) <= s.width / 2;
      if (hit) highest = Math.max(highest, s.height);
    }
    return highest;
  }
}

export function insidePolygon(points: readonly [number, number][], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i]!;
    const [xj, yj] = points[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function distanceToLine(points: readonly [number, number][], x: number, y: number): number {
  let best = Infinity;
  for (let k = 1; k < points.length; k++) {
    const [ax, ay] = points[k - 1]!;
    const [bx, by] = points[k]!;
    const dx = bx - ax;
    const dy = by - ay;
    const lengthSq = dx * dx + dy * dy;
    const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / lengthSq));
    best = Math.min(best, Math.hypot(x - (ax + t * dx), y - (ay + t * dy)));
  }
  return best;
}

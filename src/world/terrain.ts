import type { LatLon } from './geo';

/** Describes a height grid built by scripts/buildCoast.ts. */
export interface TerrainMeta {
  name: string;
  /** The point the simulator's east/north metres are measured from. */
  origin: LatLon;
  /** Grid spacing, m. */
  cell: number;
  cols: number;
  rows: number;
  /** East/north of the south-west grid point, m. */
  west: number;
  south: number;
  /** Heights are stored as Int16 in these units of metres (rows south to north). */
  scale: number;
  attribution: string;
}

/**
 * Height of the land (and, roughly, the sea bed) around the sailing area.
 * Positive is above mean sea level; the coastline is where the height is 0.
 * Outside the grid everything is open sea.
 */
export class Terrain {
  constructor(
    readonly meta: TerrainMeta,
    readonly heights: Int16Array,
  ) {
    if (heights.length !== meta.cols * meta.rows) throw new Error('Terrain grid size does not match its description');
  }

  /** Height at grid point (i east, j north), m. */
  at(i: number, j: number): number {
    return this.heights[j * this.meta.cols + i]! * this.meta.scale;
  }

  /** Whether a position is inside the grid. */
  covers(east: number, north: number): boolean {
    const { cell, cols, rows, west, south } = this.meta;
    return east >= west && north >= south && east <= west + (cols - 1) * cell && north <= south + (rows - 1) * cell;
  }

  /** Height at a position, interpolated between grid points, m. */
  heightAt(east: number, north: number): number {
    const { cell, cols, rows, west, south } = this.meta;
    const x = (east - west) / cell;
    const y = (north - south) / cell;
    if (x < 0 || y < 0 || x > cols - 1 || y > rows - 1) return OPEN_SEA_DEPTH;
    const i = Math.min(Math.floor(x), cols - 2);
    const j = Math.min(Math.floor(y), rows - 2);
    const fx = x - i;
    const fy = y - j;
    const south0 = this.at(i, j) * (1 - fx) + this.at(i + 1, j) * fx;
    const north0 = this.at(i, j + 1) * (1 - fx) + this.at(i + 1, j + 1) * fx;
    return south0 * (1 - fy) + north0 * fy;
  }
}

const OPEN_SEA_DEPTH = -20;

export async function loadTerrain(baseUrl: string): Promise<Terrain> {
  const [metaResponse, gridResponse] = await Promise.all([fetch(`${baseUrl}.json`), fetch(`${baseUrl}.bin`)]);
  if (!metaResponse.ok || !gridResponse.ok) throw new Error(`Could not load terrain from ${baseUrl}`);
  const meta = (await metaResponse.json()) as TerrainMeta;
  return new Terrain(meta, new Int16Array(await gridResponse.arrayBuffer()));
}

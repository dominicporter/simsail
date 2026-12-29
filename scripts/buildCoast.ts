/**
 * Builds the land for a sailing area from open data, so the app loads one
 * small file and never calls these services itself:
 *
 * - Coastline: OpenStreetMap natural=coastline ways, from the Overpass API
 *   (© OpenStreetMap contributors, ODbL).
 * - Heights: AWS Terrain Tiles in Terrarium format (Mapzen; sources include
 *   SRTM, EU-DEM and GEBCO), zoom 12, about 21 m per pixel at 56°N.
 *
 * The coastline decides exactly where land ends: it is drawn into a fine mask
 * and the sea is flood-filled from the origin, so islands and headlands come
 * out as land. The height tiles then give the land its shape, which is what
 * turns a stretch of coast into a cliff or a beach.
 *
 * Downloads are kept in scripts/.cache, so running this again works offline.
 *
 * Usage: npx tsx scripts/buildCoast.ts
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { toLatLon, toLocal, type LatLon } from '../src/world/geo';
import type { TerrainMeta } from '../src/world/terrain';

interface Region {
  name: string;
  file: string;
  origin: LatLon;
  south: number;
  west: number;
  north: number;
  east: number;
  /** Grid spacing of the output, m; the coastline mask is MASK_SUBDIVISION times finer. */
  cell: number;
}

const FORTH: Region = {
  name: 'Firth of Forth',
  file: 'forth',
  // Just north of Granton harbour, Edinburgh.
  origin: { lat: 55.995, lon: -3.225 },
  // From the Forth bridges to the Isle of May, Fife to East Lothian.
  south: 55.93,
  west: -3.45,
  north: 56.22,
  east: -2.5,
  cell: 40,
};

const MASK_SUBDIVISION = 4;
const TILE_ZOOM = 12;
const USER_AGENT = 'simsail-coast-builder/0.1';
/** Heights are stored in decimetres. */
const SCALE = 0.1;

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const cacheDir = join(root, 'scripts', '.cache');
const outDir = join(root, 'public', 'coast');

async function cached(name: string, fetcher: () => Promise<Buffer>): Promise<Buffer> {
  const path = join(cacheDir, name);
  if (existsSync(path)) return readFileSync(path);
  mkdirSync(dirname(path), { recursive: true });
  const data = await fetcher();
  writeFileSync(path, data);
  return data;
}

async function download(url: string, init?: RequestInit): Promise<Buffer> {
  const response = await fetch(url, { ...init, headers: { 'User-Agent': USER_AGENT, ...init?.headers } });
  if (!response.ok) throw new Error(`${response.status} ${response.statusText} from ${url}`);
  return Buffer.from(await response.arrayBuffer());
}

type Way = { geometry: LatLon[] };

async function coastline(region: Region): Promise<Way[]> {
  const { south, west, north, east } = region;
  const query = `[out:json][timeout:120];way["natural"="coastline"](${south},${west},${north},${east});out geom;`;
  const data = await cached(`coastline-${region.file}.json`, () =>
    download('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ data: query }).toString(),
    }),
  );
  const ways = (JSON.parse(data.toString()) as { elements: Way[] }).elements;
  console.log(`coastline: ${ways.length} ways`);
  return ways;
}

/** Elevation in metres from AWS Terrain Tiles, sampled bilinearly. */
class Elevation {
  private readonly tiles = new Map<string, Float32Array>();

  static async load(region: Region): Promise<Elevation> {
    const elevation = new Elevation();
    const [x0, y0] = tileXY(region.north, region.west);
    const [x1, y1] = tileXY(region.south, region.east);
    for (let x = Math.floor(x0); x <= Math.floor(x1); x++) {
      for (let y = Math.floor(y0); y <= Math.floor(y1); y++) {
        const png = await cached(`terrarium/${TILE_ZOOM}/${x}/${y}.png`, () =>
          download(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${TILE_ZOOM}/${x}/${y}.png`),
        );
        const image = PNG.sync.read(png);
        const heights = new Float32Array(256 * 256);
        for (let p = 0; p < heights.length; p++) {
          const r = image.data[p * 4]!;
          const g = image.data[p * 4 + 1]!;
          const b = image.data[p * 4 + 2]!;
          heights[p] = r * 256 + g + b / 256 - 32768;
        }
        elevation.tiles.set(`${x}/${y}`, heights);
      }
    }
    console.log(`elevation: ${elevation.tiles.size} tiles`);
    return elevation;
  }

  private pixel(px: number, py: number): number {
    const x = Math.floor(px / 256);
    const y = Math.floor(py / 256);
    const tile = this.tiles.get(`${x}/${y}`);
    if (!tile) throw new Error(`No elevation tile ${x}/${y}`);
    return tile[(py - y * 256) * 256 + (px - x * 256)]!;
  }

  at(lat: number, lon: number): number {
    const [tx, ty] = tileXY(lat, lon);
    const px = tx * 256 - 0.5;
    const py = ty * 256 - 0.5;
    const ix = Math.floor(px);
    const iy = Math.floor(py);
    const fx = px - ix;
    const fy = py - iy;
    const top = this.pixel(ix, iy) * (1 - fx) + this.pixel(ix + 1, iy) * fx;
    const bottom = this.pixel(ix, iy + 1) * (1 - fx) + this.pixel(ix + 1, iy + 1) * fx;
    return top * (1 - fy) + bottom * fy;
  }
}

/** Web Mercator tile coordinates (fractional) at TILE_ZOOM. */
function tileXY(lat: number, lon: number): [number, number] {
  const n = 2 ** TILE_ZOOM;
  const latRad = (lat * Math.PI) / 180;
  return [((lon + 180) / 360) * n, ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n];
}

const SEA = 2;
const COAST = 1;

/** A fine grid that is SEA where the water connects to the origin, otherwise land. */
function seaMask(region: Region, ways: Way[], west: number, south: number, cols: number, rows: number, cell: number): Uint8Array {
  const mask = new Uint8Array(cols * rows);
  const toGrid = (p: LatLon): [number, number] => {
    const { east, north } = toLocal(region.origin, p);
    return [Math.round((east - west) / cell), Math.round((north - south) / cell)];
  };
  // Bresenham lines step diagonally, which a 4-connected fill cannot slip through.
  const plot = (x: number, y: number) => {
    if (x >= 0 && y >= 0 && x < cols && y < rows) mask[y * cols + x] = COAST;
  };
  for (const way of ways) {
    for (let k = 1; k < way.geometry.length; k++) {
      let [x0, y0] = toGrid(way.geometry[k - 1]!);
      const [x1, y1] = toGrid(way.geometry[k]!);
      const dx = Math.abs(x1 - x0);
      const dy = -Math.abs(y1 - y0);
      const sx = x0 < x1 ? 1 : -1;
      const sy = y0 < y1 ? 1 : -1;
      let err = dx + dy;
      for (;;) {
        plot(x0, y0);
        if (x0 === x1 && y0 === y1) break;
        const e2 = 2 * err;
        if (e2 >= dy) {
          err += dy;
          x0 += sx;
        }
        if (e2 <= dx) {
          err += dx;
          y0 += sy;
        }
      }
    }
  }

  const start = toGrid(region.origin);
  const startIndex = start[1] * cols + start[0];
  if (mask[startIndex] !== 0) throw new Error('The origin is on the coastline');
  const stack = new Int32Array(cols * rows);
  let top = 0;
  stack[top++] = startIndex;
  mask[startIndex] = SEA;
  while (top > 0) {
    const index = stack[--top]!;
    const x = index % cols;
    const neighbours = [x > 0 ? index - 1 : -1, x < cols - 1 ? index + 1 : -1, index - cols, index + cols];
    for (const n of neighbours) {
      if (n >= 0 && n < mask.length && mask[n] === 0) {
        mask[n] = SEA;
        stack[top++] = n;
      }
    }
  }
  return mask;
}

async function build(region: Region): Promise<void> {
  const ways = await coastline(region);
  const elevation = await Elevation.load(region);

  const sw = toLocal(region.origin, { lat: region.south, lon: region.west });
  const ne = toLocal(region.origin, { lat: region.north, lon: region.east });
  const cell = region.cell;
  const west = Math.ceil(sw.east / cell) * cell;
  const south = Math.ceil(sw.north / cell) * cell;
  const cols = Math.floor((ne.east - west) / cell) + 1;
  const rows = Math.floor((ne.north - south) / cell) + 1;

  // The mask's subcells are centred within each output cell.
  const fine = cell / MASK_SUBDIVISION;
  const maskWest = west - cell / 2 + fine / 2;
  const maskSouth = south - cell / 2 + fine / 2;
  const maskCols = cols * MASK_SUBDIVISION;
  const maskRows = rows * MASK_SUBDIVISION;
  const mask = seaMask(region, ways, maskWest, maskSouth, maskCols, maskRows, fine);

  const heights = new Int16Array(cols * rows);
  let landCells = 0;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      let land = 0;
      for (let b = 0; b < MASK_SUBDIVISION; b++) {
        for (let a = 0; a < MASK_SUBDIVISION; a++) {
          if (mask[(j * MASK_SUBDIVISION + b) * maskCols + i * MASK_SUBDIVISION + a] !== SEA) land++;
        }
      }
      const fraction = land / MASK_SUBDIVISION ** 2;
      const east = west + i * cell;
      const north = south + j * cell;
      const { lat, lon } = toLatLon(region.origin, { east, north });
      const dem = elevation.at(lat, lon);
      // Land is at least just above the water and sea at least 2 m deep, with the
      // land fraction placing the zero crossing (the shore) between grid points.
      const offset = (fraction - 0.5) * 4;
      const h = fraction >= 0.5 ? Math.max(dem, 0) + offset : Math.min(dem, 0) + offset;
      if (fraction >= 0.5) landCells++;
      heights[j * cols + i] = Math.max(-32000, Math.min(32000, Math.round(h / SCALE)));
    }
  }

  const meta: TerrainMeta = {
    name: region.name,
    origin: region.origin,
    cell,
    cols,
    rows,
    west,
    south,
    scale: SCALE,
    attribution: 'Coastline © OpenStreetMap contributors (ODbL). Elevation: Mapzen Terrain Tiles (SRTM, EU-DEM, GEBCO).',
  };
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, `${region.file}.json`), JSON.stringify(meta, null, 2) + '\n');
  writeFileSync(join(outDir, `${region.file}.bin`), Buffer.from(heights.buffer));
  console.log(`${region.name}: ${cols}×${rows} at ${cell} m, ${((100 * landCells) / (cols * rows)).toFixed(0)}% land`);
}

await build(FORTH);

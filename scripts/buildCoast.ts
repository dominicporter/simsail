/**
 * Builds the land for a sailing area from open data, so the app loads one
 * small file and never calls these services itself:
 *
 * - Coastline: OpenStreetMap natural=coastline ways, from the Overpass API
 *   (© OpenStreetMap contributors, ODbL).
 * - Harbour structures and sea marks: OpenStreetMap breakwaters, piers, quays
 *   and groynes, and the seamark tags OpenSeaMap renders (buoys, beacons,
 *   lights), also from Overpass.
 * - Buildings: OpenStreetMap building footprints within BUILDING_REACH of
 *   the coastline, with their height or number of storeys where tagged.
 * - Heights: AWS Terrain Tiles in Terrarium format (Mapzen; sources include
 *   SRTM, EU-DEM and GEBCO), zoom 12, about 21 m per pixel at 56°N.
 * - Depths: EMODnet Bathymetry DTM (CC BY 4.0), 1/960° (about 115 m), from its
 *   WCS as a GeoTIFF. Depths there are below chart datum (lowest astronomical
 *   tide); with no tides in the sim the water is at mean sea level, so they
 *   are lowered by CHART_DATUM_BELOW_MSL. Where no survey covers the sea
 *   (EMODnet's source map says the DTM fell back on GEBCO), the GEBCO values
 *   are far off inshore, so the depth is interpolated instead between the
 *   surveyed sea, the shore and any tidal flats mapped in OpenStreetMap.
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
import { distanceToLine, insidePolygon, type Features, type Light, type SeaMark, type Structure, type StructureKind } from '../src/world/features';
import type { TerrainMeta } from '../src/world/terrain';
import { BuildingKind, encodeBuildings, signedArea, type Building, type Roof } from '../src/world/buildings';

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
/** Mean sea level above chart datum at Leith, m. */
const CHART_DATUM_BELOW_MSL = 3.2;
/** Height of beaches and tidal flats below the coastline, which dry at low water, m above chart datum. */
const TIDAL_FLAT_ABOVE_CHART_DATUM = 1.5;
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

/** EMODnet Bathymetry heights in metres relative to chart datum (negative below), sampled bilinearly. */
class Bathymetry {
  private constructor(
    private readonly grid: Float32Array,
    private readonly width: number,
    private readonly height: number,
    private readonly lon0: number,
    private readonly lat0: number,
    private readonly step: number,
  ) {}

  static async load(region: Region): Promise<Bathymetry> {
    const query = new URLSearchParams({
      service: 'WCS',
      version: '2.0.1',
      request: 'GetCoverage',
      coverageId: 'emodnet__mean',
      format: 'image/tiff',
    });
    const subsets = `&subset=Lat(${region.south},${region.north})&subset=Long(${region.west},${region.east})`;
    const tiff = await cached(`emodnet-${region.file}.tif`, () =>
      download(`https://ows.emodnet-bathymetry.eu/wcs?${query}${subsets}`),
    );
    const bathymetry = Bathymetry.parse(tiff);
    const sources = await cached(`emodnet-sources-${region.file}.json`, () =>
      download(
        'https://ows.emodnet-bathymetry.eu/wfs?service=WFS&version=2.0.0&request=GetFeature&typeNames=source_references' +
          `&outputFormat=application/json&bbox=${region.south},${region.west},${region.north},${region.east},urn:ogc:def:crs:EPSG::4326`,
      ),
    );
    bathymetry.markSurveyed(JSON.parse(sources.toString()) as SourceReferences);
    console.log(`bathymetry: ${bathymetry.width}×${bathymetry.height}`);
    return bathymetry;
  }

  /** Pixels whose depth comes from a survey rather than being filled in by EMODnet. */
  private surveyed = new Uint8Array(0);

  private centre(index: number): LatLon {
    const col = index % this.width;
    const row = Math.floor(index / this.width);
    return { lat: this.lat0 - (row + 0.5) * this.step, lon: this.lon0 + (col + 0.5) * this.step };
  }

  /**
   * EMODnet's source map, for the release the DTM comes from: survey data
   * (CDI) is measured. The rest is GEBCO, or coastal heights that take in
   * the tops of harbour walls.
   */
  private markSurveyed(sources: SourceReferences): void {
    const latest = sources.features.reduce((r, f) => (f.properties.release > r ? f.properties.release : r), '');
    const polygons = sources.features
      .filter((f) => f.properties.release === latest)
      .filter((f) => f.properties.type === 'CDI')
      .flatMap((f) => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) as [number, number][][][])
      .map((rings) => {
        const xs = rings[0]!.map((p) => p[0]);
        const ys = rings[0]!.map((p) => p[1]);
        return { rings, west: Math.min(...xs), east: Math.max(...xs), south: Math.min(...ys), north: Math.max(...ys) };
      });
    this.surveyed = new Uint8Array(this.grid.length);
    let count = 0;
    for (let index = 0; index < this.grid.length; index++) {
      const { lat, lon } = this.centre(index);
      const inside = polygons.some(
        (p) =>
          lon >= p.west && lon <= p.east && lat >= p.south && lat <= p.north &&
          p.rings.reduce((odd, ring) => odd !== insidePolygon(ring, lon, lat), false),
      );
      if (inside) {
        this.surveyed[index] = 1;
        count++;
      }
    }
    console.log(`bathymetry: ${((100 * count) / this.grid.length).toFixed(0)}% surveyed (${latest} release)`);
  }

  /**
   * Replaces unsurveyed sea with a smooth (harmonic) surface between the
   * surveyed sea around it and the beaches and tidal flats at
   * TIDAL_FLAT_ABOVE_CHART_DATUM. The coastline itself sets no depth, as it
   * runs along harbour walls as well as beaches, so the surveyed depths
   * carry in to the shore and the shore ramp in build() brings the sea bed
   * up to it. The land is filled from the sea, ignoring EMODnet's land
   * heights, as the sea next to it samples it too.
   */
  fillUnsurveyed(isSea: (p: LatLon) => boolean | undefined, flats: LatLon[][]): void {
    const flatPolygons = flats.map((ring) => ({
      ring: ring.map((p) => [p.lon, p.lat] as [number, number]),
      west: Math.min(...ring.map((p) => p.lon)),
      east: Math.max(...ring.map((p) => p.lon)),
      south: Math.min(...ring.map((p) => p.lat)),
      north: Math.max(...ring.map((p) => p.lat)),
    }));
    const unknown: number[] = [];
    const water = new Uint8Array(this.grid.length);
    for (let index = 0; index < this.grid.length; index++) {
      const p = this.centre(index);
      const sea = isSea(p);
      water[index] = sea === false ? 0 : 1;
      if (sea === undefined || (sea && this.surveyed[index])) continue;
      const onFlat = flatPolygons.some(
        (f) => p.lon >= f.west && p.lon <= f.east && p.lat >= f.south && p.lat <= f.north && insidePolygon(f.ring, p.lon, p.lat),
      );
      if (sea && onFlat) {
        this.grid[index] = TIDAL_FLAT_ABOVE_CHART_DATUM;
      } else {
        unknown.push(index);
      }
    }
    // Successive over-relaxation of Laplace's equation, free at the grid edge
    // and the coast: the sea averages only the sea around it, so the land
    // follows the sea and never pulls it up.
    const w = this.width;
    for (let iteration = 0; iteration < 5000; iteration++) {
      let change = 0;
      for (const index of unknown) {
        const col = index % w;
        const wet = water[index]!;
        let sum = 0;
        let n = 0;
        const add = (k: number) => {
          if (wet && !water[k]) return;
          sum += this.grid[k]!;
          n++;
        };
        if (col > 0) add(index - 1);
        if (col < w - 1) add(index + 1);
        if (index >= w) add(index - w);
        if (index + w < this.grid.length) add(index + w);
        if (!n) continue;
        const delta = 1.9 * (sum / n - this.grid[index]!);
        this.grid[index] = this.grid[index]! + delta;
        change = Math.max(change, Math.abs(delta));
      }
      if (change < 0.005) {
        console.log(`bathymetry: ${unknown.length} unsurveyed pixels filled in ${iteration + 1} iterations`);
        return;
      }
    }
    console.log(`bathymetry: ${unknown.length} unsurveyed pixels filled (not fully converged)`);
  }

  /** Just enough TIFF for this file: one image of float32 samples in tiles or strips, uncompressed, georeferenced by a ModelTransformation or tie point and pixel scale. */
  private static parse(data: Buffer): Bathymetry {
    const little = data.toString('latin1', 0, 2) === 'II';
    const u16 = (at: number) => (little ? data.readUInt16LE(at) : data.readUInt16BE(at));
    const u32 = (at: number) => (little ? data.readUInt32LE(at) : data.readUInt32BE(at));
    const f64 = (at: number) => (little ? data.readDoubleLE(at) : data.readDoubleBE(at));
    const f32 = (at: number) => (little ? data.readFloatLE(at) : data.readFloatBE(at));
    const SIZES: Record<number, number> = { 3: 2, 4: 4, 12: 8 };
    const tags = new Map<number, number[]>();
    const ifd = u32(4);
    for (let e = 0; e < u16(ifd); e++) {
      const entry = ifd + 2 + e * 12;
      const tag = u16(entry);
      const type = u16(entry + 2);
      const count = u32(entry + 4);
      const size = SIZES[type];
      if (!size) continue;
      const at = size * count <= 4 ? entry + 8 : u32(entry + 8);
      const read = type === 3 ? u16 : type === 4 ? u32 : f64;
      tags.set(tag, Array.from({ length: count }, (_, k) => read(at + k * size)));
    }
    const tag = (id: number) => {
      const value = tags.get(id);
      if (!value) throw new Error(`Bathymetry TIFF has no tag ${id}`);
      return value;
    };
    if ((tags.get(259)?.[0] ?? 1) !== 1) throw new Error('Bathymetry TIFF is compressed');
    if (tag(258)[0] !== 32 || tag(339)[0] !== 3) throw new Error('Bathymetry TIFF is not float32');

    const width = tag(256)[0]!;
    const height = tag(257)[0]!;
    const tiled = tags.has(322);
    const blockWidth = tiled ? tag(322)[0]! : width;
    const blockHeight = tiled ? tag(323)[0]! : (tags.get(278)?.[0] ?? height);
    const offsets = tiled ? tag(324) : tag(273);
    const across = Math.ceil(width / blockWidth);
    const grid = new Float32Array(width * height);
    offsets.forEach((offset, block) => {
      const left = (block % across) * blockWidth;
      const top = Math.floor(block / across) * blockHeight;
      for (let r = 0; r < blockHeight && top + r < height; r++) {
        for (let c = 0; c < blockWidth && left + c < width; c++) {
          grid[(top + r) * width + left + c] = f32(offset + (r * blockWidth + c) * 4);
        }
      }
    });

    let lon0: number, lat0: number, step: number;
    const transform = tags.get(34264);
    if (transform) {
      [step, , , lon0] = transform as [number, number, number, number];
      lat0 = transform[7]!;
    } else {
      [, , , lon0, lat0] = tag(33922) as [number, number, number, number, number];
      step = tag(33550)[0]!;
    }
    return new Bathymetry(grid, width, height, lon0, lat0, step);
  }

  at(lat: number, lon: number): number {
    const px = Math.max(0, Math.min(this.width - 1.001, (lon - this.lon0) / this.step - 0.5));
    const py = Math.max(0, Math.min(this.height - 1.001, (this.lat0 - lat) / this.step - 0.5));
    const ix = Math.floor(px);
    const iy = Math.floor(py);
    const fx = px - ix;
    const fy = py - iy;
    const g = (x: number, y: number) => this.grid[y * this.width + x]!;
    const top = g(ix, iy) * (1 - fx) + g(ix + 1, iy) * fx;
    const bottom = g(ix, iy + 1) * (1 - fx) + g(ix + 1, iy + 1) * fx;
    return top * (1 - fy) + bottom * fy;
  }
}

interface SourceReferences {
  features: {
    properties: { release: string; type: string; identifier: string };
    geometry: { type: 'Polygon' | 'MultiPolygon'; coordinates: unknown };
  }[];
}

/** Areas OpenStreetMap maps as drying at low water: beaches, tidal flats, sand, mud and shoals. */
async function tidalFlats(region: Region): Promise<LatLon[][]> {
  const { south, west, north, east } = region;
  const box = `(${south},${west},${north},${east})`;
  const tags = ['["natural"="beach"]', '["wetland"="tidalflat"]', '["natural"~"^(sand|mud|shoal)$"]'];
  const query = `[out:json][timeout:120];(${tags.map((t) => `way${t}${box};relation${t}${box};`).join('')});out geom;`;
  const data = await cached(`tidal-flats-${region.file}.json`, () =>
    download('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ data: query }).toString(),
    }),
  );
  type FlatElement = { type: string; geometry?: LatLon[]; members?: { role: string; geometry?: LatLon[] }[] };
  const same = (a: LatLon, b: LatLon) => a.lat === b.lat && a.lon === b.lon;
  const rings: LatLon[][] = [];
  for (const element of (JSON.parse(data.toString()) as { elements: FlatElement[] }).elements) {
    if (element.type === 'way' && element.geometry) {
      rings.push(element.geometry);
      continue;
    }
    // A multipolygon's outer ring can be split across several ways: join them end to end.
    const pieces = (element.members ?? []).filter((m) => m.role === 'outer' && m.geometry).map((m) => [...m.geometry!]);
    while (pieces.length) {
      const ring = pieces.shift()!;
      for (let joined = true; joined && !same(ring[0]!, ring.at(-1)!); ) {
        joined = false;
        for (let k = 0; k < pieces.length; k++) {
          const piece = pieces[k]!;
          if (same(piece[0]!, ring.at(-1)!)) ring.push(...piece.slice(1));
          else if (same(piece.at(-1)!, ring.at(-1)!)) ring.push(...piece.reverse().slice(1));
          else continue;
          pieces.splice(k, 1);
          joined = true;
          break;
        }
      }
      rings.push(ring);
    }
  }
  const closed = rings.filter((g) => g.length > 3 && same(g[0]!, g.at(-1)!));
  console.log(`tidal flats: ${closed.length} areas`);
  return closed;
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

type Element = {
  type: 'node' | 'way';
  lat?: number;
  lon?: number;
  geometry?: LatLon[];
  tags?: Record<string, string>;
};

/** Typical sizes where OSM has only a centre line, and heights above sea level. */
const STRUCTURE_SIZES: Record<StructureKind, { width: number; height: number }> = {
  breakwater: { width: 6, height: 4 },
  pier: { width: 3, height: 2.5 },
  quay: { width: 4, height: 3 },
  groyne: { width: 2, height: 1.2 },
};

const MARK_TYPE = /^(buoy_|beacon_|light_)/;

function list(value: string | undefined): string[] {
  return value ? value.split(';').map((v) => v.trim()) : [];
}

function number(value: string | undefined): number | undefined {
  const match = value?.match(/\d+(\.\d+)?/);
  return match ? Number(match[0]) : undefined;
}

function seaMark(region: Region, element: Element, tags: Record<string, string>): SeaMark | undefined {
  const type = tags['seamark:type']!;
  const isMooringBuoy = type === 'mooring' && tags['seamark:mooring:category'] === 'buoy';
  if (!MARK_TYPE.test(type) && !isMooringBuoy) return undefined;
  const at = element.type === 'node' ? { lat: element.lat!, lon: element.lon! } : centroid(element.geometry!);
  const { east, north } = toLocal(region.origin, at);
  const own = (key: string) => tags[`seamark:${type}:${key}`];
  // Lights with sectors are tagged seamark:light:1:colour etc.; use the first.
  const light = (key: string) => tags[`seamark:light:${key}`] ?? tags[`seamark:light:1:${key}`];
  const mark: SeaMark = { type, east: round(east), north: round(north), colours: list(own('colour')) };
  const name = tags['seamark:name'] ?? tags.name;
  if (name) mark.name = name;
  if (own('category')) mark.category = own('category');
  if (own('shape')) mark.shape = own('shape');
  if (own('colour_pattern')) mark.pattern = own('colour_pattern');
  if (tags['seamark:topmark:shape']) {
    mark.topmark = { shape: tags['seamark:topmark:shape'], colours: list(tags['seamark:topmark:colour']) };
  }
  if (light('character')) {
    const l: Light = { colour: list(light('colour'))[0] ?? 'white', character: light('character')! };
    const group = number(light('group'));
    const period = number(light('period'));
    const height = number(light('height'));
    const range = number(light('range'));
    if (range) l.range = range;
    if (group) l.group = group;
    if (period) l.period = period;
    if (height) l.height = height;
    mark.light = l;
  }
  if (tags.man_made) mark.structure = tags.man_made;
  return mark;
}

function structure(region: Region, element: Element, tags: Record<string, string>): Structure | undefined {
  const kind = tags.man_made as StructureKind;
  if (!(kind in STRUCTURE_SIZES) || element.type !== 'way' || !element.geometry) return undefined;
  const g = element.geometry;
  const closed = g.length > 3 && g[0]!.lat === g[g.length - 1]!.lat && g[0]!.lon === g[g.length - 1]!.lon;
  const points = g.map((p): [number, number] => {
    const { east, north } = toLocal(region.origin, p);
    return [round(east), round(north)];
  });
  if (closed) points.pop();
  const size = STRUCTURE_SIZES[kind];
  // Pontoons float just above the water.
  const height = tags.floating === 'yes' ? 0.6 : size.height;
  const s: Structure = { kind, area: closed, points, height, width: size.width };
  if (tags.name) s.name = tags.name;
  return s;
}

function centroid(points: LatLon[]): LatLon {
  return {
    lat: points.reduce((sum, p) => sum + p.lat, 0) / points.length,
    lon: points.reduce((sum, p) => sum + p.lon, 0) / points.length,
  };
}

const round = (value: number) => Math.round(value * 10) / 10;

async function features(region: Region): Promise<Features> {
  const { south, west, north, east } = region;
  const bbox = `(${south},${west},${north},${east})`;
  const query =
    `[out:json][timeout:120];(way["man_made"~"^(breakwater|pier|quay|groyne)$"]${bbox};` +
    `node["seamark:type"]${bbox};way["seamark:type"~"^(buoy_|beacon_|light_)"]${bbox};);out geom;`;
  const data = await cached(`features-${region.file}.json`, () =>
    download('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ data: query }).toString(),
    }),
  );
  const result: Features = { structures: [], marks: [] };
  for (const element of (JSON.parse(data.toString()) as { elements: Element[] }).elements) {
    const tags = element.tags ?? {};
    const s = structure(region, element, tags);
    if (s) result.structures.push(s);
    if (tags['seamark:type']) {
      const mark = seaMark(region, element, tags);
      if (mark) result.marks.push(mark);
    }
  }
  result.structures.push(...(await breakwaterPaths(region, result.structures)));
  console.log(`features: ${result.structures.length} harbour structures, ${result.marks.length} sea marks`);
  return result;
}

/**
 * Some breakwaters are mapped only as the path along their top, such as
 * Granton's Eastern Breakwater (a footway in OSM). Take any path named as a
 * breakwater as one, unless a breakwater of that name is already mapped or
 * the path runs along one that is.
 */
async function breakwaterPaths(region: Region, existing: Structure[]): Promise<Structure[]> {
  const { south, west, north, east } = region;
  const query = `[out:json][timeout:120];way["highway"]["name"~"breakwater",i](${south},${west},${north},${east});out tags geom;`;
  const data = await cached(`breakwater-paths-${region.file}.json`, () =>
    download('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ data: query }).toString(),
    }),
  );
  const named = new Set(existing.map((s) => s.name?.toLowerCase()).filter(Boolean));
  const size = STRUCTURE_SIZES.breakwater;
  const out: Structure[] = [];
  for (const element of (JSON.parse(data.toString()) as { elements: Element[] }).elements) {
    const name = element.tags?.name;
    if (!name || !element.geometry || element.geometry.length < 2 || named.has(name.toLowerCase())) continue;
    const points = element.geometry.map((p) => {
      const { east, north } = toLocal(region.origin, p);
      return [round(east), round(north)] as [number, number];
    });
    // A path along (or beside) a breakwater that is already mapped adds nothing.
    const near = 15;
    const onExisting = points.filter(([e, n]) =>
      existing.some((s) =>
        s.area
          ? insidePolygon(s.points, e, n) || distanceToLine([...s.points, s.points[0]!], e, n) <= near
          : distanceToLine(s.points, e, n) <= s.width / 2 + near,
      ),
    );
    if (onExisting.length >= points.length / 2) continue;
    out.push({ kind: 'breakwater', name, area: false, points, height: size.height, width: size.width });
  }
  console.log(`breakwaters mapped only as paths: ${out.map((s) => s.name).join(', ') || 'none'}`);
  return out;
}

/** How far inland buildings are kept, m: about as far as they show from the water. */
const BUILDING_REACH = 500;

const KINDS: Record<string, BuildingKind> = {
  house: BuildingKind.House, detached: BuildingKind.House, semidetached_house: BuildingKind.House,
  bungalow: BuildingKind.House, terrace: BuildingKind.House, farm: BuildingKind.House, cottage: BuildingKind.House,
  residential: BuildingKind.Residential, apartments: BuildingKind.Residential, flats: BuildingKind.Residential,
  dormitory: BuildingKind.Residential, hotel: BuildingKind.Commercial,
  commercial: BuildingKind.Commercial, retail: BuildingKind.Commercial, office: BuildingKind.Commercial,
  supermarket: BuildingKind.Commercial, kiosk: BuildingKind.Small,
  industrial: BuildingKind.Industrial, warehouse: BuildingKind.Industrial, hangar: BuildingKind.Industrial,
  storage_tank: BuildingKind.Industrial, manufacture: BuildingKind.Industrial, service: BuildingKind.Small,
  church: BuildingKind.Landmark, cathedral: BuildingKind.Landmark, chapel: BuildingKind.Landmark,
  castle: BuildingKind.Landmark, civic: BuildingKind.Landmark, public: BuildingKind.Landmark,
  school: BuildingKind.Landmark, university: BuildingKind.Landmark, college: BuildingKind.Landmark,
  hospital: BuildingKind.Landmark, government: BuildingKind.Landmark, tower: BuildingKind.Landmark,
  garage: BuildingKind.Small, garages: BuildingKind.Small, shed: BuildingKind.Small, hut: BuildingKind.Small,
  cabin: BuildingKind.Small, carport: BuildingKind.Small, roof: BuildingKind.Small, boathouse: BuildingKind.Small,
  greenhouse: BuildingKind.Small, toilets: BuildingKind.Small, beach_hut: BuildingKind.Small,
};

/** Typical wall heights where a building has no height or storeys tagged, m. */
const DEFAULT_HEIGHT: Record<BuildingKind, number> = {
  [BuildingKind.House]: 6,
  [BuildingKind.Residential]: 12,
  [BuildingKind.Commercial]: 9,
  [BuildingKind.Industrial]: 9,
  [BuildingKind.Landmark]: 12,
  [BuildingKind.Small]: 2.8,
  [BuildingKind.Other]: 6,
};

/** Drops corners that lie within `tolerance` of the line between their neighbours (Douglas–Peucker). */
function simplify(points: [number, number][], tolerance: number): [number, number][] {
  if (points.length <= 4) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let worst = -1;
    let index = -1;
    for (let k = a + 1; k < b; k++) {
      const d = distanceToLine([points[a]!, points[b]!], points[k]![0], points[k]![1]);
      if (d > worst) {
        worst = d;
        index = k;
      }
    }
    if (index >= 0 && worst > tolerance) {
      keep[index] = 1;
      stack.push([a, index], [index, b]);
    }
  }
  return points.filter((_, k) => keep[k]);
}

function building(region: Region, element: Element, tags: Record<string, string>): Building | undefined {
  const geometry = element.geometry;
  if (!geometry || geometry.length < 4) return undefined;
  let points = geometry.map((p) => {
    const { east, north } = toLocal(region.origin, p);
    return [east, north] as [number, number];
  });
  const first = points[0]!;
  const last = points[points.length - 1]!;
  if (first[0] !== last[0] || first[1] !== last[1]) return undefined;
  // Split the ring at its far side so simplifying keeps both halves.
  const middle = Math.floor(points.length / 2);
  points = [...simplify(points.slice(0, middle + 1), 0.4), ...simplify(points.slice(middle), 0.4).slice(1)];
  points.pop();
  if (points.length < 3 || points.length > 255) return undefined;
  const area = Math.abs(signedArea(points));
  if (area < 8) return undefined;

  let kind = KINDS[tags.building!] ?? BuildingKind.Other;
  if (kind === BuildingKind.Other && area > 1500) kind = BuildingKind.Industrial;
  if (kind === BuildingKind.Other && area < 25) kind = BuildingKind.Small;
  const levels = number(tags['building:levels']);
  const roofHeight = number(tags['roof:height']) ?? 0;
  const tagged = number(tags.height);
  let height = tagged !== undefined ? tagged - roofHeight : levels !== undefined ? levels * 3 + 0.5 : DEFAULT_HEIGHT[kind];
  height = Math.max(2, Math.min(150, height));
  const shape = tags['roof:shape'];
  const roof: Roof = shape === 'flat' ? 'flat' : shape && shape !== 'flat' ? 'pitched' : 'auto';
  return { kind, height: Math.round(height * 10) / 10, roof, points };
}

async function buildings(region: Region): Promise<Building[]> {
  const { south, west, north, east } = region;
  const query =
    `[out:json][timeout:300];way["natural"="coastline"](${south},${west},${north},${east})->.coast;` +
    `way(around.coast:${BUILDING_REACH})["building"];out tags geom;`;
  const data = await cached(`buildings-${region.file}.json`, () =>
    download('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ data: query }).toString(),
    }),
  );
  const out: Building[] = [];
  for (const element of (JSON.parse(data.toString()) as { elements: Element[] }).elements) {
    const b = building(region, element, element.tags ?? {});
    if (b) out.push(b);
  }
  console.log(`buildings: ${out.length}`);
  return out;
}

/**
 * The coastline usually runs round the outside of breakwaters and piers, so
 * on the coarse grid they would bulk up into wide strips of land. Cut them
 * out of the land so the 3D structures stand on their own.
 */
/**
 * Piers and harbour walls that OSM maps only as a thin strip of land between
 * two coastline ways, such as the west pier of Newhaven harbour, are far
 * narrower than a grid cell and would vanish into the sea. Wherever the
 * coastline has sea a little way off on both sides, it becomes a wall, unless
 * a structure is mapped there already (which also skips the second side of a
 * strip once the first has made a wall). Small islands, and strips away from
 * any harbour (sand spits, river banks), are left alone.
 */
function thinCoastWalls(
  region: Region,
  ways: Way[],
  existing: Structure[],
  mask: Uint8Array,
  west: number,
  south: number,
  cols: number,
  rows: number,
  cell: number,
): Structure[] {
  const STEP = 4;
  /** Distances either side to look for sea, m: more than one, as a probe can land on the strip's other edge. */
  const PROBES = [12, 16, 20];
  const NEAR = 8;
  const MIN_LENGTH = 24;
  /** A wall joins the rest of a harbour: a thin strip far from any is a sand spit or river bank. */
  const HARBOUR_REACH = 100;
  const size = STRUCTURE_SIZES.breakwater;
  // Pontoons float alongside walls rather than standing in for them.
  const structures = existing.filter((s) => s.height >= 1);
  const out: Structure[] = [];
  const isSea = (e: number, n: number) => {
    const i = Math.round((e - west) / cell);
    const j = Math.round((n - south) / cell);
    return i >= 0 && j >= 0 && i < cols && j < rows && mask[j * cols + i] === SEA;
  };
  const distance = (s: Structure, e: number, n: number) =>
    s.area
      ? insidePolygon(s.points, e, n)
        ? 0
        : distanceToLine([...s.points, s.points[0]!], e, n)
      : Math.max(0, distanceToLine(s.points, e, n) - s.width / 2);
  const nearStructure = (e: number, n: number) => structures.some((s) => distance(s, e, n) <= NEAR);
  const inHarbour = ([e, n]: [number, number]) => existing.some((s) => distance(s, e, n) <= HARBOUR_REACH);
  for (const way of ways) {
    // A closed way is a whole island: a small one is a rock, not a wall.
    const g = way.geometry;
    if (g.length > 3 && g[0]!.lat === g.at(-1)!.lat && g[0]!.lon === g.at(-1)!.lon) continue;
    const local = g.map((p) => toLocal(region.origin, p));
    let run: [number, number][] = [];
    const finish = () => {
      const length = run.reduce((sum, p, k) => (k ? sum + Math.hypot(p[0] - run[k - 1]![0], p[1] - run[k - 1]![1]) : 0), 0);
      if (length >= MIN_LENGTH && (inHarbour(run[0]!) || inHarbour(run.at(-1)!))) {
        const wall: Structure = { kind: 'breakwater', area: false, points: run, height: size.height, width: size.width };
        out.push(wall);
        structures.push(wall);
      }
      run = [];
    };
    for (let k = 1; k < local.length; k++) {
      const a = local[k - 1]!;
      const b = local[k]!;
      const length = Math.hypot(b.east - a.east, b.north - a.north);
      if (!length) continue;
      const ue = (b.east - a.east) / length;
      const un = (b.north - a.north) / length;
      const steps = Math.max(1, Math.round(length / STEP));
      for (let t = k === 1 ? 0 : 1; t <= steps; t++) {
        const e = a.east + ((b.east - a.east) * t) / steps;
        const n = a.north + ((b.north - a.north) * t) / steps;
        const seaOn = (side: number) => PROBES.some((d) => isSea(e - side * un * d, n + side * ue * d));
        const thin = seaOn(1) && seaOn(-1) && !nearStructure(e, n);
        if (thin) run.push([round(e), round(n)]);
        else finish();
      }
    }
    finish();
  }
  console.log(`thin strips of coast taken as walls: ${out.length}`);
  return out;
}

function carveStructures(mask: Uint8Array, structures: Structure[], west: number, south: number, cols: number, rows: number, cell: number): void {
  for (const s of structures) {
    const margin = (s.area ? 0 : s.width / 2) + cell / 2;
    const es = s.points.map((p) => p[0]);
    const ns = s.points.map((p) => p[1]);
    const i0 = Math.max(0, Math.floor((Math.min(...es) - margin - west) / cell));
    const i1 = Math.min(cols - 1, Math.ceil((Math.max(...es) + margin - west) / cell));
    const j0 = Math.max(0, Math.floor((Math.min(...ns) - margin - south) / cell));
    const j1 = Math.min(rows - 1, Math.ceil((Math.max(...ns) + margin - south) / cell));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const e = west + i * cell;
        const n = south + j * cell;
        const inside = s.area ? insidePolygon(s.points, e, n) || distanceToLine([...s.points, s.points[0]!], e, n) < cell : distanceToLine(s.points, e, n) <= margin;
        if (inside) mask[j * cols + i] = SEA;
      }
    }
  }
}

async function build(region: Region): Promise<void> {
  const ways = await coastline(region);
  const harbour = await features(region);
  const houses = await buildings(region);
  const elevation = await Elevation.load(region);
  const bathymetry = await Bathymetry.load(region);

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
  harbour.structures.push(...thinCoastWalls(region, ways, harbour.structures, mask, maskWest, maskSouth, maskCols, maskRows, fine));
  carveStructures(mask, harbour.structures, maskWest, maskSouth, maskCols, maskRows, fine);
  bathymetry.fillUnsurveyed((p) => {
    const { east, north } = toLocal(region.origin, p);
    const a = Math.round((east - maskWest) / fine);
    const b = Math.round((north - maskSouth) / fine);
    if (a < 0 || b < 0 || a >= maskCols || b >= maskRows) return undefined;
    return mask[b * maskCols + a] === SEA;
  }, await tidalFlats(region));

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
      // The sea takes its depth from the bathymetry, which doesn't know where
      // the coastline is to the metre, so the shore ramp caps it near land.
      const offset = (fraction - 0.5) * 4;
      const h =
        fraction >= 0.5
          ? Math.max(dem, 0) + offset
          : Math.min(bathymetry.at(lat, lon) - CHART_DATUM_BELOW_MSL, offset);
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
    attribution: 'Coastline, buildings and sea marks © OpenStreetMap contributors (ODbL). Elevation: Mapzen Terrain Tiles (SRTM, EU-DEM, GEBCO). Depths: EMODnet Bathymetry DTM (CC BY 4.0).',
  };
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, `${region.file}.json`), JSON.stringify(meta, null, 2) + '\n');
  writeFileSync(join(outDir, `${region.file}.bin`), Buffer.from(heights.buffer));
  writeFileSync(join(outDir, `${region.file}-features.json`), JSON.stringify(harbour) + '\n');
  writeFileSync(join(outDir, `${region.file}-buildings.bin`), encodeBuildings(houses));
  console.log(`${region.name}: ${cols}×${rows} at ${cell} m, ${((100 * landCells) / (cols * rows)).toFixed(0)}% land`);
}

await build(FORTH);

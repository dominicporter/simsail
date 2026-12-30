import * as THREE from 'three';
import { BuildingKind, signedArea, type Building } from '../world/buildings';

/**
 * The buildings along the shore, extruded from their footprints with pitched
 * roofs on small, simple ones. They are grouped into square tiles, built a
 * few at a time as the camera comes near and hidden again far away.
 */

/** Height of the ground at a point, m. */
export type GroundHeight = (east: number, north: number) => number;

const TILE = 1500;
/** Tiles are built within this distance of the camera, and shown within VIEW. */
const BUILD = 9000;
const VIEW = 11000;
/** Tiles built per frame, so arriving somewhere new doesn't stall the view. */
const PER_FRAME = 2;

const HARL = [0xe8e4da, 0xdcd6c6, 0xe2dccd];
const SANDSTONE = [0xc8b48e, 0xb9a27a, 0xd2c3a0];
const RENDER = [0xa9a8a2, 0xbdbab2];
const BRICK = [0x9b5a46, 0x8a5040];
const CLADDING = [0x8e979b, 0xb7bcbc, 0x6f7f86, 0x9aa294];
const TIMBER = [0x7d6a55, 0x6b5b4a];
const SLATE = [0x4b4f57, 0x565a62, 0x44474d];
const PANTILE = [0x9c4b33, 0xa85a3c, 0x8f4430];
const FLAT_ROOF = [0x6a6a68, 0x7c7b77, 0x5f6064];

function pick<T>(list: readonly T[], r: number): T {
  return list[Math.floor(r * list.length) % list.length]!;
}

/** A repeatable pseudo-random number in [0, 1) for a building, from its position. */
function hash(b: Building, salt: number): number {
  const [e, n] = b.points[0]!;
  const x = Math.sin(e * 12.9898 + n * 78.233 + salt * 37.719) * 43758.5453;
  return x - Math.floor(x);
}

function colours(b: Building): { wall: number; roof: number; pitchedRoof: number } {
  const r = hash(b, 1);
  const s = hash(b, 2);
  let wall: number;
  switch (b.kind) {
    case BuildingKind.House:
    case BuildingKind.Other:
      wall = r < 0.45 ? pick(HARL, s) : r < 0.75 ? pick(SANDSTONE, s) : r < 0.9 ? pick(RENDER, s) : pick(BRICK, s);
      break;
    case BuildingKind.Residential:
      wall = r < 0.55 ? pick(SANDSTONE, s) : r < 0.8 ? pick(HARL, s) : pick(RENDER, s);
      break;
    case BuildingKind.Commercial:
      wall = r < 0.4 ? pick(RENDER, s) : r < 0.7 ? pick(HARL, s) : pick(SANDSTONE, s);
      break;
    case BuildingKind.Industrial:
      wall = pick(CLADDING, s);
      break;
    case BuildingKind.Landmark:
      wall = r < 0.8 ? pick(SANDSTONE, s) : pick(RENDER, s);
      break;
    default:
      wall = r < 0.4 ? pick(TIMBER, s) : r < 0.7 ? pick(RENDER, s) : pick(HARL, s);
  }
  const t = hash(b, 3);
  const pitchedRoof = b.kind === BuildingKind.House && t < 0.35 ? pick(PANTILE, hash(b, 4)) : pick(SLATE, hash(b, 4));
  return { wall, roof: pick(FLAT_ROOF, t), pitchedRoof };
}

/** Small, four-cornered houses and the like get a ridged roof unless OSM says otherwise. */
function hasPitchedRoof(b: Building, area: number): boolean {
  if (b.roof !== 'auto') return b.roof === 'pitched' && b.points.length === 4;
  if (b.points.length !== 4) return false;
  if (b.kind === BuildingKind.Industrial) return false;
  if (b.kind === BuildingKind.Commercial) return area < 250;
  return area < 700;
}

class Mesher {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly colours: number[] = [];
  private readonly colour = new THREE.Color();
  private readonly ab = new THREE.Vector3();
  private readonly ac = new THREE.Vector3();
  private readonly n = new THREE.Vector3();

  /** A triangle facing the way its corners wind anticlockwise, lit as flat. */
  triangle(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, colour: number, shade = 1): void {
    this.n.crossVectors(this.ab.subVectors(b, a), this.ac.subVectors(c, a));
    if (this.n.lengthSq() < 1e-8) return;
    this.n.normalize();
    this.colour.setHex(colour).multiplyScalar(shade);
    for (const p of [a, b, c]) {
      this.positions.push(p.x, p.y, p.z);
      this.normals.push(this.n.x, this.n.y, this.n.z);
      this.colours.push(this.colour.r, this.colour.g, this.colour.b);
    }
  }

  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, colour: number, shade = 1): void {
    this.triangle(a, b, c, colour, shade);
    this.triangle(a, c, d, colour, shade);
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colours, 3));
    g.computeBoundingSphere();
    return g;
  }
}

/** Scene position of a footprint corner at a height: x east, y up, z south. */
const at = (p: [number, number], y: number): THREE.Vector3 => new THREE.Vector3(p[0], y, -p[1]);
const mid = (a: [number, number], b: [number, number]): [number, number] => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const length = (a: [number, number], b: [number, number]): number => Math.hypot(b[0] - a[0], b[1] - a[1]);

function addBuilding(m: Mesher, b: Building, ground: GroundHeight): void {
  const area = signedArea(b.points);
  // Anticlockwise seen from above, so each wall's corners wind anticlockwise seen from outside.
  const points = area >= 0 ? b.points : [...b.points].reverse();
  const heights = points.map((p) => ground(p[0], p[1]));
  const mean = heights.reduce((sum, h) => sum + h, 0) / heights.length;
  const bottom = Math.min(...heights) - 1.5;
  const eaves = Math.max(mean, 0.5) + b.height;
  const { wall, roof, pitchedRoof } = colours(b);
  const shade = 0.92 + 0.16 * hash(b, 5);

  for (let i = 0; i < points.length; i++) {
    const p = points[i]!;
    const q = points[(i + 1) % points.length]!;
    m.quad(at(p, bottom), at(q, bottom), at(q, eaves), at(p, eaves), wall, shade);
  }

  if (hasPitchedRoof(b, Math.abs(area))) {
    // Ridge along the longer pair of sides, between the midpoints of the shorter ones.
    const [p0, p1, p2, p3] = points as [[number, number], [number, number], [number, number], [number, number]];
    const longFirst = length(p0, p1) + length(p2, p3) >= length(p1, p2) + length(p3, p0);
    const [a, b2, c, d] = longFirst ? [p0, p1, p2, p3] : [p1, p2, p3, p0];
    const span = (length(b2, c) + length(d, a)) / 2;
    const ridge = eaves + Math.min(6, 0.38 * span);
    const r0 = at(mid(d, a), ridge);
    const r1 = at(mid(b2, c), ridge);
    m.quad(at(a, eaves), at(b2, eaves), r1, r0, pitchedRoof, shade);
    m.quad(at(c, eaves), at(d, eaves), r0, r1, pitchedRoof, shade);
    m.triangle(at(d, eaves), at(a, eaves), r0, wall, shade);
    m.triangle(at(b2, eaves), at(c, eaves), r1, wall, shade);
    return;
  }

  const contour = points.map(([e, n]) => new THREE.Vector2(e, n));
  for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(contour, [])) {
    const [a, b2, c] = [at(points[i!]!, eaves), at(points[j!]!, eaves), at(points[k!]!, eaves)];
    // Wound to face up whichever way the triangulation returned it.
    const up = (b2.x - a.x) * (c.z - a.z) - (b2.z - a.z) * (c.x - a.x) < 0;
    if (up) m.triangle(a, b2, c, roof, shade);
    else m.triangle(a, c, b2, roof, shade);
  }
}

interface Tile {
  x: number;
  z: number;
  buildings: Building[];
  mesh?: THREE.Mesh;
}

export class Buildings {
  readonly root = new THREE.Group();
  private readonly tiles: Tile[] = [];
  private readonly material = new THREE.MeshLambertMaterial({ vertexColors: true });

  constructor(
    buildings: readonly Building[],
    private readonly ground: GroundHeight,
  ) {
    this.root.name = 'buildings';
    const byTile = new Map<string, Tile>();
    for (const b of buildings) {
      const [e, n] = b.points[0]!;
      const i = Math.floor(e / TILE);
      const j = Math.floor(n / TILE);
      const key = `${i},${j}`;
      let tile = byTile.get(key);
      if (!tile) {
        tile = { x: (i + 0.5) * TILE, z: -(j + 0.5) * TILE, buildings: [] };
        byTile.set(key, tile);
        this.tiles.push(tile);
      }
      tile.buildings.push(b);
    }
  }

  /** Build the nearest unbuilt tiles in reach, and show only the tiles near enough to see. */
  update(camera: THREE.Vector3): void {
    const distance = (t: Tile): number => Math.hypot(t.x - camera.x, t.z - camera.z);
    const pending = this.tiles.filter((t) => !t.mesh && distance(t) < BUILD).sort((a, b) => distance(a) - distance(b));
    for (const tile of pending.slice(0, PER_FRAME)) {
      const mesher = new Mesher();
      for (const b of tile.buildings) addBuilding(mesher, b, this.ground);
      tile.mesh = new THREE.Mesh(mesher.geometry(), this.material);
      this.root.add(tile.mesh);
    }
    for (const tile of this.tiles) if (tile.mesh) tile.mesh.visible = distance(tile) < VIEW;
  }

  get builtTiles(): number {
    return this.tiles.filter((t) => t.mesh).length;
  }
}

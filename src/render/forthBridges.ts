import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  alongOf,
  frame,
  FORTH_BRIDGE,
  FORTH_ROAD_BRIDGE,
  QUEENSFERRY_CROSSING,
  type Frame,
  type Point,
} from '../world/forthBridges';
import { stripToPositionNormal } from './harbour';

/**
 * Models of the three Forth bridges. Each is built in its own frame (x along
 * the bridge from south to north, y up, z across to the east side) and then
 * placed on the chart position from src/world/forthBridges.ts.
 */

/** Height of the ground (or sea bed) at a point, m. */
export type GroundHeight = (east: number, north: number) => number;

/** Supports go down this far so they meet the sea bed. */
const BASE = -6;
const STONE = 0x8f877c;
const CONCRETE = 0xb7b5ad;
const CABLE = 0xd9dcdc;

const UP = new THREE.Vector3(0, 1, 0);

/** Geometry for one material, merged into a single mesh at the end. */
class Parts {
  readonly list: THREE.BufferGeometry[] = [];

  add(geometry: THREE.BufferGeometry): void {
    this.list.push(stripToPositionNormal(geometry));
  }

  /** A round member from a to b. */
  tube(a: THREE.Vector3, b: THREE.Vector3, radius: number, sides = 6): void {
    const d = new THREE.Vector3().subVectors(b, a);
    const length = d.length();
    if (length < 0.01) return;
    const g = new THREE.CylinderGeometry(radius, radius, length, sides);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()));
    g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    this.add(g);
  }

  /** A polyline of round members. */
  tubes(points: THREE.Vector3[], radius: number, sides = 6): void {
    for (let k = 1; k < points.length; k++) this.tube(points[k - 1]!, points[k]!, radius, sides);
  }

  /** A box centred at along/across, from bottom to top. */
  box(along: number, across: number, bottom: number, top: number, sizeAlong: number, sizeAcross: number): void {
    if (top <= bottom) return;
    const g = new THREE.BoxGeometry(sizeAlong, top - bottom, sizeAcross);
    g.translate(along, (bottom + top) / 2, across);
    this.add(g);
  }

  /** A square-cornered column that narrows evenly towards its top by `taper` (top size / bottom size). */
  column(along: number, across: number, bottom: number, top: number, sizeAlong: number, sizeAcross: number, taper: number): void {
    if (top <= bottom) return;
    const g = new THREE.CylinderGeometry(taper * Math.SQRT1_2, Math.SQRT1_2, top - bottom, 4);
    g.rotateY(Math.PI / 4);
    g.scale(sizeAlong, 1, sizeAcross);
    g.translate(along, (bottom + top) / 2, across);
    this.add(g);
  }

  /**
   * A deck or girder with a rectangular section, following a height profile:
   * top at `top(s)`, `depth` deep and `halfWidth` either side of the centre line.
   */
  deck(from: number, to: number, top: (s: number) => number, halfWidth: number, depth: number, step = 20): void {
    const n = Math.max(1, Math.ceil((to - from) / step));
    const positions: number[] = [];
    const corner = (s: number, side: number, upper: boolean): number[] => [s, top(s) - (upper ? 0 : depth), side * halfWidth];
    const quad = (a: number[], b: number[], c: number[], d: number[]): void => {
      positions.push(...a, ...b, ...c, ...a, ...c, ...d);
    };
    for (let k = 0; k < n; k++) {
      const s0 = from + ((to - from) * k) / n;
      const s1 = from + ((to - from) * (k + 1)) / n;
      quad(corner(s0, -1, true), corner(s0, 1, true), corner(s1, 1, true), corner(s1, -1, true));
      quad(corner(s0, -1, false), corner(s1, -1, false), corner(s1, 1, false), corner(s0, 1, false));
      quad(corner(s0, 1, false), corner(s1, 1, false), corner(s1, 1, true), corner(s0, 1, true));
      quad(corner(s0, -1, false), corner(s0, -1, true), corner(s1, -1, true), corner(s1, -1, false));
    }
    for (const [s, sign] of [[from, -1], [to, 1]] as const) {
      const a = corner(s, -1, false);
      const b = corner(s, 1, false);
      const c = corner(s, 1, true);
      const d = corner(s, -1, true);
      if (sign < 0) quad(a, b, c, d);
      else quad(a, d, c, b);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.computeVertexNormals();
    this.list.push(g);
  }

  /**
   * An open lattice girder: four chords, with Warren bracing down each side
   * and ties across the top and bottom at each panel point.
   */
  lattice(
    from: number,
    to: number,
    bottom: (s: number) => number,
    top: (s: number) => number,
    halfWidth: number,
    panel: number,
    chord: number,
    brace: number,
  ): void {
    const n = Math.max(1, Math.round((to - from) / panel));
    const at = (k: number): number => from + ((to - from) * k) / n;
    for (const side of [-1, 1]) {
      const z = side * halfWidth;
      const lower: THREE.Vector3[] = [];
      const upper: THREE.Vector3[] = [];
      for (let k = 0; k <= n; k++) {
        lower.push(new THREE.Vector3(at(k), bottom(at(k)), z));
        upper.push(new THREE.Vector3(at(k), top(at(k)), z));
      }
      this.tubes(lower, chord, 5);
      this.tubes(upper, chord, 5);
      for (let k = 0; k < n; k++) {
        if (k % 2 === 0) this.tube(lower[k]!, upper[k + 1]!, brace, 4);
        else this.tube(upper[k]!, lower[k + 1]!, brace, 4);
      }
      this.tube(lower[0]!, upper[0]!, brace, 4);
      this.tube(lower[n]!, upper[n]!, brace, 4);
    }
    for (let k = 0; k <= n; k++) {
      const s = at(k);
      this.tube(new THREE.Vector3(s, top(s), -halfWidth), new THREE.Vector3(s, top(s), halfWidth), brace, 4);
      this.tube(new THREE.Vector3(s, bottom(s), -halfWidth), new THREE.Vector3(s, bottom(s), halfWidth), brace, 4);
    }
  }

  mesh(colour: number): THREE.Mesh | undefined {
    if (this.list.length === 0) return undefined;
    const merged = mergeGeometries(this.list);
    if (!merged) return undefined;
    const mesh = new THREE.Mesh(merged, new THREE.MeshLambertMaterial({ color: colour }));
    mesh.frustumCulled = false;
    return mesh;
  }
}

/** Thin straight lines, for hangers and stays. */
class Lines {
  readonly positions: number[] = [];

  add(a: THREE.Vector3, b: THREE.Vector3): void {
    this.positions.push(a.x, a.y, a.z, b.x, b.y, b.z);
  }

  object(colour: number): THREE.LineSegments {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    const lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: colour }));
    lines.frustumCulled = false;
    return lines;
  }
}

/** A group in a bridge's own frame, placed on the chart. */
function placed(f: Frame, children: (THREE.Object3D | undefined)[]): THREE.Group {
  const group = new THREE.Group();
  group.position.set(f.origin[0], 0, -f.origin[1]);
  group.rotation.y = Math.atan2(f.u[1], f.u[0]);
  for (const child of children) if (child) group.add(child);
  return group;
}

const v = (along: number, up: number, across: number): THREE.Vector3 => new THREE.Vector3(along, up, across);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Where a deck meets the land at its end: just above the ground, but never above the deck over the water. */
function endHeight(ground: GroundHeight, p: Point, deckHeight: number): number {
  return Math.min(deckHeight, Math.max(12, ground(p[0], p[1]) + 1));
}

/** A height profile running straight between points (along, height). */
function profile(points: [number, number][]): (s: number) => number {
  return (s) => {
    if (s <= points[0]![0]) return points[0]![1];
    for (let k = 1; k < points.length; k++) {
      const [s0, y0] = points[k - 1]!;
      const [s1, y1] = points[k]!;
      if (s <= s1) return lerp(y0, y1, (s - s0) / (s1 - s0));
    }
    return points[points.length - 1]![1];
  };
}

function forthBridge(): THREE.Group {
  const b = FORTH_BRIDGE;
  const f = frame(b.axis);
  const steel = new Parts();
  const stone = new Parts();
  const rail = b.railHeight;
  const tipBottom = rail - 6;
  const tipTop = rail + 8;
  const pierTop = 6;
  const baseHalf = b.piersAcross / 2;
  const topHalf = 5;
  const tipHalf = 4.7;

  const tips: number[] = [];
  for (const c of b.cantilevers) {
    const centre = alongOf(f, c.at);
    const half = c.piersAlong / 2;
    const halfAt = (y: number): number => lerp(baseHalf, topHalf, (y - pierTop) / (b.towerHeight - pierTop));

    for (const ds of [-1, 1]) {
      for (const dw of [-1, 1]) {
        const g = new THREE.CylinderGeometry(b.pierDiameter / 2, b.pierDiameter / 2 + 1, pierTop - BASE, 20);
        g.translate(centre + ds * half, (pierTop + BASE) / 2, dw * baseHalf);
        stone.add(g);
        steel.tube(v(centre + ds * half, pierTop, dw * baseHalf), v(centre + ds * half, b.towerHeight, dw * topHalf), 1.8, 8);
      }
    }
    // The tower: ties at four levels and cross-bracing in each face between them.
    const levels = [pierTop + 1, 40, 76, b.towerHeight];
    for (const y of levels) {
      const w = halfAt(y);
      for (const ds of [-1, 1]) steel.tube(v(centre + ds * half, y, -w), v(centre + ds * half, y, w), 0.8);
      for (const dw of [-1, 1]) steel.tube(v(centre - half, y, dw * w), v(centre + half, y, dw * w), 0.8);
    }
    for (let k = 1; k < levels.length; k++) {
      const y0 = levels[k - 1]!;
      const y1 = levels[k]!;
      const w0 = halfAt(y0);
      const w1 = halfAt(y1);
      for (const ds of [-1, 1]) {
        steel.tube(v(centre + ds * half, y0, -w0), v(centre + ds * half, y1, w1), 0.5, 4);
        steel.tube(v(centre + ds * half, y0, w0), v(centre + ds * half, y1, -w1), 0.5, 4);
      }
      for (const dw of [-1, 1]) {
        steel.tube(v(centre - half, y0, dw * w0), v(centre + half, y1, dw * w1), 0.5, 4);
        steel.tube(v(centre + half, y0, dw * w0), v(centre - half, y1, dw * w1), 0.5, 4);
      }
    }

    // The arms: a curved tube below rising from the pier to the tip, a straight
    // lattice chord above falling from the tower top, struts and ties between.
    for (const dir of [-1, 1]) {
      const root = centre + dir * half;
      const tip = root + dir * b.arm;
      tips.push(tip);
      const bottomAt = (t: number, side: number): THREE.Vector3 =>
        v(root + dir * b.arm * t, lerp(pierTop, tipBottom, 1 - (1 - t) ** 2), side * (tipHalf + (baseHalf - tipHalf) * (1 - t) ** 1.5));
      const topAt = (t: number, side: number): THREE.Vector3 =>
        v(root + dir * b.arm * t, lerp(b.towerHeight, tipTop, t), side * lerp(topHalf, tipHalf, t));
      const panels = 6;
      for (const side of [-1, 1]) {
        const curve: THREE.Vector3[] = [];
        for (let k = 0; k <= 16; k++) curve.push(bottomAt(k / 16, side));
        steel.tubes(curve, 1.8, 8);
        steel.tube(topAt(0, side), topAt(1, side), 0.9, 6);
        for (let k = 1; k <= panels; k++) {
          const t0 = (k - 1) / panels;
          const t1 = k / panels;
          steel.tube(bottomAt(t1, side), topAt(t1, side), k === panels ? 0.9 : 1.1, 6);
          steel.tube(topAt(t0, side), bottomAt(t1, side), 0.45, 4);
        }
      }
      for (let k = 1; k <= panels; k++) {
        const t0 = (k - 1) / panels;
        const t1 = k / panels;
        steel.tube(bottomAt(t1, -1), bottomAt(t1, 1), 0.6, 4);
        steel.tube(topAt(t1, -1), topAt(t1, 1), 0.4, 4);
        steel.tube(bottomAt(t0, -1), bottomAt(t1, 1), 0.4, 4);
        steel.tube(bottomAt(t0, 1), bottomAt(t1, -1), 0.4, 4);
      }
    }
    // The internal viaduct carrying the rails through the cantilever.
    steel.lattice(centre - half - b.arm, centre + half + b.arm, () => tipBottom, () => rail + 1, 3.6, 10, 0.4, 0.25);
  }

  // Suspended spans between the cantilever tips, their top chords gently arched.
  tips.sort((a, c) => a - c);
  for (let k = 1; k + 1 < tips.length; k += 2) {
    const from = tips[k]!;
    const to = tips[k + 1]!;
    const mid = (from + to) / 2;
    const top = (s: number): number => tipTop + 5 * (1 - ((s - mid) / ((to - from) / 2)) ** 2);
    steel.lattice(from, to, () => tipBottom, top, tipHalf, 10.7, 0.7, 0.35);
  }

  // Approach viaducts: lattice girders on tall granite piers.
  const south = alongOf(f, b.ends[0]!);
  const north = alongOf(f, b.ends[1]!);
  const piers = b.approachPiers.map((p) => alongOf(f, p)).sort((a, c) => a - c);
  const approach = (spans: number[]): void => {
    for (let k = 1; k < spans.length; k++) {
      steel.lattice(spans[k - 1]!, spans[k]!, () => tipBottom + 1, () => rail + 0.5, 4, 6.4, 0.45, 0.25);
    }
  };
  approach([south, ...piers.filter((s) => s < tips[0]!), tips[0]!]);
  approach([tips[tips.length - 1]!, ...piers.filter((s) => s > tips[tips.length - 1]!), north]);
  for (const s of piers) {
    const nextToCantilever = tips.some((t) => Math.abs(t - s) < 12);
    if (nextToCantilever) stone.column(s, 0, BASE, rail + 6, 16, 22, 0.8);
    else stone.column(s, 0, BASE, tipBottom + 1, 7, 13, 0.75);
  }
  for (const s of [south, north]) stone.box(s, 0, BASE, rail + 1, 14, 14);
  steel.deck(south, north, () => rail + 0.4, 3.4, 0.6, 50);

  return placed(f, [steel.mesh(b.colour), stone.mesh(STONE)]);
}

function forthRoadBridge(ground: GroundHeight): THREE.Group {
  const b = FORTH_ROAD_BRIDGE;
  const f = frame(b.axis);
  const steel = new Parts();
  const concrete = new Parts();
  const hangers = new Lines();
  const t0 = alongOf(f, b.towers[0]!);
  const t1 = alongOf(f, b.towers[1]!);
  const side0 = alongOf(f, b.sideSpanEnds[0]!);
  const side1 = alongOf(f, b.sideSpanEnds[1]!);
  const south = alongOf(f, b.ends[0]!);
  const north = alongOf(f, b.ends[1]!);
  const trussDepth = 8.4;
  const atTowers = 46 + trussDepth;
  const mainSpan = t1 - t0;
  const camber = (s: number): number => 4 * (1 - ((s - (t0 + t1) / 2) / (mainSpan / 2)) ** 2);
  const ends = profile([
    [south, endHeight(ground, b.ends[0]!, atTowers)],
    [side0, atTowers - 1],
    [t0, atTowers],
    [t1, atTowers],
    [side1, atTowers - 1],
    [north, endHeight(ground, b.ends[1]!, atTowers)],
  ]);
  const deckTop = (s: number): number => ends(s) + (s > t0 && s < t1 ? camber(s) : 0);
  const half = b.cableSpacing / 2;

  // Stiffening truss under the suspended spans, and the road deck on top.
  steel.lattice(side0, side1, (s) => deckTop(s) - trussDepth, deckTop, half, 18.3, 0.5, 0.3);
  steel.deck(south, north, (s) => deckTop(s) + 0.6, half + 1.5, 0.8);
  // Approach viaducts: box girders on paired columns.
  steel.deck(south, side0, deckTop, half - 2, 4);
  steel.deck(side1, north, deckTop, half - 2, 4);
  for (const p of [...b.approachPiers, ...b.sideSpanEnds]) {
    const s = alongOf(f, p);
    const top = deckTop(s) - (s > side0 && s < side1 ? trussDepth : 4);
    for (const dw of [-1, 1]) concrete.column(s, dw * (half - 4), BASE, top, 3.5, 3.5, 0.85);
    concrete.box(s, 0, top - 2.5, top, 4, b.cableSpacing - 4);
  }
  for (const s of [south, north]) concrete.box(s, 0, BASE, deckTop(s), 14, b.cableSpacing + 4);

  // Towers: two steel legs, portals and cross-bracing above the deck.
  const top = b.towerHeight;
  for (const s of [t0, t1]) {
    concrete.box(s, 0, BASE, 6, 14, 40);
    for (const dw of [-1, 1]) steel.column(s, dw * half, 6, top, 6, 5, 0.7);
    const levels = [atTowers + 8, 105, top - 3];
    concrete.box(s, 0, atTowers - trussDepth - 4, atTowers - trussDepth - 1, 4, b.cableSpacing);
    for (const y of levels) steel.box(s, 0, y - 2, y + 1.5, 4, b.cableSpacing);
    for (let k = 1; k < levels.length; k++) {
      steel.tube(v(s, levels[k - 1]!, -half), v(s, levels[k]! - 2, half), 0.9);
      steel.tube(v(s, levels[k - 1]!, half), v(s, levels[k]! - 2, -half), 0.9);
    }
  }

  // Main cables: a parabola across the main span, sagging slightly over the
  // side spans, then down to the anchorages at the ends.
  const saddle = top - 3;
  const low = deckTop((t0 + t1) / 2) + 2;
  const cableAt = (s: number): number => {
    if (s >= t0 && s <= t1) return low + (saddle - low) * ((s - (t0 + t1) / 2) / (mainSpan / 2)) ** 2;
    const [from, to] = s < t0 ? [t0, side0] : [t1, side1];
    const t = (s - from) / (to - from);
    return lerp(saddle, deckTop(to) + 2, t) - 10 * 4 * t * (1 - t);
  };
  for (const dw of [-1, 1]) {
    const z = dw * half;
    const points: THREE.Vector3[] = [v(south, deckTop(south), z)];
    for (let k = 0; k <= 60; k++) {
      const s = lerp(side0, side1, k / 60);
      points.push(v(s, cableAt(s), z));
    }
    points.push(v(north, deckTop(north), z));
    steel.tubes(points, 0.45, 6);
    for (let s = side0 + 18.3; s < side1; s += 18.3) {
      if (Math.abs(s - t0) < 6 || Math.abs(s - t1) < 6) continue;
      hangers.add(v(s, cableAt(s), z), v(s, deckTop(s), z));
    }
  }

  return placed(f, [steel.mesh(b.colour), concrete.mesh(CONCRETE), hangers.object(0x5d666a)]);
}

function queensferryCrossing(ground: GroundHeight): THREE.Group {
  const b = QUEENSFERRY_CROSSING;
  const f = frame(b.axis);
  const concrete = new Parts();
  const steel = new Parts();
  const stays = new Lines();
  const towers = b.towers.map((t) => ({ s: alongOf(f, t.at), height: t.height }));
  const first = towers[0]!.s;
  const last = towers[towers.length - 1]!.s;
  const south = alongOf(f, b.ends[0]!);
  const north = alongOf(f, b.ends[1]!);
  const level = 55;
  const deckTop = profile([
    [south, endHeight(ground, b.ends[0]!, level)],
    [first - 150, level],
    [last + 150, level],
    [north, endHeight(ground, b.ends[1]!, level)],
  ]);
  const depth = 4.5;
  steel.deck(south, north, deckTop, 20, depth);
  for (const p of b.approachPiers) {
    const s = alongOf(f, p);
    concrete.column(s, 0, BASE, deckTop(s) - depth, 8, 22, 0.8);
  }
  for (const s of [south, north]) concrete.box(s, 0, BASE, deckTop(s), 12, 42);

  const fan = 24;
  for (const t of towers) {
    concrete.box(t.s, 0, BASE, 8, 26, 34);
    concrete.column(t.s, 0, 8, t.height, 10, 14, 0.45);
    // Each tower holds 24 pairs of stays each way, reaching past mid-span so
    // they overlap with the next tower's.
    for (const dir of [-1, 1]) {
      for (let k = 0; k < fan; k++) {
        const reach = 30 + (k * (398 - 30)) / (fan - 1);
        const s = t.s + dir * reach;
        const y = t.height - 62 + (k * 56) / (fan - 1);
        for (const dw of [-1, 1]) stays.add(v(t.s + dir * 2, y, dw * 0.8), v(s, deckTop(s), dw * 1.2));
      }
    }
  }
  return placed(f, [steel.mesh(b.colour), concrete.mesh(CONCRETE), stays.object(CABLE)]);
}

/** All three bridges. */
export class ForthBridges {
  readonly root = new THREE.Group();
  private readonly lines: { material: THREE.LineBasicMaterial; day: THREE.Color }[] = [];

  constructor(ground: GroundHeight) {
    this.root.name = 'forth-bridges';
    this.root.add(forthBridge(), forthRoadBridge(ground), queensferryCrossing(ground));
    // Lines aren't lit by the scene, so dim the stays and hangers by hand after dark.
    this.root.traverse((object) => {
      if (object instanceof THREE.LineSegments) {
        const material = object.material as THREE.LineBasicMaterial;
        this.lines.push({ material, day: material.color.clone() });
      }
    });
  }

  setNight(night: boolean): void {
    for (const { material, day } of this.lines) material.color.copy(day).multiplyScalar(night ? 0.12 : 1);
  }
}

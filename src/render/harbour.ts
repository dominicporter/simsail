import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Structure, StructureKind } from '../world/features';

/** Structures go down to this depth so they meet the sea bed rather than float. */
const BASE = -3;

const COLOURS: Record<StructureKind, number> = {
  breakwater: 0x8a8378,
  pier: 0x9b9489,
  quay: 0x8f8f8a,
  groyne: 0x6e675c,
};

/** An outlined structure: its footprint extruded from the sea bed to its top. */
function areaGeometry(s: Structure): THREE.BufferGeometry | undefined {
  if (s.points.length < 3) return undefined;
  const shape = new THREE.Shape(s.points.map(([e, n]) => new THREE.Vector2(e, n)));
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: s.height - BASE, bevelEnabled: false });
  // Shape x/y are east/north and it extrudes along +z: turn that to scene x = east, y = up, z = south.
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, BASE, 0);
  return geometry;
}

/** A centre-line structure: a wall of boxes along it, with round ends so the bends join up. */
function lineGeometry(s: Structure): THREE.BufferGeometry | undefined {
  const parts: THREE.BufferGeometry[] = [];
  const height = s.height - BASE;
  for (let k = 1; k < s.points.length; k++) {
    const [ae, an] = s.points[k - 1]!;
    const [be, bn] = s.points[k]!;
    const length = Math.hypot(be - ae, bn - an);
    if (length < 0.01) continue;
    const box = new THREE.BoxGeometry(length, height, s.width);
    box.rotateY(Math.atan2(bn - an, be - ae));
    box.translate((ae + be) / 2, BASE + height / 2, -(an + bn) / 2);
    parts.push(box);
  }
  for (const [e, n] of s.points) {
    const post = new THREE.CylinderGeometry(s.width / 2, s.width / 2, height, 10);
    post.translate(e, BASE + height / 2, -n);
    parts.push(post);
  }
  if (parts.length === 0) return undefined;
  // Boxes and cylinders carry different attributes; keep only what lighting needs.
  return mergeGeometries(parts.map((p) => stripToPositionNormal(p)));
}

export function stripToPositionNormal(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const plain = geometry.index ? geometry.toNonIndexed() : geometry;
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', plain.attributes.position!);
  out.setAttribute('normal', plain.attributes.normal!);
  return out;
}

/** Breakwaters, piers, quays and groynes as one mesh per kind of structure. */
export function buildHarbourStructures(structures: readonly Structure[]): THREE.Group {
  const group = new THREE.Group();
  const byKind = new Map<StructureKind, THREE.BufferGeometry[]>();
  for (const s of structures) {
    const geometry = s.area ? areaGeometry(s) : lineGeometry(s);
    if (!geometry) continue;
    const list = byKind.get(s.kind) ?? [];
    list.push(stripToPositionNormal(geometry));
    byKind.set(s.kind, list);
  }
  for (const [kind, geometries] of byKind) {
    const merged = mergeGeometries(geometries);
    if (!merged) continue;
    merged.computeVertexNormals();
    const mesh = new THREE.Mesh(merged, new THREE.MeshLambertMaterial({ color: COLOURS[kind] }));
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  return group;
}

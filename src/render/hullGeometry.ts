import * as THREE from 'three';
import type { BoatAppearance } from '../boats/appearance';

/**
 * Geometry builders for the boat model. They return geometry in the boat's
 * local frame: x = starboard, y = up, z = aft (so a position x metres forward
 * of the CG sits at z = −x).
 */

/** Heights covered by the hull's colour texture, bottom to top. */
export const HULL_TEXTURE_RANGE = { min: -0.6, max: 1.5 };

const STATIONS = 48;
const PER_SIDE = 14;

interface Section {
  /** Fore-and-aft position at the bottom and at the sheer (they differ at the raked stem and transom). */
  xBottom: number;
  xTop: number;
  bottom: number;
  sheer: number;
  halfWidth: number;
}

function hullSection(a: BoatAppearance['hull'], loa: number, s: number): Section {
  // s runs from 0 at the transom to 1 at the bow.
  const widest = 0.45;
  const plan =
    s < widest
      ? a.transomWidth + (1 - a.transomWidth) * Math.sin((Math.PI / 2) * (s / widest))
      : Math.cos((Math.PI / 2) * ((s - widest) / (1 - widest))) ** 0.75;
  const bottom =
    s < 0.45
      ? -0.4 * a.maxDepth - 0.6 * a.maxDepth * Math.sin((Math.PI / 2) * (s / 0.45))
      : s < 0.6
        ? -a.maxDepth
        : -a.maxDepth + 0.9 * a.maxDepth * ((s - 0.6) / 0.4) ** 1.6;
  return {
    xBottom: a.transomBottomX + (a.forefootX - a.transomBottomX) * s,
    xTop: -loa / 2 + loa * s,
    bottom,
    sheer: a.sheerHeight.stern + (a.sheerHeight.bow - a.sheerHeight.stern) * s * s,
    halfWidth: a.deckHalfWidth * Math.max(plan, 0),
  };
}

/** Point on a section: t = 0 at the keel line, 1 at the sheer; side = −1 port, +1 starboard. */
function sectionPoint(sec: Section, t: number, side: number): THREE.Vector3 {
  const phi = (t * Math.PI) / 2;
  const y = sec.bottom + (sec.sheer - sec.bottom) * (1 - Math.cos(phi)) ** 0.8;
  const x = side * sec.halfWidth * Math.sin(phi) ** 0.85;
  const along = sec.xBottom + (sec.xTop - sec.xBottom) * t;
  return new THREE.Vector3(x, y, -along);
}

function heightToV(y: number): number {
  return (y - HULL_TEXTURE_RANGE.min) / (HULL_TEXTURE_RANGE.max - HULL_TEXTURE_RANGE.min);
}

/** One hull's topsides and bottom, lofted from cross-sections, with a transom. */
export function hullGeometry(a: BoatAppearance['hull'], loa: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const ring = 2 * PER_SIDE + 1;

  for (let i = 0; i <= STATIONS; i++) {
    const s = i / STATIONS;
    const sec = hullSection(a, loa, s);
    for (let k = 0; k < ring; k++) {
      const side = k < PER_SIDE ? -1 : 1;
      const t = Math.abs(k - PER_SIDE) / PER_SIDE;
      const p = sectionPoint(sec, t, side);
      positions.push(p.x, p.y, p.z);
      uvs.push(s, heightToV(p.y));
    }
  }
  for (let i = 0; i < STATIONS; i++) {
    for (let k = 0; k < ring - 1; k++) {
      const a0 = i * ring + k;
      const b0 = a0 + ring;
      indices.push(a0, a0 + 1, b0, a0 + 1, b0 + 1, b0);
    }
  }

  // Transom: a fan from the centre of the stern section.
  const transom = hullSection(a, loa, 0);
  const centre = sectionPoint(transom, 0.5, 1);
  centre.x = 0;
  const centreIndex = positions.length / 3;
  positions.push(centre.x, centre.y, centre.z);
  uvs.push(0, heightToV(centre.y));
  const transomStart = positions.length / 3;
  for (let k = 0; k < ring; k++) {
    const side = k < PER_SIDE ? -1 : 1;
    const p = sectionPoint(transom, Math.abs(k - PER_SIDE) / PER_SIDE, side);
    positions.push(p.x, p.y, p.z);
    uvs.push(0, heightToV(p.y));
  }
  for (let k = 0; k < ring - 1; k++) indices.push(centreIndex, transomStart + k + 1, transomStart + k);
  // Close the top of the transom.
  indices.push(centreIndex, transomStart, transomStart + ring - 1);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** The flat side deck of one hull, following its sheer and plan shape. */
export function hullDeckGeometry(a: BoatAppearance['hull'], loa: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= STATIONS; i++) {
    const sec = hullSection(a, loa, i / STATIONS);
    const port = sectionPoint(sec, 1, -1);
    const starboard = sectionPoint(sec, 1, 1);
    positions.push(port.x, port.y + 0.005, port.z, starboard.x, starboard.y + 0.005, starboard.z);
  }
  for (let i = 0; i < STATIONS; i++) {
    const a0 = i * 2;
    indices.push(a0, a0 + 2, a0 + 1, a0 + 1, a0 + 2, a0 + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** Where the outer edge of the sheer is at fraction s from transom to bow, for rails and fittings. */
export function sheerPoint(a: BoatAppearance['hull'], loa: number, s: number, side: number): THREE.Vector3 {
  return sectionPoint(hullSection(a, loa, s), 1, side);
}

/** The V-shaped central nacelle under the bridgedeck, with a raked front. */
export function nacelleGeometry(n: BoatAppearance['nacelle'], topHeight: number): THREE.BufferGeometry {
  const stations = 20;
  // Port top, port chine, keel, starboard chine, starboard top.
  const profile = [
    [-1, 1],
    [-0.55, 0.4],
    [0, 0],
    [0.55, 0.4],
    [1, 1],
  ] as const;
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= stations; i++) {
    const s = i / stations; // 0 aft, 1 forward
    const x = n.backX + (n.frontX - n.backX) * s;
    const rise = s > 0.75 ? ((s - 0.75) / 0.25) ** 1.5 : 0;
    const bottom = n.bottomHeight + (topHeight - n.bottomHeight) * rise * 0.95;
    const width = n.halfWidth * (1 - 0.3 * rise);
    for (const [px, py] of profile) {
      positions.push(px * width, bottom + (topHeight - bottom) * py, -x);
    }
  }
  const ring = profile.length;
  for (let i = 0; i < stations; i++) {
    for (let k = 0; k < ring - 1; k++) {
      const a0 = i * ring + k;
      const b0 = a0 + ring;
      indices.push(a0, a0 + 1, b0, a0 + 1, b0 + 1, b0);
    }
  }
  // Aft end.
  indices.push(0, 2, 1, 0, 3, 2, 0, 4, 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** A long shallow keel: a side profile with rounded ends, extruded to its thickness. */
export function keelGeometry(k: BoatAppearance['keel'], hullDepth: number): THREE.BufferGeometry {
  const top = -hullDepth * 0.6;
  const bottom = -k.bottomDepth;
  const shape = new THREE.Shape();
  shape.moveTo(k.backX - 0.3, top);
  shape.lineTo(k.frontX, top);
  shape.quadraticCurveTo(k.frontX - 0.2, bottom + 0.05, k.frontX - 1.2, bottom);
  shape.lineTo(k.backX + 0.5, bottom);
  shape.quadraticCurveTo(k.backX - 0.1, bottom, k.backX - 0.3, top);
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: k.thickness, bevelEnabled: false, curveSegments: 8 });
  // Shape x (forward) → local −z, extrusion → local x.
  geometry.rotateY(Math.PI / 2);
  geometry.translate(-k.thickness / 2, 0, 0);
  return geometry;
}

/** The coachroof: a side profile with a raked windscreen, extruded across the boat. */
export function coachroofGeometry(c: BoatAppearance['coachroof'], deckHeight: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(c.backX, deckHeight - 0.1);
  shape.lineTo(c.frontX, deckHeight - 0.1);
  shape.lineTo(c.windscreenTopX, c.roofHeight);
  shape.lineTo(c.backX, c.roofHeight);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: 2 * c.halfWidth,
    bevelEnabled: true,
    bevelSize: 0.06,
    bevelThickness: 0.06,
    bevelSegments: 2,
  });
  geometry.rotateY(Math.PI / 2);
  geometry.translate(-c.halfWidth, 0, 0);
  return geometry;
}

/** A vertical colour strip for the hull: antifouling, boot top, white topsides and a sheer stripe. */
export function hullColourTexture(colours: BoatAppearance['colours']): THREE.Texture {
  const height = 512;
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const css = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
  const rowFor = (y: number) => height - heightToV(y) * height;
  const band = (from: number, to: number, colour: number) => {
    ctx.fillStyle = css(colour);
    ctx.fillRect(0, rowFor(to), 4, rowFor(from) - rowFor(to));
  };
  band(HULL_TEXTURE_RANGE.min, HULL_TEXTURE_RANGE.max, colours.topsides);
  band(HULL_TEXTURE_RANGE.min, 0.08, colours.antifouling);
  band(0.08, 0.2, colours.bootTop);
  band(0.86, 0.9, colours.bootTop);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  return texture;
}

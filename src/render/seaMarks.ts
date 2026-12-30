import * as THREE from 'three';
import type { SeaMark } from '../world/features';
import { isLit, rhythm, type Rhythm } from '../world/lightRhythm';
import { sampleWaves } from './waves';

/**
 * Buoys, beacons and lights drawn to IALA buoyage (region A, as in the UK),
 * with the shapes, colour bands and topmarks from OpenSeaMap's tags and
 * defaults for whatever is missing. Buoys bob on the waves; lights flash
 * with their charted rhythm.
 */

const PAINT: Record<string, number> = {
  red: 0xc42a1f,
  green: 0x1f8a3a,
  yellow: 0xf0c419,
  black: 0x1a1a1a,
  white: 0xf0f0f0,
  orange: 0xf07b1a,
  blue: 0x1d4fa8,
  grey: 0x8a8a8a,
  brown: 0x6b4a2a,
};

const LIGHT: Record<string, number> = {
  white: 0xfff4d6,
  red: 0xff3b2a,
  green: 0x3cff6e,
  yellow: 0xffd23a,
  blue: 0x5a8cff,
  orange: 0xffa040,
};

const CARDINAL: Record<string, { colours: string[]; topmark: string }> = {
  north: { colours: ['black', 'yellow'], topmark: '2 cones up' },
  south: { colours: ['yellow', 'black'], topmark: '2 cones down' },
  east: { colours: ['black', 'yellow', 'black'], topmark: '2 cones base together' },
  west: { colours: ['yellow', 'black', 'yellow'], topmark: '2 cones point together' },
};

/** Fill in what IALA region A implies when the data leaves it out. */
export function withDefaults(mark: SeaMark): SeaMark {
  const m: SeaMark = { ...mark, colours: [...mark.colours] };
  const kind = m.type.replace(/^(buoy|beacon)_/, '');
  if (kind === 'lateral') {
    const port = m.category === 'port' || m.category === 'preferred_channel_port';
    if (m.colours.length === 0) m.colours = [port ? 'red' : 'green'];
    m.shape ??= m.type.startsWith('buoy') ? (port ? 'can' : 'conical') : 'stake';
  } else if (kind === 'cardinal') {
    const c = CARDINAL[m.category ?? ''];
    if (c) {
      if (m.colours.length === 0) m.colours = c.colours;
      m.topmark ??= { shape: c.topmark, colours: ['black'] };
    }
    m.pattern ??= 'horizontal';
    m.shape ??= m.type.startsWith('buoy') ? 'pillar' : 'stake';
  } else if (kind === 'isolated_danger') {
    if (m.colours.length === 0) m.colours = ['black', 'red', 'black'];
    m.pattern ??= 'horizontal';
    m.topmark ??= { shape: '2 spheres', colours: ['black'] };
    m.shape ??= 'pillar';
  } else if (kind === 'safe_water') {
    if (m.colours.length === 0) m.colours = ['red', 'white'];
    m.pattern ??= 'vertical';
    m.shape ??= 'spherical';
  } else if (kind === 'special_purpose') {
    if (m.colours.length === 0) m.colours = ['yellow'];
    m.shape ??= m.type.startsWith('buoy') ? 'can' : 'stake';
  } else if (m.type === 'mooring') {
    if (m.colours.length === 0) m.colours = ['white'];
    m.shape = 'mooring';
  }
  if (m.topmark && m.topmark.colours.length === 0) {
    // Cardinal and isolated danger topmarks are always black, safe water red; others match the mark.
    const colour = kind === 'cardinal' || kind === 'isolated_danger' ? 'black' : kind === 'safe_water' ? 'red' : (m.colours[0] ?? 'black');
    m.topmark = { ...m.topmark, colours: [colour] };
  }
  return m;
}

/**
 * Colour each face of a geometry by band: horizontal bands listed top to
 * bottom between `bottom` and `top`, or vertical stripes around the axis.
 */
function painted(geometry: THREE.BufferGeometry, colours: string[], pattern: string | undefined, bottom: number, top: number): THREE.BufferGeometry {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  const position = g.attributes.position!;
  const colour = new Float32Array(position.count * 3);
  const paints = (colours.length ? colours : ['grey']).map((c) => new THREE.Color(PAINT[c] ?? PAINT.grey));
  const c = new THREE.Vector3();
  for (let v = 0; v < position.count; v += 3) {
    c.set(0, 0, 0);
    for (let k = 0; k < 3; k++) c.add(new THREE.Vector3().fromBufferAttribute(position, v + k));
    c.divideScalar(3);
    let index = 0;
    if (pattern === 'vertical') {
      const stripes = paints.length * 2;
      index = Math.floor(((Math.atan2(c.z, c.x) + Math.PI) / (2 * Math.PI)) * stripes) % paints.length;
    } else if (paints.length > 1) {
      index = THREE.MathUtils.clamp(Math.floor(((top - c.y) / (top - bottom)) * paints.length), 0, paints.length - 1);
    }
    for (let k = 0; k < 3; k++) paints[index]!.toArray(colour, (v + k) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colour, 3));
  return g;
}

const bodyMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });

function part(geometry: THREE.BufferGeometry, colours: string[], pattern: string | undefined, bottom: number, top: number): THREE.Mesh {
  return new THREE.Mesh(painted(geometry, colours, pattern, bottom, top), bodyMaterial);
}

function solid(colour: string): THREE.MeshLambertMaterial {
  return new THREE.MeshLambertMaterial({ color: PAINT[colour] ?? PAINT.grey });
}

/** A body of `height` from y = bottom, with its colours banded over that height. */
function body(geometry: THREE.BufferGeometry, mark: SeaMark, bottom: number, height: number): THREE.Mesh {
  geometry.translate(0, bottom + height / 2, 0);
  return part(geometry, mark.colours, mark.pattern, bottom, bottom + height);
}

/** The buoy or beacon itself; returns the height of its top. */
function buildBody(mark: SeaMark, group: THREE.Group): number {
  switch (mark.shape) {
    case 'can':
      group.add(body(new THREE.CylinderGeometry(0.75, 0.75, 2.1, 20), mark, -0.6, 2.1));
      return 1.5;
    case 'conical':
      group.add(body(new THREE.CylinderGeometry(0, 0.9, 2.5, 20), mark, -0.6, 2.5));
      return 1.9;
    case 'spherical':
      group.add(body(new THREE.SphereGeometry(0.9, 20, 14), mark, -0.4, 1.8));
      return 1.4;
    case 'spar':
      group.add(body(new THREE.CylinderGeometry(0.15, 0.2, 4.5, 10), mark, -0.8, 4.5));
      return 3.7;
    case 'barrel': {
      const barrel = new THREE.CylinderGeometry(0.5, 0.5, 1.4, 16);
      barrel.rotateZ(Math.PI / 2);
      group.add(body(barrel, mark, -0.3, 1));
      return 0.7;
    }
    case 'mooring':
      group.add(body(new THREE.SphereGeometry(0.45, 14, 10), mark, -0.35, 0.9));
      return 0.55;
    case 'pillar':
    case 'super-buoy': {
      // A float with a tapered superstructure, banded over the whole height.
      const all = 3.6;
      const float = new THREE.CylinderGeometry(1.0, 1.0, 0.9, 20);
      float.translate(0, -0.6 + 0.45, 0);
      const tower = new THREE.CylinderGeometry(0.3, 0.55, 2.7, 16);
      tower.translate(0, 0.3 + 1.35, 0);
      group.add(part(float, mark.colours, mark.pattern, -0.6, -0.6 + all));
      group.add(part(tower, mark.colours, mark.pattern, -0.6, -0.6 + all));
      return 3.0;
    }
    case 'tower':
      group.add(body(new THREE.CylinderGeometry(0.6, 0.9, 7, 16), mark, -1, 7));
      return 6;
    case 'lattice':
      group.add(body(new THREE.CylinderGeometry(0.2, 1.0, 7, 4, 1, true), mark, -1, 7));
      return 6;
    default:
      // Stakes, poles and perches, and anything unknown: a pole from the sea bed.
      group.add(body(new THREE.CylinderGeometry(0.1, 0.14, 5, 8), mark, -1.5, 5));
      return 3.5;
  }
}

function cone(up: boolean, colour: string): THREE.Mesh {
  const geometry = new THREE.ConeGeometry(0.32, 0.45, 16);
  if (!up) geometry.rotateX(Math.PI);
  return new THREE.Mesh(geometry, solid(colour));
}

/** Topmark on a short mast above `top`. */
function buildTopmark(mark: SeaMark, top: number, group: THREE.Group): void {
  if (!mark.topmark) return;
  const colour = mark.topmark.colours[0] ?? 'black';
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.5, 6), solid('black'));
  mast.position.y = top + 0.25;
  group.add(mast);
  const base = top + 0.5;
  const shapes: THREE.Object3D[] = [];
  switch (mark.topmark.shape) {
    case 'cone, point up':
      shapes.push(cone(true, colour));
      break;
    case 'cone, point down':
      shapes.push(cone(false, colour));
      break;
    case '2 cones up':
      shapes.push(cone(true, colour), cone(true, colour));
      break;
    case '2 cones down':
      shapes.push(cone(false, colour), cone(false, colour));
      break;
    case '2 cones point together':
      shapes.push(cone(true, colour), cone(false, colour));
      break;
    case '2 cones base together':
      shapes.push(cone(false, colour), cone(true, colour));
      break;
    case '2 spheres':
      shapes.push(new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8), solid(colour)), new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8), solid(colour)));
      break;
    case 'cylinder':
      shapes.push(new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.45, 12), solid(colour)));
      break;
    case 'x-shape':
    case 'cross': {
      const x = new THREE.Group();
      for (const angle of [Math.PI / 4, -Math.PI / 4]) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.6, 0.08), solid(colour));
        bar.rotation.z = mark.topmark.shape === 'cross' ? angle + Math.PI / 4 : angle;
        x.add(bar);
      }
      shapes.push(x);
      break;
    }
    default:
      // sphere, and anything else
      shapes.push(new THREE.Mesh(new THREE.SphereGeometry(0.25, 12, 8), solid(colour)));
  }
  shapes.forEach((shape, k) => {
    shape.position.y = base + 0.25 + k * 0.5;
    group.add(shape);
  });
}

/** A lighthouse, or a light on a post, standing on whatever is below it. */
function buildLightStructure(mark: SeaMark, group: THREE.Group): number {
  const height = mark.light?.height ?? (mark.type === 'light_major' ? 12 : 5);
  if (mark.structure === 'lighthouse' || (mark.type === 'light_major' && height >= 10)) {
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.6, height, 18), solid('white'));
    tower.position.y = height / 2;
    const lantern = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 1.2, 12), solid('black'));
    lantern.position.y = height + 0.6;
    group.add(tower, lantern);
    return height + 0.6;
  }
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.25, height, 10), solid('white'));
  post.position.y = height / 2;
  group.add(post);
  return height;
}

let glowTexture: THREE.Texture | undefined;

function glow(): THREE.Texture {
  if (glowTexture) return glowTexture;
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.25, 'rgba(255,255,255,0.8)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  glowTexture = new THREE.CanvasTexture(canvas);
  return glowTexture;
}

interface Placed {
  object: THREE.Group;
  floats: boolean;
  x: number;
  z: number;
  light?: { sprite: THREE.Sprite; rhythm: Rhythm; offset: number };
}

/** Deterministic 0–1 from a position, so lights don't all flash in step. */
function phaseFor(east: number, north: number): number {
  const s = Math.sin(east * 12.9898 + north * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

export class SeaMarks {
  readonly root = new THREE.Group();
  private readonly placed: Placed[] = [];

  constructor(marks: readonly SeaMark[]) {
    for (const raw of marks) {
      const mark = withDefaults(raw);
      const object = new THREE.Group();
      const isLightOnly = mark.type.startsWith('light_');
      const floats = mark.type.startsWith('buoy_') || mark.type === 'mooring' || mark.type === 'light_float';
      const bodyTop = isLightOnly ? buildLightStructure(mark, object) : buildBody(mark, object);
      // The lamp sits on top of the body, with any topmark raised above it.
      const lampHeight = bodyTop + 0.2;
      buildTopmark(mark, mark.light ? bodyTop + 0.4 : bodyTop, object);
      const x = mark.east;
      const z = -mark.north;
      object.position.set(x, 0, z);
      const placed: Placed = { object, floats, x, z };
      if (mark.light) {
        const sprite = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: glow(),
            color: LIGHT[mark.light.colour] ?? LIGHT.white,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            transparent: true,
          }),
        );
        const size = isLightOnly && (mark.light.height ?? 0) >= 10 ? 4 : 2;
        sprite.scale.setScalar(size);
        sprite.position.y = lampHeight;
        object.add(sprite);
        placed.light = { sprite, rhythm: rhythm(mark.light), offset: phaseFor(mark.east, mark.north) * 100 };
      }
      this.root.add(object);
      this.placed.push(placed);
    }
  }

  update(time: number): void {
    for (const p of this.placed) {
      if (p.floats) {
        const waves = sampleWaves(p.x, p.z, time);
        p.object.position.y = waves.height;
        p.object.rotation.set(Math.atan(waves.slopeZ) * 0.7, 0, -Math.atan(waves.slopeX) * 0.7);
      }
      if (p.light) p.light.sprite.visible = isLit(p.light.rhythm, time + p.light.offset);
    }
  }
}
